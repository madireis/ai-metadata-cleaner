import { describe, expect, it } from 'vitest';
import {
  AUTO_PURGE_DELAY_MS,
  formatPurgeCountdown,
  markDownloadedForPurge,
  partitionExpiredItems,
  type PurgeableRecord,
} from '../src/core/purge';

describe('2-minute post-download auto-purge', () => {
  it('sets AUTO_PURGE_DELAY_MS to exactly 2 minutes (120,000 ms)', () => {
    expect(AUTO_PURGE_DELAY_MS).toBe(120_000);
  });

  it('marks downloaded items with purgeAt = now + 2 minutes and keeps existing deadlines', () => {
    const t0 = 1_000_000;
    const records: PurgeableRecord[] = [
      { id: 'a' },
      { id: 'b' },
    ];

    const afterFirstDownload = markDownloadedForPurge(records, new Set(['a']), t0);
    expect(afterFirstDownload[0].downloadedAt).toBe(t0);
    expect(afterFirstDownload[0].purgeAt).toBe(t0 + 120_000);
    expect(afterFirstDownload[1].purgeAt).toBeUndefined();

    // Downloading again 30s later does not extend the original 2-minute deletion deadline
    const afterSecondClick = markDownloadedForPurge(
      afterFirstDownload,
      new Set(['a', 'b']),
      t0 + 30_000,
    );
    expect(afterSecondClick[0].purgeAt).toBe(t0 + 120_000);
    expect(afterSecondClick[1].purgeAt).toBe(t0 + 30_000 + 120_000);
  });

  it('partitions expired records strictly once now >= purgeAt', () => {
    const t0 = 5_000_000;
    const records: PurgeableRecord[] = [
      { id: 'downloaded', downloadedAt: t0, purgeAt: t0 + 120_000 },
      { id: 'not-downloaded' },
    ];

    const beforeExpiry = partitionExpiredItems(records, t0 + 119_999);
    expect(beforeExpiry.active).toHaveLength(2);
    expect(beforeExpiry.expired).toHaveLength(0);

    const atExpiry = partitionExpiredItems(records, t0 + 120_000);
    expect(atExpiry.active.map((r) => r.id)).toEqual(['not-downloaded']);
    expect(atExpiry.expired.map((r) => r.id)).toEqual(['downloaded']);
  });

  it('formats remaining countdown cleanly as m:ss', () => {
    const t0 = 10_000;
    expect(formatPurgeCountdown(t0 + 120_000, t0)).toBe('2:00');
    expect(formatPurgeCountdown(t0 + 65_100, t0)).toBe('1:06');
    expect(formatPurgeCountdown(t0 - 500, t0)).toBe('0:00');
  });
});
