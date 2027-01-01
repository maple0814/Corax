import { useDesk } from "../desk/use-desk.js";
import { useState } from "react";
import { Button } from "@base-ui/react/button";
import type { ChangeSet } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { DeskControl } from "./desk-control.js";
export function TurnChanges({
  t,
  actions,
  group,
  turn,
}: Localized & { actions: DeskControl; group: string; turn: string }) {
  const desk = useDesk();
  const [open, toggle] = useState(false);
  const [patch, set] = useState<ChangeSet | null>();
  const stat = actions.snapshot?.stats?.find((s) => s.turn === turn);
  if (stat && !stat.count && !stat.partial) return null;
  async function expand() {
    toggle(!open);
    if (open || patch) return;
    try {
      set((await actions.call({ kind: "review", group, turn })).changes);
    } catch {
      set(null);
    }
  }
  return (
    <div className="turn-changes">
      <Button aria-expanded={open} onClick={() => void expand()}>
        {open ? "▾" : "▸"} {t("desk_turn")} · {t("deskReview")}{" "}
        {stat && (
          <>
            {stat.count} <span>+{stat.added}</span> <span>−{stat.removed}</span>{" "}
            {stat.partial && t("reviewIncomplete")}
          </>
        )}
      </Button>
      {open &&
        (patch === null ? (
          <small>{t("deskNoSnapshot")}</small>
        ) : (
          patch && (
            <>
              <small>
                {t("deskSource")} · {patch.head.slice(0, 8)}
              </small>
              {patch.partial && <small>{t("deskPartial")}</small>}
              {patch.files.map((f) => (
                <Button
                  key={f.path}
                  onClick={() =>
                    desk
                      ? desk.showDiff(turn, patch, f.path)
                      : actions.review(turn, f.path)
                  }
                >
                  {f.path}{" "}
                  {f.binary ? t("deskBinary") : `+${f.added} −${f.removed}`}
                </Button>
              ))}
              <Button onClick={() => actions.review(turn)}>
                {t("reviewDetails")} →
              </Button>
            </>
          )
        ))}
    </div>
  );
}
