import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { isApiKey, type ProviderInfo } from "@corax/protocol";
declare const CORAX_PACKAGED: boolean;
export type Credential = {
  getPassword(): string | null;
  setPassword(value: string): void;
  deletePassword(): boolean;
};
export type Vault = (account: string) => Credential;
export const nativeVault: Vault = (account) => {
  const name =
    typeof CORAX_PACKAGED !== "undefined" && CORAX_PACKAGED
      ? "./keyring.node"
      : "@napi-rs/keyring";
  const binding: typeof import("@napi-rs/keyring") = createRequire(
    import.meta.url,
  )(name);
  return new binding.Entry("ai.corax.desktop.provider", account);
};
export class Credentials {
  constructor(
    private readonly path: string,
    private readonly vault: Vault,
  ) {}
  private entry(p: ProviderInfo) {
    const account = createHash("sha256")
      .update(JSON.stringify([this.path, p.id, p.baseUrl]))
      .digest("hex");
    return this.vault(account);
  }
  read(p: ProviderInfo) {
    const key = this.entry(p).getPassword();
    if (!isApiKey(key)) throw new Error("provider_vault");
    return key;
  }
  prepare(p: ProviderInfo) {
    const entry = this.entry(p);
    if (entry.getPassword() !== null) throw new Error("credential_conflict");
    return entry;
  }
  create(entry: Credential, key: string) {
    entry.setPassword(key);
    if (entry.getPassword() !== key) throw new Error("provider_vault");
  }
  remove(p: ProviderInfo) {
    const entry = this.entry(p);
    if (entry.getPassword() !== null) entry.deletePassword();
    if (entry.getPassword() !== null) throw new Error("provider_vault");
  }
}
