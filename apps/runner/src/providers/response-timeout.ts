import { ProviderFailure } from "./response-fields.js";

type DeadlineCode =
  "provider_first_timeout" | "provider_idle_timeout" | "provider_deadline";
const firstResponseMs = 120_000;
const streamIdleMs = 60_000;
const streamDeadlineMs = 30 * 60_000;
const jsonDeadlineMs = 90_000;

// Scope all timers to one HTTP request, including reading the response body.
// An expired request is a provider failure; cancelling the turn is not.
export async function withResponseTimeout<T>(
  parent: AbortSignal,
  streaming: boolean,
  read: (signal: AbortSignal, progress: () => void) => Promise<T>,
): Promise<T> {
  parent.throwIfAborted();
  const timeout = new AbortController();
  const signal = AbortSignal.any([parent, timeout.signal]);
  const expire = (code: DeadlineCode) =>
    timeout.abort(new ProviderFailure(code));
  const deadline = setTimeout(
    () => expire("provider_deadline"),
    streaming ? streamDeadlineMs : jsonDeadlineMs,
  );
  let activity = streaming
    ? setTimeout(() => expire("provider_first_timeout"), firstResponseMs)
    : undefined;
  const clear = () => {
    clearTimeout(activity);
    clearTimeout(deadline);
  };
  signal.addEventListener("abort", clear, { once: true });
  const progress = () => {
    signal.throwIfAborted();
    clearTimeout(activity);
    activity = setTimeout(() => expire("provider_idle_timeout"), streamIdleMs);
  };
  try {
    const result = await read(signal, progress);
    signal.throwIfAborted();
    return result;
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener("abort", clear);
    clear();
  }
}
