// Claude Code–style design tokens for the PentesterFlow TUI.
//
// Palette intent (mirrors the Claude Code CLI's own theme): one unified
// coral/terracotta accent (Anthropic's brand color, #D97757) for BOTH brand
// identity and focus/selection — Claude Code doesn't split those into two
// hues the way the previous GrokNight-inspired palette did (magenta brand +
// cyan focus).
//   brand/focus (coral) — product identity, user prompt, selection, active
//                          menus, modal borders, primary chrome
//   muted       (gray)  — secondary text, footers, idle borders
//
// Keep this module free of React so tests and non-UI code can import tokens.

const CLAUDE_CORAL = '#D97757';

export const theme = {
  /** Product / user accent — Anthropic's Claude brand coral. */
  brand: CLAUDE_CORAL,
  /** Focus / selection — active menus, modal frames. Same hue as brand. */
  focus: CLAUDE_CORAL,
  /** Primary readable text. */
  text: '#FFFFFF' as const,
  /** Secondary / dim copy. */
  muted: '#A0A0A0' as const,
  /** Selected-row highlight bar (opencode-style menus): a subtle warm elevation
   *  over the terminal background, readable with bright text on top. */
  selection: '#3a3531' as const,
  success: 'green' as const,
  warning: 'yellow' as const,
  error: 'red' as const,
  /** YOLO / SuperMode badge (amber, degrades under 16-color). */
  superMode: '#ff8700',

  border: {
    brand: CLAUDE_CORAL,
    focus: CLAUDE_CORAL,
    idle: 'gray' as const,
  },

  glyphs: {
    /** Brand mark on the home banner (Grok uses diamond-ish marks). */
    brand: '◆',
    /** Selected row caret in menus (bordered panels). */
    caret: '›',
    /** Focus bar on the selected row of an opencode-style inline menu. */
    selbar: '┃',
    /** Marks the durable current value in a picker (active model/skill). */
    current: '▪',
    /** Faint "more below/above" overflow row in an inline menu. */
    overflow: '…',
    /** User prompt prefix. */
    prompt: '❯',
    /** End-of-line cursor. */
    cursor: '▌',
    /** Directory in @file picker. */
    dir: '▸',
    /** File in @file picker. */
    file: '·',
    /** Tool call bullet (transcript). */
    tool: '◆',
    /** Tool result rail. */
    result: '⎿',
  },
} as const;

export type Theme = typeof theme;
