// Windows has no SIGWINCH, and OpenTUI learns about window resizes only from
// that signal — so after the user resizes or snaps the window the renderer keeps
// laying out for the OLD size (e.g. the prompt box ends up below the visible
// area while the status line sits on the last row). This watchdog compares the
// live size reported by the terminal with what the renderer believes.

export interface Size {
  width: number;
  height: number;
}

/** Live terminal size from a stream-like object, or null when unavailable
 *  (not a TTY, or a zero/garbage report). */
export function liveTerminalSize(stream: {
  columns?: number;
  rows?: number;
  getWindowSize?: () => number[];
}): Size | null {
  let width = stream.columns;
  let height = stream.rows;
  try {
    const ws = stream.getWindowSize?.();
    if (ws && ws.length >= 2) {
      width = ws[0];
      height = ws[1];
    }
  } catch {
    // fall back to columns/rows
  }
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if ((width as number) < 1 || (height as number) < 1) return null;
  return { width: Math.floor(width as number), height: Math.floor(height as number) };
}

/** The size to resize to, or null when the renderer already matches reality. */
export function sizeToApply(current: Size, live: Size | null): Size | null {
  if (!live) return null;
  return live.width === current.width && live.height === current.height ? null : live;
}
