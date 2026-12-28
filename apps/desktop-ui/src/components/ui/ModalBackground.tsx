import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";

type Isolation = {
  element: HTMLElement;
  count: number;
  wasInert: boolean;
  returnTo?: HTMLElement;
  generation: number;
};
const Background = createContext<Isolation | null>(null);

// Dialogs and their menus live in portals outside the workbench. Tab guards
// alone do not prevent a background control from taking focus via focus().
export function ModalBackground({
  element,
  children,
}: {
  element: HTMLElement;
  children: ReactNode;
}) {
  const scope = useRef<Isolation>({
    element,
    count: 0,
    wasInert: false,
    generation: 0,
  });
  return <Background value={scope.current}>{children}</Background>;
}

export function useModalBackground(open: boolean) {
  const scope = useContext(Background);
  useLayoutEffect(() => {
    if (!open || !scope) return;
    if (scope.count++ === 0) {
      scope.generation++;
      const active = scope.element.ownerDocument.activeElement;
      scope.returnTo =
        active instanceof HTMLElement && scope.element.contains(active)
          ? active
          : undefined;
      scope.wasInert = scope.element.inert;
      scope.element.inert = true;
    }
    return () => {
      if (--scope.count !== 0) return;
      scope.element.inert = scope.wasInert;
      const target = scope.returnTo;
      const generation = scope.generation;
      scope.returnTo = undefined;
      if (!target || scope.wasInert) return;
      // A covered WebView can suspend the portal's return-focus work. Give
      // explicit focus (for example, a command filling the composer) priority.
      queueMicrotask(() => {
        const doc = scope.element.ownerDocument;
        const active = doc.activeElement;
        if (
          generation === scope.generation &&
          scope.count === 0 &&
          (active === doc.body || active?.closest("dialog:not([open])")) &&
          target.isConnected &&
          scope.element.contains(target) &&
          !target.closest("[inert], [hidden]") &&
          !target.matches(":disabled")
        )
          target.focus({ preventScroll: true });
      });
    };
  }, [open, scope]);
}
