import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
if (!email) throw new Error("Set ADMIN_EMAIL to the address of an existing verified account.");
const db = new PrismaClient();
try {
  await db.$transaction(async tx => {
    const user = await tx.user.findFirst({ where: { email, status: "ACTIVE", emailVerifiedAt: { not: null } } });
    if (!user) throw new Error("No active verified account matches ADMIN_EMAIL.");
    if (user.role === "ADMIN") return;
    await tx.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
    await tx.auditEntry.create({ data: {
      actorId: user.id, targetId: user.id, action: "ADMIN_BOOTSTRAP", reason: "Role assigned through the operator CLI."
    } });
  });
  console.log("Administrator role assigned.");
} finally {
  await db.$disconnect();
}
