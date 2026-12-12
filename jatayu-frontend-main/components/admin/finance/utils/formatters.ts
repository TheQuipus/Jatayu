import { formatCompactInrFromPaise } from "@/lib/adminDashboard";

export { formatCompactInrFromPaise };

/**
 * Formats integer paise into exact Indian Rupee currency string (e.g. ₹2,84,200).
 */
export function formatExactInrFromPaise(paise: number): string {
  const safePaise = Math.round(Number(paise || 0));
  const rupees = safePaise / 100;
  const hasFraction = safePaise % 100 !== 0;

  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(rupees);
}

/**
 * Exports rows as a CSV file.
 */
export function exportFinanceCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
): void {
  if (typeof window === "undefined") return;
  const escapeCell = (value: string | number) => {
    const str = String(value ?? "");
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvLines = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => row.map(escapeCell).join(",")),
  ];

  const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
