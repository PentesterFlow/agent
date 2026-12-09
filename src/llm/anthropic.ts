// Anthropic Claude client (Messages API, POST /v1/messages).
//
// Hand-rolled HTTP like the other backends so it shares the project's retry
// (withRetry), error-classification (classifyBackend), and timeout machinery
// rather than pulling in the SDK and bypassing all of it. Modeled on
// gemini.ts: a dedicated Client + Pinger that does its own request/response
// encoding for a non-OpenAI wire shape.
//
// Differences from the OpenAI-compatible shape this codebase otherwise leans
// on: the system prompt is a top-level field (not a message), tool calls and
// results are content blocks (tool_use / tool_result) rather than a separate
// tool_calls array, max_tokens is mandatory, and auth is the x-api-key header
// plus a required anthropic-version header.

import type { Client, Pinger, StreamingClient } from './client.js';
import { type BackendError, classifyBackend, parseRetryAfter } from './errors.js';
import {
  ANTHROPIC_DEFAULT_MAX_TOKENS,
  ANTHROPIC_VERSION,
  anthropicAcceptsTemperature,
} from './providers.js';
import { type RetryInfo, withRetry } from './retry.js';
import type {
  ChatRequest,
  ChatResponse,
  FinishReason,
  Message,
  ToolCall,
  ToolSpec,
  Usage,
} from './types.js';

/** Annotate a backend error with the server's Retry-After so withRetry can
 *  honor it instead of its computed backoff. */
function withRetryAfter(err: BackendError, resp: Response): BackendError {
  const ms = parseRetryAfter(resp.headers.get('retry-after'));
  if (ms !== undefined) err.retryAfterMs = ms;
  return err;
}

type CacheControl = { type: 'ephemeral' };

type ContentBlock =
  | { type: 'text'; text: string; cache_control?: CacheControl }
  | {
      type: 'tool_use';
      id: string;
      name: string;
      input: Record<string, unknown>;
      cache_control?: CacheControl;
    }
  | { type: 'tool_result'; tool_use_id: string; content: string; cache_control?: CacheControl };

interface AnthropicResponse {
  content?: Array<{
    type?: string;
    text?: string;
    id?: string;
    name?: string;
    input?: Record<string, unknown>;
  }>;
  stop_reason?: string;
  error?: { message?: string };
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

/** One decoded Anthropic SSE event payload (the JSON after a `data:` line). The
 *  `type` field discriminates; every other field is event-specific and optional
 *  so a single shape covers message_start / content_block_* / message_delta. */
interface AnthropicStreamEvent {
  type?: string;
  message?: { usage?: { input_tokens?: number; cache_read_input_tokens?: number } };
  index?: number;
  content_block?: { type?: string; id?: string; name?: string };
  delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string };
  usage?: { output_tokens?: number };
  error?: { message?: string };
}

const CHAT_TIMEOUT_MS = 10 * 60 * 1000;

export class AnthropicClient implements Client, StreamingClient, Pinger {
  readonly baseURL: string;
  readonly apiKey: string;
  readonly modelID: string;
  private readonly temperature?: number;
  private readonly maxTokens?: number;

  constructor(
    baseURL: string,
    apiKey: string,
    model: string,
    genOpts: { temperature?: number; maxTokens?: number } = {},
  ) {
    this.baseURL = baseURL.replace(/\/$/, '');
    this.apiKey = apiKey;
    this.modelID = model;
    this.temperature = genOpts.temperature;
    this.maxTokens = genOpts.maxTokens;
  }

  name(): string {
    return 'anthropic';
  }

  model(): string {
    return this.modelID;
  }

  async ping(signal?: AbortSignal): Promise<void> {
    const resp = await fetch(`${this.baseURL}/models`, {
      method: 'GET',
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      signal,
    });
    // Any non-2xx means disconnected — see openai.ts ping() for why 4xx
    // must fail too, not just 5xx.
    if (resp.status < 200 || resp.status >= 300) {
      throw new Error(`anthropic status ${resp.status}`);
    }
  }

  async chat(
    req: ChatRequest,
    signal?: AbortSignal,
    onRetry?: (info: RetryInfo) => void,
  ): Promise<ChatResponse> {
    // Retry rate limits / transient 5xx with backoff. The call has no
    // observable side effects before it returns, so re-running it is safe.
    return withRetry(() => this.chatOnce(req, signal), { signal, onRetry });
  }

