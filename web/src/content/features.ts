import { LIMITS } from "@nythra/shared";

/**
 * Copy for the public feature pages (/features/<slug>). Written from how each workspace really works;
 * every number comes from LIMITS. Screenshots are real captures of the app (see each caption).
 */
export type FeatureShot = { src: string; alt: string; caption: string; width: number; height: number };
export type FeatureCopy = {
  slug: string;
  headline: string;
  intro: string;
  canDo: string[];
  steps: string[];
  privacy: string[];
  limits: string[];
  shots: FeatureShot[];
};

const MB = Math.round(LIMITS.maxFileBytes / (1024 * 1024));

export const FEATURES: FeatureCopy[] = [
  {
    slug: "research-desk",
    headline: "Research with sources you can check",
    intro:
      "Ask a question in plain words. Nythra plans the research, shows you the plan and starts only when you approve it. It searches the web, reads the pages and writes a report in which every claim points to its sources, and it says plainly when a claim could not be confirmed.",
    canDo: [
      "Split a question into a few focused sub-questions, shown on a plan card before anything runs.",
      "Search the web and read the most relevant pages, within the sites you allow or block.",
      "Write a report in which each claim cites its sources, like [1] and [2].",
      "Mark a claim Verified only when its quote and its numbers are found in the cited page; otherwise it says “Couldn't confirm”.",
      "Export the report as PDF, Word or Markdown, keep it in your Library and share it with a link.",
      "Work in the background and tell you when it is done, with a browser notification.",
    ],
    steps: [
      "You ask. Nythra drafts a plan: the sub-questions, the searches, the pages it will read and what the plan cost.",
      "You approve it, or first change which sites it may use.",
      "It searches and reads. Hidden text and instructions aimed at AI are removed from what it reads.",
      "It writes the report, then checks every claim against the words of its sources, with code rather than by asking the model.",
      "You read the report, with “How I got this”: every search, every page read and every decision.",
    ],
    privacy: [
      "Pages are read by NythraBot, which says who it is and follows robots.txt.",
      "Text in a page that tries to give the AI instructions is filtered out before the model sees it.",
    ],
    limits: [
      `${LIMITS.user.researchPerDay} research runs a day. No sign-up.`,
      "Public pages only: no logins, no paywalls.",
      "A few pages per sub-question: a focused report, not an exhaustive review.",
    ],
    shots: [
      { src: "/features/research-desk.jpg", alt: "A Research Desk report with Verified claims and numbered citations", caption: "A real report, produced for the question “What contrast ratio does WCAG 2.2 require for normal and large text, and how is the ratio calculated?”", width: 1904, height: 1704 },
      { src: "/features/research-desk-plan.jpg", alt: "The plan card for a research question, with its steps and estimate", caption: "The plan for that question, waiting for approval. Nothing had run yet.", width: 1904, height: 1640 },
    ],
  },
  {
    slug: "file-lab",
    headline: "Your files, read in your browser",
    intro:
      "Open a PDF, Word, Excel, PowerPoint, CSV or text file. File Lab reads it in your browser: the file is not uploaded. Ask about the numbers and the answer is computed by code over every row, with the formula shown. The AI only chooses the calculation.",
    canDo: [
      `Open PDF, DOCX, XLSX, PPTX, CSV and TXT files up to ${MB} MB, checked by their content, not their name.`,
      "Answer number questions: totals, averages, groups, pivots, comparisons and filtered rows.",
      "Draw a chart of the result and export it as CSV, Excel, PNG, SVG, Markdown or PDF.",
      "Compare two documents line by line, or two tables cell by cell.",
      "Ask about the text: Nythra picks the relevant passages in your browser and shows them before anything is sent.",
    ],
    steps: [
      "You open a file. It is parsed in your browser, in a background worker.",
      "You ask a question. Only the question, the column names and at most five sample rows go to the AI.",
      "The AI answers with a calculation, not a number. Your browser runs it over all the rows.",
      "You see the result, the formula and exactly what was sent to the AI.",
    ],
    privacy: [
      "The file never leaves your browser. Saving keeps the result in your Library, not the file.",
      "Scanned PDFs without a text layer are refused honestly instead of guessed at.",
    ],
    limits: [
      `${LIMITS.user.uploadsPerDay} files a day. No sign-up.`,
      `Files up to ${MB} MB.`,
      "No text recognition (OCR) for scanned pages yet.",
    ],
    shots: [
      { src: "/features/file-lab.jpg", alt: "A File Lab answer: a table and a bar chart of totals by region, with the formula", caption: "A real answer to “Total Amount by Region, highest first” on a sample orders file of 40 rows.", width: 1812, height: 1704 },
    ],
  },
  {
    slug: "watchers",
    headline: "Agents that watch the web for you",
    intro:
      "Tell Nythra which page, topic or competitors to watch, daily or weekly. It checks on schedule, ignores noise such as dates and view counts, and tells you what really changed, in your inbox.",
    canDo: [
      "Watch a page, or one part of it chosen with a CSS selector.",
      "Watch the news on a topic.",
      "Watch two to five competitor pages together.",
      "Drift Watch: a weekly Full Site Check of your page that tells you what newly broke (SEO or security) and what got fixed, without AI.",
      "Security Watch: your dependencies' exact versions checked against OSV.dev, reporting only new advisories, without AI.",
      "Check daily or weekly, or right now (at most once every 10 minutes per watcher).",
      "Summarize what changed, and put it in your inbox.",
    ],
    steps: [
      "You describe what to watch. A plan card shows the first snapshot it will take.",
      "You approve it. Nythra takes the snapshot and starts watching.",
      "On schedule it reads the page again and compares the text, with dates, times, counters and ad labels set aside.",
      "When something real changed, the AI summarizes only the difference, and it appears in your inbox.",
    ],
    privacy: [
      "Pages are read by NythraBot and robots.txt is respected: a page that asks bots to stay away is not watched.",
      "Only the watched pages' text is kept, to compare with the next check.",
    ],
    limits: [
      `${LIMITS.user.activeWatchers} active watchers at a time.`,
      "Pages behind a login, or that only show content after running JavaScript, can't be watched.",
      `After ${LIMITS.watchers.failuresBeforePause} failed checks in a row a watcher pauses itself and tells you.`,
    ],
    shots: [
      { src: "/features/watchers-plan.jpg", alt: "The plan card for a new watcher", caption: "The plan for a real watcher on example.com, before approval.", width: 1904, height: 1000 },
      { src: "/features/watchers.jpg", alt: "The Watchers page with an active watcher", caption: "That watcher running on the Watchers page.", width: 2128, height: 1640 },
    ],
  },
  {
    slug: "shield",
    headline: "Passive security checks for what you build",
    intro:
      "Shield looks at your site, dependencies, code and CI the way a careful reviewer would, without attacking anything. Each check ends in a graded report with the evidence, a fix, and references to OWASP, CWE and MITRE ATT&CK.",
    canDo: [
      "Site Check: HTTPS, HSTS, security headers, cookies, SPF, DMARC, DKIM and security.txt.",
      "Dependency Check for npm: known vulnerabilities from OSV.dev, look-alike names, suspicious packages and dependency confusion.",
      "Secret Leak Check, entirely in your browser, with a guide to rotating what it finds.",
      "CI/CD Check for GitHub Actions workflows.",
      "Prompt Injection Scanner for text or a web page your AI will read.",
      "MCP & Skill Check: MCP client configurations, the tools a server offers (also a remote server, listed without calling any tool) and agent skills, for tool poisoning, unpinned packages, leaked keys and too much reach.",
    ],
    steps: [
      "You choose a check and give it a site, a repository, a file or some text.",
      "Shield reads only what a visitor or a public record shows.",
      "Every finding gets a severity, the real evidence, the impact, a fix and references.",
      "The grade (A to F) comes from a fixed formula, shown in the report. Download it as PDF, ask Nythra how to fix it, or save and share it.",
    ],
    privacy: [
      "Secret, CI/CD and text checks run in your browser; nothing is sent to Nythra.",
      "Dependency lists go from your browser straight to OSV.dev and npm.",
    ],
    limits: [
      `${LIMITS.user.shieldChecksPerDay} checks a day that run on the server (site, page, dependencies; the post-quantum TLS and SSH checks share them). Checks in the browser are unlimited.`,
      "Passive only: no active tests, port scans or guessing of hidden paths.",
    ],
    shots: [{ src: "/features/shield.jpg", alt: "A Shield Site Check report with a grade, findings, evidence and references", caption: "A real Site Check of example.com.", width: 1904, height: 1640 }],
  },
  {
    slug: "studio",
    headline: "A second pair of eyes on your design",
    intro:
      "Design Review scores a screenshot on six dimensions, with the concept weighing most, and tells you what to keep, what to fix and the quick wins. Slop Check finds the generic “made by AI” look and text that is too small or too faint, without using AI at all.",
    canDo: [
      "Design Review: concept 30%, hierarchy 20%, typography 15%, colour 15%, usability 10%, craft 10%, on a radar chart.",
      "Keep, Fix and Quick wins, each pointing at a place on the screenshot.",
      "Slop Check on a page address or pasted HTML: purple gradients, neon glows, emoji icons, left-border cards, labels over every heading, gradient text.",
      "Readability: text under 14px, and contrast measured against WCAG AA.",
      "Red, yellow and green lights, with the element and its real values for every finding.",
      "Accessibility Check (WCAG 2.2, without AI): text alternatives, labels and names for fields, buttons and links, page title and language, heading order, keyboard order, frames, autoplaying sound, zoom and crowded small targets.",
    ],
    steps: [
      "Design Review: your screenshot is scaled down in your browser and sent to the AI with the rubric. The overall score is computed by code from the six scores.",
      "Slop Check: the page is shown in a sandbox with its scripts removed, and your browser's computed styles are measured.",
      "Either way you can ask Nythra how to fix it, or keep the result in your Library.",
    ],
    privacy: ["Screenshots are not stored.", "Slop Check runs in your browser and uses no AI."],
    limits: [
      `${LIMITS.user.designReviewsPerDay} Design Reviews a day. Slop Check is unlimited.`,
      "A screenshot can't show motion, interaction or other screen sizes.",
      "Slop Check renders without scripts, so pages built by JavaScript look different there.",
    ],
    shots: [{ src: "/features/studio.jpg", alt: "A Slop Check result with red lights and findings for gradients, emoji icons and low contrast", caption: "A real Slop Check of a sample page built to show the generic AI look (pasted HTML).", width: 1904, height: 1640 }],
  },
  {
    slug: "visibility-check",
    headline: "Be found by search engines and AI",
    intro:
      "Visibility Check reads a page once, as a polite crawler, and tells you what keeps it from being found by Google and by AI assistants. It gives you the files to fix it. No AI is used in the check.",
    canDo: [
      "SEO basics: title, description, canonical, headings, image text, language, mobile viewport, redirects, hreflang and Open Graph.",
      "Whether the content is in the first HTML or only appears after JavaScript runs.",
      "robots.txt, sitemap and llms.txt, validated; which AI crawlers may read the page.",
      "Structured data, checked for the properties each type needs.",
      "Speed from Google PageSpeed Insights and real-visitor data, when that service is set up.",
      "A Fix Kit: robots.txt, sitemap.xml, llms.txt, meta tags and structured data, filled in from your page.",
    ],
    steps: [
      "You give a page address. NythraBot checks robots.txt first and reads nothing it is asked not to.",
      "It reads the page once, plus robots.txt, the sitemap and llms.txt.",
      "Every finding shows what it found and why it matters. A Full Site Check adds Shield's security report from the same visit.",
    ],
    privacy: ["One visit per check, at most one request per second to a site."],
    limits: [`${LIMITS.user.visibilityChecksPerDay} checks a day.`, "One page per check."],
    shots: [{ src: "/features/visibility-check.jpg", alt: "A Visibility Check report with a grade and findings", caption: "A real Visibility Check of example.com.", width: 1904, height: 1640 }],
  },
  {
    slug: "quantum-readiness",
    headline: "Ready for computers that can break today's keys",
    intro:
      "A large quantum computer could break RSA and elliptic-curve cryptography. Traffic recorded today could be decrypted then, so the key exchange matters now; signatures matter once such a computer exists. Quantum Readiness shows where what you run stands against the NIST post-quantum standards (ML-KEM, ML-DSA and SLH-DSA), passively and with the evidence.",
    canDo: [
      "Site (TLS): whether your server offers the hybrid key exchange X25519MLKEM768 that current browsers use, and whether it prefers it.",
      "SSH server: whether it offers mlkem768x25519-sha256 (or sntrup761), read from the list it sends before any login.",
      "Code: a Crypto Inventory of RSA, elliptic-curve and Diffie-Hellman use in code, config files, keys and npm dependencies, and the post-quantum algorithms already in place.",
      "Wallet: whether a Bitcoin or Ethereum address has already revealed its public key on the chain, where a quantum computer would strike first.",
      "Ready-made watchers for post-quantum news and NIST's post-quantum updates.",
    ],
    steps: [
      "You choose a check and give it a host, some code or an address.",
      "TLS and SSH: a few connections that stop at the server's first reply; the evidence is what the server really chose.",
      "Every finding gets a severity, the evidence, the impact, a fix and references to the NIST standards and the release notes behind the fix.",
      "The grade comes from the same fixed formula as Shield. Download it as PDF, ask Nythra how to fix it, or save and share it.",
    ],
    privacy: [
      "The Crypto Inventory runs in your browser; the code is not sent anywhere.",
      "Wallet addresses go from your browser straight to mempool.space or a public Ethereum node; Nythra's server never sees them.",
      "TLS and SSH checks send no data and log in to nothing.",
    ],
    limits: [
      `The TLS and SSH checks share Shield's ${LIMITS.user.shieldChecksPerDay} server checks a day. Code and wallet checks are unlimited.`,
      "Sites and servers whose addresses belong to Cloudflare can't be tested for TLS or SSH directly: Cloudflare doesn't let the checker connect to its own addresses. The check says so instead of guessing.",
      "Certificates and signatures are not graded: no post-quantum signatures are in common use yet.",
    ],
    shots: [{ src: "/features/quantum-readiness.jpg", alt: "A Post-Quantum TLS Check report with a grade, the server's real replies as evidence, a fix and references", caption: "A real Post-Quantum TLS Check of github.com.", width: 1904, height: 1640 }],
  },
  {
    slug: "trade-lab",
    headline: "Test a trading idea on the past before your money does",
    intro:
      "Trade Lab looks at US stocks the way a careful trader would before a trade: it scans price bars for two classic setups, writes the plan (entry, stop, target) before you are in, replays the same rule on every past day and on 10,000 simulated ones, and sizes the position so one bad trade stays small. Analysis only: it never places orders, and it is not financial advice.",
    canDo: [
      "Price data three ways: Nythra's own data (Twelve Data), a CSV you export from TradingView or a broker, or your own free Twelve Data key. Daily, 5-minute or 1-minute bars.",
      "Opening-range breakout on 5-minute bars and an RSI bounce on daily bars, with the plan drawn from the latest day in the data.",
      "The rule replayed on every past session: trades, winners, average result in R and the deepest drop.",
      "Time Machine: 10,000 made-up days built from the stock's own 5-minute bars, the same seed every time, and a plain verdict such as \"close to a coin flip\".",
      "Position size and a risk check against your limits per trade and per day: a number of shares and PASS or BLOCK with the reasons.",
      "Official records: quarterly revenue, profit and EPS from SEC EDGAR with the latest 8-K reports, and House members' Periodic Transaction Reports read from the Clerk's files.",
    ],
    steps: [
      "You load prices for a symbol, or open a CSV.",
      "Trade Lab finds the setup in the latest day and draws the plan: where to enter, where the idea is wrong (the stop) and the target.",
      "It replays the rule on the past, and Time Machine plays it on 10,000 simulated days, checking the stop before the target in every bar.",
      "You set your capital and limits; it gives the size and PASS or BLOCK. What you do next is up to you: Nythra never trades.",
    ],
    privacy: [
      "CSV files are read in your browser and never uploaded.",
      "Your own data key is kept only in your browser, which asks Twelve Data directly; Nythra's server never sees the key or those prices.",
      "Nythra's server fetches SEC and House Clerk records and Nythra's own price data for you, and keeps nothing about what you looked at.",
    ],
    limits: [
      `Nythra's own price data: ${LIMITS.user.marketDataPerDay} loads a day per browser, not live (a series is reused for a few minutes). CSV files and your own key have no Nythra limit.`,
      "No live prices, no price alerts, no scan of the whole market, and no orders to a broker.",
      "Long trades only. Past results, real or simulated, do not promise future ones.",
      "House reports only (not the Senate); members report up to 45 days after a trade, and paper reports that were scanned can't be read.",
    ],
    shots: [
      { src: "/features/trade-lab.jpg", alt: "Trade Lab with example 5-minute bars from a CSV file: the opening-range breakout settings, the latest session's chart and what the rule did", caption: "Made-up example prices (60 sessions) read from a CSV file in the browser, with what the rule did on the latest session.", width: 1440, height: 1286 },
      { src: "/features/trade-lab-time-machine.jpg", alt: "The Time Machine result for that rule: 10,000 simulated days, outcomes, runs of 20 trades and the verdict", caption: "The Time Machine on the same data: 10,000 made-up days, and an honest “coin flip” verdict.", width: 1440, height: 861 },
    ],
  },
];

export const featureBySlug = (slug: string) => FEATURES.find((feature) => feature.slug === slug);
