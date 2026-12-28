// Fixed local code only. Never run a command from model output or a user's workspace.
export const service = (
  v2: boolean,
) => `import {credit, seen} from './store.mjs';
import {notify, queue} from './notify.mjs';
export async function settle(id) {
${v2 ? "  if (seen(id)) return 'duplicate';" : ""}
  credit(id);
  try { await notify(id); } catch (error) { queue(id); }
  return 'ok';
}`;
export const paymentFiles = (v2 = false) => ({
  "entry.mjs": `import {settle} from './service.mjs';
export async function callback(id, valid) {
  if (!valid) throw new Error('invalid');
  return await settle(id);
}`,
  "service.mjs": service(v2),
  "store.mjs": `export const entries = [];
export function seen(id) { return entries.includes(id); }
export function credit(id) { entries.push(id); }`,
  "notify.mjs": `export async function notify(id) { return id; }
export function queue(id) { throw new Error('untested'); }`,
  "payment.test.mjs": `import test from 'node:test';
import assert from 'node:assert/strict';
import {callback} from './entry.mjs';
import {entries} from './store.mjs';
test('signature',async()=>{await assert.rejects(callback('bad',false),/invalid/);assert.equal(entries.length,0);});
test('first',async()=>{assert.equal(await callback('one',true),'ok');assert.deepEqual(entries,['one']);});
test('duplicate',async()=>{assert.equal(await callback('one',true),'duplicate');assert.deepEqual(entries,['one']);});
`,
});
export const paymentFailureFiles = (v2 = false) => ({
  ...paymentFiles(v2),
  "notify.mjs": `export const queued = [];
export async function notify(id) { throw new Error('notify'); }
export function queue(id) { queued.push(id); }`,
  "payment.test.mjs": `import test from 'node:test';
import assert from 'node:assert/strict';
import {callback} from './entry.mjs';
import {entries} from './store.mjs';
import {queued} from './notify.mjs';
test('signature',async()=>{await assert.rejects(callback('bad',false),/invalid/);assert.equal(entries.length,0);});
test('first',async()=>{assert.equal(await callback('one',true),'ok');assert.deepEqual(entries,['one']);});
test('duplicate',async()=>{assert.equal(await callback('one',true),'duplicate');assert.deepEqual(entries,['one']);});
test('notify failure queues once',async()=>{assert.equal(await callback('notify-failure',true),'ok');assert.equal(entries.filter(id=>id==='notify-failure').length,1);assert.equal(queued.filter(id=>id==='notify-failure').length,1);${v2 ? "assert.equal(await callback('notify-failure',true),'duplicate');assert.equal(entries.filter(id=>id==='notify-failure').length,1);assert.equal(queued.filter(id=>id==='notify-failure').length,1);" : ""}});`,
});
