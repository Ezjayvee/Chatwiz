import assert from "node:assert/strict";
import sharp from "sharp";
import type { Call } from "./workspace.integration";

export async function checkAnnouncements(call: Call, path: string, admin: string, member: string) {
  const posts = path + "/posts";
  const uploads = path + "/attachments";
  const input = { title: "Schedule change", body: "**Today** at 10" };
  await call("", posts, "GET", undefined, 401);
  await call(member, posts, "POST", input, 403);
  await call(member, uploads, "POST", Buffer.from("x"), 403, "test.png");
  await call(admin, uploads, "POST", Buffer.from("test"), 400, "test.txt");
  await call(admin, uploads, "POST", Buffer.from("test"), 400, "test.png");
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: "green" } }).png().toBuffer();
  const file = await (await call(admin, uploads, "POST", image, 201, "test.png")).json();
  await call(member, uploads + "/" + file.id, "GET", undefined, 404);
  assert.equal(file.altText, null);
  const description = { id: file.id, altText: "Schedule for the morning shift" };
  const post = await (await call(admin, posts, "POST", {
    ...input, attachments: [file.id], imageDescriptions: [description]
  }, 201)).json();
  assert.equal(post.attachments[0].altText, description.altText);
  const url = posts + "/" + post.id;
  const decorative = { imageDescriptions: [{ id: file.id, altText: "" }] };
  await call(member, url, "PATCH", decorative, 403);
  await call(admin, url, "PATCH", { imageDescriptions: [description, description] }, 400);
  for (const altText of [" ", "a".repeat(301), null]) {
    await call(admin, url, "PATCH", { imageDescriptions: [{ id: file.id, altText }] }, 400);
  }
  await call(admin, posts, "POST", { ...input, ...decorative }, 400);
  assert.equal((await (await call(member, url)).json()).attachments[0].altText, description.altText);
  await call(admin, url, "PATCH", decorative);
  assert.equal((await (await call(member, url)).json()).attachments[0].altText, "");
  await call(admin, posts, "POST", { ...input, attachments: [file.id] }, 400);
  assert.equal((await call(member, uploads + "/" + file.id)).headers.get("content-type"), "image/webp");
  await call(member, url, "PATCH", input, 403);
  await call(member, url, "DELETE", undefined, 403);
  await call(member, url + "/comments", "POST", { body: "test" }, 404);
  await call(member, url + "/reaction", "PUT", { kind: "LIKE" }, 204);
  assert.equal((await (await call(member, url)).json()).reaction, "LIKE");
  await call(admin, url, "PATCH", { body: "Tomorrow" });
  const otherPost = await (await call(admin, posts, "POST", input, 201)).json();
  await call(admin, posts + "/" + otherPost.id, "PATCH", { imageDescriptions: [description] }, 400);
  const first = await (await call(member, posts + "?limit=1")).json();
  assert.notEqual(first.items[0].id, post.id);
  const rest = await (await call(member, posts + "?cursor=" + first.nextCursor)).json();
  assert.deepEqual(rest.items.map((row: { body: string }) => row.body), ["Tomorrow"]);
  assert.equal(rest.items[0].attachments[0].altText, "");
  await call(member, url, "PATCH", { pinned: true }, 403);
  await call(admin, url, "PATCH", { pinned: true });
  assert.equal((await (await call(member, posts)).json()).items[0].id, post.id);
  assert.equal((await (await call(member, posts + "?q=tomorrow")).json()).items.length, 1);
  assert.equal((await (await call(member, posts + "?q=%25")).json()).items.length, 0);
  await call(admin, url, "DELETE", undefined, 204);
  await call(member, uploads + "/" + file.id, "GET", undefined, 404);
  const audit = await (await call(admin, path + "/admin/audit-log")).json();
  assert.ok(audit.items.some((row: { action: string }) => row.action === "POST_REMOVED"));
}
