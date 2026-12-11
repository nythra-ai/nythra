import { describe, expect, it } from "vitest";
import { cicdReport } from "../src/lib/shield/cicd";
import { editDistance, lookalikeOf, minimumVersion, parseManifest, registryFindings, repoOf } from "../src/lib/shield/deps";
import { entropy, findSecrets, secretsReport } from "../src/lib/shield/secrets";

// Fake keys are assembled at run time so the repository never contains key-shaped strings.
const fake = {
  github: ["gh", "p_", "aB3dE5fG7hJ9kL1mN3pQ5rS7tV9wX1yZ3bC5"].join(""),
  aws: ["AK", "IA", "Z7Q3XK5M2N8P4R6T"].join(""),
  stripe: ["sk", "_live_", "51Hx7Kq2Lm9Np4Rs8Tv3Wy6Zb1Cd5Ef"].join(""),
  openrouter: ["sk-or-v1-", "0123456789abcdef".repeat(4)].join(""),
};

describe("secret leak check", () => {
  const text = [
    "const config = {",
    `  github: "${fake.github}",`,
    `  aws: "${fake.aws}",`,
    `  stripe: "${fake.stripe}",`,
    `  router: "${fake.openrouter}",`,
    '  apiToken: "Zq8vN2kL9xR4tW7yB3mH6pD1",',
    '  password: "changeme",',
    '  example: "AKIAIOSFODNN7EXAMPLE",',
    "};",
    "postgres://admin:hunter2secret@db.example.org:5432/app",
    "-----BEGIN OPENSSH PRIVATE KEY-----",
  ].join("\n");

  it("finds known key formats, high-entropy values and private keys, on the right lines", () => {
    const hits = findSecrets(text);
    expect(hits.map((hit) => `${hit.line}:${hit.rule}`)).toEqual([
      "2:github-token",
      "3:aws-access-key",
      "4:stripe-live",
      "5:openrouter-key",
      "6:generic",
      "8:aws-access-key",
      "10:database-url",
      "11:private-key",
    ]);
    expect(hits.find((hit) => hit.line === 8)!.severity).toBe("info");
    expect(hits.find((hit) => hit.rule === "stripe-live")!.severity).toBe("critical");
  });

  it("never shows a secret whole, and links a rotation guide", () => {
    const report = secretsReport(text, "pasted text");
    const all = JSON.stringify(report);
    for (const value of Object.values(fake)) expect(all).not.toContain(value);
    expect(all).not.toContain("hunter2secret");
    const github = report.findings.find((finding) => finding.title.startsWith("GitHub token"))!;
    expect(github.evidence).toBe(`Line 2: ${fake.github.slice(0, 4)}…${fake.github.slice(-3)}`);
    expect(github.fix).toContain("https://docs.github.com/");
    expect(report.notes[0]).toContain("Nothing you pasted was sent anywhere");
  });

  it("ignores placeholders and low-entropy values", () => {
    expect(findSecrets('token = "your_token_here"\nsecret: "aaaaaaaaaaaaaaaa"')).toEqual([]);
    expect(entropy("aaaa")).toBe(0);
    expect(entropy("abcd")).toBe(2);
  });
});

const WORKFLOW = `name: release
on:
  pull_request_target:
    types: [opened]
permissions: write-all
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - uses: some-org/deploy-action@main
      - name: Greet
        run: echo "Thanks for \${{ github.event.pull_request.title }}"
      - name: Debug
        run: echo \${{ secrets.DEPLOY_TOKEN }} | base64
      - uses: some-org/pinned@0123456789abcdef0123456789abcdef01234567
`;

