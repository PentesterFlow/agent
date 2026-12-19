/** @jsxImportSource @opentui/react */
// OpenTUI port of ../ui/AskModal.tsx. Arrow keys navigate (skipping
// disabled rows), Enter picks, Esc cancels, 1-9 jump.
//
// Key-handling notes: key.upArrow/downArrow -> e.name === 'up'/'down';
// key.return -> e.name === 'return'; the 1-9 digit-jump range check uses
// e.sequence (the raw typed char) same as Ink's `input`.
// Every standalone line of text is wrapped in its own <box> (see
// PermissionModal.tsx for why bare sibling <text> elements overlap instead
// of stacking). `bold dimColor` combos become
// `attributes={TextAttributes.BOLD | TextAttributes.DIM}`.

import { TextAttributes } from '@opentui/core';
import { useKeyboard, useTerminalDimensions } from '@opentui/react';
import { useMemo, useState } from 'react';
import type { Option } from '../ask/ask.js';
import type { AskRequest } from '../ui/askBridge.js';
import { cellWidth, sliceToCells } from '../ui/terminalWidth.js';
import { theme } from '../ui/theme.js';

const WINDOW = 10;

function firstSelectable(options: Option[]): number {
  const i = options.findIndex((o) => !o.disabled);
  return i >= 0 ? i : 0;
}

function nextSelectable(options: Option[], from: number, dir: 1 | -1): number {
  if (options.length === 0) return 0;
  let i = from;
  for (let n = 0; n < options.length; n += 1) {
    i = (i + dir + options.length) % options.length;
    if (!options[i]?.disabled) return i;
  }
  return from;
}

/** Case-insensitive subsequence match ("ops" matches "claude-opus"), so typing
 *  a few scattered characters narrows a long model list the way opencode does. */
function fuzzyMatch(query: string, text: string): boolean {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let qi = 0;
  for (let i = 0; i < t.length && qi < q.length; i += 1) {
    if (t[i] === q[qi]) qi += 1;
  }
  return qi === q.length;
}

function matchesFilter(o: Option, query: string): boolean {
  const hay = `${o.label} ${o.description ?? ''} ${o.badge ?? ''}`;
  return fuzzyMatch(query, hay);
}

