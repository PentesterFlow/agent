// Kimi Code subscription login (OAuth 2.0 device authorization grant, RFC 8628).
//
// Mirrors the flow the official kimi-cli uses so a Kimi Code membership can be
// used without copying an API key. Tokens are short-lived (~15 min) and are
// refreshed transparently via getKimiCodeAccessToken(). Credentials live in
// ~/.pentesterflow/auth/kimi-code.json (0600), never in config.json.

import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { arch, homedir, hostname, platform } from 'node:os';
import { dirname, join } from 'node:path';

export const KIMI_CODE_BASE_URL = 'https://api.kimi.com/coding/v1';
const OAUTH_HOST = process.env.KIMI_CODE_OAUTH_HOST || 'https://auth.kimi.com';
const CLIENT_ID = '17e5f671-d194-4dfb-9706-5516cb48c098';
const CLI_VERSION = '1.39.0';
/** Refresh this long before the server-reported expiry. */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export interface KimiTokens {
  access_token: string;
  refresh_token: string;
  /** Epoch ms after which the access token must be refreshed. */
  expires_at: number;
}

export interface DeviceAuthorization {
  userCode: string;
  deviceCode: string;
  verificationUri: string;
  /** Link with the code pre-filled, when the server provides one. */
  verificationUriComplete: string;
  intervalSec: number;
  expiresInSec: number;
}

export function kimiAuthPath(): string {
  const base = process.env.PENTESTERFLOW_AUTH_DIR || join(homedir(), '.pentesterflow', 'auth');
  return join(base, 'kimi-code.json');
}

function deviceIdPath(): string {
  return join(dirname(kimiAuthPath()), 'device_id');
}

function deviceId(): string {
  const p = deviceIdPath();
  try {
    const existing = readFileSync(p, 'utf8').trim();
    if (existing) return existing;
  } catch {
    // fall through and create one
  }
  const id = randomBytes(16).toString('hex');
  try {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, id, { mode: 0o600 });
  } catch {
    // non-fatal: an ephemeral id still works for this process
  }
  return id;
}

/** Identification headers kimi-cli sends; Kimi's gateway keys device binding on them. */
export function kimiCommonHeaders(): Record<string, string> {
  return {
    'User-Agent': `KimiCLI/${CLI_VERSION}`,
    'X-Msh-Platform': 'kimi_cli',
    'X-Msh-Version': CLI_VERSION,
    'X-Msh-Device-Name': hostname(),
    'X-Msh-Device-Model': `${platform()} ${arch()}`,
    'X-Msh-Os-Version': platform(),
    'X-Msh-Device-Id': deviceId(),
  };
}

export function loadKimiTokens(): KimiTokens | null {
  try {
    const raw = JSON.parse(readFileSync(kimiAuthPath(), 'utf8')) as Partial<KimiTokens>;
    if (typeof raw.access_token !== 'string' || typeof raw.refresh_token !== 'string') return null;
    return {
      access_token: raw.access_token,
      refresh_token: raw.refresh_token,
      expires_at: typeof raw.expires_at === 'number' ? raw.expires_at : 0,
    };
  } catch {
    return null;
  }
}

function saveKimiTokens(t: KimiTokens): void {
  const p = kimiAuthPath();
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(t, null, 2), { mode: 0o600 });
  try {
    chmodSync(p, 0o600);
  } catch {
    // Windows: mode bits are advisory
  }
}

export function kimiLoggedIn(): boolean {
  return loadKimiTokens() !== null;
}

export function kimiLogout(): boolean {
  const p = kimiAuthPath();
  if (!existsSync(p)) return false;
  unlinkSync(p);
  return true;
}

async function postForm(url: string, form: Record<string, string>, signal?: AbortSignal) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { ...kimiCommonHeaders(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
    signal,
  });
  let json: Record<string, unknown> = {};
  try {
    json = (await resp.json()) as Record<string, unknown>;
  } catch {
    // non-JSON body; status code still informative
  }
  return { status: resp.status, json };
}

