import type { Metadata } from "next";
import { FileLab } from "./FileLab";

export const metadata: Metadata = { title: "File Lab · Nythra" };

export default function FilesPage() {
  return <FileLab />;
}
