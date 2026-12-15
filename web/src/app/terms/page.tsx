import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms · Nythra",
  description: "The rules for using Nythra, in plain words.",
  alternates: { canonical: "/terms" },
  ...shareMeta("Terms · Nythra", "The rules for using Nythra, in plain words.", "/terms"),
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms"
      updated="12 December 2026"
      intro="Nythra is free to use without signing up. These are the rules for using it, in plain words. By using Nythra you agree to them."
    >
      <h2>A free service, with limits</h2>
      <p>
        Every browser gets a daily allowance, and every network has a ceiling as well; the numbers are on the{" "}
        <Link href="/limitations">Limitations</Link> page. Nythra spends a fixed AI budget each day for everyone together: when it runs low a
        cheaper model answers, and when it runs out a free model does until midnight UTC. The people who run Nythra can pause it, change the
        limits, or change or stop a feature; the <Link href="/status">Status</Link> page shows the current state.
      </p>

      <h2>AI can be wrong</h2>
      <p>
        Answers, reports, reviews and summaries are made with AI models and can be incomplete or wrong. Research Desk marks claims it could
        not find in a source, and File Lab shows how every number was computed, but you are responsible for checking anything before you
        rely on it. Nothing Nythra produces is legal, medical, financial or other professional advice.
      </p>

      <h2>Use it fairly</h2>
      <ul>
        <li>Run Shield and Visibility Check only on sites, code and services that are yours or that you are allowed to check. Shield is defensive and passive; do not use Nythra to attack, probe or overload anyone.</li>
        <li>Point Research Desk and Watchers only at public pages, and respect the sites you read.</li>
        <li>Do not use Nythra for anything illegal, to harass or deceive people, or to make harmful content.</li>
        <li>Do not try to get around the limits, for example by using many browsers or networks to multiply the allowance.</li>
        <li>Do not try to break, overload or get into Nythra itself. Found a security problem? Please <Link href="/report">report it</Link>.</li>
      </ul>

      <h2>Your material and your results</h2>
      <p>
        What you bring and what Nythra makes for you are yours. Only bring material you have the right to use, and avoid sending other
        people&apos;s personal data that a task does not need. How Nythra handles all of it is on the <Link href="/privacy">Privacy</Link>{" "}
        page.
      </p>
      <p>
        If you share a result, anyone with the link can open it. A shared link that breaks these rules can be turned off, and anyone can report
        one from the link on the shared page.
      </p>

      <h2>No guarantees</h2>
      <p>
        Nythra is provided as it is, without any promise that it will always be available, error-free or fit for a particular purpose. As far
        as the law allows, the people who run Nythra are not liable for losses that come from using it or from relying on what it produces.
      </p>

      <h2>Changes and contact</h2>
      <p>
        These terms can change; the date at the top shows when they last did. Questions, problems and reports go through{" "}
        <Link href="/report">Report a problem</Link>.
      </p>
    </LegalPage>
  );
}
