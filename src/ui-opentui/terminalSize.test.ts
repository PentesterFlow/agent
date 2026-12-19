import { describe, expect, it } from 'vitest';
import { liveTerminalSize, sizeToApply } from './terminalSize.js';

describe('liveTerminalSize', () => {
  it('reads columns/rows', () => {
    expect(liveTerminalSize({ columns: 120, rows: 30 })).toEqual({ width: 120, height: 30 });
  });

  it('prefers getWindowSize when the stream offers it', () => {
    expect(liveTerminalSize({ columns: 80, rows: 24, getWindowSize: () => [100, 40] })).toEqual({
      width: 100,
      height: 40,
    });
  });

  it('returns null for a non-TTY or nonsense report', () => {
    expect(liveTerminalSize({})).toBeNull();
    expect(liveTerminalSize({ columns: 0, rows: 0 })).toBeNull();
    expect(liveTerminalSize({ columns: Number.NaN, rows: 10 })).toBeNull();
  });

  it('survives getWindowSize throwing', () => {
    const s = {
      columns: 90,
      rows: 20,
      getWindowSize: () => {
        throw new Error('no tty');
      },
    };
    expect(liveTerminalSize(s)).toEqual({ width: 90, height: 20 });
  });
});

describe('sizeToApply', () => {
  it('does nothing when sizes match or the live size is unknown', () => {
    expect(sizeToApply({ width: 80, height: 24 }, { width: 80, height: 24 })).toBeNull();
    expect(sizeToApply({ width: 80, height: 24 }, null)).toBeNull();
  });

  it('returns the live size when the window was resized under us', () => {
    expect(sizeToApply({ width: 80, height: 30 }, { width: 80, height: 26 })).toEqual({
      width: 80,
      height: 26,
    });
  });
});
