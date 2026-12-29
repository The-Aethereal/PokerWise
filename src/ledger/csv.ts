type Cell = string | number;

/** Spreadsheets run text that starts like a formula, so names get a quote in front when they do. */
function cell(value: Cell): string {
  if (typeof value === "number") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const toCSV = (rows: Cell[][]) => rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
