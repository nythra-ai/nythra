/** Guardians + timelock (phase 12): dangerous admin actions need 2 of 3 guardians and a 24-hour wait. */

export const GUARDIAN_ACTIONS = {
  unpause: { label: "Unpause", timelock: false },
  "set-limits": { label: "Change budget or quotas", timelock: true },
  "set-key": { label: "Replace a provider API key", timelock: true },
  "delete-user": { label: "Delete another person's data", timelock: true },
  "set-admins": { label: "Change the admin list", timelock: true },
} as const;

export type GuardianAction = keyof typeof GUARDIAN_ACTIONS;
export type ProposalStatus = "pending" | "approved" | "executed" | "cancelled" | "expired";

export type GuardianProposal = {
  id: string;
  action: GuardianAction;
  summary: string;
  proposedBy: string;
  approvals: { email: string; at: string }[];
  status: ProposalStatus;
  createdAt: string;
  unlockAt: string | null;
  closedAt: string | null;
  closedBy: string | null;
  result: string | null;
};

export type GuardianResponse = {
  you: { email: string; admin: boolean; guardian: boolean };
  guardiansConfigured: number;
  approvalsNeeded: number;
  timelockHours: number;
  /** The clock guardian rules use (moved forward only in tests). */
  now: string;
  proposals: GuardianProposal[];
  keyNames: string[];
  /** Admins only: the limits in force now, to base a change on. */
  limits: unknown;
  admins: string[] | null;
};

export type ProposeRequest =
  | { action: "unpause" }
  | { action: "set-limits"; patch: unknown }
  | { action: "set-key"; name: string; value: string }
  | { action: "delete-user"; email: string }
  | { action: "set-admins"; emails: string[] };
