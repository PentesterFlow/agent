/** @jsxImportSource @opentui/react */
// Shared chrome for typeahead menus (slash, @file) and compact pickers.
//
// Two looks:
//   • inline  — opencode's command menu: no border, no header/footer, full-width
//     rows flush to the left edge, the selected row carried by a subtle
//     full-width highlight bar (no caret). Used by SlashMenu / MentionMenu,
//     which anchor directly above the composer.
//   • panel   — a bordered, centered card with header/subtitle/footer. Used by
//     the first-run setup picker.
//
// Prop mapping notes (Ink → OpenTUI):
//   borderStyle="round"        -> border + borderStyle="rounded" (border must be
//                                 set explicitly; OpenTUI defaults it to false)
//   <Text wrap="truncate">     -> <text truncate>
//   <Box> (no flexDirection)   -> <box style={{ flexDirection: 'row' }}>

import { TextAttributes } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { sliceToCells } from '../ui/terminalWidth.js';
import { theme } from '../ui/theme.js';

export interface MenuFrameProps {
  header?: string;
  subtitle?: string;
  hiddenAbove?: number;
  hiddenBelow?: number;
  footer?: string;
  children: ReactNode;
  minWidth?: number;
  /** opencode-style borderless full-width list anchored above the composer. */
  inline?: boolean;
  /** Explicit width for inline mode (defaults to the full terminal width). */
  width?: number;
}

export function MenuFrame({
  header,
  subtitle,
  hiddenAbove = 0,
  hiddenBelow = 0,
  footer = '↑↓  Enter  Esc',
  children,
  minWidth = 48,
  inline = false,
  width,
}: MenuFrameProps) {
  const { width: columns } = useTerminalDimensions();

  if (inline) {
    const w = width ?? columns;
    return (
      <box style={{ flexDirection: 'column', width: w }}>
        {hiddenAbove > 0 ? <InlineMore width={w} text={`${hiddenAbove} more above`} /> : null}
        {children}
        {hiddenBelow > 0 ? <InlineMore width={w} text={`${hiddenBelow} more below`} /> : null}
      </box>
    );
  }

  const frameWidth = Math.max(20, Math.min(minWidth, columns - 2));
  return (
    <box
      style={{
        flexDirection: 'column',
        border: true,
        borderStyle: 'rounded',
        borderColor: theme.border.focus,
        alignSelf: 'center',
        width: frameWidth,
        paddingX: 1,
        paddingY: 0,
      }}
    >
      {header ? (
        <box style={{ flexDirection: 'column', paddingX: 1, paddingTop: 0 }}>
          <text fg={theme.focus} attributes={TextAttributes.BOLD}>
            {header.toUpperCase()}
          </text>
          {subtitle ? (
            <text fg={theme.muted} attributes={TextAttributes.DIM}>
              {subtitle}
            </text>
          ) : null}
        </box>
      ) : null}

      {hiddenAbove > 0 ? (
        <box style={{ flexDirection: 'row', paddingX: 1 }}>
          <text fg={theme.muted} attributes={TextAttributes.DIM}>
            ··· {hiddenAbove} more above ···
          </text>
        </box>
      ) : null}

      <box style={{ flexDirection: 'column', paddingX: 0 }}>{children}</box>

      {hiddenBelow > 0 ? (
        <box style={{ flexDirection: 'row', paddingX: 1 }}>
          <text fg={theme.muted} attributes={TextAttributes.DIM}>
            ··· {hiddenBelow} more below ···
          </text>
        </box>
      ) : null}

      {footer ? (
        <box style={{ flexDirection: 'row', paddingX: 1, paddingBottom: 0 }}>
          <text fg={theme.muted} attributes={TextAttributes.DIM}>
            {footer}
          </text>
        </box>
      ) : null}
    </box>
  );
}

function InlineMore({ width }: { width: number; text?: string }) {
  // opencode's overflow cue is a single faint ellipsis row, not a counted label.
  return (
    <box style={{ flexDirection: 'row', width }}>
      <text fg={theme.muted} attributes={TextAttributes.DIM}>
        {`  ${theme.glyphs.overflow}`}
      </text>
    </box>
  );
}

/** Name column width so descriptions line up across rows. */
const PRIMARY_COL = 22;
const PRIMARY_COL_INLINE = 16;

