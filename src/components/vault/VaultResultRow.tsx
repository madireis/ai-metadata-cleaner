import { useEffect, useRef } from 'react';
import {
  ChevronDown,
  Clock,
  Download,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { formatPurgeCountdown } from '@/core/purge';
import { formatBytes } from '@/core/report';
import type { ProcessedItem } from '@/core/types';
import { cn } from '@/lib/utils';
import { playRowLedgerReveal } from '@/ui/motion';

interface VaultResultRowProps {
  item: ProcessedItem;
  isNewest: boolean;
  now: number;
  onToggle: (id: string) => void;
  onDownload: (item: ProcessedItem) => void;
  onRemove: (id: string) => void;
}

export const VaultResultRow = ({
  item,
  isNewest,
  now,
  onToggle,
  onDownload,
  onRemove,
}: VaultResultRowProps) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const animatedRef = useRef(false);

  useEffect(() => {
    if (isNewest && !animatedRef.current) {
      animatedRef.current = true;
      playRowLedgerReveal(rowRef.current);
    }
  }, [isNewest]);

  const modeLabel =
    item.actualMode === 'preserve'
      ? 'Original pixels'
      : item.fingerprintApplied
        ? 'Redrawn · fingerprint altered'
        : 'Redrawn';

  return (
    <Card ref={rowRef} className="gap-0 overflow-hidden py-0 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <img
            src={item.thumbnailUrl}
            alt={`Preview of ${item.originalName}`}
            decoding="async"
            className="size-11 shrink-0 rounded-lg border border-border bg-muted object-cover"
          />

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-medium text-foreground">
                {item.outputName}
              </p>
              {item.afterScan.clean ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                >
                  <ShieldCheck className="size-3" />
                  Verified clean
                </Badge>
              ) : (
                <Badge variant="destructive">
                  <ShieldAlert className="size-3" />
                  {item.afterScan.entries.length} remaining
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <span className="font-mono tabular-nums">
                {formatBytes(item.originalSize)} → {formatBytes(item.cleanedSize)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{modeLabel}</span>
              {item.purgeAt !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-mono text-amber-700 tabular-nums dark:text-amber-300">
                    <Clock className="size-3" aria-hidden="true" />
                    Purges in {formatPurgeCountdown(item.purgeAt, now)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 max-[559px]:w-full max-[559px]:justify-end">
          <Button size="sm" onClick={() => onDownload(item)}>
            <Download className="size-3.5" />
            Download
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${item.originalName}`}
            title="Remove"
            onClick={() => onRemove(item.id)}
            className="text-muted-foreground hover:text-foreground"
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      {item.fallbackReason && (
        <p className="mx-4 mb-4 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 sm:mx-5 dark:text-amber-300">
          {item.fallbackReason}
        </p>
      )}

      <Collapsible open={item.expanded} onOpenChange={() => onToggle(item.id)}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            aria-expanded={item.expanded}
            className="flex w-full items-center justify-between border-t border-border/70 bg-muted/30 px-4 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground sm:px-5"
          >
            <span>
              {item.expanded
                ? 'Hide metadata report'
                : `Show metadata report (${item.beforeScan.entries.length} removed)`}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'size-3.5 transition-transform duration-150',
                item.expanded && 'rotate-180',
              )}
            />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          {/* FR-11: Side-by-side ledger on >= 560px, stacked below 560px */}
          <div className="grid grid-cols-1 gap-3 border-t border-border/60 bg-muted/20 p-4 min-[560px]:grid-cols-2 sm:p-5">
            {/* Left column: red-tinted with struck-through entries */}
            <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-destructive/20 bg-destructive/5 p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-destructive">
                <span>Found in original</span>
                <span className="font-mono tabular-nums">
                  {item.beforeScan.entries.length}
                </span>
              </div>

              {item.beforeScan.entries.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No metadata found in original.
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0 font-mono text-xs">
                  {item.beforeScan.entries.map((entry) => (
                    <li
                      key={entry.id}
                      data-ledger-before-item
                      className="flex flex-col gap-0.5 break-words"
                    >
                      <span className="w-fit max-w-full text-destructive line-through decoration-destructive/75 decoration-[1.5px]">
                        {entry.label}
                      </span>
                      {entry.detail && (
                        <span className="text-[11px] text-muted-foreground">
                          {entry.detail}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Right column: green-tinted verified output */}
            <div
              className={cn(
                'flex min-w-0 flex-col gap-2 rounded-xl border p-3.5',
                item.afterScan.clean
                  ? 'border-emerald-500/25 bg-emerald-500/5'
                  : 'border-destructive/20 bg-destructive/5',
              )}
            >
              <div
                className={cn(
                  'flex items-center justify-between gap-2 text-xs font-medium',
                  item.afterScan.clean
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-destructive',
                )}
              >
                <span>After cleaning</span>
                <span className="font-mono tabular-nums">
                  {item.afterScan.clean ? '0' : item.afterScan.entries.length}
                </span>
              </div>

              {item.afterScan.clean ? (
                <div className="inline-flex items-center gap-2 font-mono text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                    className="shrink-0"
                  >
                    <circle
                      cx="12"
                      cy="12"
                      r="9"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="verified-check-ring"
                    />
                    <path
                      d="M8.5 12.2L10.8 14.5L15.6 9.5"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="verified-check-tick"
                    />
                  </svg>
                  <span>Verified clean</span>
                </div>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0 font-mono text-xs">
                  {item.afterScan.entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-0.5 break-words"
                    >
                      <span className="font-medium text-destructive">
                        {entry.label}
                      </span>
                      {entry.detail && (
                        <span className="text-[11px] text-muted-foreground">
                          {entry.detail}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
};
