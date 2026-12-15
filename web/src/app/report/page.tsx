import type { Metadata } from "next";
import { shareMeta } from "@/lib/meta";
import { Suspense } from "react";
import { LegalPage } from "@/components/LegalPage";
import { ReportForm } from "./ReportForm";

export const metadata: Metadata = {
  title: "Report a problem · Nythra",
  description: "Report a security problem, an abusive shared link, a harmful answer or something that does not work.",
  alternates: { canonical: "/report" },
  ...shareMeta("Report a problem · Nythra", "Report a security problem, an abusive shared link, a harmful answer or something that does not work.", "/report"),
};

export default function ReportPage() {
  return (
    <LegalPage
      title="Report a problem"
      updated="12 December 2026"
      intro="A security problem in Nythra, a shared link that is abusive or illegal, an answer that is harmful or badly wrong, or something that does not work: tell us here. The people who run Nythra read every report."
    >
      <Suspense fallback={null}>
        <ReportForm />
      </Suspense>
      <h2>Security problems</h2>
      <p>
        Please describe what you found and how to see it, and give us a reasonable time to fix it before telling anyone else. Do not test
        against other people&apos;s data or try to disrupt the service.
      </p>
    </LegalPage>
  );
}
