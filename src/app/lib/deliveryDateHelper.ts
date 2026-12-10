export function getTodayBkkYmd(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  if (y && m && d) return `${y}-${m}-${d}`;
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

export function normalizeDeliveryDateInput(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return trimmed;
  let year = parseInt(match[1], 10);
  if (year >= 2400) {
    year -= 543;
  }
  return `${String(year).padStart(4, "0")}-${match[2]}-${match[3]}`;
}

export function toDeliveryDateInputValue(
  val?: string | Date | null,
  fallbackToday = false
): string {
  if (!val) {
    return fallbackToday ? getTodayBkkYmd() : "";
  }
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return normalizeDeliveryDateInput(val);
  }
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) {
    return fallbackToday ? getTodayBkkYmd() : "";
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(dt);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return y && m && d ? normalizeDeliveryDateInput(`${y}-${m}-${d}`) : "";
}

export function formatDeliveryDateThaiPreview(ymd?: string | null): string {
  const clean = normalizeDeliveryDateInput(ymd || "");
  if (!clean) return "";
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const dt = new Date(`${match[1]}-${match[2]}-${match[3]}T12:00:00+07:00`);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
