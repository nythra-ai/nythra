import { REFS, buildReport } from "@nythra/shared";
import type { Finding, ShieldReport } from "@nythra/shared";

/**
 * Wallet Exposure Check (Quantum Readiness), in the browser: is the public key behind a Bitcoin
 * or Ethereum address already visible on the chain? A quantum computer running Shor's algorithm
 * could derive the private key from a visible public key, so funds sitting behind one are the
 * first at risk. The address's public history comes straight from mempool.space (Bitcoin) or a
 * public Ethereum node; Nythra's server never sees it. Parsing and the verdict are pure.
 */

export type BitcoinType = "p2pkh" | "p2sh" | "p2wpkh" | "p2wsh" | "p2tr";
export type WalletAddress = { chain: "bitcoin"; type: BitcoinType; address: string } | { chain: "ethereum"; address: string };

// BigInt constants (the web build targets ES2017, which has no 0n literals).
const ZERO = BigInt(0);
const N58 = BigInt(58);
const N256 = BigInt(256);
const N10 = BigInt(10);

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BECH32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function base58(text: string): Uint8Array | null {
  let value = ZERO;
  for (const char of text) {
    const digit = BASE58.indexOf(char);
    if (digit < 0) return null;
    value = value * N58 + BigInt(digit);
  }
  const bytes: number[] = [];
  while (value > ZERO) {
    bytes.unshift(Number(value % N256));
    value /= N256;
  }
  for (const char of text) {
    if (char !== "1") break;
    bytes.unshift(0);
  }
  return new Uint8Array(bytes);
}

function polymod(values: number[]): number {
  const generator = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let check = 1;
  for (const value of values) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) check ^= generator[i]!;
  }
  return check >>> 0;
}

const expandHrp = (hrp: string) => [...[...hrp].map((char) => char.charCodeAt(0) >> 5), 0, ...[...hrp].map((char) => char.charCodeAt(0) & 31)];

/** A segwit address (BIP 173 / BIP 350): its witness version and program, or null. */
export function decodeSegwit(address: string): { version: number; program: number[] } | null {
  if (address !== address.toLowerCase() && address !== address.toUpperCase()) return null;
  const text = address.toLowerCase();
  const split = text.lastIndexOf("1");
  if (split < 1 || split + 7 > text.length || text.length > 90) return null;
  const hrp = text.slice(0, split);
  if (hrp !== "bc") return null;
  const data = [...text.slice(split + 1)].map((char) => BECH32.indexOf(char));
  if (data.some((value) => value < 0)) return null;
  const constant = polymod([...expandHrp(hrp), ...data]);
  const version = data[0]!;
  if (version > 16) return null;
  if ((version === 0 && constant !== 1) || (version > 0 && constant !== 0x2bc830a3)) return null;
  // Regroup the 5-bit words into bytes.
  let accumulator = 0;
  let bits = 0;
  const program: number[] = [];
  for (const value of data.slice(1, -6)) {
    accumulator = (accumulator << 5) | value;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      program.push((accumulator >> bits) & 0xff);
    }
  }
  if (bits >= 5 || (accumulator & ((1 << bits) - 1)) !== 0) return null;
  if (program.length < 2 || program.length > 40) return null;
  if (version === 0 && program.length !== 20 && program.length !== 32) return null;
  return { version, program };
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
}

/** Reads a mainnet Bitcoin or an Ethereum address, checking its checksum where there is one. */
export async function parseWalletAddress(raw: string): Promise<WalletAddress | { error: string }> {
  const address = raw.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(address)) return { chain: "ethereum", address: address.toLowerCase() };
  if (/^(tb1|bcrt1|[mn2])/i.test(address)) return { error: "That is a Bitcoin test network address; give a mainnet address." };
  if (/^bc1/i.test(address)) {
    const segwit = decodeSegwit(address);
    if (!segwit) return { error: "That bc1… address has a typo: its checksum does not match." };
    const type: BitcoinType | null =
      segwit.version === 0 ? (segwit.program.length === 20 ? "p2wpkh" : "p2wsh") : segwit.version === 1 && segwit.program.length === 32 ? "p2tr" : null;
    if (!type) return { error: "That segwit version is not in use yet." };
    return { chain: "bitcoin", type, address: address.toLowerCase() };
  }
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(address)) {
    const bytes = base58(address);
    if (!bytes || bytes.length !== 25) return { error: "That does not look like a Bitcoin address." };
    const checksum = (await sha256(await sha256(bytes.slice(0, 21)))).slice(0, 4);
    if (checksum.some((byte, i) => byte !== bytes[21 + i])) return { error: "That address has a typo: its checksum does not match." };
    if (bytes[0] === 0x00) return { chain: "bitcoin", type: "p2pkh", address };
    if (bytes[0] === 0x05) return { chain: "bitcoin", type: "p2sh", address };
    return { error: "That does not look like a Bitcoin mainnet address." };
  }
  return { error: "Give a Bitcoin address (1…, 3… or bc1…) or an Ethereum address (0x… with 40 hex characters)." };
}

