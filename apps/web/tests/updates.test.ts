import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import type { Socket } from "socket.io-client";
import { watchChatChanges } from "../lib/updates";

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
