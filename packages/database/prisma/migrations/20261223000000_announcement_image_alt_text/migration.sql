-- NULL preserves legacy images. An empty string marks a deliberately decorative image.
ALTER TABLE "OrgAttachment" ADD COLUMN "altText" VARCHAR(300);
