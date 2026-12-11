"use client";

import { useCallback, useEffect, useState } from "react";
import { GUARDIAN_ACTIONS } from "@nythra/shared";
import type { GuardianAction, GuardianProposal, GuardianResponse, ProposeRequest } from "@nythra/shared";
import { apiGet, apiSend } from "@/lib/api";
import { refreshStatus } from "@/lib/status";
import shield from "../shield/shield.module.css";
import styles from "../library/library.module.css";

const STATUS_LABEL: Record<GuardianProposal["status"], string> = {
  pending: "Waiting for guardians",
  approved: "Approved, timelock running",
  executed: "Done",
  cancelled: "Cancelled",
  expired: "Expired",
};

export function Guardian() {
  const [data, setData] = useState<GuardianResponse | null>(null);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await apiGet<GuardianResponse>("/guardian");
    if (result.ok) setData(result.data);
    else if (result.status === 404 || result.status === 401) setDenied(true);
    else setError(result.error);
  }, []);

  useEffect(() => {
    // Loading data from the API on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function act(path: string, body: unknown = {}) {
    setError(null);
    setNotice(null);
    const result = await apiSend<{ status?: string; result?: string | null; unlockAt?: string | null }>("POST", path, body);
    if (!result.ok) setError(result.error);
    else if (result.data.result) setNotice(result.data.result);
    else if (result.data.unlockAt) setNotice(`Approved. It can run from ${new Date(result.data.unlockAt).toLocaleString("en")}.`);
    await Promise.all([load(), refreshStatus()]);
    return result.ok;
  }

  if (denied) return <p className={shield.lead}>This page is not available.</p>;
  if (!data) return <p className={shield.note}>{error ?? "Loading…"}</p>;

  return (
    <div className={shield.page}>
      <h1 className={shield.title}>Guardians</h1>
      <p className={shield.lead}>
        Dangerous changes need {data.approvalsNeeded} of the 3 guardians, then wait {data.timelockHours} hours before anyone can run them.
        Unpause needs the approvals but no wait. Pause stays instant for any admin. Every step is written to the audit log.
      </p>
      <p className={shield.note} data-testid="guardian-you">
        Signed in as {data.you.email} ({[data.you.admin && "admin", data.you.guardian && "guardian"].filter(Boolean).join(" and ")}) · guardian clock{" "}
        {new Date(data.now).toLocaleString("en")}
      </p>
      {data.guardiansConfigured < 3 && (
        <p className={shield.error} role="alert">
          Only {data.guardiansConfigured} guardian address{data.guardiansConfigured === 1 ? " is" : "es are"} set (GUARDIAN_EMAILS needs three), so nothing can be proposed.
        </p>
      )}
      {error && (
        <p className={shield.error} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={shield.panel} data-testid="guardian-notice">
          {notice}
        </p>
      )}
      {data.you.admin && <Propose data={data} onPropose={(body) => act("/guardian/proposals", body)} />}
      <h2 className={shield.reportTitle}>Proposals</h2>
      {data.proposals.length === 0 && <p className={shield.note}>None yet.</p>}
      <ul className={styles.list}>
        {data.proposals.map((proposal) => {
          const approved = proposal.approvals.some((item) => item.email === data.you.email);
          const unlocked = proposal.unlockAt !== null && new Date(proposal.unlockAt) <= new Date(data.now);
          return (
            <li key={proposal.id} className={styles.item} data-testid="proposal" data-status={proposal.status} data-action={proposal.action}>
              <h3 className={styles.itemTitle}>{proposal.summary}</h3>
              <p className={shield.note}>
                {GUARDIAN_ACTIONS[proposal.action].label} · proposed by {proposal.proposedBy} on {new Date(proposal.createdAt).toLocaleString("en")}
              </p>
              <p className={shield.note} data-testid="proposal-state">
                {STATUS_LABEL[proposal.status]} · {proposal.approvals.length} of {data.approvalsNeeded} approvals
                {proposal.approvals.length > 0 && ` (${proposal.approvals.map((item) => item.email).join(", ")})`}
                {proposal.status === "approved" && proposal.unlockAt && ` · can run from ${new Date(proposal.unlockAt).toLocaleString("en")}`}
                {proposal.result && ` · ${proposal.result}`}
                {proposal.closedBy && ` · by ${proposal.closedBy}`}
              </p>
              {(proposal.status === "pending" || proposal.status === "approved") && (
                <div className={shield.actions}>
                  {proposal.status === "pending" && data.you.guardian && proposal.proposedBy !== data.you.email && !approved && (
                    <button type="button" className={shield.primaryButton} onClick={() => act(`/guardian/proposals/${proposal.id}/approve`)}>
                      Approve
                    </button>
                  )}
                  {proposal.status === "approved" && (
                    <button type="button" className={shield.primaryButton} disabled={!unlocked} onClick={() => act(`/guardian/proposals/${proposal.id}/execute`)}>
                      {unlocked ? "Run it now" : "Waiting for the timelock"}
                    </button>
                  )}
                  <button type="button" className={shield.button} onClick={() => act(`/guardian/proposals/${proposal.id}/cancel`)}>
                    Cancel
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Propose({ data, onPropose }: { data: GuardianResponse; onPropose: (body: ProposeRequest) => Promise<boolean> }) {
  const [action, setAction] = useState<GuardianAction>("unpause");
  const [patch, setPatch] = useState('{ "aiBudgetUsdPerDay": 3 }');
  const [keyName, setKeyName] = useState(data.keyNames[0] ?? "");
  const [keyValue, setKeyValue] = useState("");
  const [email, setEmail] = useState("");
  const [admins, setAdmins] = useState((data.admins ?? []).join(", "));
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    let body: ProposeRequest;
    if (action === "set-limits") {
      try {
        body = { action, patch: JSON.parse(patch) };
      } catch {
        setProblem("The change must be valid JSON.");
        return;
      }
    } else if (action === "set-key") body = { action, name: keyName, value: keyValue };
    else if (action === "delete-user") body = { action, email };
    else if (action === "set-admins") body = { action, emails: admins.split(/[\s,]+/).filter(Boolean) };
    else body = { action };
    if (await onPropose(body)) setKeyValue("");
  }

  return (
    <form className={shield.panel} onSubmit={submit}>
      <label className={shield.label} htmlFor="guardian-action">
        Propose a change
      </label>
      <select id="guardian-action" className={shield.select} value={action} onChange={(event) => setAction(event.target.value as GuardianAction)}>
        {(Object.keys(GUARDIAN_ACTIONS) as GuardianAction[]).map((id) => (
          <option key={id} value={id}>
            {GUARDIAN_ACTIONS[id].label}
          </option>
        ))}
      </select>
      {action === "set-limits" && (
        <>
          <label className={shield.label} htmlFor="guardian-patch">
            Only the numbers to change, as JSON
          </label>
          <textarea id="guardian-patch" className={shield.textarea} rows={4} value={patch} onChange={(event) => setPatch(event.target.value)} />
          <details className={shield.note}>
            <summary>Limits in force now</summary>
            <pre className={shield.evidence}>{JSON.stringify(data.limits, null, 2)}</pre>
          </details>
        </>
      )}
      {action === "set-key" && (
        <>
          <label className={shield.label} htmlFor="guardian-key-name">
            Key
          </label>
          <select id="guardian-key-name" className={shield.select} value={keyName} onChange={(event) => setKeyName(event.target.value)}>
            {data.keyNames.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <label className={shield.label} htmlFor="guardian-key-value">
            New key (stored encrypted, never shown again)
          </label>
          <input id="guardian-key-value" type="password" autoComplete="off" className={shield.input} value={keyValue} onChange={(event) => setKeyValue(event.target.value)} />
        </>
      )}
      {action === "delete-user" && (
        <>
          <label className={shield.label} htmlFor="guardian-email">
            Email of the account to delete
          </label>
          <input id="guardian-email" type="email" className={shield.input} value={email} onChange={(event) => setEmail(event.target.value)} />
        </>
      )}
      {action === "set-admins" && (
        <>
          <label className={shield.label} htmlFor="guardian-admins">
            The full new admin list (emails, separated by commas)
          </label>
          <input id="guardian-admins" className={shield.input} value={admins} onChange={(event) => setAdmins(event.target.value)} />
        </>
      )}
      <button type="submit" className={shield.primaryButton} disabled={data.guardiansConfigured < 3}>
        Propose
      </button>
      {problem && (
        <p className={shield.error} role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
