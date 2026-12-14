/**
 * Shield reports (phase 09): findings with evidence, impact, fix and standard references, and the
 * A–F grade. Shared by the API (Site Check, page scan) and the browser (dependencies, secrets,
 * CI/CD, text scan), so every report is graded the same way. Pure.
 */

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type ShieldCheckKind =
  | "site"
  | "dependencies"
  | "secrets"
  | "cicd"
  | "injection"
  | "visibility"
  | "quantum-tls"
  | "quantum-ssh"
  | "quantum-code"
  | "quantum-wallet"
  | "mcp-config"
  | "mcp-tools"
  | "mcp-remote"
  | "accessibility";

export type Reference = { label: string; url: string };

export type Finding = {
  id: string;
  title: string;
  severity: Severity;
  /** The real header, line or value the finding is based on. */
  evidence: string;
  impact: string;
  fix: string;
  refs: Reference[];
};

export type ShieldReport = {
  kind: ShieldCheckKind;
  /** What was checked: a URL, a file name, "pasted text". */
  target: string;
  checkedAt: string;
  findings: Finding[];
  /** Things checked and found fine, so the report shows what was looked at. */
  passed: string[];
  notes: string[];
  score: number;
  grade: Grade;
};

export type Grade = "A" | "B" | "C" | "D" | "F";

/** Points taken off per finding. Info findings cost nothing. */
export const SEVERITY_PENALTY: Record<Severity, number> = { critical: 40, high: 20, medium: 10, low: 4, info: 0 };

export const SEVERITY_ORDER: Severity[] = ["critical", "high", "medium", "low", "info"];

/** The grade from the score: A ≥ 90, B ≥ 80, C ≥ 65, D ≥ 50, F below. Any critical finding caps the grade at D. */
export const GRADE_RULES = "Score = 100 minus 40 per critical, 20 per high, 10 per medium and 4 per low finding (info costs nothing), never below 0. A = 90 or more, B = 80 or more, C = 65 or more, D = 50 or more, F = below 50. A critical finding means the grade is at most D.";

export function scoreOf(findings: Finding[]): { score: number; grade: Grade } {
  const score = Math.max(0, 100 - findings.reduce((sum, finding) => sum + SEVERITY_PENALTY[finding.severity], 0));
  let grade: Grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : score >= 50 ? "D" : "F";
  if (findings.some((finding) => finding.severity === "critical") && grade !== "F") grade = "D";
  return { score, grade };
}

export function buildReport(kind: ShieldCheckKind, target: string, findings: Finding[], passed: string[], notes: string[] = []): ShieldReport {
  const sorted = [...findings].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  return { kind, target, checkedAt: new Date().toISOString(), findings: sorted, passed, notes, ...scoreOf(sorted) };
}

const cwe = (id: number, name: string): Reference => ({ label: `CWE-${id}: ${name}`, url: `https://cwe.mitre.org/data/definitions/${id}.html` });
const owasp = (code: string, name: string, slug: string): Reference => ({ label: `OWASP Top 10 ${code} ${name}`, url: `https://owasp.org/Top10/${slug}/` });
const attack = (id: string, name: string): Reference => ({ label: `MITRE ATT&CK ${id}: ${name}`, url: `https://attack.mitre.org/techniques/${id.replace(".", "/")}/` });
const cicd = (id: number, name: string, slug: string): Reference => ({
  label: `OWASP CI/CD Top 10 CICD-SEC-${id}: ${name}`,
  url: `https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-${String(id).padStart(2, "0")}-${slug}`,
});

