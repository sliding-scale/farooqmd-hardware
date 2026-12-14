export function formatDate(value: number) {
  return new Date(value).toLocaleDateString("en-GB");
}

export function dayKey(value: number) {
  const date = new Date(value);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

export function inputDayKey(value: string) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return year * 10000 + month * 100 + day;
}

export function dateInputToMillis(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return Number.NaN;
  return new Date(year, month - 1, day, 12, 0, 0, 0).getTime();
}

export function todayInput() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function millisToInput(value: number) {
  const date = new Date(value);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function rawErrorText(caught: unknown) {
  if (typeof caught === "string") return caught;
  if (caught && typeof caught === "object" && "data" in caught) {
    const data = (caught as { data?: unknown }).data;
    if (typeof data === "string") return data;
    if (data && typeof data === "object" && "message" in data) {
      const message = (data as { message?: unknown }).message;
      if (typeof message === "string") return message;
    }
  }
  if (caught instanceof Error) return caught.message;
  return "";
}

export function errorMessage(caught: unknown, fallback: string) {
  const raw = rawErrorText(caught).trim();
  if (!raw) return fallback;
  const lines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const uncaught = lines.find((line) => /Uncaught (?:Convex)?Error:/.test(line));
  if (uncaught) {
    const text = uncaught.replace(/^.*Uncaught (?:Convex)?Error:\s*/, "").trim();
    if (text && !text.startsWith("at ")) return text;
  }
  const useful = lines.find(
    (line) =>
      !line.startsWith("[CONVEX") &&
      !line.startsWith("at ") &&
      !line.startsWith("Called by client") &&
      line !== "Server Error",
  );
  if (!useful || /Request ID:/.test(useful)) return fallback;
  const cleaned = useful.replace(/^\[CONVEX [^\]]+\](?: \[Request ID: [^\]]+\])?\s*/, "").trim();
  if (!cleaned || cleaned === "Server Error" || cleaned.startsWith("at ")) return fallback;
  return cleaned;
}

export function formatQty(value: number) {
  return new Intl.NumberFormat("en-PK", { maximumFractionDigits: 3 }).format(value);
}

export function lineAmount(qty: string, rate: string) {
  const quantity = Number(qty);
  const price = Number(rate);
  if (!Number.isFinite(quantity) || !Number.isFinite(price)) return 0;
  return Math.round(quantity * price * 100) / 100;
}
