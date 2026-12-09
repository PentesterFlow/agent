import { describe, expect, it } from 'vitest';
import {
  type CockpitModel,
  buildCockpitSections,
  countBySeverity,
  coverageLine,
  severitySummary,
  suggestNextActions,
  untestedClasses,
} from './cockpit.js';

function model(partial: Partial<CockpitModel> = {}): CockpitModel {
  return {
    provider: 'anthropic',
    model: 'claude-opus-4-8',
    target: 'https://app.example.com',
    scopeCount: 1,
    findings: [],
    coverage: { total: 0, passed: 0, failed: 0, wafBlocked: 0, tried: 0, testedClasses: [] },
    ...partial,
  };
}

describe('cockpit severity helpers', () => {
  it('counts findings by severity', () => {
    const counts = countBySeverity([
      { title: 'a', severity: 'high', url: 'u' },
      { title: 'b', severity: 'high', url: 'u' },
      { title: 'c', severity: 'low', url: 'u' },
    ]);
    expect(counts).toEqual({ critical: 0, high: 2, medium: 0, low: 1, info: 0 });
  });

  it('summarizes severities in canonical order, dropping zero buckets', () => {
    expect(
      severitySummary([
        { title: 'a', severity: 'low', url: 'u' },
        { title: 'b', severity: 'critical', url: 'u' },
        { title: 'c', severity: 'low', url: 'u' },
      ]),
    ).toBe('1C  2L');
  });

  it('reads "none yet" for an empty findings list', () => {
    expect(severitySummary([])).toBe('none yet');
  });
});

describe('cockpit coverage', () => {
  it('reads untested when nothing tested', () => {
    expect(
      coverageLine({ total: 0, passed: 0, failed: 0, wafBlocked: 0, tried: 0, testedClasses: [] }),
    ).toBe('no surface tested yet');
  });

  it('summarizes counts once there is coverage', () => {
    expect(
      coverageLine({ total: 9, passed: 5, failed: 3, wafBlocked: 1, tried: 9, testedClasses: [] }),
    ).toContain('9 tested');
  });

  it('reports core classes not yet covered, case-insensitively', () => {
    const m = model({ coverage: { ...model().coverage, testedClasses: ['IDOR', 'ssrf'] } });
    const todo = untestedClasses(m);
    expect(todo).not.toContain('idor');
    expect(todo).not.toContain('ssrf');
    expect(todo).toContain('ssti');
  });
});

describe('cockpit next-action suggestions', () => {
  it('leads with setting a target when none is set', () => {
    const actions = suggestNextActions(model({ target: '' }));
    expect(actions[0]).toContain('/target');
  });

  it('recommends recon when a target is set but nothing is tested', () => {
    const actions = suggestNextActions(model());
    expect(actions.some((a) => a.toLowerCase().includes('recon'))).toBe(true);
  });

  it('prioritizes triage + report when high-severity findings exist', () => {
    const actions = suggestNextActions(
      model({ findings: [{ title: 'RCE', severity: 'critical', url: 'u' }] }),
    );
    expect(actions.some((a) => a.includes('/report'))).toBe(true);
  });

  it('flags an unrestricted scope', () => {
    const actions = suggestNextActions(model({ scopeCount: 0 }));
    expect(actions.some((a) => a.includes('/scope'))).toBe(true);
  });

  it('flags WAF-blocked probes', () => {
    const actions = suggestNextActions(
      model({
        coverage: {
          total: 5,
          passed: 1,
          failed: 0,
          wafBlocked: 2,
          tried: 5,
          testedClasses: ['idor'],
        },
      }),
    );
    expect(actions.some((a) => a.toLowerCase().includes('waf'))).toBe(true);
  });

  it('caps the action list', () => {
    expect(suggestNextActions(model({ target: '' }), 2).length).toBeLessThanOrEqual(2);
  });
});

describe('buildCockpitSections', () => {
  it('produces the four board sections with the target shown', () => {
    const sections = buildCockpitSections(model(), 60);
    expect(sections.map((s) => s.title.replace(/\s*\(.*/, ''))).toEqual([
      'Engagement',
      'Findings',
      'Coverage',
      'Next actions',
    ]);
    expect(sections[0]?.lines.join(' ')).toContain('app.example.com');
  });

  it('truncates lines to the inner width', () => {
    const long = 'x'.repeat(200);
    const sections = buildCockpitSections(
      model({ findings: [{ title: long, severity: 'high', url: 'u' }] }),
      40,
    );
    for (const s of sections) {
      for (const line of s.lines) expect(line.length).toBeLessThanOrEqual(40);
    }
  });

  it('labels the findings section with the count', () => {
    const sections = buildCockpitSections(
      model({ findings: [{ title: 'a', severity: 'low', url: 'u' }] }),
    );
    expect(sections[1]?.title).toBe('Findings (1)');
  });
});
