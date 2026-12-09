// Pure model + layout for the Cockpit overlay — an at-a-glance situational
// board for the security engineer: current target & scope, confirmed findings
// by severity, tested-surface coverage, and a short ranked list of agentic
// next moves. Kept free of React / OpenTUI so it unit-tests under vitest and
// the component (ui-opentui/Cockpit.tsx) stays a thin renderer.

import type { Severity } from '../findings/store.js';

export const SEVERITY_ORDER: readonly Severity[] = [
  'critical',
  'high',
  'medium',
  'low',
  'info',
] as const;

/** One-letter tag per severity, used in the compact histogram. */
export const SEVERITY_TAG: Record<Severity, string> = {
  critical: 'C',
  high: 'H',
  medium: 'M',
  low: 'L',
  info: 'I',
};

export interface CockpitFinding {
  title: string;
  severity: Severity;
  url: string;
}

export interface CockpitCoverage {
  total: number;
  passed: number;
  failed: number;
  wafBlocked: number;
  tried: number;
  /** Vuln classes with at least one coverage entry (lowercased by the caller
   *  or normalized here). */
  testedClasses: string[];
}

export interface CockpitModel {
  provider: string;
  model: string;
  /** '' when no engagement target is set. */
  target: string;
  /** Number of scope allow-patterns; 0 = unrestricted. */
  scopeCount: number;
  findings: CockpitFinding[];
  coverage: CockpitCoverage;
  /** 0–100 context-budget used, when known. */
  contextPct?: number;
}

/** High-value web vuln classes PentesterFlow ships skills for — the checklist
 *  the next-action heuristic measures coverage against. */
export const CORE_VULN_CLASSES: readonly string[] = [
  'idor',
  'ssrf',
  'ssti',
  'jwt',
  'sqli',
  'xss',
  'graphql',
  'race',
  'deserialize',
  'takeover',
] as const;

export function countBySeverity(findings: readonly CockpitFinding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

/** Compact severity histogram, e.g. "2C  1H  3L". Zero buckets are dropped;
 *  an empty list reads "none yet". */
export function severitySummary(findings: readonly CockpitFinding[]): string {
  const counts = countBySeverity(findings);
  const parts = SEVERITY_ORDER.filter((s) => counts[s] > 0).map(
    (s) => `${counts[s]}${SEVERITY_TAG[s]}`,
  );
  return parts.length ? parts.join('  ') : 'none yet';
}

/** Core vuln classes with no coverage entry yet, in canonical order. */
export function untestedClasses(model: CockpitModel): string[] {
  const tested = new Set(model.coverage.testedClasses.map((c) => c.toLowerCase()));
  return CORE_VULN_CLASSES.filter((c) => !tested.has(c));
}

export function coverageLine(cov: CockpitCoverage): string {
  if (cov.total === 0) return 'no surface tested yet';
  return `${cov.total} tested · ${cov.passed} passed · ${cov.failed} failed · ${cov.wafBlocked} waf`;
}

/** The heart of the agentic helper: turn the current board into a short,
 *  ranked list of concrete next moves for the engineer. Pure + deterministic
 *  so it's unit-tested. */
export function suggestNextActions(model: CockpitModel, limit = 5): string[] {
  const actions: string[] = [];
  if (!model.target) {
    actions.push('Set an engagement target:  /target <url>');
  }
  const counts = countBySeverity(model.findings);
  const highImpact = counts.critical + counts.high;
  if (highImpact > 0) {
    actions.push(`Triage ${highImpact} critical/high finding(s), then export:  /report`);
  }
  if (model.target && model.coverage.total === 0) {
    actions.push(`Map the attack surface:  ask "recon ${model.target}"`);
  } else if (model.target) {
    const todo = untestedClasses(model).slice(0, 4);
    if (todo.length > 0) {
      actions.push(`Untested: ${todo.join(', ')} — load a skill or ask to test one`);
    }
  }
  if (model.target && model.scopeCount === 0) {
    actions.push('Scope is unrestricted — pin hosts:  /scope add <pattern>');
  }
  if (model.coverage.wafBlocked > 0) {
    actions.push(`${model.coverage.wafBlocked} probe(s) WAF-blocked — review evasion or scope`);
  }
  if (actions.length === 0) {
    actions.push('Surface mapped and triaged — deepen testing or write up:  /report');
  }
  return actions.slice(0, limit);
}

export interface CockpitSection {
  title: string;
  lines: string[];
}

function truncate(s: string, max: number): string {
  if (max <= 1) return s.slice(0, Math.max(0, max));
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Build the renderable sections. `innerWidth` bounds every line so the
 *  component never overflows its border. */
export function buildCockpitSections(model: CockpitModel, innerWidth = 60): CockpitSection[] {
  const w = Math.max(20, innerWidth);
  const target = model.target || '(none — /target to set)';
  const scope = model.scopeCount === 0 ? 'unrestricted' : `${model.scopeCount} pattern(s)`;
  const ctx = model.contextPct === undefined ? '' : ` · ctx ${Math.round(model.contextPct)}%`;

  const engagement: CockpitSection = {
    title: 'Engagement',
    lines: [
      truncate(`target   ${target}`, w),
      truncate(`scope    ${scope}`, w),
      truncate(`model    ${model.provider} · ${model.model}${ctx}`, w),
    ],
  };

  const recent = [...model.findings]
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))
    .slice(0, 4)
    .map((f) => truncate(`${SEVERITY_TAG[f.severity]}  ${f.title}`, w));
  const findings: CockpitSection = {
    title: `Findings (${model.findings.length})`,
    lines: [truncate(severitySummary(model.findings), w), ...recent],
  };

  const coverage: CockpitSection = {
    title: 'Coverage',
    lines: [truncate(coverageLine(model.coverage), w)],
  };

  const next: CockpitSection = {
    title: 'Next actions',
    lines: suggestNextActions(model).map((a, i) => truncate(`${i + 1}. ${a}`, w)),
  };

  return [engagement, findings, coverage, next];
}
