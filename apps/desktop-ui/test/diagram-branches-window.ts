import { isImplementation } from "@corax/protocol";

// Check the rendered text bounds and arrowheads independently of the layout.
export async function verifyJoinedBranches(
  report: unknown,
  wait: (phase: string, check: () => unknown) => Promise<void>,
) {
  if (
    !import.meta.env.DEV ||
    import.meta.env.VITE_CORAX_WINDOW_TEST !== "1" ||
    !isImplementation(report)
  )
    throw Error("branch_scope");
  const end = report.actions.findIndex(
    (a) => a.to === "finish" && a.kind === "call",
  );
  const box = document.querySelectorAll<SVGRectElement>(
    ".diagram-scroll g rect",
  )[end];
  const button = document.querySelectorAll<HTMLButtonElement>(
    ".diagram-list button",
  )[end - 1];
  if (
    !box ||
    !button ||
    report.actions[end - 1].kind !== "condition" ||
    !button.textContent?.includes(`是 → #${end + 1} · 否 → #${end + 1}`)
  )
    throw Error("branch_outcomes");
  button.click();
  await wait(
    "branch_focus",
    () => button.getAttribute("aria-pressed") === "true",
  );
  const edges = [
    ...document.querySelectorAll<SVGPathElement>(
      ".diagram-scroll g.selected path[marker-end]",
    ),
  ];
  const labels = edges.map((edge) => edge.nextElementSibling!);
  const captions = labels.map((label) => label.textContent);
  if (
    labels.length !== 2 ||
    !captions.includes("是") ||
    !captions.includes("否")
  )
    throw Error("branch_labels");
  const [a, b] = labels.map((label) => label.getBoundingClientRect());
  if (
    !a.width ||
    !b.width ||
    !(
      a.right < b.left ||
      b.right < a.left ||
      a.bottom < b.top ||
      b.bottom < a.top
    )
  )
    throw Error("branch_overlap");
  const target = box.getBBox();
  const ports = edges.map((edge) => {
    const p = edge.getPointAtLength(edge.getTotalLength());
    if (
      Math.round(p.x) === target.x + target.width / 2 &&
      Math.round(p.y) === target.y
    )
      return "top";
    if (
      Math.round(p.x) === target.x + target.width &&
      Math.round(p.y) === target.y + target.height / 2
    )
      return "right";
    throw Error("branch_endpoint");
  });
  if (new Set(ports).size !== 2) throw Error("branch_same_port");
}
