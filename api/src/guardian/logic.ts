import { GUARDIAN_ACTIONS } from "@nythra/shared";
import type { GuardianAction, ProposalStatus } from "@nythra/shared";
import type { Limits } from "../lib/config";
import { KEY_NAMES } from "../lib/overrides";

/** Pure rules for guardian proposals, unit-tested. */

export type ProposalRow = {
  id: string;
  action: GuardianAction;
  params: string;
  summary: string;
  proposed_by: string;
  approvals: string;
  status: ProposalStatus;
  created_at: number;
  approved_at: number | null;
  unlock_at: number | null;
  closed_at: number | null;
  closed_by: string | null;
  result: string | null;
};

export type Approval = { email: string; at: number };
export type GuardianRules = { approvalsNeeded: number; timelockHours: number; expireDays: number };

export const approvalsOf = (row: Pick<ProposalRow, "approvals">): Approval[] => {
  try {
    const list = JSON.parse(row.approvals) as unknown;
    return Array.isArray(list) ? list.filter((item): item is Approval => typeof item?.email === "string" && typeof item?.at === "number") : [];
  } catch {
    return [];
  }
};

/** A pending proposal past its expiry counts as expired, even before anyone writes that down. */
export function effectiveStatus(row: Pick<ProposalRow, "status" | "created_at">, now: number, rules: GuardianRules): ProposalStatus {
  if (row.status === "pending" && now > row.created_at + rules.expireDays * 86_400_000) return "expired";
  return row.status;
}

/** Why `email` may not approve this proposal, or null when it may. */
export function approvalProblem(row: ProposalRow, email: string, guardians: string[], now: number, rules: GuardianRules): string | null {
  if (!guardians.includes(email)) return "Only guardians can approve.";
  if (effectiveStatus(row, now, rules) !== "pending") return "This proposal is no longer waiting for approval.";
  if (row.proposed_by === email) return "You proposed this; two other guardians have to approve it.";
  if (approvalsOf(row).some((item) => item.email === email)) return "You already approved this.";
  return null;
}

/** What an approval changes. Unpause runs at once when approved; everything else waits out the timelock. */
export function afterApproval(action: GuardianAction, approvals: number, now: number, rules: GuardianRules): { status: ProposalStatus; unlockAt: number | null; runNow: boolean } {
  if (approvals < rules.approvalsNeeded) return { status: "pending", unlockAt: null, runNow: false };
  if (!GUARDIAN_ACTIONS[action].timelock) return { status: "approved", unlockAt: now, runNow: true };
  return { status: "approved", unlockAt: now + rules.timelockHours * 3_600_000, runNow: false };
}

/** Why the proposal cannot run now, or null. */
export function executeProblem(row: ProposalRow, now: number, rules: GuardianRules): string | null {
  const status = effectiveStatus(row, now, rules);
  if (status === "pending") return `This needs ${rules.approvalsNeeded} guardian approvals first.`;
  if (status !== "approved") return "This proposal is closed.";
  if (row.unlock_at === null || now < row.unlock_at) return `The timelock is still running; it can run from ${new Date(row.unlock_at ?? now).toISOString()}.`;
  return null;
}

export const maskEmail = (email: string) => {
  const [name = "", domain = ""] = email.split("@");
  return `${name.slice(0, 1)}${"*".repeat(Math.max(2, name.length - 1))}@${domain}`;
};

/** Flattens a limits patch into dotted paths with their new values, rejecting anything that is not an existing number. */
export function limitChanges(current: Limits, patch: unknown): { changes: { path: string; from: number; to: number }[] } | { error: string } {
  const changes: { path: string; from: number; to: number }[] = [];
  const walk = (base: unknown, value: unknown, path: string): string | null => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return `“${path || "patch"}” must be an object.`;
    for (const [key, next] of Object.entries(value as Record<string, unknown>)) {
      const here = path ? `${path}.${key}` : key;
      const now = (base as Record<string, unknown> | undefined)?.[key];
      if (typeof now === "number") {
        if (typeof next !== "number" || !Number.isFinite(next) || next < 0) return `“${here}” must be a number of 0 or more.`;
        if (next !== now) changes.push({ path: here, from: now, to: next });
      } else if (now && typeof now === "object") {
        const problem = walk(now, next, here);
        if (problem) return problem;
      } else return `There is no limit called “${here}”.`;
    }
    return null;
  };
  const problem = walk(current, patch, "");
  if (problem) return { error: problem };
  if (!changes.length) return { error: "Nothing would change." };
  return { changes };
}

export const isKeyName = (value: unknown): value is (typeof KEY_NAMES)[number] => typeof value === "string" && (KEY_NAMES as readonly string[]).includes(value);

/** Deep-merges a limits patch into an earlier one. */
export function mergePatch(base: unknown, patch: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = base && typeof base === "object" && !Array.isArray(base) ? { ...(base as Record<string, unknown>) } : {};
  for (const [key, value] of Object.entries((patch ?? {}) as Record<string, unknown>)) {
    out[key] = value && typeof value === "object" && !Array.isArray(value) ? mergePatch(out[key], value) : value;
  }
  return out;
}
