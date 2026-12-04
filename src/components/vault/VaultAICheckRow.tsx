import { useEffect, useRef } from 'react';
import {
  Camera,
  ChevronDown,
  Cpu,
  HelpCircle,
  Sparkles,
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
import { formatBytes } from '@/core/report';
import type { AICheckSummary, AISignal } from '@/core/types';
import { cn } from '@/lib/utils';
import { playRowLedgerReveal } from '@/ui/motion';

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

function signalTag(signal: AISignal): { className: string; label: string } {
  if (signal.direction === 'ai') {
    return {
      className:
        'border-destructive/25 bg-destructive/10 text-destructive',
      label: signal.strength === 'strong' ? 'AI found' : 'AI hint',
    };
  }
  if (signal.direction === 'camera') {
    return {
      className:
        'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      label: signal.strength === 'advisory' ? 'Camera hint' : 'Camera',
    };
  }
  return {
    className: 'border-border bg-muted text-muted-foreground',
    label: 'Neutral',
  };
}

export const VaultAICheckRow = ({
  item,
  isNewest,
  onToggle,
  onSendToClean,
  onRemove,
}: VaultAICheckRowProps) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const animatedRef = useRef(false);

  useEffect(() => {
    if (isNewest && !animatedRef.current) {
      animatedRef.current = true;
      playRowLedgerReveal(rowRef.current);
    }
  }, [isNewest]);

  const { summary } = item;

  return (
    <Card ref={rowRef} className="gap-0 overflow-hidden py-0 shadow-xs">
      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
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
                  {item.originalName}
                </p>
                {summary.verdict === 'ai-detected' ? (
                  <Badge variant="destructive">
                    <Cpu className="size-3" />
                    AI metadata detected
                  </Badge>
                ) : summary.verdict === 'likely-camera' ? (
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  >
                    <Camera className="size-3" />
                    Camera metadata
                  </Badge>
                ) : (
                  <Badge variant="secondary">
                    <HelpCircle className="size-3" />
                    Inconclusive
                  </Badge>
                )}
              </div>

              <p className="font-mono text-xs text-muted-foreground tabular-nums">
                {formatBytes(item.fileSize)}
                {summary.width && summary.height
                  ? ` · ${summary.width} × ${summary.height}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 max-[559px]:w-full max-[559px]:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSendToClean(item)}
            >
              <Sparkles className="size-3.5" />
              Clean metadata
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

        <p className="text-xs leading-relaxed text-muted-foreground">
          {summary.explanation}
        </p>
      </div>

      <Collapsible open={item.expanded} onOpenChange={() => onToggle(item.id)}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            aria-expanded={item.expanded}
            className="flex w-full items-center justify-between border-t border-border/70 bg-muted/30 px-4 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground sm:px-5"
          >
            <span>
              {item.expanded
                ? 'Hide inspection details'
                : `Show inspection details (${summary.signals.length} signals)`}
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
          <div className="grid grid-cols-1 gap-3 border-t border-border/60 bg-muted/20 p-4 min-[560px]:grid-cols-2 sm:p-5">
            <div className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                <span>Observed signals</span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {summary.signals.length}
                </span>
              </div>

              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {summary.signals.map((signal) => {
                  const tag = signalTag(signal);
                  return (
                    <li
                      key={signal.id}
                      data-ledger-before-item
                      className="flex flex-col gap-1 border-b border-border/60 pb-2 last:border-b-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-mono text-xs font-medium text-foreground">
                          {signal.title}
                        </span>
                        <Badge variant="outline" className={tag.className}>
                          {tag.label}
                        </Badge>
                      </div>
                      <span className="text-[11px] leading-relaxed text-muted-foreground">
                        {signal.detail}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                <span>Container metadata</span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {summary.beforeScan.entries.length}
                </span>
              </div>

              {summary.beforeScan.entries.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No EXIF, XMP, IPTC, C2PA, or AI text chunks found.
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0 font-mono text-xs">
                  {summary.beforeScan.entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-0.5 break-words"
                    >
                      <span className="font-medium text-foreground">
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
