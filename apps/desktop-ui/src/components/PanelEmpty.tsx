import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon.js";

export function PanelEmpty({
  icon,
  children,
}: {
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <div className="work-panel-empty" role="status">
      <span className="work-panel-empty-icon">
        <Icon name={icon} size={17} />
      </span>
      <p>{children}</p>
    </div>
  );
}
