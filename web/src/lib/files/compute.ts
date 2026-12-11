import type { Cell, Column, Table } from "./types";

/**
 * The numbers engine: the model only chooses one of these operations (as JSON); the numbers come
 * from running it here, in the browser, with the formula shown next to the result. Pure.
 */

export type Comparison = "=" | "!=" | ">" | ">=" | "<" | "<=" | "contains";
export type Condition = { column: string; op: Comparison; value: string | number };
export type AggregateFn = "sum" | "mean" | "count" | "min" | "max" | "median";
export type Aggregate = { fn: AggregateFn; column?: string };

export type Query =
  | { kind: "aggregate"; filters?: Condition[]; aggregate: Aggregate }
  | { kind: "group"; filters?: Condition[]; by: string; aggregate: Aggregate; sort?: "asc" | "desc"; limit?: number; share?: boolean }
  | { kind: "pivot"; filters?: Condition[]; rows: string; columns: string; aggregate: Aggregate }
  | { kind: "compare"; filters?: Condition[]; a: string; b: string; mode: "difference" | "ratio" | "percent-change"; label?: string }
  | { kind: "rows"; filters?: Condition[]; columns?: string[]; sort?: { column: string; dir: "asc" | "desc" }; limit?: number };

export type QueryResult = {
  /** The single answer, for questions with one number. */
  value: number | null;
  table: Table;
  /** How the result was computed, in readable form. */
  formula: string;
  rowsUsed: number;
  rowsTotal: number;
};

const FN_LABEL: Record<AggregateFn, string> = { sum: "SUM", mean: "AVERAGE", count: "COUNT", min: "MIN", max: "MAX", median: "MEDIAN" };
const MAX_ROWS = 500;
const MAX_GROUPS = 200;

function columnOf(table: Table, name: string): { index: number; column: Column } {
  const index = table.columns.findIndex((column) => column.name.toLowerCase() === name.trim().toLowerCase());
  if (index < 0) throw new QueryError(`There is no column named “${name}”.`);
  return { index, column: table.columns[index]! };
}

export class QueryError extends Error {}

const quoteValue = (value: string | number) => (typeof value === "number" ? String(value) : `"${value}"`);

function matches(cell: Cell, op: Comparison, wanted: string | number, numeric: boolean): boolean {
  if (cell === null) return op === "!=";
  if (op === "contains") return String(cell).toLowerCase().includes(String(wanted).toLowerCase());
  if (numeric) {
    const left = Number(cell);
    const right = typeof wanted === "number" ? wanted : Number(wanted);
    if (!Number.isFinite(right)) throw new QueryError(`“${wanted}” is not a number.`);
    switch (op) {
      case "=":
        return left === right;
      case "!=":
        return left !== right;
      case ">":
        return left > right;
      case ">=":
        return left >= right;
      case "<":
        return left < right;
      case "<=":
        return left <= right;
    }
  }
  const left = String(cell).trim().toLowerCase();
  const right = String(wanted).trim().toLowerCase();
  switch (op) {
    case "=":
      return left === right;
    case "!=":
      return left !== right;
    // Dates (ISO) and text compare in order.
    case ">":
      return left > right;
    case ">=":
      return left >= right;
    case "<":
      return left < right;
    case "<=":
      return left <= right;
  }
  return false;
}

function applyFilters(table: Table, filters: Condition[] = []): { rows: Cell[][]; text: string } {
  const checks = filters.map((filter) => {
    const { index, column } = columnOf(table, filter.column);
    return { index, numeric: column.type === "number", filter, column };
  });
  const rows = table.rows.filter((row) => checks.every((check) => matches(row[check.index] ?? null, check.filter.op, check.filter.value, check.numeric)));
  const text = checks.map((check) => `${check.column.name} ${check.filter.op === "contains" ? "CONTAINS" : check.filter.op} ${quoteValue(check.filter.value)}`).join(" AND ");
  return { rows, text };
}

/** Sum etc. over values. Sums add in row order (the order a test or a spreadsheet would use). */
export function aggregateValues(fn: AggregateFn, values: number[], count: number): number | null {
  if (fn === "count") return count;
  if (!values.length) return null;
  switch (fn) {
    case "sum":
      return values.reduce((sum, value) => sum + value, 0);
    case "mean":
      return values.reduce((sum, value) => sum + value, 0) / values.length;
    case "min":
      return Math.min(...values);
    case "max":
      return Math.max(...values);
    case "median": {
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
    }
  }
}

