import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import Link from "next/link";
import { LIMITS } from "@nythra/shared";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy · Nythra",
  description: "What Nythra stores, where, for how long, who else is involved, and how to delete it.",
  alternates: { canonical: "/privacy" },
  ...shareMeta("Privacy · Nythra", "What Nythra stores, where, for how long, who else is involved, and how to delete it.", "/privacy"),
};

/** Written from how Nythra really works (see api/src/deletion.ts and the docs); keep the two in step. */
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      updated="14 December 2026"
      intro="Nythra has no sign-up and never asks for your name or email. This page says plainly what it keeps, why, for how long, and which other services are involved."
    >
      <h2>Your browser is the only identity</h2>
      <p>
        On your first visit Nythra gives your browser a random id in a cookie (<code>__Host-nythra_guest</code>). It contains nothing about
        you. Everything you make belongs to that id: another browser or device starts empty, and clearing this site&apos;s cookies starts over.
      </p>
      <p>
        If you link another browser with a one-time code, it gets the same id. Until the code is used or expires ({LIMITS.browserLinks.codeMinutes}
        minutes), Nythra keeps a keyed hash of the code and your browser&apos;s id encrypted; both are deleted when it is used.
      </p>
      <p>
        The people who run Nythra sign in with a separate cookie (<code>__Host-nythra_session</code>); visitors never get one.
      </p>

      <h2>What Nythra keeps for your browser</h2>
      <ul>
        <li>Your conversations and the material you attach to them.</li>
        <li>Your tasks: their plans, steps, results and research reports, with the sources they read.</li>
        <li>
          Your watchers, the text of the pages they watch (to compare with the next check), and what they found in your inbox. A dependency watcher
          keeps the package names and versions you gave it, and the advisories found for them.
        </li>
        <li>Results you save to your Library, and the share links you make (only a fingerprint of each link is kept).</li>
        <li>Your recipes, and the notes you ask Nythra to remember (sent with your chat questions while memory is on).</li>
        <li>Your task and memory settings, and today&apos;s counters for the daily limits.</li>
        <li>Problems you report through the report form.</li>
      </ul>
      <p>
        To enforce the limits per network, Nythra keeps a keyed hash of your network address, never the address itself. It also records the
        cost of each AI call and web search (which feature, which model, how many tokens, what it cost) so the day&apos;s budget adds up.
      </p>

      <h2>What is never stored</h2>
      <ul>
        <li>Files you open in File Lab: they are read in your browser and never uploaded.</li>
        <li>Screenshots you send to Design Review.</li>
        <li>Text you check for leaked secrets, workflows you check in the browser, and pages you run Slop Check on.</li>
        <li>Code you check in Quantum Readiness&apos;s Crypto Inventory (it is read in your browser), and wallet addresses you check.</li>
        <li>
          Trade Lab: price files you open (read in your browser), the symbols and records you look up, and your position sizes. Your own data
          key, if you add one, is kept only in your browser.
        </li>
      </ul>

      <h2>What is sent to an AI model, and to other services</h2>
      <p>AI answers come from models reached through OpenRouter. Only what a feature needs is sent:</p>
      <ul>
        <li>Chat: your messages, the material you attached, and the notes you asked Nythra to remember (while memory is on).</li>
        <li>Research Desk: your question, and passages from the public pages it read.</li>
        <li>File Lab: your question, the column names and at most five sample rows (you see exactly what was sent); text passages only after you press the button.</li>
        <li>Design Review: the screenshot and what you said it is for.</li>
        <li>Watchers: the lines that changed on a watched page, to summarize them, and for a Trend Briefing the text of the news articles found for its topics.</li>
      </ul>
      <p>Other services Nythra uses:</p>
      <ul>
        <li>Cloudflare hosts Nythra and its database, and may keep short-lived technical request logs.</li>
        <li>Tavily runs web searches for Research Desk, news watchers and Trend Briefings (the search words only).</li>
        <li>OSV.dev is asked by Nythra&apos;s server about the package names and versions of a dependency watcher, on its schedule.</li>
        <li>Google PageSpeed Insights measures speed in Visibility Check, when that is switched on (the page address only).</li>
        <li>Shield&apos;s dependency and CI/CD checks ask OSV.dev, the npm registry and GitHub directly from your browser.</li>
        <li>
          Quantum Readiness&apos;s wallet check asks mempool.space (or blockstream.info if it does not answer) for a Bitcoin address, and a
          public Ethereum node (ethereum-rpc.publicnode.com) for an Ethereum address, directly from your browser. Only the public address is
          sent; Nythra&apos;s server never sees it.
        </li>
        <li>
          Shield&apos;s Remote MCP Check asks the MCP server address you give for its list of tools, as an MCP client would; it calls no tool
          and sends nothing of yours. MCP configurations, tool lists and skills you paste are checked in your browser and not stored.
        </li>
        <li>
          Quantum Readiness&apos;s TLS and SSH checks open a few connections from Cloudflare to the host you give, and read only the
          server&apos;s first reply. They send no data of yours and log in to nothing; Cloudflare&apos;s public DNS is asked for the
          host&apos;s address.
        </li>
        <li>
          Trade Lab: Nythra&apos;s server asks Twelve Data for the price bars of the symbol you load with Nythra&apos;s data (the symbol only),
          and fetches public records from SEC EDGAR and the House Clerk&apos;s disclosure files. If you add your own Twelve Data key, your browser
          asks Twelve Data directly with it and Nythra&apos;s server is not involved.
        </li>
      </ul>
      <p>
        When Nythra reads a web page for you, it does so as <Link href="/bot">NythraBot</Link>, which says who it is and follows robots.txt.
      </p>

      <h2>How long it is kept, and deleting it</h2>
      <p>
        Your data stays while you keep using Nythra in that browser. When a browser has not visited for {LIMITS.tasks.inactiveDays} days,
        everything it made is deleted automatically, its watchers stop and its share links stop working.
      </p>
      <p>
        You can delete it all yourself at any time: <Link href="/app/account">This browser</Link> → Delete everything. The cost records stay,
        so the budget still adds up, but they no longer point to your browser.
      </p>

      <h2>Shared links</h2>
      <p>
        A result you share can be opened by anyone with its link. Shared pages ask search engines not to list them, and you can turn a link off
        in your Library at any moment.
      </p>

      <h2>What Nythra does not do</h2>
      <p>No ads, no analytics or tracking scripts, no selling or sharing of your data with anyone beyond the services named above.</p>

      <h2>Questions</h2>
      <p>
        Use <Link href="/report">Report a problem</Link>. If this page changes, the date at the top changes with it.
      </p>
    </LegalPage>
  );
}
