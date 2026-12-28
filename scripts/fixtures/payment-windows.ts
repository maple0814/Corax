import type { DevInstance } from "../../apps/runner/src/isolation/manifest.js";
import { paymentCheckpoint } from "./payment-checkpoint.js";
import { paymentProject } from "./payment-project.js";
import { paymentRestart, restorePayment } from "./payment-recovery.js";

export type PaymentOptions =
  | { original: string }
  | { payment: "before" }
  | { payment: "after"; checkpoint: string };
type Window = (
  workspace: string,
  scenario: "payment" | "payment-replay",
  fixture?: Pick<ReturnType<typeof paymentProject>, "exported" | "stage">,
  options?: PaymentOptions,
) => Promise<void>;

export async function exercisePayment(
  workspace: string,
  receipt: { instance: DevInstance },
  resumed: boolean,
  runWindow: Window,
  unverified: (error: unknown) => boolean,
) {
  const fixture = paymentProject(receipt.instance);
  let retain = false;
  try {
    if (resumed) {
      await runWindow(
        workspace,
        "payment",
        {
          exported: fixture.exported,
          stage: (name) => {
            if (name !== "passed") fixture.stage(name);
          },
        },
        { payment: "before" },
      );
      fixture.pause();
      const checkpoint = paymentCheckpoint(workspace);
      console.log("payment restarting after V1");
      await runWindow(
        workspace,
        "payment",
        {
          exported: fixture.exported,
          stage: (name) => {
            if (name === "ready") fixture.resume();
            else if (name !== "handoff") fixture.stage(name);
          },
        },
        { payment: "after", checkpoint: checkpoint.identity },
      );
      checkpoint.verify();
    } else await runWindow(workspace, "payment", fixture);
    fixture.verifyResults(resumed);
  } catch (error) {
    retain = unverified(error);
    throw error;
  } finally {
    receipt.instance = fixture.close(retain);
  }
  console.log("payment verifying original");
  const restart = paymentRestart(workspace);
  await runWindow(workspace, "payment-replay", undefined, {
    original: restart.identity,
  });
  restart.verify();
  console.log("payment verifying backup");
  const verifyReplay = restorePayment(workspace);
  await runWindow(workspace, "payment-replay");
  verifyReplay();
}
