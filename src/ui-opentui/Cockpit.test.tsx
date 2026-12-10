/** @jsxImportSource @opentui/react */
import { testRender } from '@opentui/react/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CockpitModel } from '../ui/cockpit.js';
import { Cockpit } from './Cockpit.js';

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

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

async function renderFrame(node: Parameters<typeof testRender>[0], width = 80): Promise<string> {
  const setup = await testRender(node, { width, height: 24 });
  cleanup = () => setup.renderer.destroy();
  await setup.renderOnce();
  return setup.captureCharFrame();
}

describe('Cockpit', () => {
  it('renders the board title, target, and the four sections', async () => {
    const frame = await renderFrame(<Cockpit model={model()} onClose={() => {}} />);
    expect(frame).toContain('PENTESTERFLOW · COCKPIT');
    expect(frame).toContain('app.example.com');
    expect(frame).toContain('Engagement');
    expect(frame).toContain('Findings');
    expect(frame).toContain('Coverage');
    expect(frame).toContain('Next actions');
    expect(frame).toContain('Esc · q to close');
  });

  it('shows the severity summary and a next action', async () => {
    const frame = await renderFrame(
      <Cockpit
        model={model({ findings: [{ title: 'RCE on /upload', severity: 'critical', url: 'u' }] })}
        onClose={() => {}}
      />,
    );
    expect(frame).toContain('1C');
    expect(frame).toContain('RCE on /upload');
    expect(frame).toContain('/report');
  });

  it('prompts to set a target when none is configured', async () => {
    const frame = await renderFrame(<Cockpit model={model({ target: '' })} onClose={() => {}} />);
    expect(frame).toContain('/target');
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    const setup = await testRender(<Cockpit model={model()} onClose={onClose} />, {
      width: 80,
      height: 24,
    });
    cleanup = () => setup.renderer.destroy();
    await setup.renderOnce();
    setup.mockInput.pressEscape();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