function aggregateRows(table: Table, rows: Cell[][], aggregate: Aggregate): number | null {
  if (aggregate.fn === "count" && !aggregate.column) return rows.length;
  if (!aggregate.column) throw new QueryError(`${FN_LABEL[aggregate.fn]} needs a column.`);
  const { index, column } = columnOf(table, aggregate.column);
  if (aggregate.fn !== "count" && column.type !== "number") throw new QueryError(`“${column.name}” is not a number column, so it cannot be ${aggregate.fn === "mean" ? "averaged" : "added up"}.`);
  const cells = rows.map((row) => row[index] ?? null).filter((cell) => cell !== null);
  return aggregateValues(aggregate.fn, cells.filter((cell): cell is number => typeof cell === "number"), cells.length);
}

const aggregateText = (aggregate: Aggregate) => `${FN_LABEL[aggregate.fn]}(${aggregate.column ?? "rows"})`;
const where = (text: string) => (text ? ` WHERE ${text}` : "");
const keyOf = (cell: Cell) => (cell === null ? "(empty)" : String(cell));

export function runQuery(table: Table, query: Query): QueryResult {
  const { rows, text } = applyFilters(table, query.filters);
  const total = table.rows.length;
  const base = { rowsUsed: rows.length, rowsTotal: total };

  switch (query.kind) {
    case "aggregate": {
      const value = aggregateRows(table, rows, query.aggregate);
      const label = aggregateText(query.aggregate);
      return {
        ...base,
        value,
        formula: `${label}${where(text)}`,
        table: { name: "Result", columns: [{ name: label, type: "number" }], rows: [[value]] },
      };
    }
    case "group": {
      const by = columnOf(table, query.by);
      const groups = new Map<string, Cell[][]>();
      for (const row of rows) {
        const key = keyOf(row[by.index] ?? null);
        groups.set(key, [...(groups.get(key) ?? []), row]);
      }
      if (groups.size > MAX_GROUPS) throw new QueryError(`“${by.column.name}” has ${groups.size} different values, too many to group by.`);
      let results = [...groups.entries()].map(([key, groupRows]) => ({ key, value: aggregateRows(table, groupRows, query.aggregate) }));
      if (query.sort) results.sort((a, b) => ((a.value ?? -Infinity) - (b.value ?? -Infinity)) * (query.sort === "asc" ? 1 : -1));
      const limited = query.limit ? results.slice(0, Math.max(1, Math.min(query.limit, MAX_GROUPS))) : results;
      const sum = results.reduce((acc, result) => acc + (result.value ?? 0), 0);
      const label = aggregateText(query.aggregate);
      const columns: Column[] = [
        { name: by.column.name, type: by.column.type },
        { name: label, type: "number" },
        ...(query.share ? [{ name: "Share of total (%)", type: "number" as const }] : []),
      ];
      results = limited;
      return {
        ...base,
        value: null,
        formula: `${label}${where(text)} GROUP BY ${by.column.name}${query.sort ? ` ORDER BY ${label} ${query.sort.toUpperCase()}` : ""}${query.limit ? ` LIMIT ${query.limit}` : ""}${query.share ? `; share = value ÷ total of all groups × 100` : ""}`,
        table: {
          name: "Result",
          columns,
          rows: results.map((result) => [
            result.key === "(empty)" ? null : by.column.type === "number" ? Number(result.key) : result.key,
            result.value,
            ...(query.share ? [sum ? ((result.value ?? 0) / sum) * 100 : null] : []),
          ]),
        },
      };
    }
    case "pivot": {
      const rowColumn = columnOf(table, query.rows);
      const colColumn = columnOf(table, query.columns);
      const rowKeys = [...new Set(rows.map((row) => keyOf(row[rowColumn.index] ?? null)))];
      const colKeys = [...new Set(rows.map((row) => keyOf(row[colColumn.index] ?? null)))];
      if (rowKeys.length > MAX_GROUPS || colKeys.length > 30) throw new QueryError("That pivot would be too large to show.");
      const label = aggregateText(query.aggregate);
      return {
        ...base,
        value: null,
        formula: `${label}${where(text)} for each ${rowColumn.column.name} (rows) × ${colColumn.column.name} (columns)`,
        table: {
          name: "Result",
          columns: [{ name: rowColumn.column.name, type: "text" }, ...colKeys.map((key) => ({ name: key, type: "number" as const }))],
          rows: rowKeys.map((rowKey) => [
            rowKey,
            ...colKeys.map((colKey) =>
              aggregateRows(
                table,
                rows.filter((row) => keyOf(row[rowColumn.index] ?? null) === rowKey && keyOf(row[colColumn.index] ?? null) === colKey),
                query.aggregate,
              ),
            ),
          ]),
        },
      };
    }
    case "compare": {
      const a = columnOf(table, query.a);
      const b = columnOf(table, query.b);
      if (a.column.type !== "number" || b.column.type !== "number") throw new QueryError("Both columns must hold numbers to compare them.");
      const label = query.label ? columnOf(table, query.label) : null;
      const name = query.mode === "difference" ? `${b.column.name} − ${a.column.name}` : query.mode === "ratio" ? `${b.column.name} ÷ ${a.column.name}` : `% change ${a.column.name} → ${b.column.name}`;
      const compute = (x: Cell, y: Cell): number | null => {
        if (typeof x !== "number" || typeof y !== "number") return null;
        if (query.mode === "difference") return y - x;
        if (x === 0) return null;
        return query.mode === "ratio" ? y / x : ((y - x) / x) * 100;
      };
      const shown = rows.slice(0, MAX_ROWS);
      return {
        ...base,
        value: null,
        formula: `${query.mode === "difference" ? `${b.column.name} − ${a.column.name}` : query.mode === "ratio" ? `${b.column.name} ÷ ${a.column.name}` : `(${b.column.name} − ${a.column.name}) ÷ ${a.column.name} × 100`} for each row${where(text)}`,
        table: {
          name: "Result",
          columns: [...(label ? [label.column] : []), a.column, b.column, { name, type: "number" }],
          rows: shown.map((row) => [...(label ? [row[label.index] ?? null] : []), row[a.index] ?? null, row[b.index] ?? null, compute(row[a.index] ?? null, row[b.index] ?? null)]),
        },
      };
    }
    case "rows": {
      const picked = (query.columns?.length ? query.columns : table.columns.map((column) => column.name)).map((name) => columnOf(table, name));
      let list = rows;
      if (query.sort) {
        const sortBy = columnOf(table, query.sort.column);
        const dir = query.sort.dir === "asc" ? 1 : -1;
        list = [...rows].sort((x, y) => {
          const left = x[sortBy.index] ?? null;
          const right = y[sortBy.index] ?? null;
          if (left === right) return 0;
          if (left === null) return 1;
          if (right === null) return -1;
          return (left < right ? -1 : 1) * dir;
        });
      }
      const limit = Math.min(query.limit ?? MAX_ROWS, MAX_ROWS);
      return {
        ...base,
        value: null,
        formula: `Rows${where(text)}${query.sort ? ` ORDER BY ${query.sort.column} ${query.sort.dir.toUpperCase()}` : ""}${limit < list.length ? ` LIMIT ${limit}` : ""}`,
        table: { name: "Result", columns: picked.map((item) => item.column), rows: list.slice(0, limit).map((row) => picked.map((item) => row[item.index] ?? null)) },
      };
    }
  }
}

