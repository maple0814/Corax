import { parse } from "@babel/parser";
import type { Behavior } from "@corax/protocol";
import { cleanupFallsThrough, record } from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { compoundGuard } from "./compound-guard.js";

function name(v: unknown, level = 0): string {
  if (!record(v) || level > 4) return "unknown";
  if (v.type === "Identifier" && typeof v.name === "string") return v.name;
  if (v.type === "ThisExpression") return "this";
  if (v.type === "MemberExpression" && !v.computed)
    return `${name(v.object, level + 1)}.${name(v.property, level + 1)}`;
  if (v.type === "CallExpression") return name(v.callee, level + 1);
  if (v.type === "UnaryExpression")
    return (v.operator === "!" ? "not." : "") + name(v.argument, level + 1);
  if (v.type === "BinaryExpression") return name(v.left, level + 1);
  return "unknown";
}
function guardName(test: unknown): string {
  if (!record(test)) return "unknown";
  const negated = test.type === "UnaryExpression" && test.operator === "!";
  const operand = negated ? test.argument : test;
  if (record(operand) && operand.type === "AwaitExpression")
    return (negated ? "not." : "") + name(operand.argument);
  return name(test);
}
function safe(s: string) {
  return /^[a-zA-Z_$][\w$.]{0,79}$/.test(s) && redactSensitiveText(s) === s
    ? s
    : "unknown";
}

function protectExits(
  rows: Behavior[],
  start: number,
  owner: string,
  cleanup: boolean,
) {
  for (const row of rows.slice(start)) {
    if (row.from !== owner || row.trap !== undefined) continue;
    if (
      row.kind === "call" ||
      row.kind === "await" ||
      row.kind === "throw" ||
      (cleanup && row.kind === "return")
    )
      row.trap = rows.length;
  }
}

function boundaryLine(block: Record<string, unknown>, edge: "start" | "end") {
  const point = record(block.loc) ? block.loc[edge] : undefined;
  return record(point) ? Number(point.line) : 0;
}