export type BitcoinStats = { received: number; spent: number; balanceSats: bigint; source: string };
export type EthereumStats = { sent: number; balanceWei: bigint; contract: boolean; source: string };

const TYPE_NAME: Record<BitcoinType, string> = {
  p2pkh: "legacy (P2PKH)",
  p2sh: "script hash (P2SH)",
  p2wpkh: "native SegWit (P2WPKH)",
  p2wsh: "SegWit script (P2WSH)",
  p2tr: "Taproot (P2TR)",
};

export function formatUnits(value: bigint, decimals: number, symbol: string): string {
  const base = N10 ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base).toString().padStart(decimals, "0").replace(/0+$/, "").slice(0, 8);
  return `${whole}${fraction ? `.${fraction}` : ""} ${symbol}`;
}

const MOVE_FIX =
  "Move the funds to a fresh address that has never sent anything, and never reuse it once you spend from it. When the network adopts post-quantum signatures, move them again to the new kind of address.";
const REFERENCES = [REFS.nistIr8547, REFS.fips204];

export function bitcoinReport(address: WalletAddress & { chain: "bitcoin" }, stats: BitcoinStats): ShieldReport {
  const findings: Finding[] = [];
  const passed: string[] = [];
  const notes = [
    `Address type: ${TYPE_NAME[address.type]}. History from ${stats.source}, asked by your browser directly; Nythra's server never saw the address.`,
    "A quantum computer able to break Bitcoin's signatures does not exist yet. This shows where the risk would land first.",
  ];
  const balance = formatUnits(stats.balanceSats, 8, "BTC");
  const evidence = `Received ${stats.received} time${stats.received === 1 ? "" : "s"}, spent from ${stats.spent} time${stats.spent === 1 ? "" : "s"}, balance ${balance}.`;
  if (stats.received === 0) {
    passed.push("No transactions yet, so nothing about this address is on the chain.");
    return buildReport("quantum-wallet", address.address, findings, passed, notes);
  }
  const exposed = address.type === "p2tr" || stats.spent > 0;
  const why =
    address.type === "p2tr"
      ? "A Taproot address contains its public key itself, so the key is visible from the first payment."
      : "Spending from an address publishes its public key (or script) on the chain, where it stays.";
  if (exposed && stats.balanceSats > ZERO) {
    findings.push({
      id: "wallet-exposed-funds",
      title: "Funds sit behind a public key that is already visible",
      severity: "high",
      evidence,
      impact: `${why} A large quantum computer could derive the private key from it and take ${balance}.`,
      fix: address.type === "p2tr" ? `${MOVE_FIX} For long-term savings, a hashed type such as native SegWit (bc1q…) keeps the key hidden until you spend.` : MOVE_FIX,
      refs: REFERENCES,
    });
  } else if (exposed) {
    findings.push({
      id: "wallet-exposed-empty",
      title: "The public key is visible: do not receive here again",
      severity: "low",
      evidence,
      impact: `${why} The address is empty now, but anything sent to it later would be at risk once a large quantum computer exists.`,
      fix: "Use a fresh address for every payment you receive.",
      refs: REFERENCES,
    });
  } else {
    passed.push(`The public key is still hidden behind a hash: this ${TYPE_NAME[address.type]} address has never been spent from.`);
    notes.push("It becomes visible the first time you spend from it; send any change to a fresh address.");
  }
  return buildReport("quantum-wallet", address.address, findings, passed, notes);
}

