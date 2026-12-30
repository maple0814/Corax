import type { LocalizedView } from "../../app/workbench.js";
import { useTimestamp } from "../preferences/runtime.js";

export function ThreadAge({
  date,
  t,
  language,
}: {
  date: string;
  t: LocalizedView["t"];
  language: LocalizedView["language"];
}) {
  const delta = Math.max(0, (Date.now() - Date.parse(date)) / 60000);
  const [amount, unit] =
    delta < 60
      ? [Math.floor(delta), "minute"]
      : delta < 1440
        ? [Math.floor(delta / 60), "hour"]
        : [Math.floor(delta / 1440), "day"];
  const timestamp = useTimestamp();
  return (
    <time dateTime={date} title={timestamp(date, true)}>
      {delta < 1
        ? t("justNow")
        : new Intl.NumberFormat(language, {
            style: "unit",
            unit: String(unit),
            unitDisplay: "narrow",
          }).format(Number(amount))}
    </time>
  );
}
