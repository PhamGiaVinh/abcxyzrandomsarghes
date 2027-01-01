import { isPrivateChatAttachment, privateChatAttachmentPath } from "./chatAttachment";

const id = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Only the two historical booking writers used this public prefix. A chat
// message is not an instruction to fetch a third-party URL.
export function bookingImageMatches(
  value: string, sender: string | null, chat: string,
  storageUrl: string = import.meta.env.VITE_SUPABASE_URL,
): boolean {
  if (!sender || !id.test(sender) || !id.test(chat) || typeof value !== "string") return false;
  const privateImage = isPrivateChatAttachment(value);
  if (privateImage) {
    const path = privateChatAttachmentPath(value, {kind: "booking", id: chat});
    if (!path?.startsWith(sender + "/booking/")) return false;
  } else {
    if (!storageUrl) return false;
    let origin: URL;
    try { origin = new URL(storageUrl); } catch { return false; }
    if (origin.protocol !== "https:" &&
        !(origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname))) return false;
    const prefix = origin.origin + "/storage/v1/object/public/chat-uploads/" + sender + "/" + chat + "/";
    if (!value.startsWith(prefix) || value.slice(prefix.length).includes("/")) return false;
  }
  const file = value.slice(value.lastIndexOf("/") + 1);
  if (!/[.](jpg|png)$/.test(file)) return false;
  const stem = file.slice(0, -4);
  return id.test(stem) || (!privateImage && /^[1-9][0-9]{12}$/.test(stem));
}
