import { useState, useEffect } from "react";
import { Button } from "@base-ui/react/button";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "../../components/Icon.js";
import type { Localized } from "../../app/workbench.js";
import type { Bookmarks } from "./use-bookmarks.js";
import type { TranslationKey } from "../../i18n/index.js";
export function SavedActions({
  t,
  tools,
  text,
  bookmark,
  answer,
  edit,
}: Localized & {
  text?: string;
  tools?: import("../composer/desk-control.js").DeskControl["tools"];
  bookmark?: ReturnType<Bookmarks["action"]>;
  answer?: string;
  edit?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, report] = useState<TranslationKey>();
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => report(undefined), 4000);
    return () => clearTimeout(timer);
  }, [status]);
  async function save() {
    if (!answer || busy) return;
    setBusy(true);
    report(undefined);
    try {
      const ok = await invoke<unknown>("save_answer_markdown", {
        text: answer,
      });
      if (ok === true) report("answerSaved");
      else if (ok !== false) report("answerSaveFailed");
    } catch (e) {
      report(
        e === "answer_exists"
          ? "answerExists"
          : e === "answer_invalid"
            ? "answerInvalid"
            : "answerSaveFailed",
      );
    } finally {
      setBusy(false);
    }
  }
  const mark = t(bookmark?.saved ? "bookmarkRemove" : "bookmarkAdd");
  return (
    <>
      {bookmark && tools && text && (
        <Button
          className="icon-button save-product"
          type="button"
          title={t("studioSaveAs")}
          aria-label={t("studioSaveAs")}
          onClick={() =>
            tools({
              page: "library",
              source: { anchor: bookmark.anchor, text },
            })
          }
        >
          <Icon name="changes" size={14} />
        </Button>
      )}
      {bookmark && (
        <Button
          type="button"
          className="icon-button bookmark-action"
          aria-pressed={bookmark.saved}
          title={mark}
          aria-label={mark}
          disabled={bookmark.busy}
          onClick={bookmark.toggle}
        >
          <Icon name="star" size={14} />
        </Button>
      )}
      {edit && (
        <Button
          type="button"
          className="icon-button edit-branch"
          title={t("editBranch")}
          aria-label={t("editBranch")}
          onClick={edit}
        >
          <Icon name="editBranch" size={14} />
        </Button>
      )}
      {answer && (
        <Button
          type="button"
          className="icon-button save-answer"
          title={t("answerSave")}
          aria-label={t("answerSave")}
          disabled={busy}
          onClick={() => void save()}
        >
          <Icon name="download" size={14} />
        </Button>
      )}
      {status && (
        <span className="save-status" role="status">
          {t(status)}
        </span>
      )}
    </>
  );
}
