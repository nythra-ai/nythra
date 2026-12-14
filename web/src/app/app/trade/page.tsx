import type { Metadata } from "next";
import { Trade } from "./Trade";

export const metadata: Metadata = { title: "Trade Lab · Nythra" };

export default function TradePage() {
  return <Trade />;
}
