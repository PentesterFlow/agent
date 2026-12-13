// Claude via the official Claude Code CLI (`claude -p`).
//
// Lets a Claude Pro/Max subscription power the agent WITHOUT this app ever
// seeing or storing OAuth tokens: the installed `claude` binary owns the
// login (`claude auth login`). We run it as a stateless text model — all of its
// own tools, hooks, MCP servers and settings are disabled — and keep this
// app's agent loop, tools and permission gates in charge. Tool use is carried
// as JSON in the reply text and parsed by contentToolCalls (same path the
// local-model backends use).

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client, Pinger, StreamingClient } from './client.js';
import { parseContentToolCalls } from './contentToolCalls.js';
import { BackendError } from './errors.js';
import { newCallID } from './ids.js';
import type { RetryInfo } from './retry.js';
import type { ChatRequest, ChatResponse, Message, ToolSpec, Usage } from './types.js';

export const CLAUDE_CODE_DEFAULT_MODEL = 'sonnet';
/** Aliases the CLI resolves to the latest model of each tier. */
export const CLAUDE_CODE_MODELS = ['sonnet', 'opus', 'haiku', 'fable'];

const TOOL_PROTOCOL = `
# Tool calling protocol
You can call the tools listed below. To call tools, reply with ONLY one JSON object and no other text:
{"tool_calls":[{"name":"<tool name>","arguments":{...}}]}
You may include several calls in the array. After the calls run you will receive their results as
"[tool result]" blocks in the conversation. When you need no tool, reply normally in plain text.
Never claim to have run a tool you have not called.`;

function renderTools(tools: ToolSpec[]): string {
  return tools
    .map(
      (t) =>
        `- ${t.function.name}: ${t.function.description}\n  parameters: ${JSON.stringify(t.function.parameters)}`,
    )
    .join('\n');
}

function renderMessage(m: Message): string {
  switch (m.role) {
    case 'user':
      return `[user]\n${m.content}`;
    case 'assistant': {
      const calls = (m.toolCalls ?? []).map((c) => ({
        name: c.function.name,
        arguments: safeJSON(c.function.arguments),
      }));
      const body = calls.length ? JSON.stringify({ tool_calls: calls }) : m.content;
      return `[assistant]\n${body}`;
    }
    case 'tool':
      return `[tool result${m.name ? `: ${m.name}` : ''}]\n${m.content}`;
    default:
      return m.content;
  }
}

function safeJSON(s: string): unknown {
  try {
    return s ? JSON.parse(s) : {};
  } catch {
    return {};
  }
}

interface RunResult {
  text: string;
  stopReason: string;
  usage?: Usage;
}

function claudeBinary(): string {
  return process.env.PENTESTERFLOW_CLAUDE_BIN || 'claude';
}

export class ClaudeCodeClient implements Client, StreamingClient, Pinger {
  private readonly modelID: string;

  constructor(model: string) {
    this.modelID = model || CLAUDE_CODE_DEFAULT_MODEL;
  }

  name(): string {
    return 'claude-code';
  }

  model(): string {
    return this.modelID;
  }

  /** Verifies the CLI exists and is logged in. */
  async ping(signal?: AbortSignal): Promise<void> {
    const out = await runSimple(['auth', 'status'], signal);
    if (out.code !== 0) throw new Error('claude CLI is not logged in — run `claude auth login`');
  }

  async chat(
    req: ChatRequest,
    signal?: AbortSignal,
    _onRetry?: (info: RetryInfo) => void,
  ): Promise<ChatResponse> {
    return this.finish(req, await this.run(req, () => {}, signal));
  }

  async chatStream(
    req: ChatRequest,
    onDelta: (delta: string) => void,
    signal?: AbortSignal,
    _onRetry?: (info: RetryInfo) => void,
  ): Promise<ChatResponse> {
    const hasTools = (req.tools?.length ?? 0) > 0;
    // With tools in play a reply may be a raw JSON tool call that must not
    // leak into the transcript, so buffer the first chars before streaming.
    let held = '';
    let streaming = !hasTools;
    const res = await this.run(
      req,
      (d) => {
        if (streaming) return onDelta(d);
        held += d;
        const head = held.trimStart();
        if (head.length >= 1 && !head.startsWith('{') && !head.startsWith('`')) {
          streaming = true;
          onDelta(held);
          held = '';
        }
      },
      signal,
    );
    const out = this.finish(req, res);
    // A buffered reply that turned out to be plain text (not a tool call).
    if (!streaming && held && out.message.content) onDelta(out.message.content);
    return out;
  }

