import { Providers } from "../../src/providers/service.js";
import { isRemoteRef, remoteAgent, remoteModel } from "@corax/protocol";

// Historical 1.0 API packet, receipt, and handoff fixtures explicitly supply
// a pre-CLI catalog. Production routing is exercised in model-routing.test.ts
// and the real CLI smoke probes. Never register this resolver in the Runner.
export class LegacyApiProviders extends Providers {
  override resolve(ref: string) {
    if (!isRemoteRef(ref) || remoteAgent(ref)) return super.resolve(ref);
    const model = remoteModel(ref);
    const provider = this.settings().providers.find(
      (p) => p.id === ref.slice(7, 43) && p.models.includes(model),
    );
    if (provider) return { provider, model, ref };
  }
}
