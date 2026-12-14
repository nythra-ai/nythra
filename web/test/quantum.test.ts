import { describe, expect, it } from "vitest";
import { quantumCodeReport, scanCrypto } from "../src/lib/shield/quantum-code";
import { bitcoinReport, decodeSegwit, ethereumReport, formatUnits, parseWalletAddress } from "../src/lib/shield/wallet";

const ids = (text: string) => quantumCodeReport(text, "test").findings.map((finding) => finding.id).sort();

describe("Crypto Inventory", () => {
  it("finds key exchange, signatures and keys across languages", () => {
    const code = [
      `const { publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });`,
      `const alice = crypto.createECDH("prime256v1");`,
      `await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);`,
      `jwt.sign(payload, key, { algorithm: "RS256" });`,
      `from cryptography.hazmat.primitives.asymmetric import rsa, x25519`,
      `import "crypto/ecdsa"`,
      `KeyAgreement ka = KeyAgreement.getInstance("ECDH");`,
      `ssh-keygen -t ed25519 -C deploy`,
    ].join("\n");
    const found = scanCrypto(code).hits.map((hit) => `${hit.use}:${hit.algorithm}:${hit.line}`);
    expect(found).toEqual(
      expect.arrayContaining(["keys:RSA:1", "exchange:ECDH:2", "signature:ECDSA:3", "signature:RSA (JWT):4", "keys:RSA:5", "exchange:X25519:5", "signature:ECDSA:6", "exchange:ECDH:7", "signature:Ed25519:8"]),
    );
    const report = quantumCodeReport(code, "test");
    expect(report.findings[0]!.severity).toBe("high"); // key exchange comes first
    expect(report.findings.find((finding) => finding.id === "pq-exchange-ecdh")!.evidence).toContain("line 2:");
  });

  it("counts a line once when two rules match it", () => {
    const report = quantumCodeReport(`KeyAgreement.getInstance("ECDH");`, "test");
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]!.evidence.split("\n")).toHaveLength(1);
  });

  it("checks key exchange settings and credits post-quantum ones", () => {
    expect(ids("ssl_ecdh_curve X25519:prime256v1;")).toEqual(["pq-exchange-tls-key-exchange-nginx-ssl-ecdh-curve-"]);
    const good = quantumCodeReport("ssl_ecdh_curve X25519MLKEM768:X25519;\nKexAlgorithms mlkem768x25519-sha256,curve25519-sha256", "test");
    expect(good.findings).toEqual([]);
    expect(good.passed[0]).toContain("Post-quantum cryptography already in use");
    expect(ids("KexAlgorithms curve25519-sha256,diffie-hellman-group14-sha256")).toEqual(["pq-exchange-ssh-key-exchange-kexalgorithms-"]);
  });

  it("reads keys without showing them", () => {
    const header = ["-----BEGIN", "RSA", "PRIVATE", "KEY-----"].join(" ");
    const blob = "MIIEowIBAAKCAQEA" + "x".repeat(60);
    const report = quantumCodeReport(`${header}\n${blob}\n`, "key.pem");
    expect(report.findings[0]!.title).toBe("RSA keys");
    expect(report.findings[0]!.evidence).not.toContain("x".repeat(20));
  });

  it("reads npm dependencies from package.json and package-lock.json", () => {
    const pkg = JSON.stringify({ dependencies: { "node-forge": "^1.3.1", ethers: "^6.0.0", "@noble/post-quantum": "^0.2.0", jsonwebtoken: "^9.0.0" } }, null, 2);
    const report = quantumCodeReport(pkg, "package.json");
    expect(report.findings.map((finding) => finding.title).sort()).toEqual(["RSA keys", "secp256k1 (Ethereum signatures) signatures"]);
    expect(report.passed.join(" ")).toContain("@noble/post-quantum");
    expect(report.notes.join(" ")).toContain("jsonwebtoken");
    const lock = JSON.stringify({ packages: { "": { dependencies: { elliptic: "6.5.4" } }, "node_modules/node-forge": { version: "1" } } });
    expect(quantumCodeReport(lock, "package-lock.json").findings.map((finding) => finding.title)).toEqual(["Elliptic curve (ECDSA/ECDH) keys"]);
  });

  it("does not flag prose, and treats AES-128 as information only", () => {
    expect(quantumCodeReport("We plan to replace RSA and elliptic curves next year.", "notes").findings).toEqual([]);
    const aes = quantumCodeReport(`cipher = "aes-128-gcm"`, "test");
    expect(aes.findings[0]!.severity).toBe("info");
    expect(aes.grade).toBe("A");
  });
});

