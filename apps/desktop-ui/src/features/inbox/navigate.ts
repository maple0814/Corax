import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { Item } from "./items.js";
type Project = ProjectNavigation["rows"][number];
function selected(row: Project, item: Item) {
  return row.selectedId === item.id && row.selectedThread === item.thread;
}
export function blocked(row: Project, item: Item) {
  return (
    !row.ready || (!selected(row, item) && (row.busy || row.sessionPage.busy))
  );
}
export function openItem(
  projects: ProjectNavigation,
  row: Project,
  item: Item,
  onChoose?: () => void,
) {
  if (
    projects.pending ||
    blocked(row, item) ||
    (item.expires !== undefined && item.expires <= Date.now())
  )
    return;
  onChoose?.();
  projects.setVisit?.();
  projects.goToInbox?.({ ...item, key: row.key, path: row.path });
  if (selected(row, item)) projects.activate(row.key);
  else projects.selectSession(row.key, item.id, item.thread);
}
