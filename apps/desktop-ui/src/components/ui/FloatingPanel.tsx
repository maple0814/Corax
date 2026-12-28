import { Popover } from "@base-ui/react/popover";
import type { ReactNode, RefObject } from "react";
export function FloatingPanel({
  label,
  children,
  className,
  container,
  side = "bottom",
  align = "end",
  onClick,
}: {
  label: string;
  children: ReactNode;
  className: string;
  container: RefObject<HTMLDivElement | null>;
  side?: "top" | "bottom";
  align?: "start" | "end";
  onClick?: () => void;
}) {
  return (
    <Popover.Portal container={container}>
      <Popover.Positioner
        className="ui-positioner"
        side={side}
        sideOffset={5}
        align={align}
        collisionPadding={8}
      >
        <Popover.Popup
          className={"floating-menu " + className}
          aria-label={label}
          onClick={onClick}
        >
          {children}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  );
}
