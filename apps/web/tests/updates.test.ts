import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import type { Socket } from "socket.io-client";
import { watchChatChanges, watchResume } from "../lib/updates";

test("tab resume combines duplicate events and cancels work while hidden or unmounted", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const tab = Object.assign(new EventTarget(), { hidden: false });
  Object.assign(globalThis, { window: tab, document: tab });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });
  let calls = 0;
  const stop = watchResume(() => { calls++; });
  for (const name of ["focus", "online", "visibilitychange"]) tab.dispatchEvent(new Event(name));
  t.mock.timers.tick(100);
  assert.equal(calls, 1);
  tab.hidden = true;
  tab.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(100);
  tab.hidden = false;
  tab.dispatchEvent(new Event("focus"));
  stop();
  t.mock.timers.tick(100);
  assert.equal(calls, 1);
});

test("chat bursts refresh once per window and keep every affected conversation", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const events = new EventEmitter();
  const batches: { ids: string[]; roster: boolean }[] = [];
  const stop = watchChatChanges(events as unknown as Socket, (ids, roster) => {
    batches.push({ ids: [...ids], roster });
  });
  for (const conversationId of ["admin", "project", "admin"]) {
    events.emit("message:created", { conversationId });
  }
  assert.equal(batches.length, 0);
  t.mock.timers.tick(120);
  assert.deepEqual(batches, [{ ids: ["admin", "project"], roster: false }]);
  events.emit("chat:changed", { conversationId: "project" });
  events.emit("message:created", { conversationId: "admin" });
  t.mock.timers.tick(120);
  assert.deepEqual(batches[1], { ids: ["admin"], roster: true });
  events.emit("message:created", { conversationId: "pending" });
  stop?.();
  events.emit("chat:changed");
  t.mock.timers.tick(120);
  assert.equal(batches.length, 2);
  assert.equal(events.listenerCount("chat:changed"), 0);
  assert.equal(events.listenerCount("message:created"), 0);
});
