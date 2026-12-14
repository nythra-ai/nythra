/**
 * SEC EDGAR, read through Nythra's server and parsed here: a company's quarterly revenue, profit and
 * earnings per share (XBRL company facts), and its recent 8-K reports. Pure: unit tested.
 */

export type TickerList = Record<string, { cik_str: number; ticker: string; title: string }>;

export function findCompany(list: TickerList, symbol: string): { cik: string; name: string; ticker: string } | null {
  const wanted = symbol.trim().toUpperCase().replace(/\./g, "-");
  for (const entry of Object.values(list)) {
    if (entry.ticker?.toUpperCase() === wanted) return { cik: String(entry.cik_str).padStart(10, "0"), name: entry.title, ticker: entry.ticker };
  }
  return null;
}

type Fact = { start?: string; end: string; val: number; fy?: number; fp?: string; form?: string; filed: string };
export type CompanyFacts = { entityName?: string; facts?: { "us-gaap"?: Record<string, { units?: Record<string, Fact[]> }> } };

const REVENUE_TAGS = ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenueFromContractWithCustomerIncludingAssessedTax", "RevenuesNetOfInterestExpense"];
const INCOME_TAGS = ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"];
const EPS_TAGS = ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic"];

const days = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 86_400_000;

export type Figure = { value: number; derived: boolean };

/** Quarterly values of one figure, by the quarter's last day. Q4 is often reported only inside the year: when it can be, it is worked out as the year minus the three quarters. */
function quarterly(facts: CompanyFacts, tags: string[], unit: string, additive: boolean): { tag: string | null; byEnd: Map<string, Figure> } {
  const gaap = facts.facts?.["us-gaap"] ?? {};
  let best: { tag: string; values: Fact[]; latest: string } | null = null;
  for (const tag of tags) {
    const values = (gaap[tag]?.units?.[unit] ?? []).filter((fact) => fact.start && Number.isFinite(fact.val));
    if (!values.length) continue;
    const latest = values.reduce((max, fact) => (fact.end > max ? fact.end : max), "");
    if (!best || latest > best.latest) best = { tag, values, latest };
  }
  const byEnd = new Map<string, Figure & { filed: string }>();
  if (!best) return { tag: null, byEnd };
  const annual = new Map<string, Fact>();
  for (const fact of best.values) {
    const length = days(fact.start!, fact.end);
    if (length >= 80 && length <= 100) {
      const current = byEnd.get(fact.end);
      if (!current || fact.filed > current.filed) byEnd.set(fact.end, { value: fact.val, derived: false, filed: fact.filed });
    } else if (length >= 350 && length <= 380) {
      const current = annual.get(fact.end);
      if (!current || fact.filed > current.filed) annual.set(fact.end, fact);
    }
  }
  if (additive) {
    for (const year of annual.values()) {
      if (byEnd.has(year.end)) continue;
      const inside = best.values.filter((fact) => {
        const length = days(fact.start!, fact.end);
        return length >= 80 && length <= 100 && fact.start! >= year.start! && fact.end < year.end;
      });
      const ends = [...new Set(inside.map((fact) => fact.end))];
      if (ends.length !== 3) continue;
      const sum = ends.reduce((total, end) => total + (byEnd.get(end)?.value ?? NaN), 0);
      if (Number.isFinite(sum)) byEnd.set(year.end, { value: year.val - sum, derived: true, filed: year.filed });
    }
  }
  return { tag: best.tag, byEnd };
}

export type QuarterRow = { end: string; revenue: Figure | null; netIncome: Figure | null; eps: Figure | null };

/** The last eight quarters, newest first. */
export function quarterlyFigures(facts: CompanyFacts, count = 8): { rows: QuarterRow[]; tags: string[] } {
  const revenue = quarterly(facts, REVENUE_TAGS, "USD", true);
  const income = quarterly(facts, INCOME_TAGS, "USD", true);
  const eps = quarterly(facts, EPS_TAGS, "USD/shares", false);
  const ends = [...new Set([...revenue.byEnd.keys(), ...income.byEnd.keys()])].sort().reverse().slice(0, count);
  const pick = (map: Map<string, Figure>, end: string): Figure | null => {
    const figure = map.get(end);
    return figure ? { value: figure.value, derived: figure.derived } : null;
  };
  return {
    rows: ends.map((end) => ({ end, revenue: pick(revenue.byEnd, end), netIncome: pick(income.byEnd, end), eps: pick(eps.byEnd, end) })),
    tags: [revenue.tag, income.tag, eps.tag].filter((tag): tag is string => Boolean(tag)),
  };
}

export type Submissions = {
  name?: string;
  cik?: string;
  filings?: { recent?: { accessionNumber?: string[]; filingDate?: string[]; form?: string[]; items?: string[]; primaryDocument?: string[] } };
};

/** What the common 8-K item numbers mean (SEC Form 8-K instructions). */
export const EIGHT_K_ITEMS: Record<string, string> = {
  "1.01": "Material agreement signed",
  "1.02": "Material agreement ended",
  "1.03": "Bankruptcy or receivership",
  "1.05": "Material cybersecurity incident",
  "2.01": "Acquisition or sale of assets completed",
  "2.02": "Results of operations (earnings)",
  "2.03": "New debt or obligation",
  "2.05": "Exit or restructuring costs",
  "2.06": "Material impairment",
  "3.01": "Delisting notice or listing rule issue",
  "3.02": "Unregistered sale of shares",
  "3.03": "Change to shareholders' rights",
  "4.01": "Change of auditor",
  "4.02": "Earlier financial statements no longer reliable",
  "5.01": "Change in control",
  "5.02": "Directors or officers changed",
  "5.03": "Charter or bylaws changed",
  "5.07": "Shareholder vote results",
  "7.01": "Regulation FD disclosure",
  "8.01": "Other events",
  "9.01": "Financial statements and exhibits",
};

export type EightK = { date: string; items: { code: string; meaning: string }[]; url: string };

export function recentEightKs(submissions: Submissions, cik: string, count = 8): EightK[] {
  const recent = submissions.filings?.recent;
  if (!recent?.form) return [];
  const list: EightK[] = [];
  for (let i = 0; i < recent.form.length && list.length < count; i++) {
    const form = recent.form[i];
    if (form !== "8-K" && form !== "8-K/A") continue;
    const accession = recent.accessionNumber?.[i] ?? "";
    const document = recent.primaryDocument?.[i] ?? "";
    const codes = (recent.items?.[i] ?? "").split(",").map((code) => code.trim()).filter(Boolean);
    list.push({
      date: recent.filingDate?.[i] ?? "",
      items: codes.map((code) => ({ code, meaning: EIGHT_K_ITEMS[code] ?? "Other item" })),
      url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}/${document}`,
    });
  }
  return list;
}

export const secCompanyUrl = (cik: string) => `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=&dateb=&owner=include&count=40`;
