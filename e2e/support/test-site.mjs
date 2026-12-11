// A small website the tests control (port 8790), for Watchers:
//   GET  /robots.txt        forbids /private/ to every bot
//   GET  /pages/:name       the page as last set (404 until set)
//   PUT  /pages/:name       sets the page's HTML (request body)
//   GET  /private/:name     a page robots.txt forbids (it should never be requested)
//   GET  /__hits?path=/x    how many times a path was requested
//   GET  /__health          for Playwright's webServer check
import { createServer } from "node:http";

const pages = new Map();
const hits = new Map();
const port = Number(process.env.TEST_SITE_PORT ?? 8790);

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
