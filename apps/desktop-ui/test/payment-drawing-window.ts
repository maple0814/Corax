import type { Implementation, DiagramView } from "@corax/protocol";

export function verifyPaymentReceipt(seq: number, code: number) {
  const body = document.querySelector<HTMLElement>(
    ".implementation-panel",
  )?.innerText;
  if (
    !body?.includes("本轮测试命令回执 · 未验证版本和分支覆盖") ||
    !body.includes("静态代码证据 · 不代表实际调用顺序或测试通过。") ||
    !body.includes(`#${seq} · payment.test.mjs · 退出码 ${code}`)
  )
    throw new Error("payment_evidence_limits");
}

export async function verifyPaymentTrace(
  n: number,
  wait: (name: string, condition: () => unknown) => Promise<void>,
) {
  const trace = () =>
    document.querySelector<HTMLDetailsElement>(
      ".implementation-panel .diagram-test-trace",
    );
  const expected =
    n === 1
      ? "#6 · payment.test.mjs · 退出码 1"
      : "#15 · payment.test.mjs · 退出码 0";
  if (trace()?.querySelector("summary")?.textContent !== expected)
    throw Error("payment_trace_receipt");
  if (!trace()!.open) trace()!.querySelector("summary")!.click();
  await wait(
    "payment_trace_command",
    () =>
      trace()?.open &&
      trace()?.innerText.includes("node --test payment.test.mjs"),
  );
  if (
    !trace()?.innerText.includes(`测试命令 · test-${n}`) ||
    !trace()?.innerText.includes("未保留命令输出。") ||
    trace()?.innerText.includes(`test-${3 - n}`)
  )
    throw Error("payment_trace_turn");
  trace()!.querySelector("summary")!.click();
  await wait("payment_trace_close", () => !trace()?.open);
}

// Read the WebView's actual path endpoints. Do not call the production layout
// or infer arrows from DOM order, model names, or neighboring source lines.
export function verifyPaymentDrawing(
  report: Implementation,
  view: DiagramView,
) {
  const graph = document.querySelector<SVGSVGElement>(".diagram-scroll svg")!;
  const all = <T extends Element>(selector: string) => [
    ...graph.querySelectorAll<T>(selector),
  ];
  const arrows = all<SVGPathElement>("g > path[marker-end]");
  const captions = [...document.querySelectorAll(".diagram-list button")].map(
    (b) => b.textContent!,
  );
  const boxes = all<SVGRectElement>("g > rect");
  const lanes = all<SVGTextElement>('g > text[y="24"]');
  const sequence = view === "sequence";
  const v2 = report.actions.length === 23;
  const check = (ok: boolean, reason: string) => {
    if (!ok) throw new Error(reason);
  };
  const eq = (seen: string[], wanted: string[], reason: string) =>
    check(JSON.stringify(seen) === JSON.stringify(wanted), reason);
  const names = [
    "调用方",
    "callback",
    "F1 · settle",
    "F2 · settle",
    ...(v2 ? ["F2 · seen"] : []),
    "F2 · credit",
    "F2 · notify",
    "F2 · queue",
    v2 ? "F3 · seen" : "seen",
    "entries.includes",
    "F3 · credit",
    "entries.push",
    "F4 · notify",
    "F4 · queue",
  ];
  eq(
    lanes.map((l) => l.textContent!),
    sequence ? names : [],
    "payment_lanes",
  );
  const labels: Record<string, string> = {
    entry: "入口",
    condition: "条件",
    call: "调用",
    await: "等待",
    catch: "捕获",
    throw: "抛出",
    return: "返回",
  };
  check(captions.length === report.actions.length, "payment_row_count");
  const nodes = sequence ? arrows : boxes;
  check(nodes.length === captions.length, "payment_node_count");
  for (const [i, a] of report.actions.entries()) {
    const title =
      "#" +
      (i + 1) +
      " · " +
      labels[a.kind] +
      " " +
      (a.to === "unknown" ? a.from : a.to);
    const prefix =
      title + " · " + a.from + " · " + report.files[a.file].path + ":" + a.line;
    check(
      captions[i].split(" · ").slice(0, 4).join(" · ") === prefix &&
        nodes[i].nextElementSibling?.textContent === title.slice(0, 26),
      "payment_node_label",
    );
  }
  const locate = (point: DOMPoint) => {
    const x = Math.round(point.x),
      y = Math.round(point.y);
    if (sequence) return lanes.findIndex((l) => l.x.baseVal[0].value === x);
    return boxes.findIndex((box) => {
      const b = box.getBBox();
      return (
        (x === b.x + b.width && y === b.y + b.height / 2) ||
        (x === b.x + b.width / 2 && (y === b.y || y === b.y + b.height))
      );
    });
  };
  const actual = arrows.map((a) => {
    const from = locate(a.getPointAtLength(0)),
      to = locate(a.getPointAtLength(a.getTotalLength()));
    const dashed = a.getAttribute("stroke-dasharray") === "5 3";
    const label = a.nextElementSibling!.textContent!;
    check(from >= 0 && to >= 0, "payment_unattached_arrow");
    if (sequence) return from + (dashed ? "<" : ">") + to;
    check(dashed === (label === "异常"), "payment_error_line");
    return String(from + 1) + label + (to + 1);
  });
  if (sequence) {
    // '<' denotes a dashed reply. The endpoints are always in source-to-target order.
    const calls =
      "0>1 1>1 1<0 1>2 1<0 0>3 " +
      (v2
        ? "3>4 3>3 3<0 3>5 3>6 3>3 3>7 3<0 0>8 8>9 8<0 0>10 10>11 0>12 12<0 0>13 13<0"
        : "3>4 3>5 3>3 3>6 3<0 0>7 7>8 7<0 0>9 9>10 0>11 11<0 0>12 12<0");
    eq(actual, calls.split(" "), "payment_sequence_routes");
  } else {
    const flow =
      "1继续2 2是3 2否4 4继续5 6继续7 7继续8 " +
      (v2
        ? "8是9 8否10 10继续11 11异常12 11继续14 12继续13 13继续14 15继续16 16继续17 18继续19 20继续21 22继续23"
        : "8异常9 8继续11 9继续10 10继续11 12继续13 13继续14 15继续16 17继续18 19继续20");
    eq(actual, flow.split(" "), "payment_flow_routes");
    const exits = captions.flatMap((text, i) =>
      [...text.matchAll(/ · (继续|是|否|异常) → #(\d+)/g)].map(
        (m) => String(i + 1) + m[1] + m[2],
      ),
    );
    eq(exits, actual, "payment_flow_text");
  }
}
