import type { Metadata } from "next";
import { Recipes } from "./Recipes";

export const metadata: Metadata = { title: "Recipes · Nythra" };

export default function RecipesPage() {
  return <Recipes />;
}