  private async chatOnce(req: ChatRequest, signal?: AbortSignal): Promise<ChatResponse> {
    const model = req.model || this.modelID;
    const body = encodeRequest(req, model, {
      temperature: this.temperature,
      maxTokens: this.maxTokens,
    });
    const { signal: combinedSignal, dispose } = withTimeout(signal, CHAT_TIMEOUT_MS);
    try {
      let resp: Response;
      try {
        resp = await fetch(`${this.baseURL}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': ANTHROPIC_VERSION,
          },
          body: JSON.stringify(body),
          signal: combinedSignal,
        });
      } catch (err) {
        throw classifyBackend('anthropic', err, 0, undefined);
      }
      const raw = await resp.text();
      if (resp.status !== 200) {
        throw withRetryAfter(classifyBackend('anthropic', null, resp.status, raw), resp);
      }
      let out: AnthropicResponse;
      try {
        out = JSON.parse(raw) as AnthropicResponse;
      } catch {
        throw classifyBackend(
          'anthropic',
          null,
          resp.status,
          `invalid JSON from anthropic: ${raw}`,
        );
      }
      if (out.error?.message) {
        throw classifyBackend('anthropic', null, resp.status, out.error.message);
      }
      const blocks = out.content ?? [];
      const text = blocks
        .filter((b) => b.type === 'text')
        .map((b) => b.text ?? '')
        .join('');
      const calls = blocks.filter((b) => b.type === 'tool_use');
      const msg: Message = { role: 'assistant', content: text };
      if (calls.length > 0) {
        msg.toolCalls = calls.map((b) => ({
          // Preserve Anthropic's own tool_use id (toolu_...): the next turn's
          // tool_result must reference it, so synthesizing one would break the
          // pairing. Unlike Gemini, the API always supplies it.
          id: b.id ?? '',
          type: 'function',
          function: {
            name: b.name ?? '',
            arguments: JSON.stringify(b.input ?? {}),
          },
        }));
      }
      return {
        message: msg,
        finishReason: mapFinishReason(out.stop_reason),
        usage: toUsage(out.usage),
      };
    } finally {
      dispose();
    }
  }

  async chatStream(
    req: ChatRequest,
    onDelta: (delta: string) => void,
    signal?: AbortSignal,
    onRetry?: (info: RetryInfo) => void,
  ): Promise<ChatResponse> {
    const model = req.model || this.modelID;
    // Retry only the connection setup: a transient 429/5xx surfaces before any
    // delta is emitted, so re-running openStream can't double-emit tokens. Once
    // the 200 stream is flowing, a mid-stream failure is NOT retried.
    const { resp, dispose } = await withRetry(() => this.openStream(req, model, signal), {
      signal,
      onRetry,
    });
    if (!resp.body) {
      dispose();
      throw new Error('anthropic: empty stream body');
    }

    // Join visible text once at the end (avoids O(n²) concat). Tool calls stream
    // as a content block whose id/name arrive in content_block_start and whose
    // JSON arguments accumulate across input_json_delta events.
    const chunks: string[] = [];
    const parts = new Map<number, { id: string; name: string; args: string }>();
    let finish = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedInputTokens = 0;

    try {
      for await (const line of iterSSE(resp.body)) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        let ev: AnthropicStreamEvent;
        try {
          ev = JSON.parse(data) as AnthropicStreamEvent;
        } catch {
          continue;
        }
        switch (ev.type) {
          case 'message_start': {
            const u = ev.message?.usage;
            if (u) {
              inputTokens = u.input_tokens ?? 0;
              cachedInputTokens = u.cache_read_input_tokens ?? 0;
            }
            break;
          }
          case 'content_block_start': {
            if (ev.content_block?.type === 'tool_use' && typeof ev.index === 'number') {
              parts.set(ev.index, {
                id: ev.content_block.id ?? '',
                name: ev.content_block.name ?? '',
                args: '',
              });
            }
            break;
          }
          case 'content_block_delta': {
            const d = ev.delta;
            if (d?.type === 'text_delta' && d.text) {
              onDelta(d.text);
              chunks.push(d.text);
            } else if (d?.type === 'input_json_delta' && typeof ev.index === 'number') {
              const p = parts.get(ev.index);
              if (p && d.partial_json) p.args += d.partial_json;
            }
            break;
          }
          case 'message_delta': {
            if (ev.delta?.stop_reason) finish = ev.delta.stop_reason;
            if (ev.usage?.output_tokens !== undefined) outputTokens = ev.usage.output_tokens;
            break;
          }
          case 'error':
            throw classifyBackend(
              'anthropic',
              null,
              200,
              ev.error?.message ?? 'anthropic stream error',
            );
          default:
            // ping, content_block_stop, message_stop — nothing to accumulate.
            break;
        }
      }
    } finally {
      dispose();
    }

    const msg: Message = { role: 'assistant', content: chunks.join('') };
    const indexes = Array.from(parts.keys()).sort((a, b) => a - b);
    if (indexes.length > 0) {
      msg.toolCalls = indexes.map<ToolCall>((i) => {
        const p = parts.get(i);
        if (!p) throw new Error('unreachable');
        return {
          id: p.id,
          type: 'function',
          function: { name: p.name, arguments: p.args || '{}' },
        };
      });
    }
    return {
      message: msg,
      finishReason: mapFinishReason(finish),
      usage: { inputTokens, outputTokens, cachedInputTokens },
    };
  }

  /** Open the streaming SSE response and return the live 200 paired with a
   *  `dispose` that cancels its timeout, or throw a (retry-annotated)
   *  BackendError. Extracted so withRetry can re-attempt the connection without
   *  re-entering the consume loop; on success the caller owns `dispose`. */
  private async openStream(
    req: ChatRequest,
    model: string,
    signal?: AbortSignal,
  ): Promise<{ resp: Response; dispose: () => void }> {
    const body = encodeRequest(req, model, {
      temperature: this.temperature,
      maxTokens: this.maxTokens,
    });
    body.stream = true;
    const { signal: combinedSignal, dispose } = withTimeout(signal, CHAT_TIMEOUT_MS);
    try {
      let resp: Response;
      try {
        resp = await fetch(`${this.baseURL}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': ANTHROPIC_VERSION,
            Accept: 'text/event-stream',
          },
          body: JSON.stringify(body),
          signal: combinedSignal,
        });
      } catch (err) {
        throw classifyBackend('anthropic', err, 0, undefined);
      }
      if (resp.status !== 200) {
        const raw = await resp.text();
        throw withRetryAfter(classifyBackend('anthropic', null, resp.status, raw), resp);
      }
      return { resp, dispose };
    } catch (err) {
      // Failed attempt: clear its timer now so a retry doesn't leak it.
      dispose();
      throw err;
    }
  }
}

