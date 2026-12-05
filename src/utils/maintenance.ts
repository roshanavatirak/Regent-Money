// Pure helpers for maintenance mode (no React Native imports, so they're unit-testable).

export interface MaintenanceInfo {
  on: boolean;
  message: string;
  /** ISO time it's expected to end, or null. */
  until: string | null;
}

export const DEFAULT_MAINTENANCE_MESSAGE = 'Regent is being upgraded. Nothing for you to do.';

/** The server's 503 body or /app/status answer, as MaintenanceInfo; null if it isn't one. */
export function readMaintenance(body: any): MaintenanceInfo | null {
  const m = body?.code === 'MAINTENANCE' ? { ...body, on: true } : body?.maintenance;
  if (!m || typeof m !== 'object' || typeof m.on !== 'boolean') return null;
  const until = typeof m.until === 'string' && Number.isFinite(Date.parse(m.until)) ? m.until : null;
  const message = typeof m.message === 'string' && m.message.trim() ? m.message.trim().slice(0, 160) : DEFAULT_MAINTENANCE_MESSAGE;
  return { on: m.on, message, until };
}

/** "4:30" + "PM" + "Today" / "Tomorrow" / "Sat, 6 Dec" for the panel, in the phone's time zone. */
export function formatBackBy(until: string | null, now: Date = new Date()): { time: string; ampm: string; day: string } | null {
  if (!until) return null;
  const d = new Date(until);
  if (!Number.isFinite(d.getTime())) return null;
  let h = d.getHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const time = `${h}:${String(d.getMinutes()).padStart(2, '0')}`;
  const dayStart = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((dayStart(d) - dayStart(now)) / 86_400_000);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]}`;
  return { time, ampm, day };
}
