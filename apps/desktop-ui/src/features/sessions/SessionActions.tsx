import { Menu } from "@base-ui/react/menu";
import type { OrganizationAction, SessionSummary } from "@corax/protocol";
import type { Library } from "./library.js";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Button } from "@base-ui/react/button";
import { Form } from "@base-ui/react/form";
import { Input } from "@base-ui/react/input";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { normalizeSessionTitle } from "@corax/protocol";
import { Icon } from "../../components/Icon.js";
import { Modal } from "../../components/ui/Modal.js";
import type { Localized } from "../../app/workbench.js";
import "./session-actions.css";

type Props = Localized & {
  enabled: boolean;
  session?: SessionSummary;
  library?: Library;
  archiveBlocked?: boolean;
  managing?: boolean;
  title: string;
  onRename: (title: string) => Promise<boolean>;
  children: ReactNode;
};

export function SessionActions({
  enabled,
  session,
  library,
  archiveBlocked,
  managing,
  title,
  onRename,
  children,
  t,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const normalized = normalizeSessionTitle(draft);
    if (!normalized) {
      setError(true);
      return;
    }
    setSaving(true);
    setError(false);
    try {
      if (await onRename(normalized)) setEditing(false);
      else setError(true);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  function startRename() {
    setDraft(title);
    setError(false);
    setEditing(true);
  }

  const [issue, setIssue] = useState<
    "sessionMarkError" | "sessionPinLimit" | "sessionMarkBusy"
  >();
  const marks = session?.marks;
  const canManage = !!library && !!marks;
  async function change(action: OrganizationAction) {
    if (!session || !library || saving) return;
    setSaving(true);
    setIssue(undefined);
    try {
      await library.change(session, action);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setIssue(
        code === "desk_busy"
          ? "sessionMarkBusy"
          : code === "desk_limit"
            ? "sessionPinLimit"
            : "sessionMarkError",
      );
    } finally {
      setSaving(false);
    }
  }
  function items(Item: typeof Menu.Item) {
    const actions: OrganizationAction[] = marks?.archived
      ? ["restore"]
      : [
          marks?.pinned ? "unpin" : "pin",
          marks?.favorite ? "unfavorite" : "favorite",
          "archive",
        ];
    return (
      <>
        <Item className="session-context-item" onClick={startRename}>
          <Icon name="compose" size={15} />
          {t("renameConversation")}
        </Item>
        {canManage &&
          actions.map((action) => (
            <Item
              key={action}
              className="session-context-item"
              data-action={action}
              title={
                action === "archive" && archiveBlocked
                  ? t("sessionMarkBusy")
                  : undefined
              }
              disabled={
                saving || managing || (action === "archive" && archiveBlocked)
              }
              onClick={() => void change(action)}
            >
              <Icon
                name={
                  action === "archive"
                    ? "archive"
                    : action === "restore"
                      ? "reconnect"
                      : action.endsWith("pin")
                        ? "pin"
                        : "star"
                }
                size={15}
              />
              {t(`session_${action}`)}
            </Item>
          ))}
      </>
    );
  }
  const trigger = (
    <>
      {children}
      {enabled &&
        (canManage ? (
          <Menu.Root>
            <Menu.Trigger
              className="thread-actions-trigger"
              aria-label={t("conversationActions")}
              title={t("conversationActions")}
              disabled={saving || managing}
            >
              <Icon name="more" size={16} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner sideOffset={4} align="end" collisionPadding={8}>
                <Menu.Popup
                  className="session-context-menu"
                  aria-label={t("conversationActions")}
                >
                  {items(Menu.Item)}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        ) : (
          <Button
            className="thread-actions-trigger"
            aria-label={t("renameConversation")}
            title={t("renameConversation")}
            onClick={startRename}
          >
            <Icon name="compose" size={15} />
          </Button>
        ))}
    </>
  );
  const row =
    enabled && !editing ? (
      <ContextMenu.Root>
        <ContextMenu.Trigger render={<div className="thread-row" />}>
          {trigger}
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Positioner collisionPadding={8}>
            <ContextMenu.Popup
              className="session-context-menu"
              aria-label={t("conversationActions")}
            >
              {items(ContextMenu.Item)}
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    ) : (
      <div className="thread-row">{trigger}</div>
    );

  return (
    <>
      {row}
      {issue && (
        <div role="alert" className="library-error">
          {t(issue)}
          <Button onClick={() => setIssue(undefined)} aria-label={t("close")}>
            <Icon name="close" size={14} />
          </Button>
        </div>
      )}
      {editing && (
        <Modal
          open
          label={t("renameConversationDialog")}
          className="session-rename-dialog"
          initialFocus={input}
          onDismiss={() => setEditing(false)}
        >
          <Form
            noValidate={false}
            className="session-rename-form"
            onSubmit={submit}
          >
            <h2>{t("renameConversationDialog")}</h2>
            <label htmlFor={inputId}>{t("conversationTitleLabel")}</label>
            <Input
              ref={input}
              id={inputId}
              className="session-rename-input"
              value={draft}
              maxLength={160}
              autoComplete="off"
              onChange={(event) => {
                setDraft(event.target.value);
                setError(false);
              }}
            />
            {error && (
              <p className="session-rename-error" role="alert">
                {t("renameConversationFailed")}
              </p>
            )}
            <div className="session-rename-actions">
              <Button
                type="button"
                className="session-rename-cancel"
                disabled={saving}
                onClick={() => setEditing(false)}
              >
                {t("renameConversationCancel")}
              </Button>
              <Button
                type="submit"
                className="session-rename-save"
                disabled={saving}
              >
                {t(
                  saving
                    ? "renameConversationSaving"
                    : "renameConversationSave",
                )}
              </Button>
            </div>
          </Form>
        </Modal>
      )}
    </>
  );
}
