import { createHash, randomBytes } from "node:crypto";
import { hash, verify, Algorithm } from "@node-rs/argon2";
import { z } from "zod";

export const newToken = () => randomBytes(32).toString("base64url");
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export const hashPassword = (password: string) => hash(password, {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1
});
export const verifyPassword = verify;
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const password = z.string().min(12).max(128);
export const handle = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/);
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const policyVersion = "2026-12-10";
