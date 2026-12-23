import type { Author } from "./community";

type Member = Author & { owner: boolean };
export type Conversation = { official: boolean; canPost: boolean; id: string; name: string | null; memberCount: number; members: Member[]; joined: boolean; canManage: boolean };
// The inbox includes direct participants. Only a group needs a separate roster request.
export function directFromInbox(items?: Conversation[], id?: string) {
  return items?.find(row => row.id === id && row.joined && row.name === null && row.members.length === row.memberCount);
}
export const peerOf = (chat: Conversation, viewer: string) => chat.members.find(member => member.handle !== viewer);
export const conversationTitle = (chat: Conversation, viewer: string) => {
  const peer = peerOf(chat, viewer);
  return chat.name ?? peer?.profile?.displayName ?? (peer ? "@" + peer.handle : "Deleted account");
};

export type ChatMessage = { id: string; body: string; sender: { handle: string }; createdAt: string };

export function continuesGroup(previous: ChatMessage | undefined, current: ChatMessage) {
  if (!previous || previous.sender.handle !== current.sender.handle) return false;
  const start = Date.parse(previous.createdAt);
  const end = Date.parse(current.createdAt);
  const manilaDay = (time: number) => Math.floor((time + 8 * 3600_000) / 86400_000);
  return end >= start && end - start <= 300_000 && manilaDay(start) === manilaDay(end);
}

export function mergeMessages(...pages: ChatMessage[][]) {
  const unique = new Map(pages.flat().map(row => [row.id, row]));
  return [...unique.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
