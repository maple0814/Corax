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
  keepEditorFocus,
  fixedSide,
  testId,
}: {
  label: string;
  children: ReactNode;
  className: string;
  container: RefObject<HTMLDivElement | null>;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  keepEditorFocus?: boolean;
  fixedSide?: boolean;
  onClick?: () => void;
  testId?: string;
}) {
  return (
    <Popover.Portal container={container}>
      <Popover.Positioner
        className="ui-positioner"
        side={side}
        sideOffset={5}
        align={align}
        collisionPadding={8}
        collisionAvoidance={fixedSide ? { side: "none" } : undefined}
      >
        <Popover.Popup
          className={"floating-menu " + className}
          data-testid={testId}
          aria-label={label}
          initialFocus={keepEditorFocus ? false : undefined}
          finalFocus={keepEditorFocus ? false : undefined}
          onClick={onClick}
        >
          {children}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  );
}
