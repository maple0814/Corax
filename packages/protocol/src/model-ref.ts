export function isProviderId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
  );
}
export function isRemoteModel(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.length <= 128 &&
    /^[\p{L}\p{N}_][\p{L}\p{N}_.:/@+~-]{0,127}$/u.test(id)
  );
}
export function remoteRef(id: string, model: string) {
  return `remote:${id}:${model}`;
}
export function isRemoteRef(x: unknown): x is string {
  return (
    typeof x === "string" &&
    x.startsWith("remote:") &&
    isProviderId(x.slice(7, 43)) &&
    x[43] === ":" &&
    isRemoteModel(x.slice(44))
  );
}
