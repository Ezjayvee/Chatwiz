import assert from "node:assert/strict";
import test from "node:test";
import { email, handle, hashPassword, newToken, password, token, tokenHash, verifyPassword } from "../src/modules/auth/security";

test("normalizes account identifiers and validates passwords", () => {
  assert.equal(email.parse(" OWNER@Example.com "), "owner@example.com");
  assert.equal(handle.parse(" Owner_123 "), "owner_123");
  assert.equal(handle.safeParse("owner/test").success, false);
  assert.equal(password.safeParse("short").success, false);
});

test("passwords use salted Argon2id hashes", async () => {
  const value = "a long password that should verify";
  const hash = await hashPassword(value);
  assert.match(hash, /^\$argon2id\$/);
  assert.notEqual(hash, await hashPassword(value));
  assert.equal(await verifyPassword(hash, value), true);
  assert.equal(await verifyPassword(hash, "another password"), false);
});

test("bearer values are randomly generated and stored as digests", () => {
  const first = newToken();
  const second = newToken();
  assert.equal(token.parse(first), first);
  assert.notEqual(first, second);
  assert.match(tokenHash(first), /^[a-f0-9]{64}$/);
  assert.notEqual(first, tokenHash(first));
});