/** The references used by Shield's checks, in one place. */
export const REFS = {
  misconfiguration: owasp("A05:2021", "Security Misconfiguration", "A05_2021-Security_Misconfiguration"),
  crypto: owasp("A02:2021", "Cryptographic Failures", "A02_2021-Cryptographic_Failures"),
  accessControl: owasp("A01:2021", "Broken Access Control", "A01_2021-Broken_Access_Control"),
  outdated: owasp("A06:2021", "Vulnerable and Outdated Components", "A06_2021-Vulnerable_and_Outdated_Components"),
  integrity: owasp("A08:2021", "Software and Data Integrity Failures", "A08_2021-Software_and_Data_Integrity_Failures"),
  authFailures: owasp("A07:2021", "Identification and Authentication Failures", "A07_2021-Identification_and_Authentication_Failures"),
  llmInjection: { label: "OWASP Top 10 for LLM Applications LLM01:2025 Prompt Injection", url: "https://genai.owasp.org/llmrisk/llm01-prompt-injection/" },
  cwe200: cwe(200, "Exposure of Sensitive Information to an Unauthorized Actor"),
  cwe250: cwe(250, "Execution with Unnecessary Privileges"),
  cwe290: cwe(290, "Authentication Bypass by Spoofing"),
  cwe319: cwe(319, "Cleartext Transmission of Sensitive Information"),
  cwe532: cwe(532, "Insertion of Sensitive Information into Log File"),
  cwe614: cwe(614, "Sensitive Cookie in HTTPS Session Without 'Secure' Attribute"),
  cwe693: cwe(693, "Protection Mechanism Failure"),
  cwe78: cwe(78, "Improper Neutralization of Special Elements used in an OS Command"),
  cwe798: cwe(798, "Use of Hard-coded Credentials"),
  cwe829: cwe(829, "Inclusion of Functionality from Untrusted Control Sphere"),
  cwe1004: cwe(1004, "Sensitive Cookie Without 'HttpOnly' Flag"),
  cwe1021: cwe(1021, "Improper Restriction of Rendered UI Layers or Frames"),
  cwe1275: cwe(1275, "Sensitive Cookie with Improper SameSite Attribute"),
  cwe1357: cwe(1357, "Reliance on Insufficiently Trustworthy Component"),
  cwe1395: cwe(1395, "Dependency on Vulnerable Third-Party Component"),
  cwe1427: cwe(1427, "Improper Neutralization of Input Used for LLM Prompting"),
  aitm: attack("T1557", "Adversary-in-the-Middle"),
  cookieTheft: attack("T1539", "Steal Web Session Cookie"),
  phishing: attack("T1566", "Phishing"),
  hostInfo: attack("T1592", "Gather Victim Host Information"),
  driveBy: attack("T1189", "Drive-by Compromise"),
  supplyDeps: attack("T1195.001", "Compromise Software Dependencies and Development Tools"),
  supplyChain: attack("T1195.002", "Compromise Software Supply Chain"),
  unixShell: attack("T1059.004", "Command and Scripting Interpreter: Unix Shell"),
  credsInFiles: attack("T1552.001", "Unsecured Credentials: Credentials In Files"),
  cicdDependencyChain: cicd(3, "Dependency Chain Abuse", "Dependency-Chain-Abuse"),
  cicdPoisonedPipeline: cicd(4, "Poisoned Pipeline Execution (PPE)", "Poisoned-Pipeline-Execution"),
  cicdPbac: cicd(5, "Insufficient Pipeline-Based Access Controls", "Insufficient-PBAC"),
  cicdCredentials: cicd(6, "Insufficient Credential Hygiene", "Insufficient-Credential-Hygiene"),
  seoTitle: { label: "Google Search Central: title links", url: "https://developers.google.com/search/docs/appearance/title-link" },
  seoSnippet: { label: "Google Search Central: meta description and snippets", url: "https://developers.google.com/search/docs/appearance/snippet" },
  seoCanonical: { label: "Google Search Central: canonical URLs", url: "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls" },
  seoRobots: { label: "Google Search Central: robots.txt", url: "https://developers.google.com/search/docs/crawling-indexing/robots/intro" },
  seoMetaRobots: { label: "Google Search Central: robots meta tag", url: "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag" },
  seoSitemap: { label: "Google Search Central: sitemaps", url: "https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview" },
  seoImages: { label: "Google Search Central: image SEO (alt text)", url: "https://developers.google.com/search/docs/appearance/google-images" },
  seoHreflang: { label: "Google Search Central: localized versions (hreflang)", url: "https://developers.google.com/search/docs/specialty/international/localized-versions" },
  seoJavascript: { label: "Google Search Central: JavaScript SEO basics", url: "https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics" },
  seoStructured: { label: "Google Search Central: structured data", url: "https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data" },
  seoMobile: { label: "Google Search Central: mobile-first indexing", url: "https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing" },
  seoRedirects: { label: "Google Search Central: redirects", url: "https://developers.google.com/search/docs/crawling-indexing/301-redirects" },
  openGraph: { label: "The Open Graph protocol", url: "https://ogp.me/" },
  schemaOrg: { label: "Schema.org", url: "https://schema.org/" },
  llmsTxt: { label: "llms.txt proposal", url: "https://llmstxt.org/" },
  webVitals: { label: "web.dev: Core Web Vitals", url: "https://web.dev/articles/vitals" },
  securityTxt: { label: "RFC 9116: A File Format to Aid in Security Vulnerability Disclosure", url: "https://www.rfc-editor.org/rfc/rfc9116" },
  dmarc: { label: "RFC 7489: DMARC", url: "https://www.rfc-editor.org/rfc/rfc7489" },
  spf: { label: "RFC 7208: SPF", url: "https://www.rfc-editor.org/rfc/rfc7208" },
  cwe327: cwe(327, "Use of a Broken or Risky Cryptographic Algorithm"),
  fips203: { label: "NIST FIPS 203: ML-KEM (Module-Lattice-Based Key-Encapsulation Mechanism)", url: "https://csrc.nist.gov/pubs/fips/203/final" },
  fips204: { label: "NIST FIPS 204: ML-DSA (Module-Lattice-Based Digital Signature)", url: "https://csrc.nist.gov/pubs/fips/204/final" },
  fips205: { label: "NIST FIPS 205: SLH-DSA (Stateless Hash-Based Digital Signature)", url: "https://csrc.nist.gov/pubs/fips/205/final" },
  nistIr8547: { label: "NIST IR 8547: Transition to Post-Quantum Cryptography Standards", url: "https://csrc.nist.gov/pubs/ir/8547/final" },
  openssl35: { label: "OpenSSL 3.5 release notes (hybrid ML-KEM groups by default)", url: "https://openssl-library.org/news/openssl-3.5-notes/" },
  go124: { label: "Go 1.24 release notes: X25519MLKEM768 on by default in crypto/tls", url: "https://go.dev/doc/go1.24" },
  cloudflarePqc: { label: "Cloudflare: post-quantum cryptography", url: "https://developers.cloudflare.com/ssl/post-quantum-cryptography/" },
  nginxEcdhCurve: { label: "nginx: ssl_ecdh_curve", url: "https://nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_ecdh_curve" },
  openssh99: { label: "OpenSSH 9.9 release notes (mlkem768x25519-sha256)", url: "https://www.openssh.org/txt/release-9.9" },
  openssh10: { label: "OpenSSH 10.0 release notes (ML-KEM hybrid by default)", url: "https://www.openssh.org/txt/release-10.0" },
  mcpTools: { label: "MCP specification: Tools", url: "https://modelcontextprotocol.io/specification/2026-07-28/server/tools" },
  mcpSecurity: { label: "MCP: Security Best Practices", url: "https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices" },
  mcpTransport: { label: "MCP specification: Streamable HTTP", url: "https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http" },
  ...Object.fromEntries(
    (
      [
        ["wcagNonText", "1.1.1 Non-text Content", "non-text-content"],
        ["wcagInfo", "1.3.1 Info and Relationships", "info-and-relationships"],
        ["wcagAudio", "1.4.2 Audio Control", "audio-control"],
        ["wcagResize", "1.4.4 Resize Text", "resize-text"],
        ["wcagTitled", "2.4.2 Page Titled", "page-titled"],
        ["wcagFocusOrder", "2.4.3 Focus Order", "focus-order"],
        ["wcagLinkPurpose", "2.4.4 Link Purpose (In Context)", "link-purpose-in-context"],
        ["wcagHeadings", "2.4.6 Headings and Labels", "headings-and-labels"],
        ["wcagTarget", "2.5.8 Target Size (Minimum)", "target-size-minimum"],
        ["wcagLanguage", "3.1.1 Language of Page", "language-of-page"],
        ["wcagName", "4.1.2 Name, Role, Value", "name-role-value"],
      ] as const
    ).map(([key, label, slug]) => [key, { label: `WCAG 2.2 SC ${label}`, url: `https://www.w3.org/WAI/WCAG22/Understanding/${slug}` }]),
  ) as Record<
    "wcagNonText" | "wcagInfo" | "wcagAudio" | "wcagResize" | "wcagTitled" | "wcagFocusOrder" | "wcagLinkPurpose" | "wcagHeadings" | "wcagTarget" | "wcagLanguage" | "wcagName",
    Reference
  >,
  llmExcessiveAgency: { label: "OWASP Top 10 for LLM Applications LLM06:2025 Excessive Agency", url: "https://genai.owasp.org/llmrisk/llm062025-excessive-agency/" },
} satisfies Record<string, Reference>;

/** Hides a secret, keeping just enough to recognize it ("ghp_…7Qx"). Secrets are never shown whole. */
export function maskSecret(value: string): string {
  if (value.length <= 8) return "•".repeat(value.length);
  return `${value.slice(0, 4)}…${value.slice(-3)}`;
}