export function ethereumReport(address: WalletAddress & { chain: "ethereum" }, stats: EthereumStats): ShieldReport {
  const findings: Finding[] = [];
  const passed: string[] = [];
  const notes = [
    `History from ${stats.source}, asked by your browser directly; Nythra's server never saw the address.`,
    "A quantum computer able to break Ethereum's signatures does not exist yet. This shows where the risk would land first.",
  ];
  const balance = formatUnits(stats.balanceWei, 18, "ETH");
  const evidence = `Transactions sent: ${stats.sent}. Balance: ${balance}.${stats.contract ? " The address holds contract code." : ""}`;
  if (stats.contract) {
    findings.push({
      id: "wallet-contract",
      title: "A contract, not a key: check the keys that control it",
      severity: "info",
      evidence,
      impact: "A contract has no private key of its own. Its exposure depends on the accounts that can act for it (owners, signers of a multisig).",
      fix: "Run this check on each owner or signer address.",
      refs: REFERENCES,
    });
  } else if (stats.sent > 0) {
    findings.push({
      id: stats.balanceWei > ZERO ? "wallet-exposed-funds" : "wallet-exposed-empty",
      title: stats.balanceWei > ZERO ? "Funds sit behind a public key that is already visible" : "The public key is visible: do not receive here again",
      severity: stats.balanceWei > ZERO ? "high" : "low",
      evidence,
      impact:
        "Every transaction an Ethereum account sends carries a signature from which its public key can be recovered, so this key is public for good. A large quantum computer could derive the private key from it" +
        (stats.balanceWei > ZERO ? ` and take ${balance}.` : "."),
      fix: stats.balanceWei > ZERO ? "Keep long-term holdings in an account that has never sent a transaction, and follow Ethereum's post-quantum account plans." : "Avoid receiving long-term holdings here.",
      refs: REFERENCES,
    });
  } else {
    passed.push("This account has never sent a transaction, so its public key is not on the chain yet.");
    notes.push("Ethereum has no way to hide the key again after the first transaction you send from it.");
  }
  return buildReport("quantum-wallet", address.address, findings, passed, notes);
}

type AddressStats = { funded_txo_count: number; funded_txo_sum: number; spent_txo_count: number; spent_txo_sum: number };

export async function fetchBitcoinStats(address: string): Promise<BitcoinStats | { error: string }> {
  for (const [source, base] of [
    ["mempool.space", "https://mempool.space/api/address/"],
    ["blockstream.info", "https://blockstream.info/api/address/"],
  ] as const) {
    try {
      const response = await fetch(base + encodeURIComponent(address), { signal: AbortSignal.timeout(12_000) });
      if (!response.ok) continue;
      const body = (await response.json()) as { chain_stats: AddressStats; mempool_stats: AddressStats };
      const both = [body.chain_stats, body.mempool_stats];
      return {
        received: both.reduce((sum, stats) => sum + stats.funded_txo_count, 0),
        spent: both.reduce((sum, stats) => sum + stats.spent_txo_count, 0),
        balanceSats: both.reduce((sum, stats) => sum + BigInt(stats.funded_txo_sum) - BigInt(stats.spent_txo_sum), ZERO),
        source,
      };
    } catch {
      // Try the next source.
    }
  }
  return { error: "Neither mempool.space nor blockstream.info answered. Try again in a minute." };
}

const ETHEREUM_RPC = "https://ethereum-rpc.publicnode.com";

export async function fetchEthereumStats(address: string): Promise<EthereumStats | { error: string }> {
  try {
    const response = await fetch(ETHEREUM_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify([
        { jsonrpc: "2.0", id: 1, method: "eth_getTransactionCount", params: [address, "latest"] },
        { jsonrpc: "2.0", id: 2, method: "eth_getBalance", params: [address, "latest"] },
        { jsonrpc: "2.0", id: 3, method: "eth_getCode", params: [address, "latest"] },
      ]),
    });
    if (!response.ok) return { error: "The public Ethereum node did not answer. Try again in a minute." };
    const replies = (await response.json()) as { id: number; result?: string }[];
    const result = (id: number) => replies.find((reply) => reply.id === id)?.result;
    const count = result(1);
    const balance = result(2);
    const code = result(3);
    if (!count || !balance || code === undefined) return { error: "The public Ethereum node gave an incomplete answer. Try again in a minute." };
    return { sent: Number(BigInt(count)), balanceWei: BigInt(balance), contract: code !== "0x" && code !== "0x0", source: "ethereum-rpc.publicnode.com" };
  } catch {
    return { error: "The public Ethereum node did not answer. Try again in a minute." };
  }
}

export async function walletReport(raw: string): Promise<ShieldReport | { error: string }> {
  const address = await parseWalletAddress(raw);
  if ("error" in address) return address;
  if (address.chain === "bitcoin") {
    const stats = await fetchBitcoinStats(address.address);
    return "error" in stats ? stats : bitcoinReport(address, stats);
  }
  const stats = await fetchEthereumStats(address.address);
  return "error" in stats ? stats : ethereumReport(address, stats);
}
