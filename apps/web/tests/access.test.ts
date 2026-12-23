import assert from "node:assert/strict";
import test from "node:test";
import { pageAccess } from "../lib/access";
import type { Viewer } from "../lib/community";

const user: Viewer = { memberId: "m1", organizationId: "demo", handle: "user", role: "MEMBER" };
const admin: Viewer = { ...user, role: "ADMIN" };

test("session loading and signed-out pages do not mount workspace screens", () => {
  for (const path of ["/messages", "/events/123", "/notifications", "/orgs/demo/posts", "/location", "/users/test", "/settings"]) {
    assert.equal(pageAccess(path, undefined), "loading");
    assert.equal(pageAccess(path, null), "signed-out");
    assert.equal(pageAccess(path, user), "allowed");
  }
});

test("admin-only deep links distinguish sign-in from insufficient permissions", () => {
  for (const path of ["/location/map", "/orgs/demo/admin"]) {
    assert.equal(pageAccess(path, null), "signed-out");
    assert.equal(pageAccess(path, user), "forbidden");
    assert.equal(pageAccess(path, admin), "allowed");
  }
});

test("public pages stay available while invitations wait for account context", () => {
  for (const path of ["/login", "/privacy", "/register", "/forgot-password", "/reset-password"]) {
    assert.equal(pageAccess(path, undefined), "public");
  }
  assert.equal(pageAccess("/join-organization", undefined), "loading");
  assert.equal(pageAccess("/join-organization", null), "allowed");
  assert.equal(pageAccess("/join-organization", user), "allowed");
});
