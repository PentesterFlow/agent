/** @jsxImportSource @opentui/react */
// opencode-style command menu: a borderless, full-width list anchored directly
// above the composer. The selected row is carried by a subtle full-width
// highlight bar (no caret, no bordered card).

import { computeMenuWindow } from '../ui/menuWindow.js';
import type { SlashItem } from '../ui/slashItems.js';
import { MenuFrame, MenuRow } from './MenuFrame.js';

export interface SlashMenuProps {
  items: SlashItem[];
  selected: number;
  /** Full chat width so the highlight bar spans edge to edge. */
  width?: number;
}

export function SlashMenu({ items, selected, width }: SlashMenuProps) {
  if (items.length === 0) return null;
  const w = computeMenuWindow(items.length, selected);
  const visible = items.slice(w.start, w.end);

  return (
    <MenuFrame inline width={width} hiddenAbove={w.hiddenAbove} hiddenBelow={w.hiddenBelow}>
      {visible.map((item, idx) => {
        const absoluteIdx = w.start + idx;
        const isSelected = absoluteIdx === selected;
        const args = item.args ? ` ${item.args}` : '';
        return (
          <MenuRow
            key={item.name}
            inline
            width={width}
            selected={isSelected}
            primary={`${item.name}${args}`}
            secondary={item.description}
          />
        );
      })}
    </MenuFrame>
  );
}
