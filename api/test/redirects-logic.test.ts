import { describe, expect, it } from "vitest";
import worker, { redirectTarget } from "../src/redirects";

const SITE = "https://nythra.run";
const target = (url: string) => redirectTarget(new URL(url), SITE);

describe("docs and www hostnames", () => {
  it("sends the docs hostname to the Docs on the main site", () => {
    expect(target("https://docs.nythra.run/")).toBe("https://nythra.run/docs");
    expect(target("https://docs.nythra.run")).toBe("https://nythra.run/docs");
    expect(target("https://docs.nythra.run/trade-lab")).toBe("https://nythra.run/docs/trade-lab");
    expect(target("https://docs.nythra.run/trade-lab/")).toBe("https://nythra.run/docs/trade-lab");
  });

  it("does not double the docs prefix and keeps the query", () => {
    expect(target("https://docs.nythra.run/docs/shield")).toBe("https://nythra.run/docs/shield");
    expect(target("https://docs.nythra.run/docs")).toBe("https://nythra.run/docs");
    expect(target("https://docs.nythra.run/shield?x=1")).toBe("https://nythra.run/docs/shield?x=1");
    expect(target("https://docs.nythra.run/docsearch")).toBe("https://nythra.run/docs/docsearch");
  });

  it("sends www to the same path on the main site", () => {
    expect(target("https://www.nythra.run/")).toBe("https://nythra.run/");
    expect(target("https://www.nythra.run/features/shield?a=b")).toBe("https://nythra.run/features/shield?a=b");
    expect(target("http://www.nythra.run/docs/shield")).toBe("https://nythra.run/docs/shield");
  });

  it("answers with a permanent redirect and never with content", () => {
    const res = worker.fetch(new Request("https://docs.nythra.run/your-data"), { SITE_ORIGIN: SITE });
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe("https://nythra.run/docs/your-data");
    expect(res.body).toBeNull();
  });
});