describe("CI/CD check", () => {
  it("finds the problems in a deliberately unsafe workflow", () => {
    const report = cicdReport(WORKFLOW, "release.yml");
    if ("error" in report) throw new Error(report.error);
    const byId = (prefix: string) => report.findings.filter((finding) => finding.id.startsWith(prefix));
    expect(byId("prt-checkout")[0]!.severity).toBe("critical");
    expect(byId("permissions-write-all")[0]!.severity).toBe("high");
    expect(new Set(byId("unpinned-").map((finding) => finding.title))).toEqual(
      new Set(["Action some-org/deploy-action@main is not pinned to a commit", "Action actions/checkout@v4 is not pinned to a commit"]),
    );
    expect(byId("injection-")[0]!.evidence).toBe('Line 15: run: echo "Thanks for ${{ github.event.pull_request.title }}"');
    expect(byId("secret-log-")).toHaveLength(1);
    expect(report.grade).toBe("F");
    expect(report.findings.every((finding) => finding.refs.some((ref) => ref.label.startsWith("OWASP CI/CD Top 10")))).toBe(true);
  });

  it("passes a careful workflow and refuses things that are not workflows", () => {
    const safe = `on: [push]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567
      - run: npm test
`;
    const report = cicdReport(safe, "ci.yml");
    expect("error" in report ? report.error : report.findings).toEqual([]);
    expect(cicdReport("just: [text", "x")).toHaveProperty("error");
    expect(cicdReport("name: hello", "x")).toEqual({ error: "This does not look like a GitHub Actions workflow (it has no jobs)." });
  });
});

describe("dependency check helpers", () => {
  it("reads lockfile v3, v1 and package.json ranges", () => {
    const v3 = parseManifest(JSON.stringify({ lockfileVersion: 3, packages: { "": { dependencies: { lodash: "^4.17.15" } }, "node_modules/lodash": { version: "4.17.15" }, "node_modules/a/node_modules/minimist": { version: "1.2.0" } } }));
    expect("error" in v3 ? [] : v3.dependencies).toEqual([
      { name: "lodash", version: "4.17.15", direct: true, exact: true },
      { name: "minimist", version: "1.2.0", direct: false, exact: true },
    ]);
    const v1 = parseManifest(JSON.stringify({ lockfileVersion: 1, dependencies: { a: { version: "1.0.0", dependencies: { b: { version: "2.0.0" } } } } }));
    expect("error" in v1 ? [] : v1.dependencies.map((dep) => `${dep.name}@${dep.version}:${dep.direct}`)).toEqual(["a@1.0.0:true", "b@2.0.0:false"]);
    const manifest = parseManifest(JSON.stringify({ dependencies: { react: "^19.1.0", local: "file:../x" }, devDependencies: { vitest: "5.1.2" } }));
    expect("error" in manifest ? [] : manifest.dependencies).toEqual([
      { name: "react", version: "19.1.0", direct: true, exact: false },
      { name: "vitest", version: "5.1.2", direct: true, exact: true },
    ]);
    expect(parseManifest("{nope")).toHaveProperty("error");
    expect(minimumVersion("~1.2")).toBe("1.2.0");
  });

  it("spots look-alike names, not the real ones", () => {
    expect(editDistance("lodahs", "lodash")).toBe(1);
    expect(lookalikeOf("lodahs")).toBe("lodash");
    expect(lookalikeOf("expresss")).toBe("express");
    expect(lookalikeOf("cross_env")).toBe("cross-env");
    expect(lookalikeOf("lodash")).toBeNull();
    expect(lookalikeOf("@scope/lodahs")).toBeNull();
    expect(lookalikeOf("my-internal-thing")).toBeNull();
  });

  it("turns registry signals into findings", () => {
    expect(registryFindings("internal-billing", { exists: false, installScript: false, weeklyDownloads: null, created: null })[0]!.severity).toBe("high");
    expect(registryFindings("@acme/billing", { exists: false, installScript: false, weeklyDownloads: null, created: null })[0]!.severity).toBe("info");
    const fresh = registryFindings("tiny-pkg", { exists: true, installScript: true, weeklyDownloads: 12, created: "2026-12-01T00:00:00Z" }, Date.parse("2026-12-11"));
    expect(fresh.map((item) => `${item.id}:${item.severity}`)).toEqual(["rare-tiny-pkg:medium", "install-script-tiny-pkg:low"]);
    expect(repoOf("https://github.com/vercel/next.js")).toBe("vercel/next.js");
    expect(repoOf("not a repo")).toBeNull();
  });
});
