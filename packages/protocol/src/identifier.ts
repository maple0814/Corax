export const MAX_PROTOCOL_ID_LENGTH = 128;
export function isIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.trim() === value &&
    value.length <= MAX_PROTOCOL_ID_LENGTH
  );
}
