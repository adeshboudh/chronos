export interface FpsMeter {
  tick(): void;
  readonly value: number;
}

/** Rolling 1-second frame counter for the dev overlay (SD-8.3 / SD-9.2). */
export function makeFpsMeter(): FpsMeter {
  let frames = 0;
  let last = performance.now();
  let fps = 0;
  return {
    tick() {
      frames++;
      const now = performance.now();
      const elapsed = now - last;
      if (elapsed >= 1000) {
        fps = (frames * 1000) / elapsed;
        frames = 0;
        last = now;
      }
    },
    get value() {
      return fps;
    },
  };
}
