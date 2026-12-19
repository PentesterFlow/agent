import { describe, expect, it } from 'vitest';
import { cellWidth, chunkToCells, padEndToCells } from './terminalWidth.js';

describe('chunkToCells', () => {
  it('never exceeds the column budget on wide characters', () => {
    const rows = chunkToCells('日本語のコマンド'.repeat(3), 10);
    for (const r of rows) expect(cellWidth(r)).toBeLessThanOrEqual(10);
    expect(rows.join('')).toBe('日本語のコマンド'.repeat(3));
  });

  it('keeps surrogate-pair emoji and ZWJ sequences whole', () => {
    const family = '👨‍👩‍👧';
    const rows = chunkToCells(`ab${family}cd${family}`, 3);
    expect(rows.join('')).toBe(`ab${family}cd${family}`);
    expect(rows.some((r) => r.includes(family))).toBe(true);
    for (const r of rows) expect(r).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it('matches plain slicing for ASCII', () => {
    expect(chunkToCells('abcdefg', 3)).toEqual(['abc', 'def', 'g']);
  });
});

describe('padEndToCells', () => {
  it('pads by cells, not UTF-16 units', () => {
    expect(cellWidth(padEndToCells('日本', 8))).toBe(8);
    expect(padEndToCells('abcdef', 3)).toBe('abcdef');
  });
});
