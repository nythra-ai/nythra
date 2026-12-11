import type { Metadata } from "next";
import { Inbox } from "./Inbox";

export const metadata: Metadata = { title: "Inbox · Nythra" };

export default function InboxPage() {
  return <Inbox />;
}
