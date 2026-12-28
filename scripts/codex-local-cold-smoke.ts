import { runF1 } from "./fixtures/f1-scenario.js";
import { runLocalCold } from "./fixtures/local-cold-scenario.js";

const args = process.argv.slice(2);
const scenario =
  args[0] === "--workflow"
    ? "workflow"
    : args[0] === "--roundtrip"
      ? "roundtrip"
      : "marker";
if (scenario !== "marker") args.shift();
const synthetic = args.length === 1 && args[0] === "--synthetic";
if (
  process.argv[2] === "--f1" &&
  args.length === 2 &&
  (args[1] === "--real" || args[1] === "--synthetic")
) {
  runF1(args[1] === "--real" ? "real" : "synthetic").catch(() => {
    process.exitCode = 1;
  });
} else if (args.length && !synthetic) {
  console.error("local cold invalid arguments");
  process.exitCode = 1;
} else {
  runLocalCold(synthetic ? "synthetic" : "real", scenario).catch(() => {
    process.exitCode = 1;
  });
}
