/** HyperFrames/Remotion/Motion Canvas compatible deterministic seek contracts. */
import { registerTimeline, Timeline, createSignal, computed, CoroutineDirector } from '../core/timeline.js';

export function createComposition(id, duration = 5, fps = 30) {
  const timeline = new Timeline(id, duration, fps);
  registerTimeline(id, timeline);
  return timeline;
}

export function seekComposition(id, time, globalObj = globalThis) {
  const timeline = globalObj.__timelines?.[id];
  if (!timeline) throw new Error(`Timeline ${id} is not registered`);
  return timeline.seek(time, false);
}

/** Browser harness adapter. Browser executable is supplied by the caller. */
export async function captureFrames({ browser, page, compositionId, width, height, fps, duration, output }) {
  const total = Math.round(duration * fps);
  for (let frame = 0; frame < total; frame++) {
    const time = frame / fps;
    await page.evaluate(({ compositionId, time }) => {
      const tl = globalThis.__timelines?.[compositionId];
      if (!tl) throw new Error(`Missing timeline ${compositionId}`);
      tl.seek(time, false);
    }, { compositionId, time });
    const png = await page.screenshot({ type: 'png', animations: 'disabled' });
    if (output) await output(frame, png);
  }
  return total;
}

export { Timeline, createSignal, computed, CoroutineDirector };