/**
 * Decode a byte stream into SSE-style logical lines, splitting on `\n`. Yields
 * each non-empty line so the caller can inspect the `data:` prefix. A broken or
 * malicious proxy streaming a huge payload with no newline would otherwise grow
 * `buffer` without bound, so it is capped.
 */
const MAX_SSE_LINE_BYTES = 8 * 1024 * 1024;

async function* iterSSE(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx = buffer.indexOf('\n');
      while (idx >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        if (line) yield line;
        idx = buffer.indexOf('\n');
      }
      if (buffer.length > MAX_SSE_LINE_BYTES) {
        throw new Error(`SSE stream: line exceeded ${MAX_SSE_LINE_BYTES} bytes with no newline`);
      }
    }
    buffer += decoder.decode();
    if (buffer.length > 0) yield buffer.replace(/\r$/, '');
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function toUsage(u: AnthropicResponse['usage']): Usage | undefined {
  if (!u) return undefined;
  return {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cachedInputTokens: u.cache_read_input_tokens,
  };
}

/** Map Anthropic's stop_reason onto the project's FinishReason. Unknown values
 *  (e.g. "refusal") pass through verbatim — the union is open and callers can
 *  inspect them. */
function mapFinishReason(reason: string | undefined): FinishReason {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return 'stop';
    case 'tool_use':
      return 'tool_calls';
    case 'max_tokens':
      return 'length';
    default:
      return reason ?? '';
  }
}

/** Build a per-request abort signal that fires when `parent` aborts OR after
 *  `ms`, paired with a `dispose` that clears the timer and detaches the
 *  listener. Mirrors gemini.ts — avoids AbortSignal.timeout/any leaking a
 *  pending 10-minute timer per call. */
function withTimeout(
  parent: AbortSignal | undefined,
  ms: number,
): { signal: AbortSignal; dispose: () => void } {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  if (parent?.aborted) ctl.abort();
  else parent?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctl.abort(), ms);
  return {
    signal: ctl.signal,
    dispose: () => {
      clearTimeout(timer);
      parent?.removeEventListener('abort', onAbort);
    },
  };
}

