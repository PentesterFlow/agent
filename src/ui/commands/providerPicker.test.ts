import { describe, expect, it } from 'vitest';
import type { AskRequest } from '../askBridge.js';
import type { SlashContext } from './context.js';
import { handleProvider } from './provider.js';

function openPicker(backend = 'ollama'): AskRequest {
  let req: AskRequest | null = null;
  const ctx = {
    dispatch: (a: { type: string; req?: AskRequest | null }) => {
      if (a.type === 'set-ask' && a.req) req = a.req;
    },
    readConfig: () => ({ backend, baseURL: '', apiKey: '', model: '' }),
    applyProvider: async () => {},
    promptSecret: async () => '',
  } as unknown as SlashContext;
  handleProvider(ctx);
  if (!req) throw new Error('picker did not open');
  return req;
}

describe('/provider picker', () => {
  it('lists each group once, contiguously (no split "Hosted" heading)', () => {
    const opts = openPicker().question.options;
    const order: string[] = [];
    for (const o of opts) {
      const g = o.group ?? '';
      if (order[order.length - 1] !== g) order.push(g);
    }
    expect(new Set(order).size).toBe(order.length);
    expect(order.indexOf('Subscription')).toBeGreaterThan(order.indexOf('Local'));
    expect(order.indexOf('Subscription')).toBeLessThan(order.indexOf('Hosted'));
  });

  it('offers both subscription logins with short, untruncated-looking tags', () => {
    const opts = openPicker().question.options.filter((o) => o.group === 'Subscription');
    expect(opts.map((o) => o.label.replace(/\s*·\s*current$/, ''))).toEqual([
      'Claude Code',
      'Kimi Code',
    ]);
    for (const o of opts) expect((o.description ?? '').length).toBeLessThanOrEqual(36);
  });

  it('marks the active subscription backend as current', () => {
    const opts = openPicker('kimi-code').question.options;
    expect(opts.find((o) => o.label.startsWith('Kimi Code'))?.label).toMatch(/current/);
  });
});
