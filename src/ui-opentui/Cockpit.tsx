/** @jsxImportSource @opentui/react */
// OpenTUI "Cockpit" overlay — an OpenCode-style situational board the security
// engineer opens with /cockpit. Mirrors the modal conventions of SkillsModal
// (rounded coral border, bold section headers, Esc/q to close) and renders the
// pure layout from ../ui/cockpit.ts, so all of the logic is unit-tested and
// this stays a thin view.

import { TextAttributes } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import { type CockpitModel, buildCockpitSections, countBySeverity } from '../ui/cockpit.js';
import { theme } from '../ui/theme.js';

export interface CockpitProps {
  model: CockpitModel;
  /** Outer box width in columns. */
  width?: number;
  onClose: () => void;
}

/** Accent the header by the worst live severity so a critical board reads red
 *  at a glance, not just coral. */
function headerColor(model: CockpitModel): string {
  const c = countBySeverity(model.findings);
  if (c.critical > 0 || c.high > 0) return theme.error;
  if (c.medium > 0) return theme.warning;
  return theme.focus;
}

export function Cockpit({ model, width = 66, onClose }: CockpitProps) {
  useKeyboard((e) => {
    if (e.name === 'escape' || e.name === 'q') onClose();
  });

  const inner = Math.max(24, width - 6);
  const sections = buildCockpitSections(model, inner);
  const accent = headerColor(model);

  return (
    <box
      style={{
        border: true,
        borderStyle: 'rounded',
        borderColor: theme.border.focus,
        backgroundColor: theme.panel,
        flexDirection: 'column',
        alignSelf: 'center',
        width,
        paddingX: 2,
        paddingY: 1,
      }}
    >
      <box style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <text fg={accent} attributes={TextAttributes.BOLD}>
          PENTESTERFLOW · COCKPIT
        </text>
        <text fg={theme.muted} attributes={TextAttributes.DIM}>
          security board
        </text>
      </box>

      {sections.map((section) => (
        <box key={section.title} style={{ flexDirection: 'column', marginTop: 1 }}>
          <text fg={theme.focus} attributes={TextAttributes.BOLD}>
            {section.title}
          </text>
          {section.lines.map((line, i) => (
            <text key={`${section.title}:${i}`} fg={theme.text}>
              {line}
            </text>
          ))}
        </box>
      ))}

      <box style={{ flexDirection: 'row', marginTop: 1 }}>
        <text fg={theme.muted} attributes={TextAttributes.DIM}>
          Esc · q to close
        </text>
      </box>
    </box>
  );
}
