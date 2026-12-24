// The state is written by taps and read again in the background, and the two
// overlap. A read brings what the server knew when it started: if anything was
// written since, or is still on its way, the read is thrown away, because the
// answer of the write is the newer truth. Among reads the later one wins.

export interface Gate {
  /**
   * Call when a write is sent; call what it returns when the answer is in or
   * the request failed.
   */
  writing(): () => void;
  /**
   * Call when a read is sent. What it returns says, once the answer is in,
   * whether it may still be shown.
   */
  reading(): () => boolean;
  /**
   * Whether writes ran side by side since this was last asked. Their answers
   * may have arrived in the wrong order, so the state is worth one more read.
   */
  overlapped(): boolean;
}

export function createGate(): Gate {
  /** Counts every start and every end of a write. */
  let writes = 0;
  let pending = 0;
  let sideBySide = false;
  let started = 0;
  let shown = 0;

  return {
    writing() {
      writes += 1;
      if (pending > 0) sideBySide = true;
      pending += 1;
      let open = true;
      return () => {
        if (!open) return;
        open = false;
        writes += 1;
        pending -= 1;
      };
    },
    reading() {
      const at = writes;
      const read = ++started;
      // A write that is under way has not been counted as finished yet.
      const clear = pending === 0;
      return () => {
        if (!clear || writes !== at || read < shown) return false;
        shown = read;
        return true;
      };
    },
    overlapped() {
      const was = sideBySide;
      if (pending === 0) sideBySide = false;
      return was && pending === 0;
    },
  };
}
