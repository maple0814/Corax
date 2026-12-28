type WaitPhase = "ready" | "command" | "events";
type TransportFailure = "protocol" | "socket_error" | "socket_closed";
export class ProbeFailure extends Error {
  constructor(
    readonly reason:
      | TransportFailure
      | `${WaitPhase}_timeout`
      | "command_rejected"
      | "unexpected_result",
  ) {
    super(reason);
  }
}

export function probeReason(error: unknown) {
  return error instanceof ProbeFailure ? error.reason : "unclassified";
}

// Wake on the frame itself: a response just before the deadline must not
// depend on the next polling tick. Keep polling for non-socket observers.
export class ProbeWait {
  private readonly watchers = new Set<() => void>();
  private failure?: TransportFailure;
  notify(failure?: TransportFailure) {
    this.failure ??= failure;
    for (const check of this.watchers) check();
  }
  checkTransport() {
    if (this.failure) throw new ProbeFailure(this.failure);
  }
  async until(check: () => boolean, ms: number, phase: WaitPhase) {
    const deadline = performance.now() + ms;
    let wake!: () => void;
    let poll: NodeJS.Timeout | undefined, timer: NodeJS.Timeout | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = () => reject(new ProbeFailure(`${phase}_timeout`));
        wake = () => {
          try {
            this.checkTransport();
            if (performance.now() >= deadline) timeout();
            else if (check()) resolve();
          } catch (error) {
            reject(error);
          }
        };
        this.watchers.add(wake);
        timer = setTimeout(timeout, ms);
        if (phase === "events") poll = setInterval(wake, 30);
        wake();
      });
      this.checkTransport();
    } finally {
      clearTimeout(timer);
      clearInterval(poll);
      this.watchers.delete(wake);
    }
  }
}
