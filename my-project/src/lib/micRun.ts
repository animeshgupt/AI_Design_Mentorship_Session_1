// Whether a scored run is on. It has its own click, so the session's metronome goes quiet and holds its
// tempo until the run is over: two clicks started at different moments never line up.

let on = false;
const listeners = new Set<() => void>();

export function setMicRun(running: boolean) {
  if (on === running) return;
  on = running;
  for (const l of listeners) l();
}
export const micRunOn = () => on;
export function onMicRun(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
