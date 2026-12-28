import { nativeRestartScenario } from "./fixtures/native-restart-scenario.js";

const synthetic =
  process.argv.length === 3 && process.argv[2] === "--synthetic";
if (
  !(synthetic || process.argv.length === 2) ||
  process.platform !== "darwin"
) {
  console.error("native restart unsupported arguments or platform");
  process.exitCode = 1;
} else {
  nativeRestartScenario(synthetic ? "synthetic" : "real").catch(() => {
    process.exitCode = 1;
  });
}
