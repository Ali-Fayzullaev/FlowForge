/** "06:00:00" → "UTC+06:00", "-03:30:00" → "UTC−03:30". */
export function formatOffset(interval: string): string {
  const negative = interval.startsWith("-");
  const [hours = "0", minutes = "0"] = interval.replace(/^[-+]/, "").split(":");
  return `UTC${negative ? "−" : "+"}${hours.padStart(2, "0")}:${minutes.padStart(2, "0")}`;
}