  private finish(req: ChatRequest, res: RunResult): ChatResponse {
    const msg: Message = { role: 'assistant', content: res.text };
    const known = new Set((req.tools ?? []).map((t) => t.function.name));
    if (known.size) {
      const calls = parseContentToolCalls(res.text, known);
      if (calls.length) {
        msg.toolCalls = calls.map((c) => ({
          id: newCallID(),
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.arguments) },
        }));
        msg.content = '';
      }
    }
    const reason = msg.toolCalls
      ? 'tool_calls'
      : res.stopReason === 'max_tokens'
        ? 'length'
        : 'stop';
    return { message: msg, finishReason: reason, usage: res.usage };
  }

  private run(
    req: ChatRequest,
    onDelta: (d: string) => void,
    signal?: AbortSignal,
  ): Promise<RunResult> {
    const system = req.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const hasTools = (req.tools?.length ?? 0) > 0;
    const systemFull = hasTools
      ? `${system}\n${TOOL_PROTOCOL}\n\n# Tools\n${renderTools(req.tools ?? [])}`
      : system;
    const transcript = req.messages
      .filter((m) => m.role !== 'system')
      .map(renderMessage)
      .join('\n\n');

    // The system prompt can exceed the Windows command-line limit, so pass it
    // by file; the transcript goes over stdin.
    const dir = mkdtempSync(join(tmpdir(), 'pf-claude-'));
    const sysFile = join(dir, 'system.txt');
    writeFileSync(sysFile, systemFull || 'You are a helpful assistant.', { mode: 0o600 });
    const model = req.model || this.modelID;
    // The model id lands on a command line (shell on Windows shims): allow only id-safe chars.
    if (!/^[A-Za-z0-9._:[\]-]+$/.test(model)) {
      rmSync(dir, { recursive: true, force: true });
      return Promise.reject(new Error(`invalid Claude model id: ${model}`));
    }

    // Windows resolves `claude` through a .cmd shim (needs a shell), where empty
    // args and inline JSON get mangled — so use `--flag=value` forms and a file.
    const mcpFile = join(dir, 'mcp.json');
    writeFileSync(mcpFile, '{"mcpServers":{}}', { mode: 0o600 });
    const q = (p: string) => (process.platform === 'win32' ? `"${p}"` : p);
    const args = [
      '-p',
      '--output-format=stream-json',
      '--verbose',
      '--include-partial-messages',
      '--tools=',
      '--no-session-persistence',
      '--disable-slash-commands',
      '--setting-sources=',
      '--strict-mcp-config',
      `--mcp-config=${q(mcpFile)}`,
      `--system-prompt-file=${q(sysFile)}`,
      `--model=${model}`,
    ];

    return new Promise<RunResult>((resolve, reject) => {
      const cleanup = () => rmSync(dir, { recursive: true, force: true });
      const child = spawn(claudeBinary(), args, {
        cwd: dir,
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
        windowsHide: true,
        env: { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
      });
      const onAbort = () => child.kill();
      signal?.addEventListener('abort', onAbort, { once: true });

      let buf = '';
      let text = '';
      let stopReason = 'end_turn';
      let usage: Usage | undefined;
      let resultErr = '';
      let stderr = '';

      const handleLine = (line: string) => {
        if (!line.trim()) return;
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(line) as Record<string, unknown>;
        } catch {
          return;
        }
        if (ev.type === 'stream_event') {
          const e = ev.event as {
            type?: string;
            delta?: { type?: string; text?: string; stop_reason?: string };
          };
          if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) {
            text += e.delta.text;
            onDelta(e.delta.text);
          } else if (e?.type === 'message_delta' && e.delta?.stop_reason) {
            stopReason = e.delta.stop_reason;
          }
        } else if (ev.type === 'result') {
          const u = ev.usage as Record<string, number> | undefined;
          if (u) {
            usage = {
              inputTokens:
                (u.input_tokens ?? 0) +
                (u.cache_read_input_tokens ?? 0) +
                (u.cache_creation_input_tokens ?? 0),
              outputTokens: u.output_tokens ?? 0,
              cachedInputTokens: u.cache_read_input_tokens,
            };
          }
          if (ev.is_error) resultErr = String(ev.result ?? 'claude reported an error');
          if (!text && typeof ev.result === 'string' && !ev.is_error) text = ev.result;
        }
      };

      child.stdout.on('data', (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        let nl = buf.indexOf('\n');
        while (nl >= 0) {
          handleLine(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
          nl = buf.indexOf('\n');
        }
      });
      child.stderr.on('data', (c: Buffer) => {
        stderr = (stderr + c.toString('utf8')).slice(-2000);
      });
      child.on('error', (err) => {
        signal?.removeEventListener('abort', onAbort);
        cleanup();
        const missing = (err as NodeJS.ErrnoException).code === 'ENOENT';
        reject(
          new Error(
            missing
              ? 'Claude Code CLI not found. Install it (npm i -g @anthropic-ai/claude-code) and run `claude auth login`.'
              : `failed to start claude: ${err.message}`,
          ),
        );
      });
      child.on('close', (code) => {
        signal?.removeEventListener('abort', onAbort);
        cleanup();
        if (buf.trim()) handleLine(buf);
        if (signal?.aborted) return reject(new Error('aborted'));
        if (resultErr || (code !== 0 && !text)) {
          const detail = resultErr || stderr.trim() || `exit code ${code}`;
          const authish = /log ?in|auth|credential|401|subscription/i.test(detail);
          return reject(
            new BackendError(
              'claude-code',
              'unknown',
              0,
              authish ? `${detail} — run \`claude auth login\`` : detail,
            ),
          );
        }
        resolve({ text, stopReason, usage });
      });

      child.stdin.on('error', () => {});
      child.stdin.end(transcript);
    });
  }
}

function runSimple(args: string[], signal?: AbortSignal): Promise<{ code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(claudeBinary(), args, {
      stdio: 'ignore',
      shell: process.platform === 'win32',
      windowsHide: true,
    });
    signal?.addEventListener('abort', () => child.kill(), { once: true });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code }));
  });
}
