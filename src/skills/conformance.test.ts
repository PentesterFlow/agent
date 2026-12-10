// Conformance: every shipped skill must satisfy the Agent-Skills
// schema (valid name matching its dir, a description within the length
// limit, and allowed-tools that are real registered tools). A malformed
// skill fails CI here instead of silently misbehaving at runtime.

import { existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SKILL_KEYWORDS } from '../agent/skillRouter.js';
import { KNOWN_TOOL_NAMES } from '../tools/aliases.js';
import { parseSkill, validateSkill } from './registry.js';

const here = dirname(fileURLToPath(import.meta.url));
const skillsDir = resolve(here, '..', '..', 'skills');

// Same discovery rule as Registry.loadDir: skip dot/underscore dirs.
const skillDirs = readdirSync(skillsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_'))
  .map((e) => e.name);

describe('shipped skills conform to the schema', () => {
  it('finds the skills directory', () => {
    expect(skillDirs.length).toBeGreaterThan(0);
  });

  for (const name of skillDirs) {
    it(`${name} is valid`, () => {
      const skill = parseSkill(resolve(skillsDir, name, 'SKILL.md'));
      const errors = validateSkill(skill, KNOWN_TOOL_NAMES);
      expect(errors, `${name}: ${errors.join('; ')}`).toEqual([]);
    });
  }
});

// Router parity: a model-invokable skill with no keyword entry never
// auto-routes for small/local models (the ones that most need steering), so a
// skill added without updating SKILL_KEYWORDS would silently under-perform.
// Catch that here instead of in the field.
describe('shipped skills route via the skill router', () => {
  for (const name of skillDirs) {
    it(`${name} has router keywords (or is user-only)`, () => {
      const skill = parseSkill(resolve(skillsDir, name, 'SKILL.md'));
      // User-only skills (slash-command only) are hidden from the model and
      // never auto-routed, so they are exempt from the keyword requirement.
      if (skill.disableModelInvocation) return;
      const kws = SKILL_KEYWORDS[name];
      expect(kws, `${name}: no SKILL_KEYWORDS entry — add one in skillRouter.ts`).toBeDefined();
      expect((kws ?? []).length, `${name}: empty keyword list`).toBeGreaterThan(0);
    });
  }
});

// Payload-reference integrity: a skill body that points read_payloads() or a
// ${SKILL_DIR} path at a file that isn't shipped fails only at runtime,
// mid-engagement. Validate every such reference resolves on disk now.
describe('shipped skills reference only files that exist', () => {
  for (const name of skillDirs) {
    it(`${name} payload/dir references resolve`, () => {
      const skillPath = resolve(skillsDir, name, 'SKILL.md');
      const skill = parseSkill(skillPath);
      const missing: string[] = [];

      // read_payloads(skill="S", file="F") → <skillsDir>/S/payloads/F
      const payloadRe =
        /read_payloads\(\s*skill\s*=\s*["']([^"']+)["']\s*,\s*file\s*=\s*["']([^"']+)["']/g;
      for (const m of skill.body.matchAll(payloadRe)) {
        const [, refSkill, file] = m;
        if (!refSkill || !file) continue;
        // Only enforce for references to a shipped skill (cross-skill refs to a
        // skill the user hasn't installed are out of scope for this check).
        if (!skillDirs.includes(refSkill)) continue;
        const p = resolve(skillsDir, refSkill, 'payloads', file);
        if (!existsSync(p)) missing.push(`read_payloads ${refSkill}/payloads/${file}`);
      }

      // ${SKILL_DIR}/relative/path → <this skill dir>/relative/path
      const dirRe = /\$\{SKILL_DIR\}\/([A-Za-z0-9._\-/]+)/g;
      for (const m of skill.body.matchAll(dirRe)) {
        const rel = m[1];
        if (!rel) continue;
        const p = resolve(skillsDir, name, rel);
        if (!existsSync(p)) missing.push(`\${SKILL_DIR}/${rel}`);
      }

      expect(missing, `${name}: unresolved references: ${missing.join(', ')}`).toEqual([]);
    });
  }
});
