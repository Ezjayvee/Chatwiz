import { z } from "zod";
export const id = z.uuid();
export const pageInput = z.object({ cursor: id.optional(), limit: z.coerce.number().int().min(1).max(50).default(20) });
export const newest = [{ createdAt: "desc" as const }, { id: "desc" as const }];
export function pageOptions({ cursor, limit }: z.infer<typeof pageInput>) {
  return { take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) };
}
export function page<T extends { id: string }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? items.at(-1)?.id ?? null : null };
}

export const searchTerm = z.string().trim().min(1).max(100)
  .transform(term => term.replace(/[\\%_]/g, "\\$&")).optional();
