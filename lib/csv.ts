export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(str);
  const safeStr = needsFormulaGuard ? `'${str}` : str;
  const escaped = safeStr.replace(/"/g, '""');
  return `"${escaped}"`;
}
