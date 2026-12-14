/**
 * The eight workspaces. `live` turns true only when a workspace works end to end; until then the
 * app does not offer it, and the assistant says plainly that it is not available yet.
 */
export const WORKSPACE_IDS = ["research", "files", "watchers", "shield", "studio", "visibility", "quantum", "trade"] as const;
export type WorkspaceId = (typeof WORKSPACE_IDS)[number];

export const WORKSPACE_INFO: Record<WorkspaceId, { name: string; live: boolean }> = {
  research: { name: "Research Desk", live: true },
  files: { name: "File Lab", live: true },
  watchers: { name: "Watchers", live: true },
  shield: { name: "Shield", live: true },
  studio: { name: "Studio", live: true },
  visibility: { name: "Visibility Check", live: true },
  quantum: { name: "Quantum Readiness", live: true },
  trade: { name: "Trade Lab", live: true },
};

export function isWorkspaceId(value: unknown): value is WorkspaceId {
  return typeof value === "string" && (WORKSPACE_IDS as readonly string[]).includes(value);
}
