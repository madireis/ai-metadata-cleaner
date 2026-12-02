import { useEffect, useRef } from 'react';
import {
  Camera01,
  ChevronRight,
  CpuChip01,
  InfoCircle,
  ShieldTick,
  Trash01,
} from '@untitledui/icons';
import { Badge, BadgeWithIcon } from '@/components/base/badges/badges';
import { Button } from '@/components/base/buttons/button';
import { ButtonUtility } from '@/components/base/buttons/button-utility';
import { formatBytes } from '@/core/report';
import type { AICheckSummary, AISignal } from '@/core/types';
import { playRowLedgerReveal } from '@/ui/motion';
import { cx } from '@/utils/cx';

export interface AICheckItem {
  id: string;
  file: File;
  originalName: string;
  fileSize: number;
  thumbnailUrl: string;
  summary: AICheckSummary;
  expanded: boolean;
}

interface VaultAICheckRowProps {
  item: AICheckItem;
  isNewest: boolean;
  onToggle: (id: string) => void;
  onSendToClean: (item: AICheckItem) => void;
  onRemove: (id: string) => void;
}

function signalBadgeProps(signal: AISignal): {
  color: 'error' | 'success' | 'gray';
  label: string;
} {
  if (signal.direction === 'ai') {
    return {
      color: 'error',
      label: signal.strength === 'strong' ? 'AI confirmed' : 'AI advisory',
    };
  }
  if (signal.direction === 'camera') {
    return {
      color: 'success',
      label: signal.strength === 'advisory' ? 'Camera advisory' : 'Camera signal',
    };
  }
  return { color: 'gray', label: 'Neutral' };
}

export const VaultAICheckRow = ({
  item,
  isNewest,
  onToggle,
  onSendToClean,
  onRemove,
}: VaultAICheckRowProps) => {
  const rowRef = useRef<HTMLElement>(null);
  const animatedRef = useRef(false);

  useEffect(() => {
    if (isNewest && !animatedRef.current) {
      animatedRef.current = true;
      playRowLedgerReveal(rowRef.current);
    }
  }, [isNewest]);

  const { summary } = item;

  const verdictBadge =
    summary.verdict === 'ai-detected' ? (
      <BadgeWithIcon
        type="color"
        size="sm"
        color="error"
        iconLeading={CpuChip01}
      >
        AI metadata detected
      </BadgeWithIcon>
    ) : summary.verdict === 'likely-camera' ? (
      <BadgeWithIcon
        type="color"
        size="sm"
        color="success"
        iconLeading={Camera01}
      >
        Camera metadata
      </BadgeWithIcon>
    ) : (
      <BadgeWithIcon
        type="color"
        size="sm"
        color="gray"
        iconLeading={InfoCircle}
      >
        Inconclusive
      </BadgeWithIcon>
    );

  const verdictPanelClasses =
    summary.verdict === 'ai-detected'
      ? 'bg-utility-red-50 ring-utility-red-200 text-utility-red-700'
      : summary.verdict === 'likely-camera'
        ? 'bg-utility-green-50 ring-utility-green-200 text-utility-green-700'
        : 'bg-primary ring-secondary text-secondary';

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
              {item.originalName}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-xs text-tertiary tabular-nums">
              <span>{formatBytes(item.fileSize)}</span>
              {summary.width && summary.height && (
                <span>
                  · {summary.width}×{summary.height}
                </span>
              )}
              {verdictBadge}
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5 max-[559px]:w-full max-[559px]:justify-end">
          <Button
            color="secondary"
            size="xs"
            iconLeading={ShieldTick}
            onClick={() => onSendToClean(item)}
          >
            Clean metadata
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

      {item.expanded && (
        <div className="flex flex-col gap-2.5 border-t border-secondary bg-secondary p-2.5">
          <div
            className={cx(
              'rounded-lg px-3 py-2.5 ring-1 ring-inset',
              verdictPanelClasses,
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold tracking-wide uppercase">
                {summary.headline}
              </p>
              <span className="font-mono text-xs tabular-nums">
                Signal index: {summary.aiScore}/100
              </span>
            </div>
            <p className="mt-1 text-xs opacity-90">{summary.explanation}</p>
          </div>

          <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-primary px-3 py-2.5 ring-1 ring-secondary ring-inset">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold tracking-wider text-tertiary uppercase">
                <span>Observed signals</span>
                <span className="font-mono tabular-nums">
                  {summary.signals.length}
                </span>
              </div>

              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {summary.signals.map((signal) => {
                  const badge = signalBadgeProps(signal);
                  return (
                    <li
                      key={signal.id}
                      data-ledger-before-item
                      className="flex flex-col gap-0.5 border-b border-secondary pb-1.5 last:border-b-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-mono text-xs font-semibold text-primary">
                          {signal.title}
                        </span>
                        <Badge type="color" size="sm" color={badge.color}>
                          {badge.label}
                        </Badge>
                      </div>
                      <span className="font-mono text-[11px] text-tertiary">
                        {signal.detail}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-primary px-3 py-2.5 ring-1 ring-secondary ring-inset">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold tracking-wider text-tertiary uppercase">
                <span>Container metadata</span>
                <span className="font-mono tabular-nums">
                  {summary.beforeScan.entries.length}
                </span>
              </div>

              {summary.beforeScan.entries.length === 0 ? (
                <p className="font-mono text-xs text-tertiary">
                  No EXIF, XMP, IPTC, C2PA, or AI text chunks found.
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0 font-mono text-xs">
                  {summary.beforeScan.entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-0.5 break-words"
                    >
                      <span className="font-semibold text-secondary">
                        {entry.label}
                      </span>
                      {entry.detail && (
                        <span className="text-[11px] text-tertiary">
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
