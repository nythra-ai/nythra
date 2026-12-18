/**
 * $NYTHRA, the one official token. This is the only place its contract address is written:
 * the token page, llms.txt, the sitemap and the chat prompt all read it from here.
 * Empty = not launched yet, and every page says plainly that no token exists.
 * Set it with `node scripts/set-token.mjs <address>`, which checks the address on chain first.
 */
export const NYTHRA_TOKEN = {
  contract: "" as string,
  symbol: "NYTHRA",
  chain: "Elysium",
  chainId: 99901,
  launchpad: "Montra",
};

export const isEvmAddress = (value: string) => /^0x[0-9a-fA-F]{40}$/.test(value);

/** The official address once launched, otherwise null. */
export const tokenContract = (): string | null => (isEvmAddress(NYTHRA_TOKEN.contract) ? NYTHRA_TOKEN.contract : null);

/** The token's page on Montra (montramarkets.xyz), the launchpad it was created on. */
export const launchpadUrl = (address: string) => `https://montramarkets.xyz/token/${address}`;

/** The token on the official Elysium explorer, run by Kinetiq. */
export const explorerUrl = (address: string) => `https://elysium.kinetiq.xyz/token/${address}`;
