// Time zone helpers for scheduled tests.
// Test start/end times are stored in MySQL as naive wall-clock DATETIME ('YYYY-MM-DDTHH:mm') paired with an IANA
// time zone name (default 'Asia/Kolkata'). Converting via Intl.DateTimeFormat keeps start checks, student countdowns,
// and emails accurate even when the API/MySQL server or a student's browser runs in another time zone (such as UTC).

export const DEFAULT_TEST_TIME_ZONE = "Asia/Kolkata";

export interface TimeZoneOption {
  id: string;
  label: string;
  shortLabel: string;
}

export const TEST_TIME_ZONES: readonly TimeZoneOption[] = [
  { id: "Asia/Kolkata", label: "India Standard Time (IST, UTC+05:30)", shortLabel: "IST" },
  { id: "UTC", label: "Coordinated Universal Time (UTC+00:00)", shortLabel: "UTC" },
  { id: "Asia/Dubai", label: "Gulf Standard Time (GST, UTC+04:00)", shortLabel: "GST" },
  { id: "Asia/Singapore", label: "Singapore Time (SGT, UTC+08:00)", shortLabel: "SGT" },
  { id: "Europe/London", label: "UK Time (London, GMT/BST)", shortLabel: "UK" },
  { id: "America/New_York", label: "US Eastern Time (ET)", shortLabel: "ET" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function isValidTimeZone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(value: string | null | undefined): string {
  if (typeof value === "string" && isValidTimeZone(value)) return value.trim();
  return DEFAULT_TEST_TIME_ZONE;
}

// Resolves a 'YYYY-MM-DDTHH:mm' wall-clock time in `timeZone` to the UTC offset (in ms) at a probe instant.
function timeZoneOffsetMs(instantMs: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const map: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(instantMs))) {
    if (part.type !== "literal") map[part.type] = Number(part.value);
  }
  const zonedAsUtc = Date.UTC(map.year, (map.month ?? 1) - 1, map.day ?? 1, map.hour ?? 0, map.minute ?? 0, 0, 0);
  // Zero out sub-minute seconds on instantMs so diff is an exact minute multiple
  const truncatedInstant = Math.floor(instantMs / 60000) * 60000;
  return zonedAsUtc - truncatedInstant;
}

export function wallTimeToUtcDate(wallTime: string, timeZone: string): Date {
  const match = WALL_TIME.exec(wallTime);
  if (!match) return new Date(wallTime);
  const [, y, m, d, hh, mm] = match;
  const tz = normalizeTimeZone(timeZone);
  const targetUtc = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0);
  const firstGuess = targetUtc - timeZoneOffsetMs(targetUtc, tz);
  return new Date(targetUtc - timeZoneOffsetMs(firstGuess, tz));
}

export function wallTimeToIso(wallTime: string, timeZone: string): string {
  const date = wallTimeToUtcDate(wallTime, timeZone);
  return Number.isNaN(date.getTime()) ? wallTime : date.toISOString();
}

export function shortTimeZoneLabel(timeZone: string, atDate?: Date): string {
  const tz = normalizeTimeZone(timeZone);
  const preset = TEST_TIME_ZONES.find((item) => item.id === tz);
  if (preset) return preset.shortLabel;
  try {
    const parts = new Intl.DateTimeFormat("en-IN", {
      timeZone: tz,
      timeZoneName: "short",
    }).formatToParts(atDate ?? new Date());
    return parts.find((p) => p.type === "timeZoneName")?.value ?? tz;
  } catch {
    return tz;
  }
}

export function formatWallTimeWithZone(wallTime: string, timeZone: string): string {
  const match = WALL_TIME.exec(wallTime);
  if (!match) return `${wallTime} ${shortTimeZoneLabel(timeZone)}`;
  const [, y, m, d, hh, mm] = match;
  const monthName = MONTHS[Number(m) - 1] ?? m;
  const zoneLabel = shortTimeZoneLabel(timeZone, wallTimeToUtcDate(wallTime, timeZone));
  return `${d} ${monthName} ${y}, ${hh}:${mm} ${zoneLabel}`;
}