const COMPARISONS = new Set(["=", "!=", ">", ">=", "<", "<=", "contains"]);
const FNS = new Set(["sum", "mean", "count", "min", "max", "median"]);

/** Checks a query that came from the model: the right shape, columns that exist. Returns an error message or null. */
export function validateQuery(table: Table, value: unknown): { query: Query } | { error: string } {
  const query = value as Query;
  const names = new Set(table.columns.map((column) => column.name.toLowerCase()));
  const has = (name: unknown) => typeof name === "string" && names.has(name.trim().toLowerCase());
  if (!query || typeof query !== "object") return { error: "No operation was chosen." };
  const filters = (query as { filters?: unknown }).filters;
  if (filters !== undefined) {
    if (!Array.isArray(filters) || filters.length > 10) return { error: "The filters are not valid." };
    for (const filter of filters as Condition[]) {
      if (!filter || !has(filter.column) || !COMPARISONS.has(filter.op) || (typeof filter.value !== "string" && typeof filter.value !== "number")) {
        return { error: "A filter names a column or comparison that does not exist." };
      }
    }
  }
  const aggregateOk = (aggregate: Aggregate | undefined) =>
    Boolean(aggregate && FNS.has(aggregate.fn) && (aggregate.column === undefined ? aggregate.fn === "count" : has(aggregate.column)));
  switch (query.kind) {
    case "aggregate":
      return aggregateOk(query.aggregate) ? { query } : { error: "The calculation names a column that does not exist." };
    case "group":
      return has(query.by) && aggregateOk(query.aggregate) ? { query } : { error: "The grouping names a column that does not exist." };
    case "pivot":
      return has(query.rows) && has(query.columns) && aggregateOk(query.aggregate) ? { query } : { error: "The pivot names a column that does not exist." };
    case "compare":
      return has(query.a) && has(query.b) && ["difference", "ratio", "percent-change"].includes(query.mode) && (query.label === undefined || has(query.label))
        ? { query }
        : { error: "The comparison names a column that does not exist." };
    case "rows":
      return (query.columns ?? []).every(has) && (!query.sort || has(query.sort.column)) ? { query } : { error: "The listing names a column that does not exist." };
    default:
      return { error: "That kind of calculation is not supported." };
  }
}

/** How a number is shown: grouped digits, up to 4 decimals, nothing rounded away silently below that. */
export function formatNumber(value: number | null): string {
  if (value === null) return "–";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(value);
}
