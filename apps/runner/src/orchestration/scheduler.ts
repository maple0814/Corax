import type { PlanStep } from "@corax/protocol";
import type { Profile } from "../domain/plan/admission.js";
// One pool per workspace. A step occupies one global, run and profile slot together.
export class Scheduler {
  private readonly active = new Map<string, { run: string; profile: string }>();
  private readonly pending = new Set<() => void>();
  constructor(
    private readonly globalLimit = 4,
    private readonly runLimit = 2,
  ) {}
  private reserve(
    run: string,
    step: PlanStep,
    profile: Profile,
    signal: AbortSignal,
  ) {
    return new Promise<() => void>((resolve, reject) => {
      const id = run + ":" + step.stepId;
      const retry = () => {
        const slots = [...this.active.values()];
        if (signal.aborted) {
          this.pending.delete(retry);
          reject(new Error("cancelled"));
          return;
        }
        if (
          slots.length >= this.globalLimit ||
          slots.filter((s) => s.run === run).length >= this.runLimit ||
          slots.filter((s) => s.profile === profile.id).length >=
            profile.concurrency
        )
          return;
        this.pending.delete(retry);
        signal.removeEventListener("abort", retry);
        this.active.set(id, { run, profile: profile.id });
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
          const release = await this.reserve(id, step, profile, control.signal);
          try {
            control.signal.throwIfAborted();
            await perform(step);
          } catch (error) {
            if (!control.signal.aborted) control.abort("failed");
            throw error;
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
