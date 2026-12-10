import type { ChatContext, WorkspaceId } from "@nythra/shared";

const KEY = "nythra.chat.attach";

export type PendingAttachment = { workspace: WorkspaceId; context: ChatContext; prompt?: string };

/**
 * Used by "Ask Nythra how to fix this" buttons in workspaces: opens the chat with the material attached.
 * The attachment travels in sessionStorage, never in the URL. Pass the router's `push` as `navigate`.
 */
export function openChatWithContext(attachment: PendingAttachment, navigate: (href: string) => void) {
  sessionStorage.setItem(KEY, JSON.stringify(attachment));
  navigate("/app/chat?attach=1");
}

/** Reads and clears a pending attachment. */
export function takePendingAttachment(): PendingAttachment | null {
  const raw = sessionStorage.getItem(KEY);
  if (!raw) return null;
  sessionStorage.removeItem(KEY);
  try {
    return JSON.parse(raw) as PendingAttachment;
  } catch {
    return null;
  }
}
