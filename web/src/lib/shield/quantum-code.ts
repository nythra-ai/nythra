import { REFS, buildReport } from "@nythra/shared";
import type { Finding, Reference, Severity, ShieldReport } from "@nythra/shared";

/**
 * Crypto Inventory (Quantum Readiness), entirely in the browser: finds the public-key
 * cryptography a quantum computer could break (RSA, elliptic curves, Diffie-Hellman) in code,
 * config files, keys and npm dependencies, and the post-quantum algorithms already in use.
 * The text is never sent anywhere. Pure, unit tested.
 */

/** How the algorithm is used decides the urgency: recorded key exchanges can be decrypted later. */
type Use = "exchange" | "signature" | "keys" | "symmetric";

type Hit = { algorithm: string; use: Use; line: number; text: string };

type LineRule = { pattern: RegExp; algorithm: string | ((match: RegExpMatchArray) => string | null); use: Use | ((match: RegExpMatchArray) => Use) };

const NODE_KEY_TYPES: Record<string, [string, Use]> = {
  rsa: ["RSA", "keys"],
  "rsa-pss": ["RSA", "signature"],
  ec: ["Elliptic curve (ECDSA/ECDH)", "keys"],
  ed25519: ["Ed25519", "signature"],
  ed448: ["Ed448", "signature"],
  x25519: ["X25519", "exchange"],
  x448: ["X448", "exchange"],
  dsa: ["DSA", "signature"],
  dh: ["Diffie-Hellman", "exchange"],
};

const PY_MODULES: Record<string, [string, Use]> = {
  rsa: ["RSA", "keys"],
  ec: ["Elliptic curve (ECDSA/ECDH)", "keys"],
  ed25519: ["Ed25519", "signature"],
  ed448: ["Ed448", "signature"],
  dsa: ["DSA", "signature"],
  x25519: ["X25519", "exchange"],
  x448: ["X448", "exchange"],
  dh: ["Diffie-Hellman", "exchange"],
};

const JAVA_KEYS: Record<string, [string, Use]> = {
  RSA: ["RSA", "keys"],
  EC: ["Elliptic curve (ECDSA/ECDH)", "keys"],
  DSA: ["DSA", "signature"],
  DH: ["Diffie-Hellman", "exchange"],
  DIFFIEHELLMAN: ["Diffie-Hellman", "exchange"],
  ED25519: ["Ed25519", "signature"],
  XDH: ["X25519", "exchange"],
  X25519: ["X25519", "exchange"],
};

