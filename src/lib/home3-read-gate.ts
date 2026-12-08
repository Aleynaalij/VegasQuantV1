/** Keep out-of-order reads from repainting data after the viewer changes. */
export function createHomeReadGate() {
  let version = 0;
  let live = true;
  return {
    begin() {
      const read = ++version;
      return () => live && read === version;
    },
    stop() {
      live = false;
      ++version;
    },
  };
}
