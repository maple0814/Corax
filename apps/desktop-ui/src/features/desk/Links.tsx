import { Button } from "@base-ui/react/button";
import type { ReactNode } from "react";
import type { Localized } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { useDesk } from "./use-desk.js";
import { panels, resourceTitle, surface, type Resource } from "./resources.js";

export function ResourceLink({
  to,
  t,
  children,
}: Localized & { to?: Resource; children?: ReactNode }) {
  const desk = useDesk();
  if (!desk || !to) return null;
  const title = resourceTitle(to, t);
  return (
    <Button
      type="button"
      className="desk-link"
      title={title}
      onClick={() => desk.navigate(to)}
    >
      <Icon name={panels[surface(to)][0]} size={14} />
      <span>{children ?? title}</span>
      <Icon name="right" size={12} />
    </Button>
  );
}
