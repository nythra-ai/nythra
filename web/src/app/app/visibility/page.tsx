import type { Metadata } from "next";
import { Visibility } from "./Visibility";

export const metadata: Metadata = { title: "Visibility Check · Nythra" };

export default function VisibilityPage() {
  return <Visibility />;
}
