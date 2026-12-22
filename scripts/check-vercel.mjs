import "dotenv/config";
import { z } from "zod";

const https = z.string().url().refine(raw => {
  if (!URL.canParse(raw)) return false;
  const url = new URL(raw);
  return url.protocol === "https:" && raw === url.origin && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}, "Use a canonical HTTPS origin without a path or trailing slash");
const database = z.string().url().refine(raw => {
  if (!URL.canParse(raw)) return false;
  const url = new URL(raw);
  return /^postgres(ql)?:$/.test(url.protocol) && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    && ["require", "verify-full"].includes(url.searchParams.get("sslmode"));
});
const schema = z.object({
  APP_ORIGIN: https,
  ORG_SLUG: z.string().regex(/^[a-z0-9-]{3,40}$/),
  DATABASE_URL: database,
  DIRECT_URL: database.refine(url => URL.canParse(url) && new URL(url).port !== "6543"),
  SMTP_HOST: z.string().min(1).refine(host => !host.includes("sandbox.smtp.mailtrap.io")),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  SMTP_USER: z.string().trim().min(1),
  SMTP_PASSWORD: z.string().min(1),
  SMTP_FROM: z.string().includes("@").refine(value => !value.includes("@example.com")),
  PRIVACY_CONTROLLER: z.string().trim().min(1),
  PRIVACY_CONTACT: z.email(),
  DEV_EMAIL_LOG: z.literal("false").optional(),
  LOCATION_RETENTION_HOURS: z.coerce.number().int().min(1).max(720).default(24)
});
const result = schema.safeParse(process.env);
if (result.success) {
  console.log("Production settings passed format checks. Verify connectivity and delivery separately.");
} else {
  console.error("Missing or invalid production settings:", [...new Set(result.error.issues.map(issue => issue.path[0]))].join(", "));
  process.exitCode = 1;
}
