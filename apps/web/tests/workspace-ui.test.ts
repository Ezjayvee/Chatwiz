import assert from "node:assert/strict";
import test from "node:test";
import { continuesGroup, conversationTitle, directFromInbox, mergeMessages, type Conversation } from "../lib/chat-view";
import { clusterPoints } from "../lib/map-clusters";

const first = { id: "a", body: "Test", createdAt: "2026-12-23T15:54:00Z", sender: { handle: "member" } };

test("Posts and Messages use the peer's name for direct chats and the group name for groups", () => {
  const viewer = { handle: "me", profile: null, owner: false };
  const peer = { ...viewer, handle: "lia", profile: { displayName: "Lia Santos" } };
  const chat: Conversation = {
    id: "a", name: null, members: [viewer, peer], memberCount: 2,
    official: false, canPost: true, joined: true, canManage: false
  };
  assert.equal(conversationTitle(chat, "me"), "Lia Santos");
  assert.equal(conversationTitle(chat, "lia"), "@me");
  assert.equal(conversationTitle({ ...chat, members: [viewer] }, "me"), "Deleted account");
  assert.equal(conversationTitle({ ...chat, name: "Project team", members: [] }, "me"), "Project team");
  assert.equal(directFromInbox([chat], "a"), chat);
  assert.equal(directFromInbox([chat], "other"), undefined);
  assert.equal(directFromInbox([{ ...chat, name: "Team" }], "a"), undefined);
  assert.equal(directFromInbox([{ ...chat, joined: false }], "a"), undefined);
  assert.equal(directFromInbox([{ ...chat, members: [] }], "a"), undefined);
});

test("message groups respect sender, five-minute limit and midnight in Manila", () => {
  const last = { ...first, id: "b", createdAt: "2026-12-23T15:59:00Z" };
  assert.equal(continuesGroup(undefined, first), false);
  assert.equal(continuesGroup(first, last), true);
  assert.equal(continuesGroup(first, { ...last, sender: { handle: "other" } }), false);
  assert.equal(continuesGroup(first, { ...last, createdAt: "2026-12-23T15:59:01Z" }), false);
  assert.equal(continuesGroup(last, { ...last, createdAt: "2026-12-23T16:00:00Z" }), false);
});

test("history, send acknowledgement and socket refresh merge by server id even for equal bodies", () => {
  const next = { ...first, id: "b" };
  assert.deepEqual(mergeMessages([next], [first], [next, first]), [first, next]);
});

test("location clusters include adjacent grid cells, separate at zoom and keep identical positions together", () => {
  const points = [{ x: 47, y: 0 }, { x: 49, y: 0 }, { x: 49, y: 0 }, { x: 200, y: 0 }];
  assert.deepEqual(clusterPoints([], point => point), []);
  assert.deepEqual(clusterPoints(points, point => point).map(group => group.length), [3, 1]);
  const zoomed = clusterPoints(points, point => ({ x: point.x * 32, y: point.y * 32 }));
  assert.deepEqual(zoomed.map(group => group.length), [1, 2, 1]);
  assert.deepEqual(zoomed.flat(), points);
});
