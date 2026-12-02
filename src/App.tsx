import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy01,
  CpuChip01,
  Download01,
  Monitor01,
  Moon01,
  ShieldTick,
  Sun,
} from '@untitledui/icons';
import { LoadingIndicator } from '@/components/application/loading-indicator/loading-indicator';
import { Tabs } from '@/components/application/tabs/tabs';
import { Badge } from '@/components/base/badges/badges';
import {
  ButtonGroup,
  ButtonGroupItem,
} from '@/components/base/button-group/button-group';
import { Button } from '@/components/base/buttons/button';
import { CloseButton } from '@/components/base/buttons/close-button';
import { Toggle } from '@/components/base/toggle/toggle';
import {
  type AICheckItem,
  VaultAICheckRow,
} from '@/components/vault/VaultAICheckRow';
import { VaultBrandMark } from '@/components/vault/VaultBrandMark';
import { VaultDropZone } from '@/components/vault/VaultDropZone';
import { VaultResultRow } from '@/components/vault/VaultResultRow';
import {
  buildAICheckSummary,
  extractPixelMetricsOnMainThread,
} from '@/core/aiCheck';
import {
  markDownloadedForPurge,
  partitionExpiredItems,
} from '@/core/purge';
import { buildCleanFilename, redrawOnMainThread } from '@/core/redraw';
import { buildCleaningReport } from '@/core/report';
import { scanImageMetadata } from '@/core/scanner';
import type {
  CleanMode,
  ProcessedItem,
  SupportedMime,
  ValidationFailure,
  WorkerAnalyzeRequest,
  WorkerAnyResponse,
  WorkerCleanRequest,
} from '@/core/types';
import { buildZipArchive } from '@/core/zip';
import { useTheme } from '@/providers/theme-provider';
import { playBrandReaction, playVaultEntrance } from '@/ui/motion';
import { isInAppWebview } from '@/ui/webview';

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIMES = new Set<SupportedMime>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);

type ActiveTab = 'clean' | 'ai-check';

function inferMimeFromName(name: string): SupportedMime | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  return null;
}

type ValidationResult =
  | { ok: true; mime: SupportedMime }
  | { ok: false; reason: string };

function validateFile(file: File): ValidationResult {
  const mime = ALLOWED_MIMES.has(file.type as SupportedMime)
    ? (file.type as SupportedMime)
    : inferMimeFromName(file.name);

  if (!mime) {
    return {
      ok: false,
      reason: 'Unsupported file type. Use JPG, PNG, WebP, or AVIF.',
    };
  }
  if (file.size === 0) {
    return { ok: false, reason: 'File is empty (0 bytes).' };
  }
  if (file.size > MAX_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      reason: `File is ${mb} MB, which exceeds the 10 MB limit. Compress or resize it below 10 MB and retry.`,
    };
  }
  return { ok: true, mime };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

interface PendingJobMeta {
  kind: 'clean' | 'analyze';
  fingerprint?: boolean;
  file?: File;
  name: string;
  resolve: () => void;
}

