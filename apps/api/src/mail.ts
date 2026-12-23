import nodemailer from "nodemailer";

export function createMailer(origin: string) {
  if (process.env.RENDER === "true" && process.env.ORG_SLUG === "chatwiz-staging") {
    return async () => { throw new Error("Email delivery is disabled in staging."); };
  }
  const port = Number(process.env.SMTP_PORT ?? 2525);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: process.env.SMTP_USER ?? "", pass: process.env.SMTP_PASSWORD ?? "" },
    connectionTimeout: 5000, socketTimeout: 10000
  });
  return async (to: string, subject: string, text: string, link: URL) => {
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname);
    if (process.env.NODE_ENV !== "production" && loopback && process.env.DEV_EMAIL_LOG === "true") {
      console.log("ChatWiz development email:", to, link.href);
      return;
    }
    await transport.sendMail({ from: process.env.SMTP_FROM, to, subject, text });
  };
}
