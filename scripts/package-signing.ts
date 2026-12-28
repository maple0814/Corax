export function resolveAppleSigningIdentity(
  value: string | undefined = process.env.APPLE_SIGNING_IDENTITY,
): string {
  const identity = value?.trim();
  return identity || "-";
}
