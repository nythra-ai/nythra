import { parse } from "yaml";
import { REFS, buildReport } from "@nythra/shared";
import type { Finding, ShieldReport } from "@nythra/shared";

/**
 * CI/CD Check for GitHub Actions workflow files, in the browser: unpinned actions, dangerous
 * pull_request_target use, expression injection into run scripts, broad token permissions,
 * secrets printed to logs. Pure, unit tested.
 */

/** Event fields an outsider controls (issue titles, PR branch names, comments…). */
const UNTRUSTED = [
  /github\.event\.issue\.(title|body)/,
  /github\.event\.pull_request\.(title|body|head\.ref|head\.label|head\.repo\.default_branch)/,
  /github\.event\.comment\.body/,
  /github\.event\.review\.body/,
  /github\.event\.review_comment\.body/,
  /github\.event\.discussion\.(title|body)/,
  /github\.event\.pages\.[^}]*\.page_name/,
  /github\.event\.commits\.[^}]*\.(message|author\.(email|name))/,
  /github\.event\.head_commit\.(message|author\.(email|name))/,
  /github\.event\.workflow_run\.(head_branch|head_commit\.message|display_title)/,
  /github\.head_ref/,
];

type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, unknown> };
type Job = { name?: string; permissions?: unknown; steps?: Step[]; "runs-on"?: unknown; env?: Record<string, unknown> };
type Workflow = { name?: string; on?: unknown; permissions?: unknown; jobs?: Record<string, Job>; env?: Record<string, unknown> };

function triggers(on: unknown): string[] {
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.filter((item): item is string => typeof item === "string");
  if (on && typeof on === "object") return Object.keys(on);
  return [];
}

/** The 1-based line where `needle` first appears, for evidence. */
function lineOf(text: string, needle: string): number {
  const index = text.indexOf(needle);
  return index < 0 ? 0 : text.slice(0, index).split("\n").length;
}

function evidence(text: string, needle: string): string {
  const line = lineOf(text, needle);
  const content = text.split("\n")[line - 1]?.trim() ?? needle;
  return line ? `Line ${line}: ${content.slice(0, 240)}` : needle.slice(0, 240);
}

