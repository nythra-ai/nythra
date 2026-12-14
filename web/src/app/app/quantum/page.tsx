import type { Metadata } from "next";
import { Quantum } from "./Quantum";

export const metadata: Metadata = { title: "Quantum Readiness · Nythra" };

export default function QuantumPage() {
  return <Quantum />;
}