describe("wallet addresses", () => {
  it("accepts real mainnet addresses of every type", async () => {
    expect(await parseWalletAddress("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2")).toMatchObject({ chain: "bitcoin", type: "p2pkh" });
    expect(await parseWalletAddress("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy")).toMatchObject({ chain: "bitcoin", type: "p2sh" });
    expect(await parseWalletAddress("bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh")).toMatchObject({ chain: "bitcoin", type: "p2wpkh" });
    expect(await parseWalletAddress("BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4")).toMatchObject({ chain: "bitcoin", type: "p2wpkh" });
    expect(await parseWalletAddress("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0")).toMatchObject({ chain: "bitcoin", type: "p2tr" });
    expect(await parseWalletAddress("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045")).toEqual({ chain: "ethereum", address: "0xd8da6bf26964af9d7eed9e03e53415d37aa96045" });
  });
  it("catches typos through the checksums, and test networks", async () => {
    expect(await parseWalletAddress("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN3")).toHaveProperty("error");
    expect(await parseWalletAddress("bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlj")).toHaveProperty("error");
    // A Taproot program with the old bech32 checksum is invalid (BIP 350).
    expect(decodeSegwit("bc1pw508d6qejxtdg4y5r3zarvary0c5xw7kw508d6qejxtdg4y5r3zarvary0c5xw7k7grplx")).toBeNull();
    expect(await parseWalletAddress("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx")).toHaveProperty("error");
    expect(await parseWalletAddress("hello")).toHaveProperty("error");
  });
  it("formats amounts exactly", () => {
    expect(formatUnits(BigInt(150_000_000), 8, "BTC")).toBe("1.5 BTC");
    expect(formatUnits(BigInt(0), 18, "ETH")).toBe("0 ETH");
  });
});

describe("wallet exposure verdicts", () => {
  const segwit = { chain: "bitcoin" as const, type: "p2wpkh" as const, address: "bc1qtest" };
  const stats = (received: number, spent: number, sats: number) => ({ received, spent, balanceSats: BigInt(sats), source: "mempool.space" });
  it("keeps a hashed address that never spent as passed", () => {
    const report = bitcoinReport(segwit, stats(3, 0, 50_000));
    expect(report.findings).toEqual([]);
    expect(report.passed[0]).toContain("hidden behind a hash");
  });
  it("flags funds behind a spent-from or Taproot address", () => {
    expect(bitcoinReport(segwit, stats(4, 2, 50_000)).findings[0]).toMatchObject({ id: "wallet-exposed-funds", severity: "high" });
    expect(bitcoinReport(segwit, stats(4, 4, 0)).findings[0]).toMatchObject({ id: "wallet-exposed-empty", severity: "low" });
    expect(bitcoinReport({ ...segwit, type: "p2tr" }, stats(1, 0, 10_000)).findings[0]!.impact).toContain("Taproot");
    expect(bitcoinReport(segwit, stats(0, 0, 0)).passed[0]).toContain("No transactions");
  });
  it("reads Ethereum accounts and contracts", () => {
    const account = { chain: "ethereum" as const, address: "0xabc" };
    const eth = (sent: number, wei: string, contract = false) => ({ sent, balanceWei: BigInt(wei), contract, source: "node" });
    expect(ethereumReport(account, eth(0, "1000")).findings).toEqual([]);
    expect(ethereumReport(account, eth(5, "2000000000000000000")).findings[0]!.impact).toContain("2 ETH");
    expect(ethereumReport(account, eth(1, "0", true)).findings[0]).toMatchObject({ id: "wallet-contract", severity: "info" });
  });
});
