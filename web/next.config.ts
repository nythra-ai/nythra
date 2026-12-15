import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

/** Where `wrangler dev` serves the API during development. */
const DEV_API = process.env.NYTHRA_DEV_API ?? "http://127.0.0.1:8787";

export default function config(phase: string): NextConfig {
  const base: NextConfig = {
    // The shared package ships TypeScript source.
    transpilePackages: ["@nythra/shared"],
    // Built into the browser code too: the header and footer (client components) link to the Docs host.
    env: { SITE_URL: process.env.SITE_URL ?? "", DOCS_URL: process.env.DOCS_URL ?? "" },
  };

  if (phase === PHASE_DEVELOPMENT_SERVER) {
    // In development the API runs in wrangler; proxy it so the browser sees one origin, as in production.
    return {
      ...base,
      async rewrites() {
        return [{ source: "/api/:path*", destination: `${DEV_API}/api/:path*` }];
      },
    };
  }

  // Production: plain static files, served by the Worker in api/ (no server rendering on the 10 ms CPU budget).
  return { ...base, output: "export" };
}
