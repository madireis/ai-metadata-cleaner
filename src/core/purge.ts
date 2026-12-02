export const AUTO_PURGE_DELAY_MS = 2 * 60 * 1000; // 2 minutes

export interface PurgeableRecord {
  id: string;
  downloadedAt?: number;
  purgeAt?: number;
}

export function markDownloadedForPurge<T extends PurgeableRecord>(
  items: T[],
  ids: Set<string>,
  now = Date.now(),
  delayMs = AUTO_PURGE_DELAY_MS,
): T[] {
  return items.map((item) => {
    if (!ids.has(item.id)) return item;
    // Start (or preserve existing) 2-minute purge countdown from download
    const downloadedAt = item.downloadedAt ?? now;
    const purgeAt = item.purgeAt ?? now + delayMs;
    return { ...item, downloadedAt, purgeAt };
  });
}

export function partitionExpiredItems<T extends PurgeableRecord>(
  items: T[],
  now = Date.now(),
): { active: T[]; expired: T[] } {
  const active: T[] = [];
  const expired: T[] = [];

  for (const item of items) {
    if (item.purgeAt !== undefined && now >= item.purgeAt) {
      expired.push(item);
    } else {
      active.push(item);
    }
  }

  return { active, expired };
}

export function formatPurgeCountdown(purgeAt: number, now = Date.now()): string {
  const remainingMs = Math.max(0, purgeAt - now);
  const totalSec = Math.ceil(remainingMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
