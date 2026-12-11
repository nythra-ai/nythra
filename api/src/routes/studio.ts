import { Hono } from "hono";
import type { Seal } from "@nythra/shared";
import { sealResult } from "../library/seal";
import type { DesignReview, ReviewDimension, ReviewPoint } from "@nythra/shared";
import { MODELS } from "@nythra/shared";
import type { AppEnv } from "../lib/app-env";
import { GateError, gateOf, startAi } from "../lib/gateway";
import { fail, readJson } from "../lib/http";
import { hitRateLimit } from "../lib/rate-limit";
import { openableUrl, politeSlot, robotsFor } from "../research/fetch-page";
import { parseRobots, robotsAllows } from "../research/robots";
import { parseCutJson } from "../research/report";
import { visit } from "../sitecheck/check";
import { prefsOf } from "../tasks/store";
import { ownerKey } from "../lib/owner";
import { crawlerAgent } from "../visibility/check";
import { DIMENSIONS, reviewSystemPrompt } from "../prompts/design-review";

/**
 * Studio v1. Design Review: a screenshot is judged by a vision model against written criteria;
 * the image is used for this one request and never stored. Slop Check runs in the browser; the
 * server only fetches a page's HTML for it, politely.
 */
export const studio = new Hono<AppEnv>();

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const LABELS = new Map(Object.values(MODELS).map((model) => [model.id, model.label]));

/** "data:image/png;base64,…" with a real PNG or JPEG inside, within the size limit. Pure. */
export function checkImage(value: unknown): { dataUrl: string } | { error: string } {
  if (typeof value !== "string") return { error: "Upload a PNG or JPEG screenshot." };
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) return { error: "Upload a PNG or JPEG screenshot." };
  const bytes = Math.floor((match[2]!.length * 3) / 4);
  if (bytes > MAX_IMAGE_BYTES) return { error: "The image is larger than 4 MB, even after resizing." };
  // Check the file signature, not just the label.
  const head = atob(match[2]!.slice(0, 16));
  const png = head.charCodeAt(0) === 0x89 && head.slice(1, 4) === "PNG";
  const jpeg = head.charCodeAt(0) === 0xff && head.charCodeAt(1) === 0xd8;
  if ((match[1] === "png" && !png) || (match[1] === "jpeg" && !jpeg)) return { error: "That file is not really a PNG or JPEG image." };
  return { dataUrl: value };
}

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const points = (value: unknown, max: number, withWhy = false): ReviewPoint[] =>
  (Array.isArray(value) ? value : [])
    .slice(0, max)
    .map((item) => {
      const entry = item as { point?: unknown; where?: unknown; why?: unknown };
      const point: ReviewPoint = { point: clip(entry?.point, 300), where: clip(entry?.where, 160) };
      if (withWhy && clip(entry?.why, 300)) point.why = clip(entry.why, 300);
      return point;
    })
    .filter((item) => item.point);

/** Reads the model's JSON and computes the overall score from the owner's weights. Pure. */
export function parseReview(reply: string, model: string): DesignReview | null {
  const raw = parseCutJson(reply) as { summary?: unknown; dimensions?: unknown; keep?: unknown; fix?: unknown; quickWins?: unknown; uncertain?: unknown } | null;
  if (!raw || !Array.isArray(raw.dimensions)) return null;
  const given = new Map((raw.dimensions as { id?: unknown; score?: unknown; reason?: unknown }[]).map((item) => [String(item?.id), item]));
  const dimensions: ReviewDimension[] = [];
  for (const dimension of DIMENSIONS) {
    const item = given.get(dimension.id);
    const score = Number(item?.score);
    if (!item || !Number.isFinite(score)) return null;
    dimensions.push({ id: dimension.id, name: dimension.name, weight: dimension.weight, score: Math.min(10, Math.max(1, Math.round(score * 10) / 10)), reason: clip(item.reason, 400) });
  }
  const overall = Math.round(dimensions.reduce((sum, dimension) => sum + dimension.score * dimension.weight, 0) / 10);
  return {
    overall,
    summary: clip(raw.summary, 600),
    dimensions,
    keep: points(raw.keep, 4),
    fix: points(raw.fix, 5, true),
    quickWins: points(raw.quickWins, 4),
    uncertain: (Array.isArray(raw.uncertain) ? raw.uncertain : []).map((item) => clip(item, 200)).filter(Boolean).slice(0, 5),
    model,
    modelLabel: LABELS.get(model) ?? model,
  };
}

studio.post("/studio/review", async (c) => {
  const body = await readJson(c);
  const image = checkImage(body?.image);
  if ("error" in image) return fail(c, 400, image.error);
  const note = clip(body?.note, 300);
  try {
    const call = await startAi(await gateOf(c), {
      feature: "studio.review",
      role: "analysis",
      maxTokens: 2400,
      quota: "designReviews",
      messages: [
        { role: "system", content: reviewSystemPrompt() },
        {
          role: "user",
          content: [
            { type: "text", text: note ? `Review this design. What it is for, according to its maker: ${note}` : "Review this design." },
            { type: "image_url", image_url: { url: image.dataUrl } },
          ],
        },
      ],
    });
    for await (const piece of call.text) void piece;
    const result = await call.settled;
    const review = parseReview(result.text, result.model);
    if (!review) return fail(c, 502, "The review came back in a form Nythra could not read. Please try again.");
    return c.json<{ review: DesignReview; seal: Seal }>({ review, seal: await sealResult(c.var.config.sessionSecret!, "design-review", review) });
  } catch (error) {
    if (error instanceof GateError) return fail(c, error.status, error.message);
    throw error;
  }
});

/** The HTML of a page for Slop Check (rendered in the person's browser with scripts off). */
studio.post("/studio/fetch", async (c) => {
  const body = await readJson(c);
  const url = typeof body?.url === "string" ? body.url.trim().slice(0, 2000) : "";
  if (!url) return fail(c, 400, "Give the address of the page.");
  const limit = await hitRateLimit(c.env.DB, "studio-fetch", c.var.ipKey, 30, 60 * 60 * 1000);
  if (!limit.allowed) return fail(c, 429, "Too many pages in the last hour. Please wait a little.");
  const { config } = c.var;
  const testHosts = config.isDev ? (c.env.TEST_FETCH_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean) : [];
  const target = openableUrl(/^https?:\/\//i.test(url) ? url : `https://${url}`, testHosts);
  if (!target) return fail(c, 422, `${url} is not a public web address.`);
  const robots = parseRobots(await robotsFor({ db: c.env.DB }, target.origin, target.host));
  const path = new URL(target.url);
  if (!robotsAllows(robots, path.pathname + path.search)) return fail(c, 422, "This site's robots.txt asks bots not to read this page.");
  await politeSlot(c.env.DB, target.host, Date.now);
  const permissions = (await prefsOf(c.env.DB, ownerKey(c))).permissions;
  const page = await visit(target.url, { testHosts, permissions, withBody: true, agent: crawlerAgent(config.primaryOrigin ?? new URL(c.req.url).origin) });
  if ("error" in page) return fail(c, 422, page.error);
  if (!(page.headers["content-type"] ?? "").includes("html")) return fail(c, 422, "That address is not an HTML page.");
  return c.json({ html: page.body ?? "", finalUrl: page.finalUrl });
});
