import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Text } from "../../app/workbench.js";

const labels = {
  temporary: ["storageTemporary", "storageTemporaryDetail"],
  persistent: ["storagePersistent", "storagePersistentDetail"],
  legacy: ["storageLegacy", "storageLegacyDetail"],
  unknown: ["storageUnknown", "storageUnknownDetail"],
} as const;

export function NativeStorage({
  conversation,
  t,
}: {
  conversation: ConversationUiState;
  t: Text;
}) {
  const {
    sessionId,
    threadId,
    selectionBlocked,
    rebuildPending,
    nativePersistence,
  } = conversation;
  if (conversation.continuation === "local")
    return (
      <span title={t("localHistoryDetail")}>{t("localConversationLabel")}</span>
    );
  if (!sessionId || !threadId || selectionBlocked || rebuildPending)
    return null;
  const [title, detail] = labels[nativePersistence ?? "unknown"];
  return (
    <Disclosure
      className="native-storage"
      key={JSON.stringify([sessionId, threadId, title])}
    >
      <DisclosureTitle>{t(title)}</DisclosureTitle>
      <p>{t(detail)}</p>
    </Disclosure>
  );
}
