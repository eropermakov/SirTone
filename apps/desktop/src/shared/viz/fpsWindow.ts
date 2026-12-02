/** A per-engine FPS window that deliberately excludes time while its canvas is paused. */
export class FpsWindow {
  private at = 0;
  private last = 0;
  private frames = 0;

  /** Starts a fresh measurement window when the engine becomes visible again. */
  resume(now: number): void {
    this.at = now;
    this.last = now;
    this.frames = 0;
  }

  /** Records one completed draw; `null` until a complete one-second window is available. */
  frame(now: number): number | null {
    // WKWebView can throttle rAF to about 1 Hz without delivering the page's explicit pause
    // callback. Such a gap is a suspension, not a real render rate; restart the measurement so
    // the next draw is not reported as a misleading near-zero FPS value.
    if (now - this.last > 500) {
      this.resume(now);
      return null;
    }
    this.last = now;
    this.frames += 1;
    const elapsed = now - this.at;
    if (elapsed < 1_000) return null;
    const fps = (this.frames * 1_000) / Math.max(1, elapsed);
    this.at = now;
    this.frames = 0;
    return fps;
  }
}