export function cicdReport(text: string, target: string): ShieldReport | { error: string } {
  let workflow: Workflow;
  try {
    workflow = parse(text) as Workflow;
  } catch (error) {
    return { error: `This is not valid YAML: ${error instanceof Error ? error.message.split("\n")[0] : "parse error"}.` };
  }
  if (!workflow || typeof workflow !== "object" || !workflow.jobs || typeof workflow.jobs !== "object") {
    return { error: "This does not look like a GitHub Actions workflow (it has no jobs)." };
  }
  const findings: Finding[] = [];
  const passed: string[] = [];
  const events = triggers(workflow.on);
  const jobs = Object.entries(workflow.jobs);
  let pinnedAll = true;
  let injectionFound = false;

  // Token permissions.
  const jobPermissions = jobs.map(([, job]) => job.permissions);
  if (workflow.permissions === "write-all" || jobPermissions.includes("write-all")) {
    findings.push({
      id: "permissions-write-all",
      title: "The workflow token has write access to everything (write-all)",
      severity: "high",
      evidence: evidence(text, "write-all"),
      impact: "If any step is compromised (a bad action, an injected command), it can push code, change releases and edit issues with this token.",
      fix: "Set permissions to the least each job needs, for example `permissions: contents: read` at the top, and grant writes only on the jobs that need them.",
      refs: [REFS.cicdPbac, REFS.cwe250, REFS.supplyChain],
    });
  } else if (workflow.permissions === undefined && jobPermissions.every((permission) => permission === undefined)) {
    findings.push({
      id: "permissions-missing",
      title: "Token permissions are not set",
      severity: "medium",
      evidence: "No `permissions:` key at the top of the workflow or on any job.",
      impact: "The token gets the repository's default permissions, which on many repositories still include write access.",
      fix: "Add `permissions: contents: read` at the top of the workflow, and widen it only on jobs that need more.",
      refs: [REFS.cicdPbac, REFS.cwe250],
    });
  } else passed.push("Token permissions are set explicitly.");

  if (events.includes("pull_request_target")) {
    const checksOutHead = jobs.some(([, job]) =>
      (job.steps ?? []).some((step) => /actions\/checkout/.test(step.uses ?? "") && /github\.event\.pull_request\.head\.(sha|ref)|github\.head_ref/.test(JSON.stringify(step.with ?? {}))),
    );
    findings.push(
      checksOutHead
        ? {
            id: "prt-checkout",
            title: "pull_request_target runs code from the pull request with secrets",
            severity: "critical",
            evidence: evidence(text, "pull_request.head"),
            impact: "Anyone who opens a pull request from a fork can run their code in your workflow, with your secrets and a token that can write to the repository.",
            fix: "Use the `pull_request` event for building and testing PR code. If you need pull_request_target (for labels or comments), never check out or run the PR's code in it.",
            refs: [REFS.cicdPoisonedPipeline, REFS.cwe829, REFS.supplyChain],
          }
        : {
            id: "prt",
            title: "The workflow uses pull_request_target",
            severity: "medium",
            evidence: evidence(text, "pull_request_target"),
            impact: "These runs have secrets and a write token even for pull requests from forks. Adding a checkout of the PR's code later would let outsiders run code with them.",
            fix: "Prefer `pull_request`. Keep pull_request_target workflows to labelling and commenting, without checking out or running PR code.",
            refs: [REFS.cicdPoisonedPipeline, REFS.cwe829],
          },
    );
  }

  for (const [jobId, job] of jobs) {
    for (const step of job.steps ?? []) {
      const label = `job “${job.name ?? jobId}”${step.name ? `, step “${step.name}”` : ""}`;
      if (typeof step.uses === "string" && !step.uses.startsWith("./") && !step.uses.startsWith("docker://")) {
        const ref = step.uses.split("@")[1] ?? "";
        if (!/^[0-9a-f]{40}$/.test(ref)) {
          pinnedAll = false;
          const official = /^(actions|github)\//.test(step.uses);
          findings.push({
            id: `unpinned-${step.uses}`,
            title: `Action ${step.uses} is not pinned to a commit`,
            severity: official ? "low" : "medium",
            evidence: evidence(text, step.uses),
            impact: `A tag or branch (“${ref || "none"}”) can be moved to different code. If the action's repository is compromised, your workflow runs the new code with your secrets (${label}).`,
            fix: `Pin to a full commit SHA, for example \`${step.uses.split("@")[0]}@<40-character SHA> # ${ref || "version"}\`, and let Dependabot update it.`,
            refs: [REFS.cicdDependencyChain, REFS.cwe829, REFS.supplyChain],
          });
        }
      }
      if (typeof step.run === "string") {
        for (const expression of step.run.match(/\$\{\{[^}]*\}\}/g) ?? []) {
          if (UNTRUSTED.some((pattern) => pattern.test(expression))) {
            injectionFound = true;
            findings.push({
              id: `injection-${jobId}-${expression}`,
              title: `Untrusted input is pasted into a shell command (${label})`,
              severity: "high",
              evidence: evidence(text, expression),
              impact: `The value of ${expression} is written into the script before it runs. Someone who controls it (for example by naming a branch or titling an issue) can run their own commands, with your secrets.`,
              fix: "Pass the value through an environment variable and quote it: `env: TITLE: ${{ github.event.issue.title }}` and then use \"$TITLE\" in the script.",
              refs: [REFS.cicdPoisonedPipeline, REFS.cwe78, REFS.unixShell],
            });
          }
          if (/secrets\./.test(expression) && /\b(echo|printf|cat|tee|base64)\b/.test(step.run)) {
            findings.push({
              id: `secret-log-${jobId}-${expression}`,
              title: `A secret is written out in a script (${label})`,
              severity: "medium",
              evidence: evidence(text, expression),
              impact: "GitHub masks secrets in logs only when they appear exactly; encoded or split values (base64, substrings) are printed in clear.",
              fix: "Do not print secrets. Pass them to tools through environment variables or files, and never transform them in a way that defeats masking.",
              refs: [REFS.cicdCredentials, REFS.cwe532],
            });
          }
        }
      }
      if (JSON.stringify(step.env ?? {}).includes("ACTIONS_ALLOW_UNSECURE_COMMANDS")) {
        findings.push({
          id: `unsecure-commands-${jobId}`,
          title: `Unsafe workflow commands are switched back on (${label})`,
          severity: "high",
          evidence: evidence(text, "ACTIONS_ALLOW_UNSECURE_COMMANDS"),
          impact: "The old set-env and add-path commands let any output that reaches the log change the environment of later steps.",
          fix: "Remove ACTIONS_ALLOW_UNSECURE_COMMANDS and use $GITHUB_ENV and $GITHUB_PATH files instead.",
          refs: [REFS.cicdPoisonedPipeline, REFS.cwe78],
        });
      }
    }
  }
  if (pinnedAll) passed.push("Every action is pinned to a commit (or local).");
  if (!injectionFound) passed.push("No untrusted event fields are pasted into run scripts.");
  return buildReport("cicd", target, findings, passed, ["Checked in your browser; the workflow file was not sent anywhere."]);
}
