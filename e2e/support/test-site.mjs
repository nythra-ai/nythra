// A small website the tests control (port 8790), for Watchers:
//   GET  /robots.txt        forbids /private/ to every bot
//   GET  /pages/:name       the page as last set (404 until set)
//   PUT  /pages/:name       sets the page's HTML (request body)
//   GET  /private/:name     a page robots.txt forbids (it should never be requested)
//   GET  /__hits?path=/x    how many times a path was requested
//   GET  /__health          for Playwright's webServer check
//
// Shield's Site Check uses two "sites":
//   :8790/headers/good      correct security headers, a well-set cookie, and /.well-known/security.txt
//   :8791/headers/bad       missing and wrong headers, version disclosure, a loose cookie, no security.txt
//
// Studio's Slop Check: /studio/sloppy, /studio/clean and /studio/poor serve e2e/fixtures/studio/*.html.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const pages = new Map();
const hits = new Map();
const port = Number(process.env.TEST_SITE_PORT ?? 8790);
const BAD_PORT = port + 1;
const PAGE = "<!doctype html><html><head><title>Header test page</title></head><body><main><p>A page for Nythra's Shield tests.</p></main></body></html>";

// The second site: everything a Site Check should complain about. Hits are counted as ":8791/path".
createServer((request, response) => {
  const path = new URL(request.url ?? "/", `http://127.0.0.1:${BAD_PORT}`).pathname;
  hits.set(`:${BAD_PORT}${path}`, (hits.get(`:${BAD_PORT}${path}`) ?? 0) + 1);
  if (path === "/headers/bad" || path === "/") {
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      Server: "Apache/2.4.1 (Unix)",
      "X-Powered-By": "PHP/7.2.1",
      "Referrer-Policy": "unsafe-url",
      "Set-Cookie": "session=abc123def456; Path=/",
    });
    return response.end(PAGE);
  }
  if (path === "/robots.txt") {
    response.writeHead(200, { "Content-Type": "text/plain" });
    return response.end("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n");
  }
  if (path === "/seo/bad") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return response.end(`<!doctype html><html><head>
<script type="application/ld+json">{ "@context": "https://schema.org", "@type": "Organization", name: broken }</script>
<script src="/app.js"></script></head>
<body><noscript>You need to enable JavaScript to run this app.</noscript>
<h1>Welcome</h1><h1>Also welcome</h1><h4>Skipped levels</h4>
<img src="/hero.png"><div id="root"></div></body></html>`);
  }
  response.writeHead(404, { "Content-Type": "text/plain" });
  response.end("Not found");
}).listen(BAD_PORT, "127.0.0.1");

createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  const path = url.pathname;
  if (request.method === "GET" && !path.startsWith("/__")) hits.set(path, (hits.get(path) ?? 0) + 1);
  const send = (status, body, type = "text/html; charset=utf-8") => {
    response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
    response.end(body);
  };
  if (path === "/__health") return send(200, "ok", "text/plain");
  if (path === "/__hits") return send(200, JSON.stringify({ path: url.searchParams.get("path"), hits: hits.get(url.searchParams.get("path") ?? "") ?? 0 }), "application/json");
  if (path === "/robots.txt") return send(200, "User-agent: *\nDisallow: /private/\n", "text/plain");
  if (path === "/.well-known/security.txt") return send(200, "Contact: mailto:security@example.test\nExpires: 2099-12-31T23:59:59Z\n", "text/plain");
  if (path === "/headers/good") {
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'self'; frame-ancestors 'self'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Set-Cookie": "session=abc123def456; Path=/; HttpOnly; SameSite=Lax",
    });
    return response.end(PAGE);
  }
  const studio = /^\/studio\/(sloppy|clean|poor)$/.exec(path);
  if (studio) return send(200, readFileSync(new URL(`../fixtures/studio/${studio[1]}.html`, import.meta.url), "utf8"));
  if (path.startsWith("/private/")) return send(200, "<html><body><main><p>This page is for people only. Bots were asked not to read it in robots.txt.</p></main></body></html>");
  if (path.startsWith("/pages/")) {
    if (request.method === "PUT") {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        pages.set(path, body);
        send(204, "");
      });
      return;
    }
    const page = pages.get(path);
    return page === undefined ? send(404, "<html><body>Not found</body></html>") : send(200, page);
  }
  send(404, "Not found", "text/plain");
}).listen(port, "127.0.0.1", () => console.log(`test site on http://127.0.0.1:${port}`));
