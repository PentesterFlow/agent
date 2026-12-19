import { describe, expect, it } from 'vitest';
import { resumeCommand, resumeIDLeftByNpm } from './resumeHint.js';

const ID = 'd4fc498e-5f64-4de3-8ef4-bad5030a4ab5';

describe('resumeCommand', () => {
  it('uses the installed binary outside a package-manager script', () => {
    expect(resumeCommand(ID, {})).toBe(`pentesterflow --resume ${ID}`);
  });

  it('adds `--` under npm so the flag reaches the app', () => {
    const env = { npm_lifecycle_event: 'dev', npm_config_user_agent: 'npm/10.8.0 node/v22' };
    expect(resumeCommand(ID, env)).toBe(`npm run dev -- --resume ${ID}`);
  });

  it('matches bun, pnpm and yarn', () => {
    expect(
      resumeCommand(ID, { npm_lifecycle_event: 'dev', npm_config_user_agent: 'bun/1.3.5' }),
    ).toBe(`bun run dev --resume ${ID}`);
    expect(
      resumeCommand(ID, { npm_lifecycle_event: 'dev:burp', npm_config_user_agent: 'pnpm/9' }),
    ).toBe(`pnpm run dev:burp --resume ${ID}`);
    expect(
      resumeCommand(ID, { npm_lifecycle_event: 'dev', npm_config_user_agent: 'yarn/1.22' }),
    ).toBe(`yarn dev --resume ${ID}`);
  });
});

describe('resumeIDLeftByNpm', () => {
  it('recovers the id when npm swallowed --resume', () => {
    expect(resumeIDLeftByNpm(ID, { npm_config_resume: 'true' })).toBe(ID);
  });

  it('ignores a UUID that was not preceded by an npm-consumed --resume', () => {
    expect(resumeIDLeftByNpm(ID, {})).toBe('');
  });

  it('ignores non-UUID positionals', () => {
    expect(resumeIDLeftByNpm('whatever', { npm_config_resume: 'true' })).toBe('');
    expect(resumeIDLeftByNpm(undefined, { npm_config_resume: 'true' })).toBe('');
  });
});
