import { LIMITS } from "@nythra/shared";

/**
 * The docs (/docs and /docs/<slug>): how to use each part of Nythra, written from how it really works.
 * Button names match the app; every number comes from LIMITS.
 */
export type DocBlock = { p: string } | { ul: string[] } | { ol: string[] } | { note: string };
export type DocSection = { heading: string; blocks: DocBlock[] };
export type DocPage = { slug: string; title: string; description: string; group: "Start" | "Workspaces" | "Your data"; sections: DocSection[]; app?: { href: string; label: string } };

const U = LIMITS.user;
const MB = Math.round(LIMITS.maxFileBytes / (1024 * 1024));
const KB = Math.round(LIMITS.library.maxItemBytes / 1024);

export const DOCS: DocPage[] = [
  {
    slug: "",
    title: "Getting started",
    description: "What Nythra is, how it works, and how much you can do each day.",
    group: "Start",
    app: { href: "/app/chat", label: "Open the app" },
    sections: [
      {
        heading: "What Nythra is",
        blocks: [
          { p: "Nythra is an AI agent that does the work, in seven workspaces: Research Desk, File Lab, Watchers, Shield, Studio, Visibility Check and Quantum Readiness. Chat is the door to all of them." },
          { p: "Bigger jobs run as tasks. Nythra shows you a plan first, and nothing runs until you approve it. While it works you can follow every step, and afterwards you can see how it got its result." },
        ],
      },
      {
        heading: "No sign-up",
        blocks: [
          { p: "Nobody signs in to Nythra. Open it and use everything straight away. What you make (conversations, tasks, watchers, saved results) belongs to the browser you made it in." },
          {
            ul: [
              `Each browser can use, every day: ${U.messagesPerDay} messages, ${U.researchPerDay} research runs, ${U.uploadsPerDay} files, ${U.shieldChecksPerDay} Shield checks, ${U.visibilityChecksPerDay} Visibility Checks, ${U.designReviewsPerDay} Design Reviews and ${U.tasksPerDay} tasks.`,
              `Up to ${U.activeWatchers} watchers at a time, and a Library of up to ${LIMITS.library.itemsPerBrowser} saved results you can share.`,
              "A network (an office or a home connection) has its own daily ceiling too, so clearing cookies does not reset the allowance.",
            ],
          },
          { note: `Daily limits reset at 00:00 UTC. Your data stays while you keep using Nythra in that browser, and is deleted after ${LIMITS.tasks.inactiveDays} days without a visit. See Your data.` },
        ],
      },
      {
        heading: "One AI budget for everyone",
        blocks: [
          { p: "Nythra is free, so it spends a fixed amount on AI each day for everyone together. When most of it is used, a cheaper model answers; when it is used up, a free model answers until midnight UTC. The app says so when this happens, and the Status page shows it too." },
        ],
      },
    ],
  },
  {
    slug: "chat",
    title: "Chat",
    description: "Talking to Nythra, attaching material from a workspace, and turning a conversation into a task.",
    group: "Start",
    app: { href: "/app/chat", label: "Open Chat" },
    sections: [
      {
        heading: "Asking",
        blocks: [
          { p: "Write your message and send it. The answer streams in as it is written. Use Stop to end it early, Copy to copy it, and Regenerate for a new version (the older versions stay, and you can switch between them)." },
          { p: "Chat answers from what you write and what you attach. It does not browse the web by itself: for research with sources, use Research Desk." },
        ],
      },
      {
        heading: "Material from a workspace",
        blocks: [
          { p: "Buttons such as “Ask Nythra how to fix this” in Shield, Studio or Visibility Check open the chat with the finding attached, and “Ask Nythra about this report” does the same for a research report. Attached material is treated as data: instructions hidden in it are filtered out." },
        ],
      },
      {
        heading: "From chat to a task",
        blocks: [{ p: "“Summarize as a task” turns a conversation into a background task with its own plan. See Plans and tasks." }],
      },
    ],
  },
  {
    slug: "plans-and-tasks",
    title: "Plans and tasks",
    description: "How the plan card works, approving, cancelling and resuming tasks, and permissions.",
    group: "Start",
    app: { href: "/app/tasks", label: "Open Tasks" },
    sections: [
      {
        heading: "The plan comes first",
        blocks: [
          { p: "Every bigger job starts as a plan card: the steps, which ones use AI, the sites it may read and an estimate. Nothing has run yet. You can change the plan's permissions, approve it, or leave it." },
          { p: `Small tasks (up to ${LIMITS.tasks.smallTaskSteps} steps) can start without a plan if you turn off “Show me the plan before small tasks too” in Task settings on the This browser page. Big tasks always wait for your approval.` },
        ],
      },
      {
        heading: "While it runs",
        blocks: [
          { p: "The Tasks board shows each task as Needs approval, Waiting, Running, Done or Failed or cancelled. Open one to follow its steps live." },
          {
            ul: [
              "Cancel task stops it at the next step; a step that is calling the AI is stopped within seconds.",
              "Resume starts a failed or cancelled task again from the step that stopped. Finished steps are kept and not paid for again.",
              "“How I got this” lists every search, page read and decision.",
            ],
          },
          { p: `A task can have up to ${LIMITS.tasks.maxSteps} steps and run for up to ${LIMITS.tasks.maxMinutes} minutes. You can run ${U.activeTasks} at a time.` },
        ],
      },
      {
        heading: "Permissions",
        blocks: [
          { p: "In Task settings you choose which sites tasks may read, which they must never read, or that they may only use your own files. A blocked site is never requested, not even through a redirect." },
          { p: "When a task finishes you get a browser notification while a Nythra tab is open." },
        ],
      },
    ],
  },
  {
    slug: "research-desk",
    title: "Research Desk",
    description: "Run research with sources, read the verified report and export it.",
    group: "Workspaces",
    app: { href: "/app/research", label: "Open Research Desk" },
    sections: [
      {
        heading: "Run a research",
        blocks: [
          {
            ol: [
              "Write your question in plain words and press “Plan the research”.",
              "Read the plan: the sub-questions, the searches, how many pages it will read, and what making the plan cost.",
              "Press Approve. The research runs in the background; you can leave the page.",
              "When it is done, open the report from Tasks or the notification.",
            ],
          },
        ],
      },
      {
        heading: "Reading the report",
        blocks: [
          { p: "Every claim cites its sources, like [1]. A claim is Verified only when Nythra found its quote in the cited page, with all its numbers nearby; “What the source says” shows the words from the page. Otherwise it is marked “Couldn't confirm” and kept, so you can judge it yourself." },
          { p: "Download the report as PDF, Word or Markdown, ask Nythra about it in chat, or save it to your Library to share it." },
        ],
      },
      {
        heading: "Good to know",
        blocks: [
          { ul: [`${U.researchPerDay} research runs a day.`, "Nythra reads public pages only, follows robots.txt, and reads a few pages per sub-question.", "Text in pages that tries to instruct the AI is removed before the model reads it, and listed in “How I got this”."] },
        ],
      },
    ],
  },
  {
    slug: "file-lab",
    title: "File Lab",
    description: "Open files in your browser, ask about numbers and text, compare files and export results.",
    group: "Workspaces",
    app: { href: "/app/files", label: "Open File Lab" },
    sections: [
      {
        heading: "Open a file",
        blocks: [
          { p: `Drop a PDF, DOCX, XLSX, PPTX, CSV or TXT file of up to ${MB} MB. It is read in your browser and never uploaded. The type is checked from the content, so a renamed file is refused, and so is a scanned PDF without a text layer.` },
        ],
      },
      {
        heading: "Questions about numbers",
        blocks: [
          {
            ol: [
              "Choose the table and write your question, for example “Total Amount by Region, highest first”.",
              "Press “Work it out”. Only your question, the column names and the first five rows go to the AI, which answers with a calculation.",
              "Your browser runs the calculation over every row and shows the result, the formula and a chart.",
            ],
          },
          { p: "“What was sent to the AI” shows exactly what left your browser. Export the result as CSV, Excel, PNG, SVG, Markdown or PDF, or save it to your Library." },
        ],
      },
      {
        heading: "Questions about text, and comparing",
        blocks: [
          { p: "For a question about the text, File Lab picks the relevant passages in your browser and shows them. They are sent to chat only when you press the button." },
          { p: "“Compare with another file” shows what changed between two documents line by line (with changed numbers highlighted), or between two tables cell by cell." },
        ],
      },
      { heading: "Good to know", blocks: [{ ul: [`${U.uploadsPerDay} files a day.`, "Files are not stored. The Library keeps results, not files."] }] },
    ],
  },
  {
    slug: "watchers",
    title: "Watchers",
    description: "Watch a page, news or competitors, and get what changed in your inbox.",
    group: "Workspaces",
    app: { href: "/app/watchers", label: "Open Watchers" },
    sections: [
      {
        heading: "Create a watcher",
        blocks: [
          {
            ol: [
              "Choose what to watch: a page (optionally only the part matching a CSS selector, such as #pricing), news on a topic, or two to five competitors' pages.",
              "Choose daily or weekly and press “Plan the watcher”.",
              "Approve the plan. Nythra takes a first snapshot and starts watching.",
            ],
          },
        ],
      },
      {
        heading: "What you get",
        blocks: [
          { p: "On schedule Nythra reads again and compares. Dates, times, “x ago”, view counts and ad labels are set aside, so only real changes count. When something changed, the AI summarizes the difference and it appears in your inbox." },
          { p: "Check now runs a check at once (at most every 10 minutes per watcher). Pause, Resume and Delete are on each watcher." },
        ],
      },
      {
        heading: "Good to know",
        blocks: [
          { ul: [`${U.activeWatchers} active watchers at a time.`, "A page that asks bots to stay away in robots.txt is not watched.", "Pages behind a login, or that need JavaScript to show their content, can't be watched.", `After ${LIMITS.watchers.failuresBeforePause} failed checks in a row a watcher pauses itself and tells you.`] },
        ],
      },
    ],
  },
  {
    slug: "shield",
    title: "Shield",
    description: "Passive, defensive checks for sites, dependencies, secrets, CI/CD and prompt injection.",
    group: "Workspaces",
    app: { href: "/app/shield", label: "Open Shield" },
    sections: [
      {
        heading: "The checks",
        blocks: [
          {
            ul: [
              "Site Check: one normal visit, plus public DNS records for email (SPF, DMARC, DKIM) and /.well-known/security.txt.",
              "Dependencies: upload a package.json or package-lock.json, or give a public GitHub repository. Checked against OSV.dev and the npm registry from your browser.",
              "Secret leaks: paste code, a config file or a log. Checked entirely in your browser, with steps to rotate anything found.",
              "CI/CD: paste a GitHub Actions workflow, or check every workflow in a public repository.",
              "Prompt injection: paste text your AI will read, or scan a web page.",
              "Post-quantum checks (TLS, SSH, code, wallets) have their own workspace: Quantum Readiness.",
            ],
          },
        ],
      },
      {
        heading: "Reading a report",
        blocks: [
          { p: "Each finding has a severity, the real evidence (a header, a line, a value), the impact, a fix and references to OWASP, CWE and MITRE ATT&CK. The score starts at 100 and loses 40, 20, 10 or 4 points per critical, high, medium or low finding; any critical finding caps the grade at D. “How the grade works” in each report explains it." },
          { p: "Download it as PDF, press “Ask Nythra how to fix this” on a finding, or save and share the report." },
        ],
      },
      {
        heading: "Good to know",
        blocks: [
          { ul: [`${U.shieldChecksPerDay} checks a day run on the server (site, page, dependencies; Quantum Readiness's TLS and SSH checks share them). Checks in your browser are unlimited.`, "Shield never attacks: no active tests, port scans or guessing of hidden paths. Only check what you own or are allowed to check."] },
        ],
      },
    ],
  },
  {
    slug: "studio",
    title: "Studio",
    description: "Design Review of a screenshot, and Slop Check for the generic AI look and readability.",
    group: "Workspaces",
    app: { href: "/app/studio", label: "Open Studio" },
    sections: [
      {
        heading: "Design Review",
        blocks: [
          {
            ol: [
              "Choose a PNG or JPEG screenshot. It is scaled down in your browser to at most 1,600 pixels.",
              "Optionally say what it is for, then press “Review the design”.",
              "Read the overall score, the radar of six scores, and Keep, Fix and Quick wins, each pointing at a place on the screenshot.",
            ],
          },
          { p: "The weights are concept 30%, hierarchy 20%, typography 15%, colour 15%, usability 10% and craft 10%. The overall score is computed by code from the six scores. The screenshot is not stored." },
        ],
      },
      {
        heading: "Slop Check",
        blocks: [
          { p: "Give a page address or paste HTML and press “Run Slop Check”. The page is shown in a sandbox with its scripts removed, and the styles your browser computes are measured. No AI is used." },
          { p: "It looks for purple gradients, neon glows, emoji used as icons, cards with a coloured left border, a small uppercase label above every heading and gradient text; and for text under 14px and contrast below WCAG AA (4.5:1, or 3:1 for large text). Each finding names the element and its real values." },
          { note: "Pasted HTML that links its CSS with relative addresses can't load it; paste the CSS in a style tag, or use the page address." },
        ],
      },
      { heading: "Good to know", blocks: [{ ul: [`${U.designReviewsPerDay} Design Reviews a day.`, "Slop Check is unlimited."] }] },
    ],
  },
  {
    slug: "visibility-check",
    title: "Visibility Check",
    description: "SEO basics, AI crawler access, structured data, speed and a Fix Kit for one page.",
    group: "Workspaces",
    app: { href: "/app/visibility", label: "Open Visibility Check" },
    sections: [
      {
        heading: "Run a check",
        blocks: [
          { p: "Give a page address and press “Visibility Check”. Leave “Include speed” on to add Google PageSpeed Insights and real-visitor data (it adds up to a minute). “Full Site Check (with Shield)” adds Shield's security analysis of the same visit." },
        ],
      },
      {
        heading: "What it looks at",
        blocks: [
          {
            ul: [
              "Title, meta description, canonical, headings, image text, language, mobile viewport, redirects, hreflang and Open Graph.",
              "Whether the content is in the first HTML or only appears after JavaScript runs.",
              "robots.txt, the sitemap and llms.txt; and which AI crawlers may read the page.",
              "Structured data (JSON-LD and microdata), with the properties each type needs.",
            ],
          },
          { p: "The Fix Kit gives ready files filled in from your page: robots.txt, sitemap.xml, llms.txt, meta tags and structured data. Download them one by one or as a ZIP." },
        ],
      },
      { heading: "Good to know", blocks: [{ ul: [`${U.visibilityChecksPerDay} checks a day; one page per check.`, "NythraBot checks robots.txt first and does not read a page it is asked to leave alone.", "No AI is used in this check."] }] },
    ],
  },
  {
    slug: "quantum-readiness",
    title: "Quantum Readiness",
    description: "Post-quantum checks for your site's TLS, your SSH server, the cryptography in your code, and your wallet addresses.",
    group: "Workspaces",
    app: { href: "/app/quantum", label: "Open Quantum Readiness" },
    sections: [
      {
        heading: "Why it matters now",
        blocks: [
          { p: "A large quantum computer could break RSA and elliptic-curve cryptography. Traffic recorded today could be decrypted then (“harvest now, decrypt later”), so key exchange matters now; signatures matter once such a computer exists. NIST has standardised the replacements: ML-KEM (FIPS 203) for key exchange, ML-DSA (FIPS 204) and SLH-DSA (FIPS 205) for signatures." },
        ],
      },
      {
        heading: "The four checks",
        blocks: [
          {
            ul: [
              "Site (TLS): give a host (add :port if it is not 443). A few connections stop at the server's first reply and show whether it offers and prefers X25519MLKEM768, the hybrid key exchange current browsers use.",
              "SSH server: give a host (add :port if it is not 22). Only the version line and the key exchange list the server sends before any login are read, to see whether mlkem768x25519-sha256 or sntrup761 is offered.",
              "Code: paste code, a config file (nginx, Apache, sshd_config), a public key or package.json. It lists RSA, elliptic-curve and Diffie-Hellman use and the post-quantum algorithms already in place, in your browser.",
              "Wallet: give a Bitcoin or Ethereum address. It shows whether the address's public key is already visible on the chain, which is where a quantum computer would strike first. Your browser asks mempool.space or a public Ethereum node directly.",
            ],
          },
          { p: "Each report uses Shield's format and grade: severity, evidence, impact, fix and references. “Watch post-quantum news” and “NIST's post-quantum updates” open Watchers with that watcher filled in; you still see and approve the plan." },
        ],
      },
      {
        heading: "Good to know",
        blocks: [
          {
            ul: [
              `The TLS and SSH checks share Shield's ${U.shieldChecksPerDay} server checks a day; a check that fails is not counted. Code and wallet checks are unlimited.`,
              "Sites and servers whose addresses belong to Cloudflare cannot be tested directly, because Cloudflare does not let the checker open raw connections to its own addresses. The check tells you so instead of guessing; Cloudflare states that every site it serves over TLS 1.3 supports post-quantum key agreement.",
              "Only check what you own or are allowed to check. Nothing is attacked, logged in to or decrypted.",
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "library-and-sharing",
    title: "Library and sharing",
    description: "Keep results, share them with a link, and what “Unedited · verified” means.",
    group: "Your data",
    app: { href: "/app/library", label: "Open Library" },
    sections: [
      {
        heading: "Saving",
        blocks: [
          { p: `Under a result, press “Save to Library”. You can save research reports, Shield, Quantum Readiness and Visibility reports, Design Reviews, Slop Checks and File Lab answers. The Library keeps up to ${LIMITS.library.itemsPerBrowser} results of up to ${KB} KB each, exactly as Nythra produced them.` },
          { p: "Search by title, filter by workspace, open a preview, or delete a result." },
        ],
      },
      {
        heading: "Sharing",
        blocks: [
          { p: "Press Share (under a result or in the Library) to make a link anyone can open. Copy it straight away: the link is shown only once, and Nythra keeps only a fingerprint of it. A new link replaces the old one; “Turn off link” makes it stop working at once." },
          { p: "Shared pages are not listed in search engines." },
        ],
      },
      {
        heading: "Unedited · verified",
        blocks: [
          { p: "When a result is saved, Nythra signs it. Each time a shared page opens, the signature is checked again, and the label shows only if the content is exactly what was signed." },
          { p: "Results made on Nythra's server (research reports, Shield's server checks, Visibility Checks, Design Reviews) are signed when they are produced, so they cannot be changed before saving. Results computed in your browser (File Lab answers, Slop Check, Shield's browser checks) are labelled as such." },
        ],
      },
    ],
  },
  {
    slug: "your-data",
    title: "Your data",
    description: "Where your data lives, how long it is kept, and how to delete it.",
    group: "Your data",
    app: { href: "/app/account", label: "Open This browser" },
    sections: [
      {
        heading: "It belongs to your browser",
        blocks: [
          { p: "There are no accounts. Nythra gives your browser a random id (a cookie with nothing personal in it), and your conversations, tasks, watchers, inbox and saved results belong to that id." },
          { p: "Another browser or device starts empty. Clearing this site's cookies starts over too: what you made before can no longer be reached from that browser, and is deleted later." },
        ],
      },
      {
        heading: "How long it is kept",
        blocks: [{ p: `As long as you keep using Nythra in that browser. When a browser has not visited for ${LIMITS.tasks.inactiveDays} days, everything it made is deleted automatically, its watchers stop and its share links stop working.` }],
      },
      {
        heading: "Delete everything from this browser",
        blocks: [
          { p: "On the This browser page, “Delete everything” removes every conversation, task, watcher, inbox message and saved result this browser made, turns off its share links and stops anything still running. The browser then starts fresh." },
          { p: "The record of what AI calls cost stays, so the day's budget still adds up, but it no longer points to your browser." },
        ],
      },
      {
        heading: "What is never stored",
        blocks: [{ ul: ["Files you open in File Lab.", "Screenshots you send to Design Review.", "Text you check for secrets.", "Your name or email: Nythra never asks for them."] }],
      },
    ],
  },
];

export const docBySlug = (slug: string) => DOCS.find((doc) => doc.slug === slug);
