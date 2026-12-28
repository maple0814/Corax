import { useRender } from "@base-ui/react/use-render";
import type { ComponentProps } from "react";
export function Link({ ref, ...props }: ComponentProps<"a">) {
  return useRender({ defaultTagName: "a", ref, props });
}
