import type { PlanStep } from "@corax/protocol";
import type { Profile } from "../domain/plan/admission.js";
// One pool per workspace. A step occupies one global, run and profile slot together.
export class Scheduler {
  private readonly active = new Map<
    string,
    {
      run: string;
      profile: string;
      writes: string[];
      reads: string[];
      limit: number;
    }
  >();
  private readonly pending = new Set<() => void>();
  constructor(
    private readonly globalLimit = 3,
    private readonly runLimit = 2,
  ) {}
  private reserve(
    run: string,
    step: PlanStep,
    profile: Profile,
    signal: AbortSignal,
    limit: number,
  ) {
    return new Promise<() => void>((resolve, reject) => {
      const id = run + ":" + step.stepId;
      const slotKey = profile.ref ?? profile.id;
      const normalize = (x: string) => x.normalize("NFC").toLowerCase();
      const writes = step.expectedArtifacts.map(normalize),
        reads = step.workspaceScope.map(normalize);
      const retry = () => {
        const slots = [...this.active.values()];
        if (signal.aborted) {
          this.pending.delete(retry);
          reject(new Error("cancelled"));
          return;
        }
        if (
          slots.length >=
            Math.min(this.globalLimit, limit, ...slots.map((s) => s.limit)) ||
          slots.some(
            (slot) =>
              slot.writes.some((f) => reads.includes(f)) ||
              slot.reads.some((f) => writes.includes(f)),
          ) ||
          slots.filter((s) => s.run === run).length >= this.runLimit ||
          slots.filter((s) => s.profile === slotKey).length >=
            profile.concurrency
        )
          return;
        this.pending.delete(retry);
        signal.removeEventListener("abort", retry);
        this.active.set(id, { run, profile: slotKey, writes, reads, limit });
        resolve(() => {
          this.active.delete(id);
          for (const f of [...this.pending]) f();
        });
      };
      this.pending.add(retry);
      signal.addEventListener("abort", retry, { once: true });
      retry();
    });
  }
  async run(
    id: string,
    steps: PlanStep[],
    profiles: readonly Profile[],
    control: AbortController,
    perform: (step: PlanStep) => Promise<void>,
    limit = this.globalLimit,
  ) {
    const tasks = new Map<string, Promise<void>>();
    for (const step of steps) {
      const deps = step.dependsOn.map((dep) => tasks.get(dep)!);
      tasks.set(
        step.stepId,
        Promise.all(deps).then(async () => {
          const profile = profiles.find(
            (p) => p.id === step.executorProfileId,
          )!;
          const release = await this.reserve(
            id,
            step,
            profile,
            control.signal,
            limit,
          );
          try {
            control.signal.throwIfAborted();
            await perform(step);
          } finally {
            release();
          }
        }),
      );
    }
    const results = await Promise.allSettled(tasks.values());
    return results.every((x) => x.status === "fulfilled");
  }
}
