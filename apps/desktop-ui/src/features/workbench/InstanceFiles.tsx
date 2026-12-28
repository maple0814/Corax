import { Button } from "@base-ui/react/button";
import { ResourceLink } from "../desk/Links.js";
import { fileAddress } from "../desk/resources.js";
import { Fragment, useMemo } from "react";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Text } from "../../app/workbench.js";
import type { Instance } from "./agent-projection.js";
import { instanceDiagrams, type FilePosition } from "./instance-diagram.js";

export function InstanceFiles({
  conversation,
  workspace,
  item,
  t,
  open,
}: {
  conversation: ConversationUiState;
  workspace?: string;
  item: Instance;
  t: Text;
  open?: (position: FilePosition) => void;
}) {
  const links = useMemo(
    () => instanceDiagrams(conversation, workspace, item),
    [conversation, workspace, item],
  );
  return item.files?.map((f) => {
    const position = links.get(f.index);
    return (
      <Fragment key={f.index}>
        <small>
          {t(`run_${f.state}`)} · #{f.index} · {f.file} ·{" "}
          {f.sha256?.slice(0, 12)}
        </small>
        <ResourceLink t={t} to={fileAddress(f)} />
        {open &&
          item.end &&
          (f.state === "created" || f.state === "verified") &&
          (position ? (
            <Button
              type="button"
              className="instance-file-diagram"
              onClick={() => open(position)}
            >
              {t("diagramLocateFile")} · {f.file}:
              {position.report.actions[position.node].line} · #
              {position.node + 1}
            </Button>
          ) : (
            <small>{t("diagramFileUnavailable")}</small>
          ))}
      </Fragment>
    );
  });
}