const RULES: LineRule[] = [
  // JavaScript / TypeScript (Node crypto, WebCrypto, common libraries)
  { pattern: /generateKeyPair(?:Sync)?\s*\(\s*['"`]([a-z0-9-]+)['"`]/i, algorithm: (m) => NODE_KEY_TYPES[m[1]!.toLowerCase()]?.[0] ?? null, use: (m) => NODE_KEY_TYPES[m[1]!.toLowerCase()]?.[1] ?? "keys" },
  { pattern: /\bcreateECDH\s*\(/, algorithm: "ECDH", use: "exchange" },
  { pattern: /\bcreateDiffieHellman(?:Group)?\s*\(/, algorithm: "Diffie-Hellman", use: "exchange" },
  { pattern: /\b(?:publicEncrypt|privateDecrypt)\s*\(/, algorithm: "RSA", use: "exchange" },
  { pattern: /['"`](RSA-OAEP)['"`]/, algorithm: "RSA", use: "exchange" },
  { pattern: /['"`](ECDH)['"`]/, algorithm: "ECDH", use: "exchange" },
  { pattern: /['"`](X25519)['"`]/, algorithm: "X25519", use: "exchange" },
  { pattern: /['"`](RSASSA-PKCS1-v1_5|RSA-PSS)['"`]/, algorithm: "RSA", use: "signature" },
  { pattern: /['"`](ECDSA)['"`]/, algorithm: "ECDSA", use: "signature" },
  { pattern: /['"`](Ed25519)['"`]/, algorithm: "Ed25519", use: "signature" },
  { pattern: /\b(?:alg(?:orithms?)?)\s*[:=]\s*\[?\s*['"`]((?:RS|PS)(?:256|384|512))['"`]/, algorithm: "RSA (JWT)", use: "signature" },
  { pattern: /\b(?:alg(?:orithms?)?)\s*[:=]\s*\[?\s*['"`](ES(?:256K?|384|512))['"`]/, algorithm: "ECDSA (JWT)", use: "signature" },
  { pattern: /\b(?:alg(?:orithms?)?)\s*[:=]\s*\[?\s*['"`](EdDSA)['"`]/, algorithm: "EdDSA (JWT)", use: "signature" },
  { pattern: /\bnacl\.box\b|\bcrypto_box(?:_seal)?\b|\bcrypto_kx_/, algorithm: "X25519", use: "exchange" },
  { pattern: /\bnacl\.sign\b|\bcrypto_sign_(?:detached|keypair)\b/, algorithm: "Ed25519", use: "signature" },
  { pattern: /\bsecp256k1\b/i, algorithm: "secp256k1 (ECDSA)", use: "signature" },
  // Python
  { pattern: /from\s+cryptography\.hazmat\.primitives\.asymmetric\s+import\s+([\w, ()]+)/, algorithm: () => "python-import", use: "keys" },
  { pattern: /\bfrom\s+Crypto(?:dome)?\.PublicKey\s+import\s+([\w, ]+)/, algorithm: () => "pycryptodome-import", use: "keys" },
  { pattern: /\bPKCS1_OAEP\b|padding\.OAEP\s*\(/, algorithm: "RSA", use: "exchange" },
  { pattern: /^\s*(?:import\s+ecdsa\b|from\s+ecdsa\s+import)/, algorithm: "ECDSA", use: "signature" },
  // Go
  { pattern: /"crypto\/rsa"/, algorithm: "RSA", use: "keys" },
  { pattern: /"crypto\/ecdsa"/, algorithm: "ECDSA", use: "signature" },
  { pattern: /"crypto\/ecdh"/, algorithm: "ECDH", use: "exchange" },
  { pattern: /"crypto\/ed25519"/, algorithm: "Ed25519", use: "signature" },
  { pattern: /"crypto\/dsa"/, algorithm: "DSA", use: "signature" },
  { pattern: /"golang\.org\/x\/crypto\/curve25519"/, algorithm: "X25519", use: "exchange" },
  // Java / Kotlin
  { pattern: /KeyPairGenerator\.getInstance\(\s*"([A-Za-z0-9]+)"/, algorithm: (m) => JAVA_KEYS[m[1]!.toUpperCase()]?.[0] ?? null, use: (m) => JAVA_KEYS[m[1]!.toUpperCase()]?.[1] ?? "keys" },
  { pattern: /KeyAgreement\.getInstance\(\s*"(ECDH|DH|XDH|X25519|DiffieHellman)"/i, algorithm: (m) => (/^(XDH|X25519)$/i.test(m[1]!) ? "X25519" : /ECDH/i.test(m[1]!) ? "ECDH" : "Diffie-Hellman"), use: "exchange" },
  { pattern: /Signature\.getInstance\(\s*"[A-Za-z0-9]*with(RSA|ECDSA|DSA)/i, algorithm: (m) => m[1]!.toUpperCase(), use: "signature" },
  { pattern: /Cipher\.getInstance\(\s*"RSA/i, algorithm: "RSA", use: "exchange" },
  // Keys, certificates and commands
  { pattern: /-----BEGIN (RSA|EC|DSA) (?:PRIVATE|PUBLIC) KEY-----/, algorithm: (m) => (m[1] === "EC" ? "Elliptic curve (ECDSA/ECDH)" : m[1]!), use: "keys" },
  { pattern: /^\s*(ssh-rsa|ssh-dss|ecdsa-sha2-nistp\d+|ssh-ed25519) AAAA/, algorithm: (m) => (m[1] === "ssh-rsa" ? "RSA" : m[1] === "ssh-dss" ? "DSA" : m[1] === "ssh-ed25519" ? "Ed25519" : "ECDSA"), use: "signature" },
  { pattern: /\bopenssl\s+(genrsa|ecparam|dhparam)\b/, algorithm: (m) => (m[1] === "genrsa" ? "RSA" : m[1] === "dhparam" ? "Diffie-Hellman" : "Elliptic curve (ECDSA/ECDH)"), use: "keys" },
  { pattern: /\bopenssl\s+genpkey\b.*-algorithm\s+(RSA|EC|ED25519|X25519|DH)\b/i, algorithm: (m) => NODE_KEY_TYPES[m[1]!.toLowerCase()]?.[0] ?? "Elliptic curve (ECDSA/ECDH)", use: (m) => NODE_KEY_TYPES[m[1]!.toLowerCase()]?.[1] ?? "keys" },
  { pattern: /\bssh-keygen\b.*-t\s+(rsa|ecdsa|ed25519|dsa)\b/, algorithm: (m) => ({ rsa: "RSA", ecdsa: "ECDSA", ed25519: "Ed25519", dsa: "DSA" })[m[1] as "rsa"], use: "signature" },
  // Symmetric: only informational (AES-128 is still accepted by NIST)
  { pattern: /\baes[-_]?128\b|\bAES_128_/i, algorithm: "AES-128", use: "symmetric" },
];

/** Settings that choose a key exchange: flagged when none of their entries is post-quantum. */
const SETTINGS: { pattern: RegExp; algorithm: string; pq: RegExp }[] = [
  { pattern: /^\s*ssl_ecdh_curve\s+([^;#]+)/, algorithm: "TLS key exchange (nginx ssl_ecdh_curve)", pq: /mlkem/i },
  { pattern: /^\s*SSLOpenSSLConfCmd\s+(?:Groups|Curves)\s+(\S+)/i, algorithm: "TLS key exchange (Apache Groups)", pq: /mlkem/i },
  { pattern: /^\s*KexAlgorithms\s+(\S+)/, algorithm: "SSH key exchange (KexAlgorithms)", pq: /mlkem|sntrup/i },
];

const POST_QUANTUM = /\b(ML-?KEM(?:-?\d+)?|ML-?DSA(?:-?\d+)?|SLH-?DSA|X25519MLKEM768|SecP256r1MLKEM768|mlkem768x25519|sntrup761x25519|crypto\/mlkem|@noble\/post-quantum|liboqs|crystals-kyber|kyber(?:512|768|1024)|dilithium[235]?|sphincs\+?|falcon-?(?:512|1024))\b/i;

/** npm packages and what they bring. Ambiguous ones (jsonwebtoken, jose) are noted, not flagged. */
const PACKAGES: Record<string, [string, Use]> = {
  "node-forge": ["RSA", "keys"],
  "node-rsa": ["RSA", "keys"],
  jsrsasign: ["RSA / ECDSA", "signature"],
  elliptic: ["Elliptic curve (ECDSA/ECDH)", "keys"],
  secp256k1: ["secp256k1 (ECDSA)", "signature"],
  "@noble/secp256k1": ["secp256k1 (ECDSA)", "signature"],
  "@noble/ed25519": ["Ed25519", "signature"],
  "@noble/curves": ["Elliptic curve (ECDSA/ECDH)", "keys"],
  tweetnacl: ["X25519 / Ed25519", "keys"],
  "libsodium-wrappers": ["X25519 / Ed25519", "keys"],
  "sodium-native": ["X25519 / Ed25519", "keys"],
  openpgp: ["RSA / ECC (OpenPGP)", "keys"],
  ssh2: ["SSH key exchange and host keys", "keys"],
  ethers: ["secp256k1 (Ethereum signatures)", "signature"],
  web3: ["secp256k1 (Ethereum signatures)", "signature"],
  viem: ["secp256k1 (Ethereum signatures)", "signature"],
  "bitcoinjs-lib": ["secp256k1 (Bitcoin signatures)", "signature"],
  "@solana/web3.js": ["Ed25519 (Solana signatures)", "signature"],
};
const PQ_PACKAGES = new Set(["@noble/post-quantum", "mlkem", "crystals-kyber", "pqc-kyber", "liboqs-node", "@openquantumsafe/liboqs"]);
const AMBIGUOUS_PACKAGES: Record<string, string> = {
  jsonwebtoken: "jsonwebtoken: quantum-safe only if you sign with HS256/HS384/HS512 (a shared secret); RS*, PS*, ES* and EdDSA are not.",
  jose: "jose: quantum-safe only with HMAC (HS*) or direct symmetric encryption; RSA, EC and EdDSA algorithms are not.",
};

function packageNames(text: string): string[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const root = (record.packages as Record<string, Record<string, unknown>> | undefined)?.[""] ?? record;
  const names = new Set<string>();
  for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    const deps = root[field];
    if (deps && typeof deps === "object") for (const name of Object.keys(deps)) names.add(name);
  }
  return [...names];
}

const shorten = (line: string) => {
  const trimmed = line.trim().replace(/[A-Za-z0-9+/=]{40,}/g, (blob) => `${blob.slice(0, 8)}…`);
  return trimmed.length > 140 ? `${trimmed.slice(0, 137)}…` : trimmed;
};

export type InventoryScan = { hits: Hit[]; postQuantum: { line: number; text: string }[]; notes: string[] };

export function scanCrypto(text: string): InventoryScan {
  const hits: Hit[] = [];
  const postQuantum: { line: number; text: string }[] = [];
  const notes: string[] = [];
  const packages = packageNames(text);
  const lines = text.split(/\r?\n/);
  if (packages) {
    for (const name of packages) {
      const line = lines.findIndex((row) => row.includes(`"${name}"`)) + 1;
      if (PQ_PACKAGES.has(name)) postQuantum.push({ line, text: name });
      const known = PACKAGES[name];
      if (known) hits.push({ algorithm: known[0], use: known[1], line, text: `"${name}" in dependencies` });
      if (AMBIGUOUS_PACKAGES[name]) notes.push(AMBIGUOUS_PACKAGES[name]!);
    }
    return { hits, postQuantum, notes };
  }
  lines.forEach((row, index) => {
    const line = index + 1;
    if (row.length > 4000) return;
    if (POST_QUANTUM.test(row)) postQuantum.push({ line, text: shorten(row) });
    for (const setting of SETTINGS) {
      const match = setting.pattern.exec(row);
      if (match && !setting.pq.test(match[1]!)) hits.push({ algorithm: setting.algorithm, use: "exchange", line, text: shorten(row) });
    }
    for (const rule of RULES) {
      const match = rule.pattern.exec(row);
      if (!match) continue;
      const algorithm = typeof rule.algorithm === "function" ? rule.algorithm(match) : rule.algorithm;
      if (algorithm === "python-import" || algorithm === "pycryptodome-import") {
        const names = match[1]!.replace(/[()]/g, "").split(",").map((name) => name.trim());
        for (const name of names) {
          const known = algorithm === "python-import" ? PY_MODULES[name] : ({ RSA: ["RSA", "keys"], ECC: ["Elliptic curve (ECDSA/ECDH)", "keys"], DSA: ["DSA", "signature"] } as Record<string, [string, Use]>)[name];
          if (known) hits.push({ algorithm: known[0], use: known[1], line, text: shorten(row) });
        }
        continue;
      }
      if (!algorithm) continue;
      const use = typeof rule.use === "function" ? rule.use(match) : rule.use;
      hits.push({ algorithm, use, line, text: shorten(row) });
    }
  });
  return { hits, postQuantum, notes };
}

const HARVEST =
  "A quantum computer large enough to run Shor's algorithm could recover these keys. Data protected by a key exchange can be recorded today and decrypted then (\"harvest now, decrypt later\"), so anything that must stay secret for years is already exposed.";

const TEXT: Record<Use, { severity: Severity; title: (algorithm: string) => string; impact: string; fix: string; refs: Reference[] }> = {
  exchange: {
    severity: "high",
    title: (algorithm) => `${algorithm}: key exchange or encryption a quantum computer can break`,
    impact: HARVEST,
    fix: "Move key exchange to a hybrid with ML-KEM (NIST FIPS 203): X25519MLKEM768 for TLS, mlkem768x25519-sha256 for SSH, or a vetted library (for example @noble/post-quantum or liboqs) for your own protocol. Keep the classic part alongside it until the new one is widely trusted.",
    refs: [REFS.fips203, REFS.nistIr8547, REFS.cwe327],
  },
  signature: {
    severity: "medium",
    title: (algorithm) => `${algorithm} signatures`,
    impact: "Once a large quantum computer exists, these signatures could be forged. Signatures made before then stay valid, so the urgency is in long-lived keys: code signing, firmware, root certificates and wallets.",
    fix: "List where each key is used and how long it must stay trusted, and plan the move to ML-DSA (FIPS 204) or SLH-DSA (FIPS 205) as your platform supports them, long-lived keys first.",
    refs: [REFS.fips204, REFS.fips205, REFS.nistIr8547, REFS.cwe327],
  },
  keys: {
    severity: "medium",
    title: (algorithm) => `${algorithm} keys`,
    impact: `Used for encryption or key exchange: ${HARVEST} Used for signatures: they could be forged once such a computer exists.`,
    fix: "Find out what each key does. For encryption and key exchange, move to a hybrid with ML-KEM (FIPS 203) first; for signatures, plan ML-DSA (FIPS 204) or SLH-DSA (FIPS 205).",
    refs: [REFS.fips203, REFS.fips204, REFS.nistIr8547, REFS.cwe327],
  },
  symmetric: {
    severity: "info",
    title: () => "AES-128 (fine for now)",
    impact: "A quantum computer speeds up key search on symmetric ciphers far less than it breaks public keys, and NIST still accepts AES-128. AES-256 keeps a wider margin for data that must stay secret for decades.",
    fix: "Nothing urgent. Prefer AES-256 for new designs and long-term data.",
    refs: [REFS.nistIr8547],
  },
};

export function quantumCodeReport(text: string, target: string): ShieldReport {
  const scan = scanCrypto(text);
  const groups = new Map<string, Hit[]>();
  for (const hit of scan.hits) {
    const key = `${hit.use}|${hit.algorithm}`;
    const list = groups.get(key) ?? [];
    // Two rules can match the same line (a Java call and its quoted name): count it once.
    if (!list.some((seen) => seen.line === hit.line && seen.text === hit.text)) groups.set(key, [...list, hit]);
  }
  const findings: Finding[] = [...groups.entries()].map(([key, hits]) => {
    const [use, algorithm] = key.split("|") as [Use, string];
    const copy = TEXT[use];
    const shown = hits.slice(0, 4).map((hit) => (hit.line ? `line ${hit.line}: ${hit.text}` : hit.text));
    return {
      id: `pq-${use}-${algorithm.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      title: copy.title(algorithm),
      severity: copy.severity,
      evidence: shown.join("\n") + (hits.length > 4 ? `\n…and ${hits.length - 4} more` : ""),
      impact: copy.impact,
      fix: copy.fix,
      refs: copy.refs,
    };
  });
  const passed = scan.postQuantum.length
    ? [`Post-quantum cryptography already in use: ${scan.postQuantum.slice(0, 4).map((item) => (item.line ? `line ${item.line}: ${item.text}` : item.text)).join("; ")}.`]
    : [];
  if (!findings.length) passed.push("No quantum-vulnerable public-key cryptography was recognized.");
  const notes = [
    ...scan.notes,
    "Checked in your browser; the text was not sent anywhere.",
    "Recognizes common APIs in JavaScript/TypeScript, Python, Go and Java, PEM key headers, SSH public keys, OpenSSL and ssh-keygen commands, nginx/Apache/sshd key exchange settings, and npm dependencies (package.json or package-lock.json). Other code was not understood, so an empty report is not proof.",
  ];
  return buildReport("quantum-code", target, findings, passed, notes);
}
