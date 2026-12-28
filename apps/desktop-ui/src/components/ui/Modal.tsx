import { Dialog } from "@base-ui/react/dialog";
import {
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type ReactNode,
} from "react";
import { composingKey } from "../../features/preferences/keyboard.js";
import { useModalBackground } from "./ModalBackground.js";
import "./controls.css";

type Props = {
  label: string;
  className: string;
  children: ReactNode;
  onDismiss?: () => void;
};
export type ModalHandle = {
  showModal: () => void;
  close: () => void;
  readonly open: boolean;
  readonly isConnected: boolean;
};
export function Modal({
  open,
  label,
  className,
  children,
  onDismiss,
  keepMounted,
  initialFocus,
  finalFocus,
}: Props & {
  open: boolean;
  keepMounted?: boolean;
  initialFocus?: Dialog.Popup.Props["initialFocus"];
  finalFocus?: Dialog.Popup.Props["finalFocus"];
}) {
  useModalBackground(open);
  return (
    <Dialog.Root
      open={open}
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (next) return;
        const event = details.event;
        if (
          event instanceof KeyboardEvent &&
          (composingKey(event) || event.repeat)
        ) {
          details.cancel();
          return;
        }
        onDismiss?.();
      }}
    >
      <Dialog.Portal keepMounted={keepMounted}>
        <Dialog.Backdrop className="ui-backdrop" />
        <Dialog.Popup
          initialFocus={initialFocus}
          finalFocus={finalFocus}
          className={className}
          render={<dialog open={open} />}
          aria-label={label}
        >
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
// The command palette and native history may be opened by a shortcut or an async operation.
export function ActionModal({
  ref,
  onDismiss,
  ...props
}: Props & { ref: Ref<ModalHandle> }) {
  const [open, setOpen] = useState(false);
  const active = useRef(false);
  const anchor = useRef<HTMLSpanElement>(null);
  function change(next: boolean) {
    active.current = next;
    setOpen(next);
  }
  useImperativeHandle(
    ref,
    () => ({
      showModal: () => change(true),
      close: () => change(false),
      get open() {
        return active.current;
      },
      get isConnected() {
        return !!anchor.current?.isConnected;
      },
    }),
    [],
  );
  return (
    <>
      <span hidden ref={anchor} />
      <Modal
        {...props}
        open={open}
        keepMounted
        onDismiss={onDismiss ?? (() => change(false))}
      />
    </>
  );
}
