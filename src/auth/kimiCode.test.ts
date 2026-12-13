import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pf-kimi-'));
  process.env.PENTESTERFLOW_AUTH_DIR = dir;
  vi.resetModules();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PENTESTERFLOW_AUTH_DIR;
  vi.unstubAllGlobals();
});

describe('kimiCode auth', () => {
  it('reports logged out with no credentials', async () => {
    const k = await import('./kimiCode.js');
    expect(k.kimiLoggedIn()).toBe(false);
    await expect(k.getKimiCodeAccessToken()).rejects.toThrow(/Not logged in/);
  });

  it('returns a fresh token without hitting the network', async () => {
    const k = await import('./kimiCode.js');
    writeFileSync(
      k.kimiAuthPath(),
      JSON.stringify({ access_token: 'a1', refresh_token: 'r1', expires_at: Date.now() + 60_000 }),
    );
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await k.getKimiCodeAccessToken()).toBe('a1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes an expired token once for concurrent callers and persists it', async () => {
    const k = await import('./kimiCode.js');
    writeFileSync(
      k.kimiAuthPath(),
      JSON.stringify({ access_token: 'old', refresh_token: 'r1', expires_at: 1 }),
    );
    const fetchMock = vi.fn(async () =>
      Response.json({ access_token: 'new', refresh_token: 'r2', expires_in: 900.0 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const [a, b] = await Promise.all([k.getKimiCodeAccessToken(), k.getKimiCodeAccessToken()]);
    expect([a, b]).toEqual(['new', 'new']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(k.loadKimiTokens()?.refresh_token).toBe('r2');
  });

  it('surfaces a re-login message when the refresh token is rejected', async () => {
    const k = await import('./kimiCode.js');
    writeFileSync(
      k.kimiAuthPath(),
      JSON.stringify({ access_token: 'old', refresh_token: 'bad', expires_at: 1 }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'invalid_grant' }, { status: 400 })),
    );
    await expect(k.getKimiCodeAccessToken()).rejects.toThrow(/log in again/);
  });
});
