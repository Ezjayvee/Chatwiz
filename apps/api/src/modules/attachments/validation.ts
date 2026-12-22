import sharp from "sharp";
import { HttpError } from "../../session";

export const maximumAttachmentBytes = 4 * 1024 * 1024;
export const attachmentLifetime = 60 * 60_000;
const images = ["jpg", "jpeg", "png", "webp"];

export async function validateAttachment(encodedName: string | undefined, data: Buffer) {
  let name: string;
  try {
    name = decodeURIComponent(encodedName ?? "").trim();
  } catch {
    throw new HttpError(400, "The file name is invalid.");
  }
  if (!name || name.length > 120 || /[\p{C}\\/:]/u.test(name) || !Buffer.isBuffer(data) || !data.length) {
    throw new HttpError(400, "Choose a non-empty file with a valid file name.");
  }
  if (data.length > maximumAttachmentBytes) throw new HttpError(413, "Attachments can be up to 4 MB.");
  const extensionIndex = name.lastIndexOf(".");
  const suffix = extensionIndex > 0 ? name.slice(extensionIndex + 1).toLowerCase() : undefined;
  if (suffix && images.includes(suffix)) {
    try {
      const image = sharp(data, { limitInputPixels: 16_000_000 });
      const format = suffix === "jpg" ? "jpeg" : suffix;
      if ((await image.metadata()).format !== format) throw new Error("Invalid image");
      const converted = await image.autoOrient().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 83 }).toBuffer();
      if (converted.length > maximumAttachmentBytes) throw new Error("Image is too large");
      return { name: name.slice(0, extensionIndex) + ".webp", mediaType: "image/webp", data: converted };
    } catch {
      throw new HttpError(400, "Choose a valid JPEG, PNG, or WebP image.");
    }
  }
  throw new HttpError(400, "Choose a JPEG, PNG, or WebP image.");
}
