import server, { db, monitoring } from "./index";
import { attachmentLifetime } from "./modules/attachments/validation";
import { expireLocations } from "./modules/geolocation/retention";

const render = process.env.RENDER === "true";
const port = Number(render ? process.env.PORT ?? 10000 : process.env.API_PORT ?? 3001);
server.listen(port, render ? "0.0.0.0" : "127.0.0.1", () => {
  console.log("ChatWiz API is listening");
});

function removeExpiredData() {
  const now = new Date();
  void (async () => {
    await db.rateBucket.deleteMany({ where: { expiresAt: { lte: now } } });
    await db.messageEvidence.deleteMany({ where: { expiresAt: { lte: now } } });
    await db.authToken.deleteMany({ where: { expiresAt: { lte: now } } });
    await db.session.deleteMany({ where: { expiresAt: { lte: now } } });
    await db.threadImage.deleteMany({ where: { threadId: null, createdAt: { lt: new Date(now.getTime() - 3_600_000) } } });
    await db.orgAttachment.deleteMany({ where: { postId: null, createdAt: { lte: new Date(now.getTime() - attachmentLifetime) } } });
  })().catch(() => console.error("Expired data cleanup could not finish."));
}
setInterval(removeExpiredData, 60 * 60_000).unref();

function cleanLocations() {
  void expireLocations(db).then(() => monitoring.locationCleanup(true)).catch(() => {
    monitoring.locationCleanup(false);
    console.error("Location cleanup failed.");
  });
}
cleanLocations();
setInterval(cleanLocations, 60_000).unref();
