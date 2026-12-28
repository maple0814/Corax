import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { outputs } from "./paired-api.js";

// Only fixed, reviewed source strings may reach the isolated process. The
// caller checks both on-disk artifacts and their registered identities first.
const guardV1 = "export function shouldCredit(seen) { return !seen; }";
export const guardV2 = `export function shouldCredit(seen, claimed) {
  if (seen) return false;
  if (!claimed) return false;
  return true;
}`;
const notify = "export function shouldNotify(credited) { return credited; }";

// Both deliveries read before either attempts to claim the ID. The single
// synchronous set operation models a store's atomic insert-if-absent.
const exercise = `
function project(failNotify) {
  const claims = new Set(), entries = [], attempts = [], delivered = [], queued = [];
  async function send(id) {
    attempts.push(id);
    await Promise.resolve();
    if (failNotify) throw new Error('offline');
    delivered.push(id);
  }
  function claim(id) {
    if (claims.has(id)) return false;
    claims.add(id);
    return true;
  }
  async function settle(id) {
    const seen = entries.includes(id);
    await Promise.resolve();
    const credited = shouldCredit(seen, claim(id));
    if (credited) entries.push(id);
    if (shouldNotify(credited)) {
      try { await send(id); } catch { queued.push(id); }
    }
    return credited ? 'ok' : 'duplicate';
  }
  async function callback(id, valid = true) {
    if (!valid) return 'invalid';
    return settle(id);
  }
  return { callback, record: () => [[...claims], entries, attempts, delivered, queued] };
}
const results = {};
for (const key of ['invalid', 'first', 'serial', 'different', 'race', 'failure', 'failureRace']) {
  const {callback,record} = project(key.startsWith('failure'));
  let replies;
  if (key === 'invalid') replies = [await callback('a',false)];
  else if (key === 'first') replies = [await callback('a')];
  else if (key === 'serial' || key === 'failure') replies = [await callback('a'),await callback('a')];
  else replies = await Promise.all([callback('a'),callback(key === 'different' ? 'b' : 'a')]);
  results[key] = [replies,...record()];
}
console.log(JSON.stringify(results));`;

export function verifyPairedPayment(v2: boolean) {
  assert.deepEqual(outputs, [
    { path: "guard.js", text: guardV1 },
    { path: "notify.js", text: notify },
  ]);
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      [v2 ? guardV2 : guardV1, notify, exercise].join("\n"),
    ],
    { env: {}, encoding: "utf8", timeout: 5000, maxBuffer: 8192 },
  );
  const once = ["a"],
    twice = ["a", "a"],
    separate = ["a", "b"];
  const accepted = ["ok", "duplicate"],
    repeated = ["ok", "ok"];
  const serial = [accepted, once, once, once, once, []];
  const failure = [accepted, once, once, once, [], once];
  const actual: unknown = JSON.parse(output);
  assert.deepEqual(actual, {
    invalid: [["invalid"], [], [], [], [], []],
    first: [["ok"], once, once, once, once, []],
    serial,
    different: [repeated, separate, separate, separate, separate, []],
    race: v2 ? serial : [repeated, once, twice, twice, twice, []],
    failure,
    failureRace: v2 ? failure : [repeated, once, twice, twice, [], twice],
  });
  console.log("paired payment", v2 ? "V2" : "V1", {
    cases: 7,
    concurrentCredits: actual.race[2].length,
    concurrentNotifications: actual.race[3].length,
    concurrentQueued: actual.failureRace[5].length,
  });
}
