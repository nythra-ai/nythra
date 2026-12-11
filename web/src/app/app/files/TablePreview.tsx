import { formatNumber } from "@/lib/files/compute";
import type { Cell, Table } from "@/lib/files/types";
import styles from "./files.module.css";

export function cellText(cell: Cell): string {
  if (cell === null) return "";
  if (typeof cell === "number") return formatNumber(cell);
  return String(cell);
}

export function TablePreview({ table, limit = 50, testId }: { table: Table; limit?: number; testId?: string }) {
  return (
    <div className={styles.tableWrap} data-testid={testId ?? "table-preview"}>
      <p className={styles.tableName}>
        {table.name} · {table.rows.length} row{table.rows.length === 1 ? "" : "s"} · {table.columns.map((column) => `${column.name} (${column.type})`).join(", ")}
      </p>
      <table className={styles.table}>
        <thead>
          <tr>
            {table.columns.map((column) => (
              <th key={column.name} scope="col">
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.slice(0, limit).map((row, index) => (
            <tr key={index}>
              {row.map((cell, column) => (
                <td key={column} className={typeof cell === "number" ? styles.number : undefined} data-value={cell === null ? "" : String(cell)}>
                  {cellText(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.rows.length > limit && <p className={styles.note}>Showing {limit} of {table.rows.length} rows.</p>}
    </div>
  );
}