export function AskModal({ req, width }: { req: AskRequest; width?: number }) {
  const { width: columns } = useTerminalDimensions();
  const allOptions = req.question.options;
  // opencode's list dialogs (model/theme/provider pickers) are a bordered,
  // centered card — distinct from the borderless `/` command menu. The parent
  // footer box centers us, so we just pick a comfortable panel width and the
  // border + padding do the rest.
  const panelW = Math.max(36, Math.min(width ?? columns, columns - 2, 72));
  // Inner content width inside the rounded border (2) + horizontal padding (2).
  const w = Math.max(20, panelW - 4);
  const compact = columns < 64;
  const windowSize = compact ? 6 : WINDOW;

  // Live filter — opencode shows it on long lists and hides it on short ones.
  const selectableCount = allOptions.filter((o) => !o.disabled).length;
  const searchable = req.question.searchable ?? selectableCount > 8;
  const [filter, setFilter] = useState('');
  const [idx, setIdx] = useState(() => firstSelectable(allOptions));

  // When filtering, drop dividers/group rows and keep only matching picks.
  const view = useMemo(() => {
    if (!searchable || filter.trim() === '') return allOptions;
    return allOptions.filter((o) => !o.disabled && matchesFilter(o, filter.trim()));
  }, [allOptions, searchable, filter]);

  // Keep the focus on a real, selectable row of the current view.
  const effectiveIdx = useMemo(() => {
    if (view.length === 0) return 0;
    const i = Math.min(Math.max(0, idx), view.length - 1);
    return view[i]?.disabled ? firstSelectable(view) : i;
  }, [idx, view]);

  useKeyboard((e) => {
    if (e.name === 'escape') {
      if (searchable && filter !== '') {
        setFilter('');
        setIdx(0);
        return;
      }
      req.reject(new Error('cancelled'));
      return;
    }
    if (e.name === 'up') {
      setIdx(nextSelectable(view, effectiveIdx, -1));
      return;
    }
    if (e.name === 'down') {
      setIdx(nextSelectable(view, effectiveIdx, 1));
      return;
    }
    if (e.name === 'return') {
      const picked = view[effectiveIdx];
      if (picked && !picked.disabled) req.resolve(picked.label);
      return;
    }
    if (searchable) {
      if (e.name === 'backspace') {
        setFilter((f) => f.slice(0, -1));
        setIdx(0);
        return;
      }
      if (e.name === 'space') {
        setFilter((f) => `${f} `);
        setIdx(0);
        return;
      }
      const ch = e.sequence;
      if (ch && ch.length === 1 && ch >= ' ' && !e.ctrl && !e.meta) {
        setFilter((f) => f + ch);
        setIdx(0);
      }
      return;
    }
    // Non-searchable short lists keep the 1-9 digit jump.
    const input = e.sequence;
    if (input >= '1' && input <= '9') {
      const n = Number.parseInt(input, 10);
      let seen = 0;
      for (let i = 0; i < view.length; i += 1) {
        if (view[i]?.disabled) continue;
        seen += 1;
        if (seen === n) {
          setIdx(i);
          break;
        }
      }
    }
  });

  const windowStart = useMemo(() => {
    if (view.length <= windowSize) return 0;
    const half = Math.floor(windowSize / 2);
    let start = effectiveIdx - half;
    if (start < 0) start = 0;
    if (start + windowSize > view.length) start = Math.max(0, view.length - windowSize);
    return start;
  }, [effectiveIdx, view.length, windowSize]);

  const visible = view.slice(windowStart, windowStart + windowSize);
  const hiddenAbove = windowStart;
  const hiddenBelow = Math.max(0, view.length - (windowStart + windowSize));
  const footer =
    req.question.footer ??
    (searchable
      ? '↑↓ navigate · type to filter · Enter select · Esc clear/cancel'
      : '↑↓ navigate · 1-9 jump · Enter select · Esc cancel');
  const placeholder = req.question.searchPlaceholder ?? 'Search…';

  // Show a group heading on the first row of each run of a shared group — and
  // again at the top of the window so a scrolled view still reads in context.
  const showGroupAt = (globalIndex: number): string | undefined => {
    const o = view[globalIndex];
    if (!o?.group) return undefined;
    if (globalIndex === 0) return o.group;
    const prev = view[globalIndex - 1];
    if (prev?.group !== o.group) return o.group;
    if (globalIndex === windowStart) return o.group;
    return undefined;
  };

  return (
    <box
      style={{
        flexDirection: 'column',
        width: panelW,
        border: true,
        borderStyle: 'rounded',
        borderColor: theme.border.brand,
        backgroundColor: theme.panel,
        paddingX: 1,
      }}
    >
      {/* Top row — opencode's model dialog is just a search box with an `esc`
          hint. Non-searchable dialogs keep a header chip + title + subtitle. */}
      {searchable ? (
        <box style={{ flexDirection: 'row', width: w, overflow: 'hidden' }}>
          <box style={{ flexGrow: 1, minWidth: 0, flexDirection: 'row' }}>
            <text
              fg={filter ? theme.text : theme.muted}
              attributes={filter ? undefined : TextAttributes.DIM}
              truncate
            >
              {filter || placeholder}
            </text>
            {filter ? <text fg={theme.focus}>{theme.glyphs.cursor}</text> : null}
          </box>
          <text fg={theme.muted} attributes={TextAttributes.DIM}>
            esc
          </text>
        </box>
      ) : (
        <box style={{ flexDirection: 'column' }}>
          {req.question.header ? (
            <box style={{ flexDirection: 'row' }}>
              <text fg={theme.focus} attributes={TextAttributes.BOLD | TextAttributes.DIM}>
                {req.question.header.toUpperCase()}
              </text>
            </box>
          ) : null}
          <box style={{ flexDirection: 'row' }}>
            <text fg={theme.text} attributes={TextAttributes.BOLD} truncate>
              {req.question.question}
            </text>
          </box>
          {req.question.subtitle && !compact ? (
            <box style={{ flexDirection: 'row' }}>
              <text fg={theme.muted} attributes={TextAttributes.DIM} truncate>
                {req.question.subtitle}
              </text>
            </box>
          ) : null}
        </box>
      )}

      {/* A blank line between the search/title and the list, opencode-style. */}
      <box style={{ height: 1 }} />

      {hiddenAbove > 0 ? (
        <box style={{ flexDirection: 'row' }}>
          <text fg={theme.muted} attributes={TextAttributes.DIM}>
            {`  ${theme.glyphs.overflow}`}
          </text>
        </box>
      ) : null}

      <box style={{ flexDirection: 'column' }}>
        {visible.map((o, vi) => {
          const gi = windowStart + vi;
          const selected = gi === effectiveIdx;
          const group = showGroupAt(gi);
          const firstVisible = vi === 0;
          const barBg = selected ? theme.selection : undefined;
          // Treat the "… · current" label convention (used by the provider
          // picker) as the durable-current row, rendered with a `▪` marker and
          // the suffix stripped — the pick still returns the full label.
          const isCurrent = o.current === true || /·\s*current\s*$/i.test(o.label);
          const displayLabel = o.label.replace(/\s*·\s*current\s*$/i, '');
          // A single faint tag, floated to the row's right edge (opencode grammar):
          // prefer an explicit description, else the badge.
          const rawMeta = o.description || o.badge;
          // Pre-fit label and tag to the row (cells, not UTF-16 units): left to
          // themselves the tag takes its natural width, squeezes the label box,
          // and the label wraps onto a second line. Tag yields first; the label
          // is clipped only if it still cannot fit.
          const rowInner = Math.max(8, w - 4);
          const labelCells = cellWidth(displayLabel);
          // Keep a clear 3-cell gutter after the name, and cap the tag so a long
          // description can't crowd the row (it is clipped with an ellipsis instead).
          const metaRoom = Math.min(rowInner - labelCells - 3, Math.floor(rowInner * 0.62));
          const rightMeta =
            rawMeta && !compact && metaRoom >= 8 ? sliceToCells(rawMeta, metaRoom, '…') : undefined;
          const labelRoom = rightMeta ? rowInner - cellWidth(rightMeta) - 3 : rowInner;
          const fittedLabel = sliceToCells(displayLabel, Math.max(1, labelRoom), '…');
          return (
            <box key={`${gi}:${o.label}`} style={{ flexDirection: 'column' }}>
              {group ? (
                // Faint Title-Case section heading (opencode preserves the given
                // casing: "Ollama Local", "OpenAI"), with a blank line before it
                // unless it opens the window.
                <box style={{ flexDirection: 'column' }}>
                  {!firstVisible ? <box style={{ height: 1 }} /> : null}
                  <box style={{ flexDirection: 'row' }}>
                    <text fg={theme.muted} attributes={TextAttributes.DIM}>
                      {group}
                    </text>
                  </box>
                </box>
              ) : null}
              {o.disabled ? (
                <box style={{ flexDirection: 'row', width: w, overflow: 'hidden' }}>
                  <text fg={theme.muted} attributes={TextAttributes.DIM} truncate>
                    {`    ${o.label}`}
                  </text>
                </box>
              ) : (
                // Full-width row: a colored left bar + edge-to-edge highlight on
                // the selected row, and an orange `▪` marker on the current value.
                <box
                  style={{
                    flexDirection: 'row',
                    width: w,
                    overflow: 'hidden',
                    backgroundColor: barBg,
                  }}
                >
                  <text fg={theme.focus} bg={barBg}>
                    {selected ? theme.glyphs.selbar : ' '}
                  </text>
                  <text fg={theme.superMode} bg={barBg}>
                    {` ${isCurrent ? theme.glyphs.current : ' '} `}
                  </text>
                  <box style={{ flexGrow: 1, minWidth: 0, flexDirection: 'row' }}>
                    <text
                      fg={theme.text}
                      bg={barBg}
                      attributes={selected ? TextAttributes.BOLD : undefined}
                      truncate
                    >
                      {fittedLabel}
                    </text>
                  </box>
                  {rightMeta ? (
                    <text
                      fg={selected ? theme.text : theme.muted}
                      bg={barBg}
                      attributes={selected ? undefined : TextAttributes.DIM}
                    >
                      {rightMeta}{' '}
                    </text>
                  ) : null}
                </box>
              )}
            </box>
          );
        })}
        {view.length === 0 ? (
          <box style={{ flexDirection: 'row', width: w, overflow: 'hidden' }}>
            <text fg={theme.muted} attributes={TextAttributes.DIM}>
              {`  no matches for "${filter}"`}
            </text>
          </box>
        ) : null}
      </box>

      {hiddenBelow > 0 ? (
        <box style={{ flexDirection: 'row' }}>
          <text fg={theme.muted} attributes={TextAttributes.DIM}>
            {`  ${theme.glyphs.overflow}`}
          </text>
        </box>
      ) : null}

      <box style={{ height: 1 }} />

      <box style={{ flexDirection: 'row', width: w, overflow: 'hidden' }}>
        <text fg={theme.muted} attributes={TextAttributes.DIM} truncate>
          {compact ? '↑↓ navigate · Enter select · Esc cancel' : footer}
        </text>
      </box>
    </box>
  );
}
