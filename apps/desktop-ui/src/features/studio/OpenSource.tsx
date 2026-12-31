import { locations, relativeSource } from "./locations.js";
import { createContext, useContext, useState } from "react";
import { Button } from "@base-ui/react/button";
import type { Localized } from "../../app/workbench.js";
import type { CallDesk } from "../composer/desk-client.js";
import { PreferencesContext } from "../preferences/runtime.js";
export const SourceContext = createContext<
  { call: CallDesk; root: string } | undefined
>(undefined);
export function OpenSource({
  t,
  file,
  line = 1,
}: Localized & { file: string; line?: number }) {
  const service = useContext(SourceContext),
    {
      general: { editor },
    } = useContext(PreferencesContext);
  const [failed, fail] = useState(false);
  if (!service) return null;
  const path = relativeSource(file, service.root);
  if (!path) return null;
  return (
    <>
      <Button
        className="studio-source"
        title={t("studioOpen")}
        onClick={() => {
          fail(false);
          void service
            .call({ kind: "openLocal", path, line, editor })
            .catch(() => fail(true));
        }}
      >
        {path}:{line} ↗
      </Button>
      {failed && <small role="alert">{t("studioFailure")}</small>}
    </>
  );
}
export function AnswerFiles({ t, text }: Localized & { text: string }) {
  const service = useContext(SourceContext);
  if (!service) return null;
  const refs = locations(text, service.root).slice(0, 6);
  if (!refs.length) return null;
  return (
    <div className="studio-bar">
      {refs.map((ref) => {
        const [file, line] = ref.split(/:|#L/);
        return <OpenSource key={ref} file={file} line={Number(line)} t={t} />;
      })}
    </div>
  );
}