export const App = () => {
  const { theme, setTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<ActiveTab>('clean');
  const [mode, setMode] = useState<CleanMode>('redraw');
  const [fingerprint, setFingerprint] = useState(true);

  const [items, setItems] = useState<ProcessedItem[]>([]);
  const [newestId, setNewestId] = useState<string | null>(null);
  const [cleanProcessing, setCleanProcessing] = useState<
    Array<{ id: string; name: string }>
  >([]);

  const [aiItems, setAiItems] = useState<AICheckItem[]>([]);
  const [newestAiId, setNewestAiId] = useState<string | null>(null);
  const [aiProcessing, setAiProcessing] = useState<
    Array<{ id: string; name: string }>
  >([]);

  const [errors, setErrors] = useState<ValidationFailure[]>([]);
  const [purgeNotice, setPurgeNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [showWebviewBanner, setShowWebviewBanner] = useState(() =>
    isInAppWebview(),
  );
  const [copiedReport, setCopiedReport] = useState(false);

  const shellRef = useRef<HTMLDivElement>(null);
  const brandMarkRef = useRef<HTMLDivElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const pendingJobsRef = useRef(new Map<string, PendingJobMeta>());
  const itemsRef = useRef<ProcessedItem[]>([]);
  itemsRef.current = items;
  const aiItemsRef = useRef<AICheckItem[]>([]);
  aiItemsRef.current = aiItems;

  useEffect(() => {
    if (shellRef.current) {
      playVaultEntrance(shellRef.current);
    }
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.thumbnailUrl);
      }
      for (const item of aiItemsRef.current) {
        URL.revokeObjectURL(item.thumbnailUrl);
      }
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const hasPendingPurge = items.some((item) => item.purgeAt !== undefined);

  useEffect(() => {
    if (!hasPendingPurge) return;

    const tick = () => {
      const currentNow = Date.now();
      setNow(currentNow);

      const { active, expired } = partitionExpiredItems(
        itemsRef.current,
        currentNow,
      );
      if (expired.length === 0) return;

      for (const exp of expired) {
        URL.revokeObjectURL(exp.thumbnailUrl);
      }

      const expiredKeys = new Set(
        expired.map((e) => `${e.originalName}:${e.originalSize}`),
      );
      setItems(active);
      setAiItems((prev) => {
        const remaining: AICheckItem[] = [];
        for (const aiItem of prev) {
          if (expiredKeys.has(`${aiItem.originalName}:${aiItem.fileSize}`)) {
            URL.revokeObjectURL(aiItem.thumbnailUrl);
          } else {
            remaining.push(aiItem);
          }
        }
        return remaining;
      });

      const names = expired.map((e) => e.outputName).join(', ');
      setPurgeNotice(
        `${names} deleted from memory 2 minutes after download.`,
      );
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [hasPendingPurge]);

  const pushError = useCallback((fileName: string, reason: string) => {
    setErrors((prev) => [{ id: crypto.randomUUID(), fileName, reason }, ...prev]);
  }, []);

  const insertProcessedItem = useCallback((item: ProcessedItem) => {
    setNewestId(item.id);
    setItems((prev) => [
      item,
      ...prev.map((existing) => ({ ...existing, expanded: false })),
    ]);
  }, []);

  const insertAiItem = useCallback((item: AICheckItem) => {
    setNewestAiId(item.id);
    setAiItems((prev) => [
      item,
      ...prev.map((existing) => ({ ...existing, expanded: false })),
    ]);
  }, []);

  const getWorker = useCallback((): Worker => {
    if (!workerRef.current) {
      const w = new Worker(
        new URL('./worker/cleaner.worker.ts', import.meta.url),
        { type: 'module' },
      );

      w.addEventListener(
        'message',
        async (event: MessageEvent<WorkerAnyResponse>) => {
          const msg = event.data;
          const pending = pendingJobsRef.current.get(msg.id);

          if (msg.kind === 'analyze') {
            if (!msg.ok) {
              setAiProcessing((prev) => prev.filter((p) => p.id !== msg.id));
              pushError(msg.originalName, msg.error);
              pending?.resolve();
              pendingJobsRef.current.delete(msg.id);
              return;
            }

            if (msg.needsMainThreadPixels) {
              try {
                const file = pending?.file;
                const bytes = new Uint8Array(msg.buffer);
                let summary;
                try {
                  const pixels = await extractPixelMetricsOnMainThread(
                    msg.buffer,
                    msg.inputMime,
                  );
                  summary = buildAICheckSummary(bytes, msg.beforeScan, pixels);
                } catch {
                  summary = buildAICheckSummary(bytes, msg.beforeScan);
                }
                if (file) {
                  insertAiItem({
                    id: msg.id,
                    file,
                    originalName: msg.originalName,
                    fileSize: msg.fileSize,
                    thumbnailUrl: URL.createObjectURL(file),
                    summary,
                    expanded: true,
                  });
                }
                playBrandReaction(brandMarkRef.current, 'verified');
              } finally {
                setAiProcessing((prev) => prev.filter((p) => p.id !== msg.id));
                pending?.resolve();
                pendingJobsRef.current.delete(msg.id);
              }
              return;
            }

            const file = pending?.file;
            if (file) {
              insertAiItem({
                id: msg.id,
                file,
                originalName: msg.originalName,
                fileSize: msg.fileSize,
                thumbnailUrl: URL.createObjectURL(file),
                summary: msg.summary,
                expanded: true,
              });
            }
            setAiProcessing((prev) => prev.filter((p) => p.id !== msg.id));
            pending?.resolve();
            pendingJobsRef.current.delete(msg.id);
            playBrandReaction(brandMarkRef.current, 'verified');
            return;
          }

          if (!msg.ok) {
            setCleanProcessing((prev) => prev.filter((p) => p.id !== msg.id));
            pushError(msg.originalName, msg.error);
            pending?.resolve();
            pendingJobsRef.current.delete(msg.id);
            return;
          }

          if (msg.needsMainThreadRedraw) {
            try {
              const fp = pending?.fingerprint ?? true;
              const redrawn = await redrawOnMainThread(
                msg.buffer,
                msg.inputMime,
                fp,
              );
              const afterScan = scanImageMetadata(new Uint8Array(redrawn.buffer));
              const outputName = buildCleanFilename(
                msg.originalName,
                redrawn.outputMime,
              );
              const cleanedBlob = new Blob([redrawn.buffer], {
                type: redrawn.outputMime,
              });
              insertProcessedItem({
                id: msg.id,
                originalName: msg.originalName,
                outputName,
                inputMime: msg.inputMime,
                outputMime: redrawn.outputMime,
                originalSize: msg.originalSize,
                cleanedSize: redrawn.buffer.byteLength,
                actualMode: 'redraw',
                requestedMode: msg.requestedMode,
                fallbackReason: msg.fallbackReason,
                fingerprintApplied: redrawn.fingerprintApplied,
                qualityUsed: redrawn.qualityUsed,
                beforeScan: msg.beforeScan,
                afterScan,
                cleanedBlob,
                thumbnailUrl: URL.createObjectURL(cleanedBlob),
                createdAt: Date.now(),
                expanded: true,
              });
              playBrandReaction(brandMarkRef.current, 'verified');
            } catch (err) {
              pushError(
                msg.originalName,
                err instanceof Error ? err.message : 'Failed to redraw image.',
              );
            } finally {
              setCleanProcessing((prev) => prev.filter((p) => p.id !== msg.id));
              pending?.resolve();
              pendingJobsRef.current.delete(msg.id);
            }
            return;
          }

          const cleanedBlob = new Blob([msg.cleanedBuffer], {
            type: msg.outputMime,
          });
          insertProcessedItem({
            id: msg.id,
            originalName: msg.originalName,
            outputName: msg.outputName,
            inputMime: msg.inputMime,
            outputMime: msg.outputMime,
            originalSize: msg.originalSize,
            cleanedSize: msg.cleanedSize,
            actualMode: msg.actualMode,
            requestedMode: msg.requestedMode,
            fallbackReason: msg.fallbackReason,
            fingerprintApplied: msg.fingerprintApplied,
            qualityUsed: msg.qualityUsed,
            beforeScan: msg.beforeScan,
            afterScan: msg.afterScan,
            cleanedBlob,
            thumbnailUrl: URL.createObjectURL(cleanedBlob),
            createdAt: Date.now(),
            expanded: true,
          });
          setCleanProcessing((prev) => prev.filter((p) => p.id !== msg.id));
          pending?.resolve();
          pendingJobsRef.current.delete(msg.id);
          playBrandReaction(brandMarkRef.current, 'verified');
        },
      );

      w.addEventListener('error', (err) => {
        for (const [id, pending] of pendingJobsRef.current.entries()) {
          pushError(
            pending.name,
            err.message ||
              'Background worker failed while processing this file.',
          );
          if (pending.kind === 'analyze') {
            setAiProcessing((prev) => prev.filter((p) => p.id !== id));
          } else {
            setCleanProcessing((prev) => prev.filter((p) => p.id !== id));
          }
          pending.resolve();
        }
        pendingJobsRef.current.clear();
      });

      workerRef.current = w;
    }
    return workerRef.current;
  }, [insertAiItem, insertProcessedItem, pushError]);

  const processCleanFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      playBrandReaction(brandMarkRef.current, 'scanning');

      const activeMode = mode;
      const activeFp = activeMode === 'redraw' ? fingerprint : false;
      const jobs: Promise<void>[] = [];

      for (const file of list) {
        const validated = validateFile(file);
        if (!validated.ok) {
          pushError(file.name || 'Unnamed file', validated.reason);
          continue;
        }

        const mimeType = validated.mime;
        const id = crypto.randomUUID();
        const fileName = file.name || 'image';
        setCleanProcessing((prev) => [...prev, { id, name: fileName }]);

        const dispatch = async (): Promise<void> => {
          try {
            const buffer = await file.arrayBuffer();
            await new Promise<void>((resolve) => {
              pendingJobsRef.current.set(id, {
                kind: 'clean',
                fingerprint: activeFp,
                name: fileName,
                resolve,
              });
              const req: WorkerCleanRequest = {
                id,
                name: fileName,
                mimeType,
                buffer,
                options: {
                  mode: activeMode,
                  fingerprint: activeFp,
                },
              };
              getWorker().postMessage(req, [buffer]);
            });
          } catch (err) {
            setCleanProcessing((prev) => prev.filter((p) => p.id !== id));
            pushError(
              fileName,
              err instanceof Error ? err.message : 'Could not read file bytes.',
            );
          }
        };

        jobs.push(dispatch());
      }

      await Promise.all(jobs);
    },
    [fingerprint, getWorker, mode, pushError],
  );

  const processAiCheckFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      playBrandReaction(brandMarkRef.current, 'scanning');
      const jobs: Promise<void>[] = [];

      for (const file of list) {
        const validated = validateFile(file);
        if (!validated.ok) {
          pushError(file.name || 'Unnamed file', validated.reason);
          continue;
        }

        const mimeType = validated.mime;
        const id = crypto.randomUUID();
        const fileName = file.name || 'image';
        setAiProcessing((prev) => [...prev, { id, name: fileName }]);

        const dispatch = async (): Promise<void> => {
          try {
            const buffer = await file.arrayBuffer();
            await new Promise<void>((resolve) => {
              pendingJobsRef.current.set(id, {
                kind: 'analyze',
                file,
                name: fileName,
                resolve,
              });
              const req: WorkerAnalyzeRequest = {
                kind: 'analyze',
                id,
                name: fileName,
                mimeType,
                buffer,
              };
              getWorker().postMessage(req, [buffer]);
            });
          } catch (err) {
            setAiProcessing((prev) => prev.filter((p) => p.id !== id));
            pushError(
              fileName,
              err instanceof Error ? err.message : 'Could not read file bytes.',
            );
          }
        };

        jobs.push(dispatch());
      }

      await Promise.all(jobs);
    },
    [getWorker, pushError],
  );

  // FR-1: Clipboard paste routes to whichever tab is active
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files: File[] = [];
      if (event.clipboardData?.files && event.clipboardData.files.length > 0) {
        files.push(...Array.from(event.clipboardData.files));
      } else if (event.clipboardData?.items) {
        for (const item of Array.from(event.clipboardData.items)) {
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      if (files.length > 0) {
        event.preventDefault();
        if (activeTab === 'ai-check') {
          void processAiCheckFiles(files);
        } else {
          void processCleanFiles(files);
        }
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activeTab, processAiCheckFiles, processCleanFiles]);

  const cycleTheme = () => {
    setTheme(
      theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system',
    );
  };

  const ThemeIcon =
    theme === 'light' ? Sun : theme === 'dark' ? Moon01 : Monitor01;
  const themeLabel =
    theme === 'light' ? 'Light' : theme === 'dark' ? 'Dark' : 'Auto';

  const handleDownloadSingle = (target: ProcessedItem) => {
    triggerDownload(target.cleanedBlob, target.outputName);
    const ts = Date.now();
    setNow(ts);
    setPurgeNotice(null);
    setItems((prev) => markDownloadedForPurge(prev, new Set([target.id]), ts));
  };

  const handleDownloadZip = async () => {
    if (items.length === 0) return;
    const files = await Promise.all(
      items.map(async (item) => ({
        name: item.outputName,
        data: new Uint8Array(await item.cleanedBlob.arrayBuffer()),
      })),
    );
    const archive = buildZipArchive(files);
    const zipBlob = new Blob([archive.buffer as ArrayBuffer], {
      type: 'application/zip',
    });
    triggerDownload(zipBlob, 'metadata-vault-cleaned.zip');
    const ts = Date.now();
    setNow(ts);
    setPurgeNotice(null);
    setItems((prev) =>
      markDownloadedForPurge(prev, new Set(prev.map((i) => i.id)), ts),
    );
  };

  const handleCopyReport = async () => {
    if (items.length === 0) return;
    const report = buildCleaningReport(items);
    try {
      await navigator.clipboard.writeText(report);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 1800);
    } catch {
      pushError(
        'Clipboard',
        'Unable to write report to clipboard in this browser.',
      );
    }
  };

  const handleClearClean = () => {
    for (const item of items) {
      URL.revokeObjectURL(item.thumbnailUrl);
    }
    setItems([]);
    setErrors([]);
  };

  const handleClearAi = () => {
    for (const item of aiItems) {
      URL.revokeObjectURL(item.thumbnailUrl);
    }
    setAiItems([]);
    setErrors([]);
  };

  const handleToggleItem = (id: string) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, expanded: !it.expanded } : it)),
    );
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (target) URL.revokeObjectURL(target.thumbnailUrl);
      return prev.filter((it) => it.id !== id);
    });
  };

  const handleToggleAiItem = (id: string) => {
    setAiItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, expanded: !it.expanded } : it)),
    );
  };

  const handleRemoveAiItem = (id: string) => {
    setAiItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (target) URL.revokeObjectURL(target.thumbnailUrl);
      return prev.filter((it) => it.id !== id);
    });
  };

  const handleSendToClean = (aiItem: AICheckItem) => {
    setActiveTab('clean');
    void processCleanFiles([aiItem.file]);
  };

  const verifiedCount = items.filter((i) => i.afterScan.clean).length;
  const aiConfirmedCount = aiItems.filter(
    (i) => i.summary.verdict === 'ai-detected',
  ).length;

  return (
    <>
      <a className="skip-link" href="#dropzone">
        Skip to image tool
      </a>

      {showWebviewBanner && (
        <div
          role="status"
          className="border-b border-utility-yellow-200 bg-utility-yellow-50 px-3.5 py-2 text-xs text-utility-yellow-700"
        >
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
            <span>
              In-app browsers often block file downloads. Open this page in Safari, Chrome, or your system browser to save cleaned images.
            </span>
            <CloseButton
              size="xs"
              label="Dismiss browser warning"
              onClick={() => setShowWebviewBanner(false)}
            />
          </div>
        </div>
      )}

      <div
        ref={shellRef}
        className="mx-auto flex max-w-4xl flex-col gap-3.5 px-3.5 pt-3.5 pb-7"
      >
        <header className="anim-reveal flex items-center justify-between gap-3 border-b border-secondary pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <VaultBrandMark markRef={brandMarkRef} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-primary">
                  Metadata Vault
                </h1>
                <Badge
                  type="color"
                  size="sm"
                  color="brand"
                  className="font-mono text-[10.5px] tracking-wider"
                >
                  100% LOCAL
                </Badge>
              </div>
              <p className="text-xs text-tertiary">
                Strips &amp; inspects EXIF, GPS, XMP, IPTC, C2PA &amp; AI prompts in your browser. Zero uploads.
              </p>
            </div>
          </div>

          <Button
            id="theme-toggle"
            color="secondary"
            size="sm"
            iconLeading={ThemeIcon}
            onClick={cycleTheme}
            aria-label={`Color theme: ${themeLabel}. Click to switch`}
            className="shrink-0 font-mono"
          >
            {themeLabel}
          </Button>
        </header>

        <main className="flex flex-col gap-3.5">
          <Tabs
            selectedKey={activeTab}
            onSelectionChange={(key) => {
              if (key === 'clean' || key === 'ai-check') {
                setActiveTab(key);
              }
            }}
            className="gap-3.5"
          >
            <Tabs.List
              type="button-border"
              size="sm"
              fullWidth
              aria-label="Workspace mode"
            >
              <Tabs.Item
                id="clean"
                icon={ShieldTick}
                badge={items.length > 0 ? items.length : undefined}
              >
                Clean metadata
              </Tabs.Item>
              <Tabs.Item
                id="ai-check"
                icon={CpuChip01}
                badge={aiItems.length > 0 ? aiItems.length : undefined}
              >
                AI check
              </Tabs.Item>
            </Tabs.List>

            {purgeNotice && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-between gap-2.5 rounded-lg bg-utility-green-50 px-3 py-2 text-xs text-utility-green-700 ring-1 ring-utility-green-200 ring-inset"
              >
                <span className="font-mono">{purgeNotice}</span>
                <CloseButton
                  size="xs"
                  label="Dismiss purge notification"
                  onClick={() => setPurgeNotice(null)}
                />
              </div>
            )}

            {errors.length > 0 && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex flex-col gap-1.5"
              >
                {errors.map((err) => (
                  <div
                    key={err.id}
                    className="flex items-start justify-between gap-2.5 rounded-lg bg-utility-red-50 px-3 py-2 text-xs text-utility-red-700 ring-1 ring-utility-red-200 ring-inset"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                      <span className="font-mono break-words">
                        {err.fileName}: {err.reason}
                      </span>
                    </div>
                    <CloseButton
                      size="xs"
                      label={`Dismiss error for ${err.fileName}`}
                      onClick={() =>
                        setErrors((prev) => prev.filter((e) => e.id !== err.id))
                      }
                    />
                  </div>
                ))}
              </div>
            )}

            <Tabs.Panel id="clean" className="flex flex-col gap-3.5">
              {/* Tool-first controls + drop zone above the fold */}
              <section
                aria-label="Clean metadata input"
                className="anim-reveal flex flex-col gap-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <ButtonGroup
                    size="sm"
                    disallowEmptySelection
                    selectedKeys={new Set([mode])}
                    aria-label="Cleaning mode"
                    onSelectionChange={(keys) => {
                      const first = Array.from(keys)[0];
                      if (first === 'redraw' || first === 'preserve') {
                        setMode(first);
                      }
                    }}
                  >
                    <ButtonGroupItem id="redraw">Redraw image</ButtonGroupItem>
                    <ButtonGroupItem id="preserve">
                      Preserve pixels
                    </ButtonGroupItem>
                  </ButtonGroup>

                  {/* FR-7: Hidden when Preserve mode is selected */}
                  {mode === 'redraw' && (
                    <div
                      id="fingerprint-row"
                      className="rounded-lg bg-primary px-3 py-1.5 ring-1 ring-secondary ring-inset"
                    >
                      <Toggle
                        id="fingerprint-toggle"
                        size="sm"
                        label="Randomize fingerprint"
                        hint="Scale <0.5%, rotation <0.25°, ±1 noise"
                        isSelected={fingerprint}
                        onChange={setFingerprint}
                      />
                    </div>
                  )}
                </div>

                <VaultDropZone
                  dropzoneId="dropzone"
                  testId="file-input"
                  isProcessing={cleanProcessing.length > 0}
                  onFilesSelected={(files) => void processCleanFiles(files)}
                />
              </section>

              {(items.length > 0 || cleanProcessing.length > 0) && (
                <section
                  aria-label="Processed files ledger"
                  className="flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary px-3 py-2 ring-1 ring-secondary ring-inset">
                    <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                      <span className="font-medium text-secondary">
                        {items.length} {items.length === 1 ? 'file' : 'files'}
                      </span>
                      <span aria-hidden="true" className="text-quaternary">
                        /
                      </span>
                      <span className="font-semibold text-utility-green-700">
                        {verifiedCount} verified clean
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        color="secondary"
                        size="xs"
                        iconLeading={copiedReport ? Check : Copy01}
                        isDisabled={items.length === 0}
                        onClick={() => void handleCopyReport()}
                      >
                        {copiedReport ? 'Copied' : 'Copy report'}
                      </Button>

                      {items.length >= 2 && (
                        <Button
                          id="download-zip-btn"
                          color="primary"
                          size="xs"
                          iconLeading={Download01}
                          onClick={() => void handleDownloadZip()}
                        >
                          Download all (.zip)
                        </Button>
                      )}

                      <Button
                        color="tertiary"
                        size="xs"
                        onClick={handleClearClean}
                      >
                        Clear
                      </Button>
                    </div>
                  </div>

                  <div aria-live="polite" className="flex flex-col gap-2">
                    {cleanProcessing.map((job) => (
                      <div
                        key={job.id}
                        className="flex items-center gap-2.5 rounded-xl bg-brand-primary_alt px-3 py-2.5 ring-1 ring-brand ring-inset"
                      >
                        <LoadingIndicator type="line-spinner" size="sm" />
                        <span className="truncate font-mono text-xs text-secondary">
                          Scanning &amp; cleaning {job.name}…
                        </span>
                      </div>
                    ))}

                    {items.map((item) => (
                      <VaultResultRow
                        key={item.id}
                        item={item}
                        isNewest={item.id === newestId}
                        now={now}
                        onToggle={handleToggleItem}
                        onDownload={handleDownloadSingle}
                        onRemove={handleRemoveItem}
                      />
                    ))}
                  </div>
                </section>
              )}
            </Tabs.Panel>

            <Tabs.Panel id="ai-check" className="flex flex-col gap-3.5">
              <section
                aria-label="AI generation check input"
                className="flex flex-col gap-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary px-3 py-2 ring-1 ring-secondary ring-inset">
                  <p className="text-xs text-secondary">
                    Inspects embedded AI prompts, generator signatures, C2PA assertions, camera EXIF, and pixel/dimension heuristics locally.
                  </p>
                  <Badge type="color" size="sm" color="gray" className="font-mono">
                    Advisory + Metadata
                  </Badge>
                </div>

                <VaultDropZone
                  dropzoneId="ai-dropzone"
                  testId="ai-file-input"
                  actionText="Select image to inspect"
                  descriptionText="or drop JPG, PNG, WebP, or AVIF to check for AI signals"
                  isProcessing={aiProcessing.length > 0}
                  onFilesSelected={(files) => void processAiCheckFiles(files)}
                />
              </section>

              {(aiItems.length > 0 || aiProcessing.length > 0) && (
                <section
                  aria-label="AI inspection results"
                  className="flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary px-3 py-2 ring-1 ring-secondary ring-inset">
                    <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                      <span className="font-medium text-secondary">
                        {aiItems.length}{' '}
                        {aiItems.length === 1 ? 'inspected' : 'inspected'}
                      </span>
                      <span aria-hidden="true" className="text-quaternary">
                        /
                      </span>
                      <span className="font-semibold text-utility-red-700">
                        {aiConfirmedCount} AI metadata confirmed
                      </span>
                    </div>

                    <Button
                      color="tertiary"
                      size="xs"
                      onClick={handleClearAi}
                    >
                      Clear
                    </Button>
                  </div>

                  <div aria-live="polite" className="flex flex-col gap-2">
                    {aiProcessing.map((job) => (
                      <div
                        key={job.id}
                        className="flex items-center gap-2.5 rounded-xl bg-brand-primary_alt px-3 py-2.5 ring-1 ring-brand ring-inset"
                      >
                        <LoadingIndicator type="line-spinner" size="sm" />
                        <span className="truncate font-mono text-xs text-secondary">
                          Inspecting provenance &amp; pixels for {job.name}…
                        </span>
                      </div>
                    ))}

                    {aiItems.map((item) => (
                      <VaultAICheckRow
                        key={item.id}
                        item={item}
                        isNewest={item.id === newestAiId}
                        onToggle={handleToggleAiItem}
                        onSendToClean={handleSendToClean}
                        onRemove={handleRemoveAiItem}
                      />
                    ))}
                  </div>
                </section>
              )}
            </Tabs.Panel>
          </Tabs>

          {/* Persistent scope & limitations note (FR-16) */}
          <footer className="anim-reveal flex flex-col gap-2 border-t border-secondary pt-3">
            <div
              role="note"
              className="flex flex-col gap-1 rounded-xl bg-primary px-3.5 py-2.5 ring-1 ring-secondary ring-inset"
            >
              <span className="font-mono text-[11px] font-bold tracking-wider text-tertiary uppercase">
                Scope &amp; limits
              </span>
              <p className="text-xs text-secondary">
                This tool removes and inspects container metadata and basic pixel heuristics only. It cannot remove or detect invisible pixel-level watermarks (such as SynthID), cannot guarantee whether a metadata-stripped image is AI-generated, and cannot control third-party detector outcomes.
              </p>
            </div>
            <p className="text-center font-mono text-[11px] text-tertiary">
              Zero server upload · Cleaned files auto-purge from browser memory 2:00 after download
            </p>
          </footer>
        </main>
      </div>
    </>
  );
};
