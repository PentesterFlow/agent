// Integration test for the Anthropic client against a real in-process HTTP
// server. Covers request encoding (including prompt-cache breakpoints on
// the system prompt + tool catalog), response mapping, and error surfacing.

import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnthropicClient } from './anthropic.js';
import type { ChatRequest } from './types.js';

let server: Server;
let baseURL = '';
let lastBody: Record<string, unknown> | null = null;
let lastApiKeyHeader: string | undefined;
let nextStatus = 200;
let nextResponse: unknown = {};
let nextSSE: string | null = null;

beforeAll(async () => {
  server = createServer((req, res) => {
    lastApiKeyHeader = req.headers['x-api-key'] as string | undefined;
    if (req.method === 'GET' && req.url === '/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [] }));
      return;
    }
    if (req.method !== 'POST' || req.url !== '/messages') {
      res.writeHead(404);
      res.end();
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      lastBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      if (lastBody.stream === true && nextSSE !== null) {
        res.writeHead(nextStatus, { 'Content-Type': 'text/event-stream' });
        res.end(nextSSE);
        return;
      }
      res.writeHead(nextStatus, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(nextResponse));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  baseURL = `http://127.0.0.1:${addr.port}`;
});

afterAll(() => {
  server.close();
});

function client(): AnthropicClient {
  return new AnthropicClient(baseURL, 'sk-ant-test', 'claude-test');
}

describe('AnthropicClient request encoding', () => {
  it('marks the system prompt as a cacheable ephemeral block', async () => {
    nextStatus = 200;
    nextResponse = { content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' };
    const req: ChatRequest = {
      model: 'claude-test',
      messages: [
        { role: 'system', content: 'You are a pentest assistant.' },
        { role: 'user', content: 'hello' },
      ],
    };
    await client().chat(req);
    expect(lastBody?.system).toEqual([
      {
        type: 'text',
        text: 'You are a pentest assistant.',
        cache_control: { type: 'ephemeral' },
      },
    ]);
  });

  it('marks the last tool definition as a cacheable ephemeral breakpoint', async () => {
    nextStatus = 200;
    nextResponse = { content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' };
    const req: ChatRequest = {
      model: 'claude-test',
      messages: [{ role: 'user', content: 'hello' }],
      tools: [
        { type: 'function', function: { name: 'http', description: 'send http', parameters: {} } },
        { type: 'function', function: { name: 'shell', description: 'run shell', parameters: {} } },
      ],
    };
    await client().chat(req);
    const tools = lastBody?.tools as Array<Record<string, unknown>>;
    expect(tools).toHaveLength(2);
    expect(tools[0].cache_control).toBeUndefined();
    expect(tools[1].cache_control).toEqual({ type: 'ephemeral' });
  });

  it('marks the last message block as a rolling conversation cache breakpoint', async () => {
    nextStatus = 200;
    nextResponse = { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' };
    const req: ChatRequest = {
      model: 'claude-test',
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'reply' },
        { role: 'user', content: 'second' },
      ],
    };
    await client().chat(req);
    const messages = lastBody?.messages as Array<{
      role: string;
      content: Array<{ cache_control?: { type: string } }>;
    }>;
    const last = messages[messages.length - 1];
    const lastBlock = last.content[last.content.length - 1];
    expect(lastBlock.cache_control).toEqual({ type: 'ephemeral' });
    // Only the tail carries the breakpoint — earlier turns stay unmarked so we
    // never exceed Anthropic's 4-breakpoint limit.
    const earlier = messages.slice(0, -1).flatMap((m) => m.content);
    for (const block of earlier) expect(block.cache_control).toBeUndefined();
  });

  it('merges the cache breakpoint onto the last tool_result of a parallel batch', async () => {
    nextStatus = 200;
    nextResponse = { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' };
    const req: ChatRequest = {
      model: 'claude-test',
      messages: [
        { role: 'user', content: 'go' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            { id: 'a', type: 'function', function: { name: 'http', arguments: '{}' } },
            { id: 'b', type: 'function', function: { name: 'http', arguments: '{}' } },
          ],
        },
        { role: 'tool', toolCallID: 'a', content: 'res-a' },
        { role: 'tool', toolCallID: 'b', content: 'res-b' },
      ],
    };
    await client().chat(req);
    const messages = lastBody?.messages as Array<{
      role: string;
      content: Array<{ cache_control?: { type: string } }>;
    }>;
    const last = messages[messages.length - 1];
    // Both tool_results collapse into one user turn; only the final block is marked.
    expect(last.content).toHaveLength(2);
    expect(last.content[0].cache_control).toBeUndefined();
    expect(last.content[1].cache_control).toEqual({ type: 'ephemeral' });
  });

  it('sends the api key via x-api-key, never as a query param', async () => {
    nextStatus = 200;
    nextResponse = { content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' };
    await client().chat({ model: 'claude-test', messages: [{ role: 'user', content: 'hi' }] });
    expect(lastApiKeyHeader).toBe('sk-ant-test');
  });
});

describe('AnthropicClient response mapping', () => {
  it('maps text + tool_use content blocks and tool_use finish reason', async () => {
    nextStatus = 200;
    nextResponse = {
      content: [
        { type: 'text', text: 'checking now' },
        { type: 'tool_use', id: 'toolu_1', name: 'http', input: { url: 'https://example.com' } },
      ],
      stop_reason: 'tool_use',
    };
    const out = await client().chat({
      model: 'claude-test',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(out.message.content).toBe('checking now');
    expect(out.message.toolCalls).toEqual([
      {
        id: 'toolu_1',
        type: 'function',
        function: { name: 'http', arguments: JSON.stringify({ url: 'https://example.com' }) },
      },
    ]);
    expect(out.finishReason).toBe('tool_calls');
  });

  it('maps max_tokens stop_reason to length', async () => {
    nextStatus = 200;
    nextResponse = { content: [{ type: 'text', text: 'partial' }], stop_reason: 'max_tokens' };
    const out = await client().chat({
      model: 'claude-test',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(out.finishReason).toBe('length');
  });

  it('surfaces an API error body as a thrown error instead of a message', async () => {
    nextStatus = 400;
    nextResponse = { error: { message: 'invalid request: bad model' } };
    await expect(
      client().chat({ model: 'claude-test', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toThrow(/bad model/);
  });
});

describe('AnthropicClient streaming', () => {
  function sse(events: Array<{ type: string } & Record<string, unknown>>): string {
    return `${events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}`).join('\n\n')}\n\n`;
  }

  it('is a StreamingClient (exposes chatStream)', () => {
    expect(typeof client().chatStream).toBe('function');
  });

  it('streams text deltas in order and returns the joined message + usage', async () => {
    nextStatus = 200;
    nextSSE = sse([
      {
        type: 'message_start',
        message: { usage: { input_tokens: 42, cache_read_input_tokens: 30 } },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 7 } },
      { type: 'message_stop' },
    ]);
    const deltas: string[] = [];
    const out = await client().chatStream(
      { model: 'claude-test', messages: [{ role: 'user', content: 'hi' }] },
      (d) => deltas.push(d),
    );
    expect(deltas).toEqual(['Hel', 'lo']);
    expect(out.message.content).toBe('Hello');
    expect(out.finishReason).toBe('stop');
    expect(out.usage).toEqual({ inputTokens: 42, outputTokens: 7, cachedInputTokens: 30 });
    // The request must have asked for a stream.
    expect(lastBody?.stream).toBe(true);
  });

  it('assembles a streamed tool_use block from input_json_delta fragments', async () => {
    nextStatus = 200;
    nextSSE = sse([
      { type: 'message_start', message: { usage: { input_tokens: 10 } } },
      {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'tool_use', id: 'toolu_1', name: 'http' },
      },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'input_json_delta', partial_json: '{"url":' },
      },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'input_json_delta', partial_json: '"https://x.test"}' },
      },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 5 } },
      { type: 'message_stop' },
    ]);
    const out = await client().chatStream(
      { model: 'claude-test', messages: [{ role: 'user', content: 'go' }] },
      () => {},
    );
    expect(out.finishReason).toBe('tool_calls');
    expect(out.message.toolCalls).toEqual([
      {
        id: 'toolu_1',
        type: 'function',
        function: { name: 'http', arguments: '{"url":"https://x.test"}' },
      },
    ]);
    // Tool-use blocks carry no visible text.
    expect(out.message.content).toBe('');
  });

  it('throws when the stream carries an error event', async () => {
    nextStatus = 200;
    nextSSE = sse([
      { type: 'message_start', message: { usage: { input_tokens: 1 } } },
      { type: 'error', error: { message: 'overloaded_error' } },
    ]);
    await expect(
      client().chatStream(
        { model: 'claude-test', messages: [{ role: 'user', content: 'hi' }] },
        () => {},
      ),
    ).rejects.toThrow(/overloaded_error/);
  });
});
