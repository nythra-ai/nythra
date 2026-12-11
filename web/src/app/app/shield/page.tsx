import type { Metadata } from "next";
import { Shield } from "./Shield";

export const metadata: Metadata = { title: "Shield · Nythra" };

export default function ShieldPage() {
  return <Shield />;
}