function toTokens(json: Record<string, unknown>, prevRefresh = ''): KimiTokens {
  const access = typeof json.access_token === 'string' ? json.access_token : '';
  if (!access) throw new Error('Kimi OAuth: response had no access_token');
  const refresh = typeof json.refresh_token === 'string' ? json.refresh_token : prevRefresh;
  // expires_in may arrive as a float ("900.0").
  const expiresIn = Math.floor(Number(json.expires_in ?? 0)) || 0;
  return {
    access_token: access,
    refresh_token: refresh,
    expires_at: Date.now() + Math.max(0, expiresIn * 1000 - REFRESH_MARGIN_MS),
  };
}

/** Step 1: ask Kimi for a device + user code. Show userCode/verificationUri to the user. */
export async function startKimiDeviceLogin(signal?: AbortSignal): Promise<DeviceAuthorization> {
  const { status, json } = await postForm(
    `${OAUTH_HOST}/api/oauth/device_authorization`,
    { client_id: CLIENT_ID },
    signal,
  );
  if (status < 200 || status >= 300 || typeof json.device_code !== 'string') {
    throw new Error(
      `Kimi device authorization failed (HTTP ${status}): ${String(json.error_description ?? json.error ?? 'no device_code')}`,
    );
  }
  const verificationUri = String(json.verification_uri ?? '');
  return {
    userCode: String(json.user_code ?? ''),
    deviceCode: json.device_code,
    verificationUri,
    verificationUriComplete: String(json.verification_uri_complete ?? verificationUri),
    intervalSec: Math.max(1, Math.floor(Number(json.interval ?? 5)) || 5),
    expiresInSec: Math.floor(Number(json.expires_in ?? 0)) || 600,
  };
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('cancelled'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new Error('cancelled'));
      },
      { once: true },
    );
  });

/** Step 2: poll until the user approves in the browser. Persists tokens on success. */
export async function pollKimiDeviceLogin(
  auth: DeviceAuthorization,
  signal?: AbortSignal,
): Promise<KimiTokens> {
  const deadline = Date.now() + auth.expiresInSec * 1000;
  let interval = auth.intervalSec;
  while (Date.now() < deadline) {
    await sleep(interval * 1000, signal);
    const { json } = await postForm(
      `${OAUTH_HOST}/api/oauth/token`,
      {
        client_id: CLIENT_ID,
        device_code: auth.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      },
      signal,
    );
    if (typeof json.access_token === 'string' && json.access_token) {
      const tokens = toTokens(json);
      saveKimiTokens(tokens);
      return tokens;
    }
    const err = String(json.error ?? '');
    if (err === 'authorization_pending' || err === '') continue;
    if (err === 'slow_down') {
      interval += 5; // RFC 8628 §3.5
      continue;
    }
    if (err === 'expired_token') throw new Error('Kimi login expired — run the login again.');
    if (err === 'access_denied') throw new Error('Kimi login was denied in the browser.');
    throw new Error(`Kimi OAuth error: ${String(json.error_description ?? err)}`);
  }
  throw new Error('Kimi login timed out — run the login again.');
}

let inflightRefresh: Promise<KimiTokens> | null = null;

async function refresh(tokens: KimiTokens): Promise<KimiTokens> {
  const { status, json } = await postForm(`${OAUTH_HOST}/api/oauth/token`, {
    grant_type: 'refresh_token',
    client_id: CLIENT_ID,
    refresh_token: tokens.refresh_token,
  });
  if (status === 401 || status === 400 || json.error === 'invalid_grant') {
    throw new Error('Kimi session expired — run /provider → Kimi Code to log in again.');
  }
  const next = toTokens(json, tokens.refresh_token);
  saveKimiTokens(next);
  return next;
}

/** A valid access token, refreshing (and persisting) when close to expiry. */
export async function getKimiCodeAccessToken(): Promise<string> {
  const tokens = loadKimiTokens();
  if (!tokens) throw new Error('Not logged in to Kimi Code — pick Kimi Code in /provider.');
  if (Date.now() < tokens.expires_at) return tokens.access_token;
  // Coalesce concurrent refreshes: refresh tokens may rotate on use.
  inflightRefresh ??= refresh(tokens).finally(() => {
    inflightRefresh = null;
  });
  return (await inflightRefresh).access_token;
}
