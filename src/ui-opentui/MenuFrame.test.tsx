/** @jsxImportSource @opentui/react */
import { testRender } from '@opentui/react/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import type { SlashItem } from '../ui/slashItems.js';
import { MentionMenu } from './MentionMenu.js';
import { SlashMenu } from './SlashMenu.js';

const items: SlashItem[] = [
  { name: '/help', description: 'show keybindings' },
  { name: '/provider', description: 'pick backend' },
  { name: '/model', args: '<id>', description: 'switch model' },
];

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

async function renderFrame(node: Parameters<typeof testRender>[0]): Promise<string> {
  const setup = await testRender(node, { width: 80, height: 20 });
  cleanup = () => setup.renderer.destroy();
  await setup.renderOnce();
  return setup.captureCharFrame();
}

describe('SlashMenu (opencode inline style)', () => {
  it('renders a borderless command list with names and descriptions', async () => {
    const frame = await renderFrame(<SlashMenu items={items} selected={1} width={80} />);
    expect(frame).toContain('/help');
    expect(frame).toContain('/provider');
    expect(frame).toContain('pick backend');
    // No bordered-card chrome and no caret — the highlight bar marks selection.
    expect(frame).not.toContain('COMMANDS');
    expect(frame).not.toContain('›');
  });

  it('aligns descriptions on a shared column', async () => {
    const frame = await renderFrame(<SlashMenu items={items} selected={0} width={80} />);
    const lines = frame.split('\n').filter((l) => l.includes('/help') || l.includes('/model'));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const helpIdx = lines[0]?.indexOf('show keybindings') ?? -1;
    const modelIdx = lines.find((l) => l.includes('/model'))?.indexOf('switch model') ?? -1;
    if (helpIdx >= 0 && modelIdx >= 0) {
      expect(Math.abs(helpIdx - modelIdx)).toBeLessThanOrEqual(2);
    }
  });

  it('renders nothing for an empty list', async () => {
    const frame = await renderFrame(<SlashMenu items={[]} selected={0} width={80} />);
    expect(frame.trim()).toBe('');
  });
});

describe('MentionMenu (opencode inline style)', () => {
  it('renders a borderless file list', async () => {
    const frame = await renderFrame(
      <MentionMenu
        cwd="src/ui"
        selected={0}
        width={80}
        candidates={[
          { display: 'components/', insert: 'components/', isDir: true },
          { display: 'Banner.tsx', insert: 'Banner.tsx', isDir: false },
        ]}
      />,
    );
    expect(frame).toContain('components/');
    expect(frame).toContain('Banner.tsx');
    // Selected row surfaces the path as a secondary; no bordered header/caret.
    expect(frame).toContain('@ src/ui');
    expect(frame).not.toContain('FILES');
    expect(frame).not.toContain('›');
  });
});
