import type { Metadata } from "next";
import { explorerUrl, launchpadUrl, NYTHRA_TOKEN, tokenContract } from "@nythra/shared";
import { shareMeta } from "@/lib/meta";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { X_HANDLE, X_URL } from "@/lib/site";
import styles from "../public.module.css";
import token from "./token.module.css";
import { CopyAddress } from "./CopyAddress";

const contract = tokenContract();
const description = contract
  ? `$NYTHRA is live on ${NYTHRA_TOKEN.chain}. The only official contract address is ${contract}.`
  : "$NYTHRA is coming soon. There is no Nythra token yet; the official contract address will be posted here and on X.";

export const metadata: Metadata = {
  title: "$NYTHRA · Nythra",
  description,
  alternates: { canonical: "/token" },
  ...shareMeta("$NYTHRA · Nythra", description, "/token"),
};

/** The token page. Before launch it says plainly that no token exists, so a fake one is easy to spot; after, it shows the one official address. */
export default function TokenPage() {
  return (
    <>
      <SiteHeader />
      <main className={styles.page}>
        <h1 className={styles.title}>$NYTHRA</h1>
        {contract ? <Live address={contract} /> : <ComingSoon />}
      </main>
      <SiteFooter />
    </>
  );
}

function ComingSoon() {
  return (
    <>
      <p className={styles.lead}>Coming soon.</p>
      <section className={`${styles.section} ${token.text}`} aria-labelledby="token-now">
        <h2 id="token-now">There is no Nythra token yet</h2>
        <ul>
          <li>
            When it launches, the one official contract address will be posted on this page and on <a href={X_URL}>{X_HANDLE}</a>, at the same time.
          </li>
          <li>Until then, any $NYTHRA you see is not ours.</li>
          <li>Nythra will never ask for your seed phrase or private key, and never sends you a token to claim.</li>
        </ul>
      </section>
    </>
  );
}

function Live({ address }: { address: string }) {
  return (
    <>
      <p className={styles.lead}>
        Live on {NYTHRA_TOKEN.chain}. Nothing in Nythra is locked behind it: every workspace stays free for everyone, holder or not.
      </p>

      <section className={`${styles.section} ${token.text}`} aria-labelledby="token-address">
        <h2 id="token-address">The official contract address</h2>
        <div className={token.address} data-testid="token-address">
          <code>{address}</code>
          <div className={token.actions}>
            <CopyAddress address={address} />
            <span className={token.ends}>
              Starts with <b>{address.slice(0, 6)}</b> and ends with <b>{address.slice(-4)}</b>.
            </span>
          </div>
        </div>
        <ul>
          <li>This is the only official address. It is posted here and on <a href={X_URL}>{X_HANDLE}</a>, nowhere else first.</li>
          <li>Copies with one character changed will appear. Compare the start and the end every time, and never trust an address from a reply, a DM or a screenshot.</li>
          <li>Nythra will never ask for your seed phrase or private key, never DMs you about the token, and never sends you a token to claim.</li>
        </ul>
      </section>

      <section className={`${styles.section} ${token.text}`} aria-labelledby="token-where">
        <h2 id="token-where">Where to check it</h2>
        <ul>
          <li>
            <a href={launchpadUrl(address)} rel="noopener noreferrer">On {NYTHRA_TOKEN.launchpad}</a>, the launchpad it was created on.
          </li>
          <li>
            <a href={explorerUrl(address)} rel="noopener noreferrer">On the {NYTHRA_TOKEN.chain} explorer</a> (chain ID {NYTHRA_TOKEN.chainId}).
          </li>
          <li>{NYTHRA_TOKEN.chain} is a Layer 2 built by Kinetiq. Neither Kinetiq nor {NYTHRA_TOKEN.launchpad} is part of Nythra.</li>
        </ul>
      </section>

      <section className={`${styles.section} ${token.text}`} aria-labelledby="token-not">
        <h2 id="token-not">Not financial advice</h2>
        <p>
          Nythra doesn&apos;t tell anyone to buy or sell $NYTHRA and makes no promises about its price. Its chat is told not to give buy or sell advice either.
        </p>
      </section>
    </>
  );
}
