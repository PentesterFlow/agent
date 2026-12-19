// Resume-command helpers.
//
// `npm run <script> --resume <id>` does NOT forward `--resume`: npm consumes
// unknown `--flags` as its own config (exposing them as npm_config_<flag>) and
// passes only the leftover bare value to the script. Two consequences handled
// here: the exit hint must print a command that actually works for how the
// user launched the app, and the parser must recover the id npm left behind.

type Env = Record<string, string | undefined>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The command to paste to resume `sessionID`, matched to the launcher in use. */
export function resumeCommand(sessionID: string, env: Env = process.env): string {
  const script = env.npm_lifecycle_event;
  const agent = (env.npm_config_user_agent ?? '').split('/')[0] ?? '';
  if (script) {
    // npm needs `--` so the flag reaches the script instead of npm itself.
    if (agent === 'npm') return `npm run ${script} -- --resume ${sessionID}`;
    if (agent === 'bun') return `bun run ${script} --resume ${sessionID}`;
    if (agent === 'pnpm') return `pnpm run ${script} --resume ${sessionID}`;
    if (agent === 'yarn') return `yarn ${script} --resume ${sessionID}`;
  }
  return `pentesterflow --resume ${sessionID}`;
}

/**
 * Recover a session id that npm split off `--resume`. Only applies when npm
 * flagged `--resume` (npm_config_resume is set) and the stray arg is a UUID, so
 * ordinary positional arguments are never misread as a session id.
 */
export function resumeIDLeftByNpm(arg: string | undefined, env: Env = process.env): string {
  if (!arg || env.npm_config_resume === undefined) return '';
  return UUID_RE.test(arg) ? arg : '';
}