function encodeRequest(
  req: ChatRequest,
  model: string,
  genOpts: { temperature?: number; maxTokens?: number } = {},
): Record<string, unknown> {
  // Anthropic carries the system prompt in a dedicated top-level field, not in
  // the messages array.
  const systemText = req.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const messages = mergeAdjacentSameRole(
    req.messages
      .filter((m) => m.role !== 'system')
      .map(encodeMessage)
      // A turn can encode to nothing (e.g. an empty assistant message); drop it
      // so we don't send a content-less block the API would reject.
      .filter((m): m is { role: 'user' | 'assistant'; content: ContentBlock[] } => m !== null),
  );

  const body: Record<string, unknown> = {
    model,
    // max_tokens is mandatory on the Messages API; fall back to the default.
    max_tokens:
      genOpts.maxTokens && genOpts.maxTokens > 0 ? genOpts.maxTokens : ANTHROPIC_DEFAULT_MAX_TOKENS,
    messages,
  };
  // Mark the system prompt and the tool catalog as cacheable prefixes: both
  // are large (the system prompt alone can run tens of KB with skills
  // loaded) and near-identical on every request within a session, so
  // caching them turns most of the request into a cache read instead of
  // billed input tokens on every turn.
  if (systemText) {
    body.system = [{ type: 'text', text: systemText, cache_control: { type: 'ephemeral' } }];
  }
  if (req.tools?.length) {
    const tools = req.tools.map(encodeTool);
    tools[tools.length - 1] = {
      ...tools[tools.length - 1],
      cache_control: { type: 'ephemeral' },
    };
    body.tools = tools;
  }
  // Cache the conversation prefix too, not only system + tools. In a long
  // agent loop the history — many large tool_result blocks — is re-sent every
  // turn and, without a breakpoint here, billed as full input tokens each
  // time even though all but the newest turn is byte-identical to the last
  // request. Marking the final content block makes the whole prior
  // conversation a cacheable prefix. The breakpoint is *rolling*: it moves to
  // the new last block every turn, and Anthropic's longest-prefix cache
  // matching turns everything up to the previous turn's breakpoint into a
  // cache read, writing only the newly-appended delta. Cache reads are matched
  // by prefix regardless of where past breakpoints sat, so one rolling marker
  // is enough. This is the 3rd breakpoint (system + last tool are the other
  // two); the API allows up to 4.
  markLastBlockCacheable(messages);
  // Only send temperature to models that accept it — opus-4-7/4-8 (and the
  // Fable/Mythos 5 family) 400 on any sampling parameter.
  if (genOpts.temperature !== undefined && anthropicAcceptsTemperature(model)) {
    body.temperature = genOpts.temperature;
  }
  return body;
}

// Anthropic requires every tool_use id from an assistant turn to be answered
// by tool_result blocks in a single following user message. Parallel tool
// execution (agent.ts executeToolCalls) records one 'tool' Message per call,
// which encodeMessage each turns into its own user message — left unmerged,
// any turn with 2+ concurrent tool calls sends N consecutive user messages
// and the API 400s. Collapse adjacent same-role messages into one, in order,
// so all of a turn's tool_result blocks land in a single user message.
function mergeAdjacentSameRole(
  messages: Array<{ role: 'user' | 'assistant'; content: ContentBlock[] }>,
): Array<{ role: 'user' | 'assistant'; content: ContentBlock[] }> {
  const out: Array<{ role: 'user' | 'assistant'; content: ContentBlock[] }> = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      last.content = [...last.content, ...m.content];
    } else {
      out.push({ role: m.role, content: [...m.content] });
    }
  }
  return out;
}

/** Add an ephemeral cache breakpoint to the last content block of the last
 *  message, so the conversation history becomes a cacheable prefix. No-op on an
 *  empty history (nothing to cache) — small prefixes below the backend's
 *  minimum cacheable size are simply not cached by the API, at no cost. */
function markLastBlockCacheable(
  messages: Array<{ role: 'user' | 'assistant'; content: ContentBlock[] }>,
): void {
  const lastMsg = messages[messages.length - 1];
  const lastBlock = lastMsg?.content[lastMsg.content.length - 1];
  if (lastBlock) lastBlock.cache_control = { type: 'ephemeral' };
}

function encodeMessage(m: Message): { role: 'user' | 'assistant'; content: ContentBlock[] } | null {
  if (m.role === 'tool') {
    // Tool results are delivered as a user turn containing tool_result blocks,
    // keyed by the tool_use id the assistant produced.
    return {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: m.toolCallID ?? '',
          content: m.content,
        },
      ],
    };
  }
  if (m.role === 'assistant') {
    const content: ContentBlock[] = [];
    if (m.content) content.push({ type: 'text', text: m.content });
    for (const tc of m.toolCalls ?? []) {
      let input: Record<string, unknown> = {};
      try {
        input = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
      } catch {
        input = {};
      }
      content.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input });
    }
    return content.length > 0 ? { role: 'assistant', content } : null;
  }
  return { role: 'user', content: [{ type: 'text', text: m.content }] };
}

function encodeTool(tool: ToolSpec): Record<string, unknown> {
  return {
    name: tool.function.name,
    description: tool.function.description,
    input_schema: tool.function.parameters,
  };
}
