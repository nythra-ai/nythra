#!/usr/bin/env node
// Sets the official $NYTHRA contract address, after checking it on Robinhood Chain.
// Usage: node scripts/set-token.mjs <address> [--dry-run] [--symbol NYTHRA]
// Refuses (and writes nothing) unless: the address is well formed, its EIP-55 checksum is right
// (when it has mixed case), the RPC is Robinhood Chain (4663), there is a contract at the address,
// and the contract's symbol() is the expected one.
import { readFileSync, writeFileSync } from "node:fs";

const RPC = "https://rpc.mainnet.chain.robinhood.com";
const CHAIN_ID = 4663;
const FILE = new URL("../shared/src/token.ts", import.meta.url);

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const symbolAt = args.indexOf("--symbol");
const wantSymbol = symbolAt >= 0 ? args[symbolAt + 1] : "NYTHRA";
const input = (args.find((a) => /^0x/i.test(a)) ?? "").trim();
const fail = (message) => { console.error(`REFUSED: ${message}`); process.exit(1); };

// --- Keccak-256 (for the EIP-55 checksum), on BigInt lanes. ---
const M = (1n << 64n) - 1n;
const RC = [0x1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n, 0x808bn, 0x80000001n, 0x8000000080008081n, 0x8000000000008009n, 0x8an, 0x88n, 0x80008009n, 0x8000000an, 0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x80000001n, 0x8000000080008008n];
const ROT = [[0, 36, 3, 41, 18], [1, 44, 10, 45, 2], [62, 6, 43, 15, 61], [28, 55, 25, 21, 56], [27, 20, 39, 8, 14]];
const rotl = (v, n) => (n === 0 ? v : ((v << BigInt(n)) | (v >> BigInt(64 - n))) & M);
function permute(A) {
  for (let round = 0; round < 24; round++) {
    const C = [0, 1, 2, 3, 4].map((x) => A[x] ^ A[x + 5] ^ A[x + 10] ^ A[x + 15] ^ A[x + 20]);
    const D = [0, 1, 2, 3, 4].map((x) => C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1));
    for (let i = 0; i < 25; i++) A[i] ^= D[i % 5];
    const B = new Array(25);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(A[x + 5 * y], ROT[x][y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) A[x + 5 * y] = B[x + 5 * y] ^ (~B[((x + 1) % 5) + 5 * y] & M & B[((x + 2) % 5) + 5 * y]);
    A[0] ^= RC[round];
  }
}
function keccak256(bytes) {
  const rate = 136, padded = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate);
  padded.set(bytes); padded[bytes.length] ^= 0x01; padded[padded.length - 1] ^= 0x80;
  const A = new Array(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) { let lane = 0n; for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(padded[off + i * 8 + b]); A[i] ^= lane; }
    permute(A);
  }
  let hex = "";
  for (let i = 0; i < 4; i++) for (let b = 0; b < 8; b++) hex += Number((A[i] >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, "0");
  return hex;
}
const checksum = (address) => {
  const lower = address.slice(2).toLowerCase(), hash = keccak256(new TextEncoder().encode(lower));
  return "0x" + [...lower].map((c, i) => (parseInt(hash[i], 16) >= 8 ? c.toUpperCase() : c)).join("");
};
if (keccak256(new Uint8Array()) !== "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470") fail("keccak self-test failed");

// --- 1. Shape and checksum. ---
if (!/^0x[0-9a-fA-F]{40}$/.test(input)) fail(`"${input}" is not a 0x address with 40 hex characters`);
const proper = checksum(input);
const body = input.slice(2);
if (body !== body.toLowerCase() && body !== body.toUpperCase() && input !== proper) fail(`checksum does not match: a character is probably mistyped (expected ${proper})`);

// --- 2. On chain. ---
async function rpc(method, params) {
  const response = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15000) });
  const json = await response.json();
  if (json.error) throw new Error(`${method}: ${json.error.message}`);
  return json.result;
}
const call = (data) => rpc("eth_call", [{ to: proper, data }, "latest"]);
const text = (hex) => { const h = hex.slice(2); const len = parseInt(h.slice(64, 128), 16); return Buffer.from(h.slice(128, 128 + len * 2), "hex").toString("utf8"); };

const chainId = parseInt(await rpc("eth_chainId", []), 16);
if (chainId !== CHAIN_ID) fail(`RPC answered chain ${chainId}, not Robinhood Chain (${CHAIN_ID})`);
const code = await rpc("eth_getCode", [proper, "latest"]);
if (!code || code === "0x") fail("there is no contract at this address on Robinhood Chain (wrong chain, typo, or not deployed yet)");
const [name, symbol, decimals, supply] = await Promise.all([call("0x06fdde03").then(text), call("0x95d89b41").then(text), call("0x313ce567").then((h) => parseInt(h, 16)), call("0x18160ddd").then((h) => BigInt(h))]);
if (symbol !== wantSymbol) fail(`the contract's symbol is "${symbol}" (name "${name}"), not "${wantSymbol}"`);
const pons = await fetch(`https://ponsfamily.com/launchpad/${proper}`, { signal: AbortSignal.timeout(15000) }).then((r) => r.status).catch((e) => e.message);

console.log(JSON.stringify({ address: proper, chainId, name, symbol, decimals, supply: (supply / 10n ** BigInt(decimals)).toString(), ponsPage: pons }, null, 1));

// --- 3. Write it. ---
if (dryRun) { console.log("dry run: nothing written"); process.exit(0); }
const source = readFileSync(FILE, "utf8");
const next = source.replace(/contract: "[^"]*" as string,/, `contract: "${proper}" as string,`);
if (next === source && !source.includes(`contract: "${proper}"`)) fail("could not find the contract line in shared/src/token.ts");
writeFileSync(FILE, next);
console.log(`written to shared/src/token.ts: ${proper}`);
