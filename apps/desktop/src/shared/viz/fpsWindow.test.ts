import { describe, expect, it } from "vitest";
import { FpsWindow, FrameCadence } from "./fpsWindow";

describe("FrameCadence", () => {
  it.each([30, 45, 60])("delivers %i FPS on a 60 Hz display", (fps) => {
    const cadence = new FrameCadence();
    let drawn = 0;
    for (let tick = 0; tick < 120; tick++) {
      if (cadence.shouldDraw((tick * 1000) / 60, fps)) drawn++;
    }
    expect(drawn).toBe(fps * 2);
  });

  it("does not try to catch up after a long pause", () => {
    const cadence = new FrameCadence();
    expect(cadence.shouldDraw(0, 30)).toBe(true);
    expect(cadence.shouldDraw(5_000, 30)).toBe(true);
    expect(cadence.shouldDraw(5_017, 30)).toBe(false);
  });
});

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