// Only parse syntax. Never follow imports, load a project config, or evaluate user expressions.
export function analyzeSource(
  text: string,
  file: number,
  path: string,
  partial?: () => void,
): Behavior[] {
  if (Buffer.byteLength(text) > 32768) throw new Error("source_limit");
  const program = parse(text, {
    sourceType: "unambiguous",
    plugins: [
      ...(/\.[cm]?tsx?$/i.test(path) ? ["typescript" as const] : []),
      ...(/x$/i.test(path) ? ["jsx" as const] : []),
    ],
    attachComment: false,
  }).program;
  const rows: Behavior[] = [];
  let visited = 0;
  let tryDepth = 0,
    hasCleanup = false;
  const unsupportedCleanup = new Error("source_partial");
  const unsupportedFlow = new Error("source_partial");
  function visit(
    node: unknown,
    owner: string,
    depth: number,
    label?: string,
    awaited = false,
  ) {
    if (!record(node) || typeof node.type !== "string") return;
    if (++visited > 8000 || depth > 32 || rows.length >= 180)
      throw new Error("source_limit");
    const lineOf = (part: Record<string, unknown>) =>
      boundaryLine(part, "start");
    const line = lineOf(node);
    const add = (kind: Behavior["kind"], to: string) => {
      rows.push({ file, line, depth, kind, from: safe(owner), to: safe(to) });
    };
    const condition = (test: unknown): boolean => {
      if (
        record(test) &&
        compoundGuard(test, rows, (operand) => {
          visit(operand, owner, depth);
          const start = record(operand.loc) ? operand.loc.start : undefined;
          rows.push({
            file,
            line: record(start) ? Number(start.line) : line,
            depth,
            kind: "condition",
            from: safe(owner),
            to: safe(guardName(operand)),
          });
        })
      )
        return true;
      partial?.();
      add("condition", "unknown");
      return false;
    };
    switch (node.type) {
      case "VariableDeclaration":
        if (Array.isArray(node.declarations))
          for (const declaration of node.declarations)
            visit(declaration, owner, depth);
        return;
      case "VariableDeclarator": {
        const binding =
          record(node.id) && node.id.type === "Identifier"
            ? name(node.id)
            : undefined;
        if (!binding) partial?.();
        visit(node.init, owner, depth, binding);
        return;
      }
      case "ExportDefaultDeclaration":
        visit(
          node.declaration,
          owner,
          depth,
          record(node.declaration) &&
            node.declaration.type === "ArrowFunctionExpression"
            ? "default"
            : undefined,
        );
        return;
      case "ArrowFunctionExpression":
      case "FunctionExpression":
      case "FunctionDeclaration":
      case "ClassMethod": {
        // Function bodies have their own flow. An inline declaration must
        // neither terminate its parent's path nor imply a call at declaration.
        if (
          depth > 0 ||
          tryDepth > 0 ||
          (!label &&
            (node.type === "ArrowFunctionExpression" ||
              node.type === "FunctionExpression"))
        ) {
          partial?.();
          return;
        }
        const fn = label ?? name(node.id ?? node.key);
        add("entry", fn);
        visit(node.body, fn, depth + 1);
        if (
          node.type === "ArrowFunctionExpression" &&
          record(node.body) &&
          node.body.type !== "BlockStatement"
        ) {
          rows.push({
            file,
            line: lineOf(node.body),
            depth: depth + 1,
            kind: "return",
            from: safe(fn),
            to: safe(name(node.body)),
          });
        }
        return;
      }
      case "IfStatement":
      case "ConditionalExpression": {
        const supported = condition(node.test);
        visit(node.consequent, owner, depth + 1);
        if (node.alternate) {
          add("otherwise", supported ? guardName(node.test) : "unknown");
          visit(node.alternate, owner, depth + 1);
        }
        return;
      }
      case "LogicalExpression": {
        // A nullish test is not a truthiness test.
        if (
          (node.operator !== "&&" && node.operator !== "||") ||
          !record(node.left) ||
          ![
            "Identifier",
            "MemberExpression",
            "CallExpression",
            "AwaitExpression",
            "UnaryExpression",
            "LogicalExpression",
          ].includes(String(node.left.type)) ||
          (node.left.type === "UnaryExpression" && node.left.operator !== "!")
        ) {
          partial?.();
          return;
        }
        const supported = condition(node.left);
        if (node.operator === "||")
          add("otherwise", supported ? guardName(node.left) : "unknown");
        visit(node.right, owner, depth + 1, undefined, awaited);
        return;
      }
      case "OptionalMemberExpression":
      case "OptionalCallExpression":
        partial?.();
        return;
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement":
      case "WhileStatement":
      case "DoWhileStatement":
      case "SwitchStatement":
      case "LabeledStatement":
      case "WithStatement":
        throw unsupportedFlow;
      case "AssignmentExpression":
        if (["&&=", "||=", "??="].includes(String(node.operator))) {
          partial?.();
          return;
        }
        break;
      case "AwaitExpression":
        if (
          record(node.argument) &&
          (node.argument.type === "Identifier" ||
            node.argument.type === "MemberExpression")
        ) {
          visit(node.argument, owner, depth);
          add("await", name(node.argument));
        } else visit(node.argument, owner, depth, undefined, true);
        return;
      case "ArrayExpression":
        if (Array.isArray(node.elements))
          for (const item of node.elements) visit(item, owner, depth);
        return;
      case "ObjectExpression":
        if (Array.isArray(node.properties))
          for (const prop of node.properties) visit(prop, owner, depth);
        return;
      case "ObjectMethod":
      case "ObjectProperty":
        // A method's computed name is evaluated here, but its body is not.
        if (node.computed) visit(node.key, owner, depth);
        if (node.type === "ObjectMethod") partial?.();
        else visit(node.value, owner, depth);
        return;
      case "CallExpression": {
        const target = name(node.callee);
        if (record(node.callee) && node.callee.type === "MemberExpression")
          visit(node.callee.object, owner, depth);
        if (Array.isArray(node.arguments))
          for (const arg of node.arguments) visit(arg, owner, depth);
        add(awaited ? "await" : "call", target);
        return;
      }
      case "ContinueStatement":
      case "BreakStatement":
        if (hasCleanup) throw unsupportedCleanup;
        partial?.();
        return;
      case "TryStatement": {
        const block = node.finalizer;
        if (hasCleanup || (tryDepth && block)) throw unsupportedCleanup;
        tryDepth++;
        hasCleanup = !!block;
        const start = rows.length;
        visit(node.block, owner, depth);
        if (node.handler) {
          protectExits(rows, start, safe(owner), false);
          visit(node.handler, owner, depth);
        }
        if (record(block)) {
          protectExits(rows, start, safe(owner), true);
          const boundary = { file, depth, from: safe(owner), to: "unknown" };
          const opening = rows.length;
          rows.push({ ...boundary, kind: "finally", line: lineOf(block) });
          visit(block, owner, depth + 1);
          if (cleanupFallsThrough(rows.slice(opening)))
            rows.push({
              ...boundary,
              kind: "resume",
              line: boundaryLine(block, "end"),
            });
        }
        tryDepth--;
        hasCleanup = false;
        return;
      }
      case "CatchClause":
        add("catch", name(node.param));
        visit(node.body, owner, depth + 1);
        return;
      case "ReturnStatement":
      case "ThrowStatement":
        visit(node.argument, owner, depth);
        add(
          node.type === "ThrowStatement" ? "throw" : "return",
          name(node.argument),
        );
        return;
    }
    for (const k of [
      "body",
      "declaration",
      "expression",
      "block",
      "handler",
      "finalizer",
      "left",
      "right",
      "argument",
      "init",
      "update",
      "test",
      "cases",
      "consequent",
    ]) {
      const part = node[k];
      if (Array.isArray(part)) {
        for (const child of part) visit(child, owner, depth);
      } else visit(part, owner, depth);
    }
  }
  try {
    visit(program, "module", 0);
  } catch (error) {
    if (error !== unsupportedCleanup && error !== unsupportedFlow) throw error;
    partial?.();
    return [];
  }
  if (rows.length > 180) throw new Error("source_limit");
  return rows;
}
