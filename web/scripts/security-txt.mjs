// Writes out/.well-known/security.txt after `next build` (RFC 9116). Next ignores app folders
// that start with a dot, so this file is made here rather than by a route.
// The contact is the report form with "A security problem in Nythra" chosen, so no personal
// email is published. Expires counts from the build: rebuild at least once a year.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const SITE_URL = (process.env.SITE_URL ?? "http://localhost:3210").replace(/\/$/, "");
const VALID_DAYS = 360;

const expires = new Date(Date.now() + VALID_DAYS * 24 * 60 * 60 * 1000);
expires.setUTCHours(0, 0, 0, 0);

const body = [
  `Contact: ${SITE_URL}/report?kind=security`,
  `Expires: ${expires.toISOString().replace(".000Z", "Z")}`,
  "Preferred-Languages: en",
  `Canonical: ${SITE_URL}/.well-known/security.txt`,
  `Policy: ${SITE_URL}/terms`,
  "",
].join("\n");

const dir = path.resolve(import.meta.dirname, "../out/.well-known");
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, "security.txt"), body);
console.log(`security.txt: contact ${SITE_URL}/report?kind=security, expires ${expires.toISOString().slice(0, 10)}`);
