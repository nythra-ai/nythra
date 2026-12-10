import { Manrope, Space_Mono, Unbounded } from "next/font/google";

export const mono = Space_Mono({
  variable: "--font-mono",
  weight: ["400", "700"],
  subsets: ["latin"],
});

export const sans = Manrope({
  variable: "--font-sans",
  subsets: ["latin"],
});

/** Wide display face for the hero title and the workspace card titles. */
export const display = Unbounded({
  variable: "--font-display",
  weight: ["700"],
  subsets: ["latin"],
});
