import { REFS, buildReport, maskSecret } from "@nythra/shared";
import type { Finding, Severity, ShieldReport } from "@nythra/shared";

/**
 * Secret Leak Check, entirely in the browser: known key formats and high-entropy values assigned
 * to secret-sounding names. The text is never sent anywhere, and secrets are never shown whole.
 * Pure, unit tested.
 */

type Rule = { id: string; service: string; pattern: RegExp; severity: Severity; rotate: string; rotateUrl: string };

const RULES: Rule[] = [
  { id: "private-key", service: "Private key", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g, severity: "critical", rotate: "Make a new key pair, put the new public key where the old one was trusted, then delete the old key everywhere.", rotateUrl: "https://docs.github.com/en/authentication/connecting-to-github-with-ssh/generating-a-new-ssh-key-and-adding-it-to-the-ssh-agent" },
  { id: "aws-access-key", service: "AWS access key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, severity: "critical", rotate: "In IAM, create a new access key, switch your apps to it, then deactivate and delete the leaked one. Check CloudTrail for use you do not recognize.", rotateUrl: "https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html#rotating_access_keys_console" },
  { id: "github-token", service: "GitHub token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,90}\b/g, severity: "high", rotate: "Revoke the token in GitHub settings (Developer settings → Personal access tokens) and create a new one with only the scopes you need.", rotateUrl: "https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/token-expiration-and-revocation" },
  { id: "gitlab-token", service: "GitLab token", pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/g, severity: "high", rotate: "Revoke the token in GitLab (Preferences → Access tokens) and create a new one.", rotateUrl: "https://docs.gitlab.com/user/profile/personal_access_tokens/" },
  { id: "stripe-live", service: "Stripe live key", pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/g, severity: "critical", rotate: "Roll the key in the Stripe Dashboard (Developers → API keys), update your servers, and check recent payments and payouts.", rotateUrl: "https://docs.stripe.com/keys#rolling-keys" },
  { id: "anthropic-key", service: "Claude API key", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g, severity: "high", rotate: "Delete the key in the Claude Console (API keys) and create a new one.", rotateUrl: "https://console.anthropic.com/settings/keys" },
  { id: "openrouter-key", service: "OpenRouter key", pattern: /\bsk-or-v1-[a-f0-9]{64}\b/g, severity: "high", rotate: "Delete the key on OpenRouter (Settings → Keys), create a new one, and check your usage.", rotateUrl: "https://openrouter.ai/settings/keys" },
  { id: "openai-key", service: "OpenAI key", pattern: /\bsk-(?!ant-|or-)(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}\b/g, severity: "high", rotate: "Revoke the key on the OpenAI platform (API keys) and create a new one; check usage for calls you did not make.", rotateUrl: "https://platform.openai.com/api-keys" },
  { id: "google-api-key", service: "Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g, severity: "high", rotate: "In Google Cloud (APIs & Services → Credentials), regenerate or delete the key, and restrict the new one to your sites and APIs.", rotateUrl: "https://cloud.google.com/docs/authentication/api-keys" },
  { id: "slack-token", service: "Slack token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, severity: "high", rotate: "Revoke the token in your Slack app settings and reinstall the app to get a new one.", rotateUrl: "https://api.slack.com/authentication/rotation" },
  { id: "slack-webhook", service: "Slack webhook", pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Z0-9]+\/[A-Z0-9]+\/[A-Za-z0-9]+/g, severity: "medium", rotate: "Remove the webhook in the Slack app settings and create a new one.", rotateUrl: "https://api.slack.com/messaging/webhooks" },
  { id: "discord-webhook", service: "Discord webhook", pattern: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/g, severity: "medium", rotate: "Delete the webhook in the channel's Integrations settings and create a new one.", rotateUrl: "https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks" },
  { id: "npm-token", service: "npm token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/g, severity: "high", rotate: "Revoke the token with `npm token revoke` or on npmjs.com (Access Tokens) and create a new one.", rotateUrl: "https://docs.npmjs.com/revoking-access-tokens" },
  { id: "sendgrid-key", service: "SendGrid key", pattern: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g, severity: "high", rotate: "Delete the API key in SendGrid (Settings → API Keys) and create a new one.", rotateUrl: "https://www.twilio.com/docs/sendgrid/ui/account-and-settings/api-keys" },
  { id: "twilio-key", service: "Twilio API key", pattern: /\bSK[0-9a-fA-F]{32}\b/g, severity: "high", rotate: "Delete the API key in the Twilio Console and create a new one.", rotateUrl: "https://www.twilio.com/docs/iam/api-keys" },
  { id: "resend-key", service: "Resend key", pattern: /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{16,}\b/g, severity: "high", rotate: "Delete the key on Resend (API Keys) and create a new one.", rotateUrl: "https://resend.com/api-keys" },
  { id: "tavily-key", service: "Tavily key", pattern: /\btvly-(?:dev-)?[A-Za-z0-9]{20,}\b/g, severity: "high", rotate: "Regenerate the key in the Tavily dashboard.", rotateUrl: "https://app.tavily.com/home" },
  { id: "telegram-bot", service: "Telegram bot token", pattern: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, severity: "high", rotate: "Send /revoke to @BotFather for this bot to get a new token.", rotateUrl: "https://core.telegram.org/bots/features#botfather" },
  { id: "jwt", service: "JSON Web Token", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, severity: "medium", rotate: "If it is still valid, sign users out or revoke it; if the signing secret leaked, change the secret.", rotateUrl: "https://datatracker.ietf.org/doc/html/rfc8725" },
  { id: "database-url", service: "Database password in a URL", pattern: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/[^\s:@/'"]+:[^\s@/'"]+@[^\s'"]+/g, severity: "critical", rotate: "Change the database user's password, update your apps, and check who can reach the database from the internet.", rotateUrl: "https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html" },
];

/** Documented example keys: reported as examples, not as leaks. */
const EXAMPLES = new Set(["AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"]);
const PLACEHOLDER = /^(x+|\*+|\.+|your[-_].*|<.*>|\$\{.*\}|\{\{.*\}\}|example.*|changeme|change_me|password|secret|todo|none|null|undefined|test.*|dummy.*|placeholder.*|process\.env.*|env\(.*\))$/i;
const GENERIC = /\b([A-Za-z0-9_.-]*(?:api[_-]?key|secret|token|passwd|password|pwd|client[_-]?secret|access[_-]?key|private[_-]?key|auth)[A-Za-z0-9_.-]*)["']?\s*[:=]\s*["']([^"'\s]{12,200})["']/gi;

/** Shannon entropy in bits per character. */
export function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

export type SecretHit = { rule: string; service: string; line: number; masked: string; severity: Severity; rotate: string; rotateUrl: string };

export function findSecrets(text: string): SecretHit[] {
  const hits: SecretHit[] = [];
  const seen = new Set<string>();
  const lineOf = (index: number) => text.slice(0, index).split(/\r?\n/).length;
  for (const rule of RULES) {
    for (const match of text.matchAll(rule.pattern)) {
      const value = match[0];
      const key = `${rule.id}:${value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const example = EXAMPLES.has(value);
      hits.push({
        rule: rule.id,
        service: example ? `${rule.service} (documented example)` : rule.service,
        line: lineOf(match.index ?? 0),
        masked: rule.id === "private-key" ? value : maskSecret(value),
        severity: example ? "info" : rule.severity,
        rotate: example ? "This is the example value from the provider's documentation, not a real key." : rule.rotate,
        rotateUrl: rule.rotateUrl,
      });
    }
  }
  // Values assigned to secret-sounding names, when they look random enough to be real.
  for (const match of text.matchAll(GENERIC)) {
    const value = match[2]!;
    if (PLACEHOLDER.test(value) || entropy(value) < 3.5 || /\s/.test(value)) continue;
    if (hits.some((hit) => text.slice(0, match.index).split(/\r?\n/).length === hit.line)) continue;
    hits.push({
      rule: "generic",
      service: `Value of “${match[1]}”`,
      line: lineOf(match.index ?? 0),
      masked: maskSecret(value),
      severity: "medium",
      rotate: "If this is a real credential, create a new one in the service that issued it and revoke this one. Then load secrets from environment variables or a secret manager instead of the code.",
      rotateUrl: "https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html",
    });
  }
  return hits.sort((a, b) => a.line - b.line);
}

export function secretsReport(text: string, target: string): ShieldReport {
  const findings: Finding[] = findSecrets(text).map((hit, index) => ({
    id: `${hit.rule}-${index}`,
    title: `${hit.service} on line ${hit.line}`,
    severity: hit.severity,
    evidence: `Line ${hit.line}: ${hit.masked}`,
    impact:
      hit.severity === "info"
        ? "None: it is a published example."
        : "Anyone who sees this text (a repository, a log, a screenshot) can use the credential as you, until it is revoked. Deleting it from the text is not enough once it has been shared.",
    fix: `${hit.rotate} Rotation guide: ${hit.rotateUrl}`,
    refs: [REFS.authFailures, REFS.cwe798, REFS.credsInFiles],
  }));
  return buildReport("secrets", target, findings, findings.length ? [] : ["No known key formats or high-entropy secrets were found."], [
    "Checked entirely in your browser. Nothing you pasted was sent anywhere, and secrets are shown masked.",
  ]);
}
