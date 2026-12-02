import type { ProcessedItem } from './types';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildCleaningReport(items: ProcessedItem[]): string {
  const lines: string[] = [
    'METADATA CLEANER // VERIFICATION LEDGER',
    `Generated: ${new Date().toISOString()}`,
    `Files processed: ${items.length}`,
    '',
  ];

  for (const item of items) {
    const modeLabel =
      item.actualMode === 'preserve'
        ? 'Original pixels (byte-stripped)'
        : item.fingerprintApplied
          ? 'Redrawn + fingerprint randomized'
          : 'Redrawn';

    lines.push(`FILE: ${item.originalName} -> ${item.outputName}`);
    lines.push(
      `  Size: ${formatBytes(item.originalSize)} -> ${formatBytes(item.cleanedSize)} | Mode: ${modeLabel}`,
    );
    if (item.fallbackReason) {
      lines.push(`  Note: ${item.fallbackReason}`);
    }
    if (item.beforeScan.entries.length === 0) {
      lines.push('  Found in original: None detected');
    } else {
      lines.push('  Found in original (removed):');
      for (const entry of item.beforeScan.entries) {
        lines.push(
          `    - ${entry.label}${entry.detail ? ` [${entry.detail}]` : ''}`,
        );
      }
    }

    if (item.afterScan.clean) {
      lines.push('  Verified output: Verified clean (0 metadata segments)');
    } else {
      lines.push('  Verified output (remaining):');
      for (const entry of item.afterScan.entries) {
        lines.push(
          `    ! ${entry.label}${entry.detail ? ` [${entry.detail}]` : ''}`,
        );
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}
