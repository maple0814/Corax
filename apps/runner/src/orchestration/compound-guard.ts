import { record, type Behavior } from "@corax/protocol";

type Syntax = Record<string, unknown>;
type Term = { node: Syntax; yes?: number; no?: number };
type Exits = { yes: number[]; no: number[] };

function reference(node: unknown, depth = 0): boolean {
  if (!record(node) || depth > 4) return false;
  return (
    node.type === "Identifier" ||
    node.type === "ThisExpression" ||
    (node.type === "MemberExpression" &&
      !node.computed &&
      reference(node.object, depth + 1) &&
      record(node.property) &&
      node.property.type === "Identifier")
  );
}

function leaf(node: unknown): boolean {
  if (reference(node)) return true;
  if (record(node) && node.type === "AwaitExpression") node = node.argument;
  return (
    record(node) &&
    node.type === "CallExpression" &&
    reference(node.callee) &&
    Array.isArray(node.arguments) &&
    node.arguments.every(
      (arg) =>
        reference(arg) ||
        (record(arg) &&
          [
            "StringLiteral",
            "NumericLiteral",
            "BooleanLiteral",
            "NullLiteral",
          ].includes(String(arg.type))),
    )
  );
}

// Resolve short-circuit destinations before emitting anything. Each operand
// has one fall-through edge; the other evaluates a later operand or takes the
// final condition's exit directly. Neither branch body is copied.
export function compoundGuard(
  test: Syntax,
  rows: Behavior[],
  emit: (operand: Syntax) => void,
) {
  const terms: Term[] = [];
  function collect(node: unknown, level: number): Exits | undefined {
    if (!record(node)) return;
    if (level > 32 || terms.length >= 180) throw new Error("source_limit");
    if (node.type === "LogicalExpression") {
      if (node.operator !== "&&" && node.operator !== "||") return;
      const left = collect(node.left, level + 1);
      if (!left) return;
      const next = terms.length;
      const right = collect(node.right, level + 1);
      if (!right) return;
      if (node.operator === "&&") {
        for (const i of left.yes) terms[i].yes = next;
        return { yes: right.yes, no: [...left.no, ...right.no] };
      }
      for (const i of left.no) terms[i].no = next;
      return { no: right.no, yes: [...left.yes, ...right.yes] };
    }
    if (
      !leaf(node) &&
      !(
        node.type === "UnaryExpression" &&
        node.operator === "!" &&
        leaf(node.argument)
      )
    )
      return;
    const i = terms.push({ node }) - 1;
    return { yes: [i], no: [i] };
  }
  if (!collect(test, 0)) return false;
  const positions = terms.map(({ node }) => {
    const start = rows.length;
    emit(node);
    return { start, condition: rows.length - 1 };
  });
  const last = positions.at(-1)!.condition;
  for (const [i, term] of terms.slice(0, -1).entries()) {
    const when = term.yes === i + 1 ? "no" : "yes";
    const next = term[when];
    const index = positions[i].condition;
    rows[index].shortcut = {
      when,
      mode: next === undefined ? "result" : "evaluate",
      offset: (next === undefined ? last : positions[next].start) - index,
    };
  }
  return true;
}
