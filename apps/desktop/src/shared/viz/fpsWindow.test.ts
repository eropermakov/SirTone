import { describe, expect, it } from "vitest";
import { FpsWindow } from "./fpsWindow";

describe("FpsWindow", () => {
  it("does not include a hidden-screen pause in the next FPS window", () => {
    const meter = new FpsWindow();
    meter.resume(100);
    expect(meter.frame(600)).toBeNull();
    expect(meter.frame(1_100)).toBe(2);

    // The engine was hidden for a long time, then resumed and drew continuously for one second.
    meter.resume(100_000);
    expect(meter.frame(100_000)).toBeNull();
    expect(meter.frame(100_500)).toBeNull();
    expect(meter.frame(101_000)).toBe(3);
  });

  it("starts fresh when the WebView throttles without an explicit pause", () => {
    const meter = new FpsWindow();
    meter.resume(0);
    expect(meter.frame(500)).toBeNull();
    expect(meter.frame(1_000)).toBe(2);

    // A throttled rAF callback is not a one-frame-per-many-seconds render rate.
    expect(meter.frame(10_000)).toBeNull();
    expect(meter.frame(10_500)).toBeNull();
    expect(meter.frame(11_000)).toBe(2);
  });
});
