import { useEffect, useState } from "react";
import {
  discoveryKey,
  discoveryTypes,
  type DiscoveryType,
  type DeskResult,
} from "@corax/protocol";
import type { CallDesk } from "../composer/desk-client.js";

type Inventory = Extract<DeskResult, { kind: "discover" }>;
export function useInventory(
  call: CallDesk | undefined,
  disabled: DiscoveryType[],
  category?: DiscoveryType,
) {
  const [revision, refresh] = useState(0);
  const [inventory, setInventory] = useState<Inventory | "failed">();
  const off = category
    ? disabled.includes(category)
    : disabled.length === discoveryTypes.length;
  useEffect(() => {
    setInventory(undefined);
    if (!call || off) return;
    let current = true;
    const types = category
      ? [category]
      : discoveryTypes.filter((type) => !disabled.includes(type));
    void call({ kind: "discover", types })
      .then((result) => {
        if (current)
          setInventory({
            ...result,
            items: result.items.filter((item) => types.includes(item.type)),
          });
      })
      .catch(() => {
        if (current) setInventory("failed");
      });
    return () => {
      current = false;
    };
  }, [call, category, disabled, off, revision]);
  return {
    inventory: call && !off ? inventory : undefined,
    off,
    reload: () => refresh((value) => value + 1),
  };
}

export function inventoryKey(item: Inventory["items"][number]) {
  return item.key ?? discoveryKey(item);
}
