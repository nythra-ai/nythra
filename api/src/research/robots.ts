/**
 * robots.txt, as Google and RFC 9309 read it: the most specific user-agent group applies
 * (or "*"), the longest matching rule wins, Allow wins a tie, "*" and "$" are wildcards.
 * Pure, unit tested.
 */

export const USER_AGENT_TOKEN = "nythrabot";
export const USER_AGENT = "NythraBot/1.0 (+research for a person's task; follows robots.txt)";

type Rule = { allow: boolean; pattern: string };
export type Robots = { groups: { agents: string[]; rules: Rule[] }[] };

export function parseRobots(body: string): Robots {
  const groups: Robots["groups"] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((field === "allow" || field === "disallow") && current) {
      // An empty Disallow allows everything; it adds no rule.
      if (value) current.rules.push({ allow: field === "allow", pattern: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  return { groups };
}

function patternMatches(pattern: string, path: string): number {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regex = new RegExp(
    `^${body
      .split("*")
      .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}${anchored ? "$" : ""}`,
  );
  return regex.test(path) ? pattern.length : -1;
}

/** Whether `path` (path plus query) may be fetched by Nythra under these rules. */
export function robotsAllows(robots: Robots, path: string, agent = USER_AGENT_TOKEN): boolean {
  const own = robots.groups.filter((group) => group.agents.some((name) => name !== "*" && agent.includes(name)));
  const group = own.length ? own : robots.groups.filter((candidate) => candidate.agents.includes("*"));
  const rules = group.flatMap((candidate) => candidate.rules);
  let best: { length: number; allow: boolean } | null = null;
  for (const rule of rules) {
    const length = patternMatches(rule.pattern, path);
    if (length < 0) continue;
    if (!best || length > best.length || (length === best.length && rule.allow)) best = { length, allow: rule.allow };
  }
  return best ? best.allow : true;
}
