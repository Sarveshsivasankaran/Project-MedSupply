/**
 * RFC-4180 serialization & downloads with CWE-1236 spreadsheet formula-injection sanitization.
 */
const FORMULA_PREFIXES = new Set(["=", "+", "-", "@", "\t", "\r"]);
const LEADING_STRIP_RE = /^[\s\uFEFF\u200B-\u200D\u2060]+/;

export function escapeCsvCell(value: unknown): string {
  let raw = value == null ? "" : String(value);
  const trimmedStart = raw.replace(LEADING_STRIP_RE, "");
  const startsDangerous =
    (raw.length > 0 && FORMULA_PREFIXES.has(raw[0])) ||
    (trimmedStart.length > 0 && FORMULA_PREFIXES.has(trimmedStart[0]));

  if (startsDangerous) {
    raw = `'${raw}`;
  }
  raw = raw.replace(/(\r?\n)([\s\uFEFF\u200B-\u200D\u2060]*[=+\-@])/g, "$1'$2");
  if (/[",\r\n\t]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildCsvContent(headers: string[], rows: Array<Array<unknown>>): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return [headerLine, ...bodyLines].join("\n");
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>): void {
  downloadTextFile(filename, buildCsvContent(headers, rows), "text/csv;charset=utf-8");
}
