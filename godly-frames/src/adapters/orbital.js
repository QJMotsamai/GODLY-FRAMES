/** Orbital upload pattern: pure window.frame(t, n, video) deterministic film state. */
export function orbitalFrame(state, t, n = 0, video = null) {
  const time = typeof t === 'number' ? t : 0;
  return { ...state, time, frame: n, video, seek: time };
}
export function installOrbitalFrame(globalObj, state) {
  globalObj.frame = (t, n, video) => orbitalFrame(state, t, n, video);
  return globalObj.frame;
}
