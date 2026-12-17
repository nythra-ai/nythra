/**
 * $NYTHRA, the one official token. This is the only place its contract address is written:
 * the token page, llms.txt, the sitemap and the chat prompt all read it from here.
 * Empty = not launched yet, and every page says plainly that no token exists.
 * Set it with `node scripts/set-token.mjs <address>`, which checks the address on chain first.
 */
export const NYTHRA_TOKEN = {
  contract: "0xB48C5d4033F7b3f728b3d9B477d4b58c2D7f31eE" as string,
  symbol: "NYTHRA",
  chain: "Robinhood Chain",
  chainId: 4663,
};

export const isEvmAddress = (value: string) => /^0x[0-9a-fA-F]{40}$/.test(value);

/** The official address once launched, otherwise null. */
export const tokenContract = (): string | null => (isEvmAddress(NYTHRA_TOKEN.contract) ? NYTHRA_TOKEN.contract : null);

/** The token's page on Pons, the launchpad it was created on. */
export const ponsUrl = (address: string) => `https://ponsfamily.com/launchpad/${address}`;

/** The token on the Robinhood Chain block explorer (Blockscout). */
export const explorerUrl = (address: string) => `https://robinhoodchain.blockscout.com/token/${address}`;
