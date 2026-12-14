/**
 * Position size and a risk check against the person's own limits. It gives a number of shares and
 * PASS or BLOCK with reasons; it never places an order. Long trades only. Pure: unit tested.
 */

export type SizingInput = {
  /** Money in the account, in dollars. */
  capital: number;
  /** Most to lose on one trade, as a percent of capital. */
  riskPercent: number;
  /** Most to lose in one day, as a percent of capital. */
  dailyLossPercent: number;
  /** Already lost today, in dollars (0 if none). */
  lostToday: number;
  entry: number;
  stop: number;
};

export type Sizing = {
  verdict: "PASS" | "BLOCK";
  reasons: string[];
  shares: number;
  riskPerShare: number;
  /** Dollars lost if the stop is hit. */
  riskDollars: number;
  positionValue: number;
  /** What capped the size: the per-trade risk, the cash, or what is left of today's loss limit. */
  limitedBy: "risk" | "cash" | "daily" | null;
};

const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function sizePosition(input: SizingInput): Sizing {
  const blocked = (reason: string): Sizing => ({ verdict: "BLOCK", reasons: [reason], shares: 0, riskPerShare: Math.max(0, input.entry - input.stop), riskDollars: 0, positionValue: 0, limitedBy: null });
  const numbers = [input.capital, input.riskPercent, input.dailyLossPercent, input.lostToday, input.entry, input.stop];
  if (!numbers.every((value) => Number.isFinite(value) && value >= 0)) return blocked("Fill in every field with a number of 0 or more.");
  if (input.capital <= 0) return blocked("Capital must be more than 0.");
  if (input.entry <= 0) return blocked("Entry price must be more than 0.");
  if (input.riskPercent <= 0 || input.riskPercent > 100 || input.dailyLossPercent <= 0 || input.dailyLossPercent > 100) {
    return blocked("Risk limits are percents between 0 and 100.");
  }
  if (input.stop >= input.entry) return blocked("The stop must be below the entry: Trade Lab sizes long trades only.");

  const riskPerShare = input.entry - input.stop;
  const perTrade = (input.capital * input.riskPercent) / 100;
  const dailyLimit = (input.capital * input.dailyLossPercent) / 100;
  const dailyLeft = dailyLimit - input.lostToday;
  if (dailyLeft <= 0) return blocked(`Today's loss limit (${money(dailyLimit)}) is already reached. No new trades today.`);

  const byRisk = Math.floor(perTrade / riskPerShare);
  const byCash = Math.floor(input.capital / input.entry);
  const byDaily = Math.floor(dailyLeft / riskPerShare);
  const shares = Math.min(byRisk, byCash, byDaily);
  const limitedBy = shares === byDaily && byDaily < byRisk ? "daily" : shares === byCash && byCash < byRisk ? "cash" : "risk";
  if (shares < 1) {
    return blocked(
      limitedBy === "daily"
        ? `One share would risk ${money(riskPerShare)}, more than is left of today's loss limit (${money(dailyLeft)}).`
        : `One share would risk ${money(riskPerShare)}, more than your limit per trade (${money(perTrade)}). Use a closer stop or a larger limit.`,
    );
  }
  const reasons = [`Losing at the stop costs ${money(shares * riskPerShare)}, within your limit of ${money(perTrade)} per trade.`];
  if (limitedBy === "cash") reasons.push(`Size is capped by your capital: ${shares} shares cost ${money(shares * input.entry)}.`);
  if (limitedBy === "daily") reasons.push(`Size is capped by what is left of today's loss limit (${money(dailyLeft)}).`);
  if (riskPerShare / input.entry < 0.002) reasons.push("The stop is very close to the entry (under 0.2%): normal price noise may hit it.");
  reasons.push("This is a size, not an order: Nythra never places trades.");
  return { verdict: "PASS", reasons, shares, riskPerShare, riskDollars: shares * riskPerShare, positionValue: shares * input.entry, limitedBy };
}