/** One selectable row. In inline (opencode) mode: no caret, a full-width
 *  selection bar, name bright, description dim (bright when selected). In panel
 *  mode: a caret marks the selected row inside the bordered card. */
export function MenuRow({
  selected,
  primary,
  secondary,
  rightMeta,
  icon,
  inline = false,
  width,
  current = false,
}: {
  selected: boolean;
  primary: string;
  secondary?: string;
  /** Inline only: a faint tag floated to the row's right edge, leaving the
   *  primary free to use the full remaining width (truncating only if needed).
   *  Use this instead of `secondary` when the primary is the content that
   *  matters (e.g. a file path), not a short name with an aligned description. */
  rightMeta?: string;
  icon?: string;
  inline?: boolean;
  width?: number;
  /** Marks the durable current value (renders a `▪` before the name). */
  current?: boolean;
}) {
  const { width: columns } = useTerminalDimensions();
  const w = width ?? columns;
  const col = inline ? PRIMARY_COL_INLINE : PRIMARY_COL;

  const iconPart = icon ? `${icon} ` : '';
  const primaryBody = iconPart + primary;
  let primaryCol = primaryBody;
  if (secondary) {
    primaryCol =
      primaryBody.length > col
        ? `${primaryBody.slice(0, col - 1)}…`
        : primaryBody + ' '.repeat(col - primaryBody.length);
  }
  const secondaryText = secondary
    ? `  ${sliceToCells(secondary, Math.max(1, w - col - 8), '…')}`
    : undefined;

  const barBg = selected ? theme.selection : undefined;

  if (inline) {
    // opencode-style row: an edge-to-edge highlight (box backgroundColor paints
    // the whole bar; matching `bg` on each span keeps the characters on-bar), a
    // `┃` focus bar on the selected row, and an optional `▪` current marker.
    const nameFg = theme.text;
    const descFg = selected ? theme.text : theme.muted;
    const lead = `${selected ? theme.glyphs.selbar : ' '} ${current ? theme.glyphs.current : ' '} `;
    return (
      <box
        style={{
          flexDirection: 'row',
          width: w,
          overflow: 'hidden',
          backgroundColor: barBg,
        }}
      >
        <text fg={selected ? theme.focus : theme.muted} bg={barBg}>
          {lead}
        </text>
        {rightMeta ? (
          // Primary takes the full remaining width (truncating only if needed);
          // the tag floats to the right edge.
          <box style={{ flexGrow: 1, minWidth: 0, flexDirection: 'row' }}>
            <text
              fg={nameFg}
              bg={barBg}
              attributes={selected ? TextAttributes.BOLD : undefined}
              truncate
            >
              {primaryBody}
            </text>
          </box>
        ) : (
          <text
            fg={nameFg}
            bg={barBg}
            attributes={selected ? TextAttributes.BOLD : undefined}
            truncate={!secondary}
          >
            {primaryCol}
          </text>
        )}
        {rightMeta ? (
          <text fg={descFg} bg={barBg} attributes={selected ? undefined : TextAttributes.DIM}>
            {rightMeta}
            {'  '}
          </text>
        ) : secondary ? (
          <text
            fg={descFg}
            bg={barBg}
            attributes={selected ? undefined : TextAttributes.DIM}
            truncate
          >
            {secondaryText}
          </text>
        ) : null}
      </box>
    );
  }

  // Panel (bordered-card) rows keep the caret marker.
  const caret = selected ? `${theme.glyphs.caret} ` : '  ';
  return (
    <box
      style={{
        flexDirection: 'row',
        paddingX: 1,
        width: '100%',
        overflow: 'hidden',
        backgroundColor: barBg,
      }}
    >
      <text
        fg={selected ? theme.text : theme.text}
        bg={barBg}
        attributes={selected ? TextAttributes.BOLD : TextAttributes.DIM}
        truncate={!secondary}
      >
        {caret}
        {primaryCol}
      </text>
      {secondary ? (
        <text
          fg={selected ? theme.text : theme.muted}
          bg={barBg}
          attributes={selected ? undefined : TextAttributes.DIM}
          truncate
        >
          {secondaryText}
        </text>
      ) : null}
    </box>
  );
}
