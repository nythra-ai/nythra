import { describe, expect, it } from "vitest";
import worker, { docsAddress, docsRoute } from "../src/docs-site";

const SITE = "https://nythra.run";

/** A stand-in for the static build: a few Docs pages and shared files, 404 for the rest. */
const BUILD = new Set(["/docs", "/docs/shield", "/docs/trade-lab", "/docs.txt", "/docs/shield.txt", "/docs/__next._tree.txt", "/_next/static/chunks/app.js", "/favicon.ico"]);
const assets = {
  fetch: async (input: Request | string) => {
    const { pathname } = new URL(typeof input === "string" ? input : input.url);
    if (pathname === "/docs/shield/") return new Response(null, { status: 307, headers: { Location: "/docs/shield" } });
    return BUILD.has(pathname) ? new Response(`file ${pathname}`) : new Response("not found", { status: 404 });
  },
} as unknown as Fetcher;
const get = (url: string, method = "GET") => worker.fetch(new Request(url, { method }), { ASSETS: assets, SITE_ORIGIN: SITE });

describe("docs host routes", () => {
  it("reads a Docs page from the build's /docs", () => {
    expect(docsRoute("/")).toEqual({ kind: "page", path: "/docs" });
    expect(docsRoute("/shield")).toEqual({ kind: "page", path: "/docs/shield" });
    expect(docsRoute("/shield.txt")).toEqual({ kind: "page", path: "/docs/shield.txt" });
    expect(docsRoute("/__next._tree.txt")).toEqual({ kind: "page", path: "/docs/__next._tree.txt" });
  });

  it("keeps the shared files where they are", () => {
    expect(docsRoute("/_next/static/chunks/app.js")).toEqual({ kind: "file", path: "/_next/static/chunks/app.js" });
    expect(docsRoute("/brand/nythra-mark.svg").kind).toBe("file");
    expect(docsRoute("/favicon.ico").kind).toBe("file");
    expect(docsRoute("/robots.txt").kind).toBe("robots");
  });

  it("sends old /docs addresses to the short one", () => {
    expect(docsRoute("/docs")).toEqual({ kind: "here", path: "/" });
    expect(docsRoute("/docs/shield")).toEqual({ kind: "here", path: "/shield" });
    expect(docsRoute("/docsearch")).toEqual({ kind: "page", path: "/docs/docsearch" });
  });

  it("maps the main site's /docs addresses to the docs host", () => {
    expect(docsAddress("/docs", "", "https://docs.nythra.run")).toBe("https://docs.nythra.run/");
    expect(docsAddress("/docs/", "", "https://docs.nythra.run/")).toBe("https://docs.nythra.run/");
    expect(docsAddress("/docs/trade-lab", "?a=1", "https://docs.nythra.run")).toBe("https://docs.nythra.run/trade-lab?a=1");
  });
});

describe("docs host answers", () => {
  it("serves Docs pages and their data at short addresses", async () => {
    expect(await (await get("https://docs.nythra.run/")).text()).toBe("file /docs");
    expect(await (await get("https://docs.nythra.run/shield")).text()).toBe("file /docs/shield");
    expect(await (await get("https://docs.nythra.run/shield.txt")).text()).toBe("file /docs/shield.txt");
    expect(await (await get("https://docs.nythra.run/_next/static/chunks/app.js")).text()).toBe("file /_next/static/chunks/app.js");
  });

  it("sends pages of the main site to the main site", async () => {
    const res = await get("https://docs.nythra.run/features/shield?x=1");
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe("https://nythra.run/features/shield?x=1");
  });

  it("gives redirects from the build back their short address", async () => {
    const res = await get("https://docs.nythra.run/shield/");
    expect(res.status).toBe(307);
    expect(res.headers.get("Location")).toBe("/shield");
  });

  it("has its own robots.txt pointing at the site map", async () => {
    const text = await (await get("https://docs.nythra.run/robots.txt")).text();
    expect(text).toContain("Allow: /");
    expect(text).toContain("Sitemap: https://nythra.run/sitemap.xml");
  });

  it("only reads", async () => {
    expect((await get("https://docs.nythra.run/shield", "POST")).status).toBe(405);
  });

  it("sends www to the same path on the main site", async () => {
    const res = await get("https://www.nythra.run/features/shield?a=b");
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe("https://nythra.run/features/shield?a=b");
    expect((await get("https://www.nythra.run/")).headers.get("Location")).toBe("https://nythra.run/");
  });
});
