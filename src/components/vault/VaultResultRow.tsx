import { useEffect, useRef } from 'react';
import {
  ChevronRight,
  Clock,
  Download01,
  ShieldOff,
  ShieldTick,
  Trash01,
} from '@untitledui/icons';
import { Badge, BadgeWithIcon } from '@/components/base/badges/badges';
import { Button } from '@/components/base/buttons/button';
import { ButtonUtility } from '@/components/base/buttons/button-utility';
import { formatPurgeCountdown } from '@/core/purge';
import { formatBytes } from '@/core/report';
import type { ProcessedItem } from '@/core/types';
import { playRowLedgerReveal } from '@/ui/motion';
import { cx } from '@/utils/cx';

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
  const rowRef = useRef<HTMLElement>(null);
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
        ? 'Redrawn + fingerprint'
        : 'Redrawn';

  return (
    <article
      ref={rowRef}
      className="overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary ring-inset"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5">
        <button
          type="button"
          aria-expanded={item.expanded}
          onClick={() => onToggle(item.id)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md text-left outline-brand focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <ChevronRight
            aria-hidden="true"
            className={cx(
              'size-4 shrink-0 text-fg-quaternary transition-transform duration-150',
              item.expanded && 'rotate-90',
            )}
          />

          <img
            src={item.thumbnailUrl}
            alt={`Preview of ${item.originalName}`}
            decoding="async"
            className="size-9.5 shrink-0 rounded-md bg-secondary object-cover ring-1 ring-secondary ring-inset"
          />

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-primary">
              {item.outputName}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-xs text-tertiary tabular-nums">
              <span>
                {formatBytes(item.originalSize)} →{' '}
                {formatBytes(item.cleanedSize)}
              </span>
              <Badge type="color" size="sm" color="gray">
                {modeLabel}
              </Badge>
              {item.afterScan.clean ? (
                <BadgeWithIcon
                  type="color"
                  size="sm"
                  color="success"
                  iconLeading={ShieldTick}
                >
                  Verified clean
                </BadgeWithIcon>
              ) : (
                <BadgeWithIcon
                  type="color"
                  size="sm"
                  color="error"
                  iconLeading={ShieldOff}
                >
                  {item.afterScan.entries.length} remaining
                </BadgeWithIcon>
              )}
              {item.purgeAt !== undefined && (
                <BadgeWithIcon
                  type="color"
                  size="sm"
                  color="warning"
                  iconLeading={Clock}
                >
                  Purges in {formatPurgeCountdown(item.purgeAt, now)}
                </BadgeWithIcon>
              )}
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5 max-[559px]:w-full max-[559px]:justify-end">
          <Button
            color="primary"
            size="xs"
            iconLeading={Download01}
            onClick={() => onDownload(item)}
          >
            Download
          </Button>
          <ButtonUtility
            color="tertiary"
            size="xs"
            icon={Trash01}
            tooltip="Remove from list"
            aria-label={`Remove ${item.originalName}`}
            onClick={() => onRemove(item.id)}
          />
        </div>
      </div>

      {item.fallbackReason && (
        <p className="mx-3 mb-2.5 rounded-md bg-utility-yellow-50 px-2.5 py-1.5 font-mono text-xs text-utility-yellow-700 ring-1 ring-utility-yellow-200 ring-inset">
          {item.fallbackReason}
        </p>
      )}

      {item.expanded && (
        <div className="border-t border-secondary bg-secondary p-2.5">
          {/* FR-11: Side-by-side ledger on >= 560px, stacked below 560px */}
          <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-2">
            {/* Left column: red-tinted with struck-through entries */}
            <div className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-utility-red-50 px-3 py-2.5 ring-1 ring-utility-red-200 ring-inset">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold tracking-wider text-utility-red-700 uppercase">
                <span>Found in original</span>
                <span className="font-mono tabular-nums">
                  {item.beforeScan.entries.length}
                </span>
              </div>

              {item.beforeScan.entries.length === 0 ? (
                <p className="font-mono text-xs text-tertiary">
                  No metadata segments found in original.
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1 p-0 font-mono text-xs">
                  {item.beforeScan.entries.map((entry) => (
                    <li
                      key={entry.id}
                      data-ledger-before-item
                      className="flex flex-col gap-0.5 py-0.5 break-words"
                    >
                      <span className="w-fit max-w-full text-utility-red-700 line-through decoration-utility-red-600 decoration-[1.5px]">
                        {entry.label}
                      </span>
                      {entry.detail && (
                        <span className="text-[11px] text-secondary">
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
              className={cx(
                'flex min-w-0 flex-col gap-1.5 rounded-lg px-3 py-2.5 ring-1 ring-inset',
                item.afterScan.clean
                  ? 'bg-utility-green-50 ring-utility-green-200'
                  : 'bg-utility-red-50 ring-utility-red-200',
              )}
            >
              <div
                className={cx(
                  'flex items-center justify-between gap-2 text-[11px] font-bold tracking-wider uppercase',
                  item.afterScan.clean
                    ? 'text-utility-green-700'
                    : 'text-utility-red-700',
                )}
              >
                <span>Verified output</span>
                <span className="font-mono tabular-nums">
                  {item.afterScan.clean ? '0' : item.afterScan.entries.length}
                </span>
              </div>

              {item.afterScan.clean ? (
                <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-utility-green-700">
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
                <ul className="m-0 flex list-none flex-col gap-1 p-0 font-mono text-xs">
                  {item.afterScan.entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-0.5 py-0.5 break-words"
                    >
                      <span className="font-semibold text-utility-red-700">
                        {entry.label}
                      </span>
                      {entry.detail && (
                        <span className="text-[11px] text-secondary">
                          {entry.detail}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
};
