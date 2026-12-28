import type { LocalizedView } from "../../app/workbench.js";
import { useTimestamp } from "../preferences/runtime.js";
import type { Instance } from "./agent-projection.js";

export function ApiResponseReceipts({
  item,
  t,
  language,
}: LocalizedView & { item: Instance }) {
  const ts = useTimestamp();
  if (!item.api || (item.role !== "main" && item.role !== "delegated"))
    return null;
  const partial = !item.apiReceipt && item.handoffTool?.firstResponse;
  const responses = partial ? [partial] : item.apiReceipt?.responses;
  return (
    <section
      className="api-response-receipts"
      aria-label={t("apiResponseReceipts")}
    >
      <strong>{t("apiResponseReceipts")}</strong>
      <p>{t("apiUsageLimits")}</p>
      {item.model && (
        <p>
          {t("apiRequestedModel")} <code>{item.model}</code>
        </p>
      )}
      {partial && <p>{t("apiFirstResponseOnly")}</p>}
      {responses ? (
        <ol>
          {responses.map((response, index) => (
            <li key={index}>
              <strong>
                {t("apiResponseNumber").replace("{number}", String(index + 1))}
              </strong>
              <dl>
                <dt>{t("apiResponseModel")}</dt>
                <dd>{response.model ?? t("apiNotReported")}</dd>
                {response.usage ? (
                  <>
                    <dt>{t("apiInputTokens")}</dt>
                    <dd>{response.usage.input.toLocaleString(language)}</dd>
                    <dt>{t("apiOutputTokens")}</dt>
                    <dd>{response.usage.output.toLocaleString(language)}</dd>
                    <dt>{t("apiTotalTokens")}</dt>
                    <dd>{response.usage.total.toLocaleString(language)}</dd>
                  </>
                ) : (
                  <>
                    <dt>{t("apiUsage")}</dt>
                    <dd>{t("apiNotReported")}</dd>
                  </>
                )}
              </dl>
            </li>
          ))}
        </ol>
      ) : (
        <p>{t("apiReceiptUnavailable")}</p>
      )}
      {responses && item.sampled && (
        <time dateTime={item.sampled}>{ts(item.sampled, true)}</time>
      )}
    </section>
  );
}
