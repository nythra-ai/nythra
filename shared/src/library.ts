/** Library + share (phase 12): saved results and their public links. */
import type { WorkspaceId } from "./workspaces";

export const LIBRARY_KINDS = {
  "research-report": { workspace: "research", label: "Research report" },
  "shield-report": { workspace: "shield", label: "Shield report" },
  "visibility-report": { workspace: "visibility", label: "Visibility report" },
  "design-review": { workspace: "studio", label: "Design Review" },
  "slop-check": { workspace: "studio", label: "Slop Check" },
  "file-answer": { workspace: "files", label: "File Lab answer" },
} as const satisfies Record<string, { workspace: WorkspaceId; label: string }>;

export type LibraryKind = keyof typeof LIBRARY_KINDS;

export function isLibraryKind(value: unknown): value is LibraryKind {
  return typeof value === "string" && Object.hasOwn(LIBRARY_KINDS, value);
}

/** Proof that the Worker produced a result: returned next to it, checked when it is saved. */
export type Seal = { at: number; sig: string };

export type LibraryItemSummary = {
  id: string;
  workspace: WorkspaceId;
  kind: LibraryKind;
  title: string;
  bytes: number;
  origin: "server" | "browser";
  producedAt: string;
  createdAt: string;
  shared: { since: string; views: number } | null;
};

export type LibraryResponse = { items: LibraryItemSummary[]; limit: number };

export type SaveToLibraryRequest =
  | { kind: "research-report"; taskId: string }
  | { kind: Exclude<LibraryKind, "research-report">; title: string; content: unknown; seal?: Seal };

/** A Slop Check result as saved (the page address and the analysis). */
export type SlopCheckContent = {
  target: string;
  lights: Record<"slop" | "fontSize" | "contrast", "red" | "yellow" | "green">;
  findings: { rule: string; title: string; light: "red" | "yellow"; selector: string; detail: string; text: string }[];
  notes: string[];
  checked: { elements: number; textElements: number; viewport: number };
};

/** A File Lab answer as saved: the question, the computed result and how it was computed. */
export type FileAnswerContent = {
  fileName: string;
  question: string;
  title: string;
  value: number | null;
  formula: string;
  rowsUsed: number;
  rowsTotal: number;
  table: { name: string; columns: { name: string; type: string }[]; rows: (string | number | boolean | null)[][] };
};
