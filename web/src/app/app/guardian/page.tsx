import type { Metadata } from "next";
import { Guardian } from "./Guardian";

export const metadata: Metadata = { title: "Guardians · Nythra" };

export default function GuardianPage() {
  return <Guardian />;
}
