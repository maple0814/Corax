import { Collapsible } from "@base-ui/react/collapsible";
import { useState, type ComponentProps } from "react";
// Keep the document's open attribute in sync with restored reading positions.
export function Disclosure({
  open = false,
  children,
  onToggle,
  ...props
}: ComponentProps<"details">) {
  const [expanded, setExpanded] = useState(open);
  const [initial, setInitial] = useState(open);
  if (initial !== open) {
    setInitial(open);
    setExpanded(open);
  }
  return (
    <Collapsible.Root
      open={expanded}
      onOpenChange={setExpanded}
      render={
        <details
          {...props}
          open={expanded}
          onToggle={(e) => {
            setExpanded(e.currentTarget.open);
            onToggle?.(e);
          }}
        />
      }
    >
      {children}
    </Collapsible.Root>
  );
}
export function DisclosureTitle(props: ComponentProps<"summary">) {
  return (
    <Collapsible.Trigger
      nativeButton={false}
      render={<summary {...props} />}
      onClick={(event) => event.preventDefault()}
    />
  );
}
