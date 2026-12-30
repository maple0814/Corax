import { useEffect, useState, useRef } from "react";
import {
  sampleLifetime,
  type Sampling,
  type Segment,
} from "./meter-samples.js";

// These are reference token counts, never billable usage. A gateway alias
// or an unknown model can be sampled without guessing the provider.
export function encodingFor(model?: string) {
  return model &&
    /^(?:gpt-4(?:-turbo)?|gpt-3\.5-turbo)(?:-\d{4}-\d{2}-\d{2})?$/.test(model)
    ? "cl100k_base"
    : "o200k_base";
}
export async function estimateRate(segments: Segment[], model?: string) {
  const encoding = encodingFor(model);
  const last = segments.at(-1);
  if (
    !last ||
    last.at - segments[0].at < 250 ||
    last.at - segments[0].at > sampleLifetime
  )
    return;
  const { countTokens } =
    encoding === "o200k_base"
      ? await import("gpt-tokenizer/encoding/o200k_base")
      : await import("gpt-tokenizer/encoding/cl100k_base");
  const count = countTokens(
    segments
      .slice(1)
      .map((p) => p.text)
      .join(""),
    { disallowedSpecial: new Set<string>() },
  );
  if (count > 0) return (count * 1000) / (last.at - segments[0].at);
}
export function useMeterSpeed(samples: Sampling | undefined, now: number) {
  const latest = useRef<Sampling | undefined>(undefined);
  const [estimate, setEstimate] = useState<{ last: Segment; rate: number }>();
  useEffect(() => {
    latest.current = samples;
  }, [samples]);
  const enabled = !!samples;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let previous: Segment | undefined;
    const update = () => {
      const sample = latest.current;
      const last = sample?.segments.at(-1);
      if (!sample || !last || previous === last) return;
      previous = last;
      void estimateRate(sample.segments, sample.model)
        .then((rate) => {
          if (rate && !cancelled && previous === last)
            setEstimate({ last, rate });
        })
        .catch(() => {});
    };
    update();
    const timer = window.setInterval(update, 350);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, samples?.item, samples?.model]);
  if (
    estimate &&
    samples?.segments.includes(estimate.last) &&
    now - estimate.last.at <= sampleLifetime
  )
    return estimate.rate;
}
