import {
  isApiResponseReceipt,
  record,
  type ApiResponseReceipt,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";

export type PublishText = (delta: string, sample?: ApiResponseReceipt) => void;
export class ProviderFailure extends Error {}

export function invalidResponse(): never {
  throw new ProviderFailure("provider_response");
}

export function parseProviderJson(source: string, key: string): unknown {
  try {
    return JSON.parse(source, (_, x: unknown) => {
      if (
        typeof x === "string" &&
        (x === key || (key.length >= 6 && x.includes(key)))
      )
        throw new Error("credential_echo");
      return x;
    });
  } catch {
    throw new ProviderFailure("provider_response");
  }
}

export function responseReceipt(body: unknown): ApiResponseReceipt {
  if (!record(body)) throw new ProviderFailure("provider_response");
  const usage = body.usage;
  const cachedInput = record(usage)
    ? ((record(usage.prompt_tokens_details)
        ? usage.prompt_tokens_details.cached_tokens
        : undefined) ?? usage.prompt_cache_hit_tokens)
    : undefined;
  const reasoning =
    record(usage) && record(usage.completion_tokens_details)
      ? usage.completion_tokens_details.reasoning_tokens
      : undefined;
  const window =
    body.model_context_window ??
    (record(usage) ? usage.model_context_window : undefined);
  const receipt = {
    model: body.model ?? null,
    usage:
      usage == null
        ? null
        : record(usage)
          ? {
              input: usage.prompt_tokens,
              output: usage.completion_tokens,
              total: usage.total_tokens,
              ...(reasoning == null ? {} : { reasoning }),
              ...(window == null ? {} : { window }),
              ...(cachedInput === undefined ? {} : { cachedInput }),
            }
          : usage,
  };
  if (
    !isApiResponseReceipt(receipt) ||
    (receipt.model !== null &&
      redactSensitiveText(receipt.model) !== receipt.model)
  )
    throw new ProviderFailure("provider_response");
  return receipt;
}
