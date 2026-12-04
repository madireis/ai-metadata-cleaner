import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Loader2,
  Monitor,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
import { cn } from '@/lib/utils';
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
type ThemeSetting = 'system' | 'light' | 'dark';

function loadSavedTheme(): ThemeSetting {
  try {
    const saved = localStorage.getItem('cleaner-theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // Ignore storage access restriction
  }
  return 'system';
}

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
      reason: `File is ${mb} MB, which exceeds the 10 MB limit. Resize it below 10 MB and retry.`,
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
  const [theme, setTheme] = useState<ThemeSetting>(loadSavedTheme);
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
    const applyTheme = () => {
      const root = document.documentElement;
      if (theme === 'system') {
        const isDark = window.matchMedia(
          '(prefers-color-scheme: dark)',
        ).matches;
        root.classList.toggle('dark', isDark);
        try {
          localStorage.removeItem('cleaner-theme');
        } catch {
          // Ignore
        }
      } else {
        root.classList.toggle('dark', theme === 'dark');
        try {
          localStorage.setItem('cleaner-theme', theme);
        } catch {
          // Ignore
        }
      }
    };

    applyTheme();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (theme === 'system') applyTheme();
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme]);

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
      setPurgeNotice(`${names} cleared from memory 2 minutes after download.`);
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
    setTheme((prev) =>
      prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system',
    );
  };

  const ThemeIcon =
    theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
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
    triggerDownload(zipBlob, 'metadata-cleaner.zip');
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

  return (
    <>
      <a className="skip-link" href="#dropzone">
        Skip to image cleaner
      </a>

      {showWebviewBanner && (
        <div
          role="status"
          className="border-b border-amber-500/25 bg-amber-500/10 px-5 py-2.5 text-xs text-amber-800 dark:text-amber-300"
        >
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            <span>
              In-app browsers often block downloads. Open this page in Safari or Chrome to save cleaned images.
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Dismiss browser warning"
              onClick={() => setShowWebviewBanner(false)}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      <div
        ref={shellRef}
        className="mx-auto flex max-w-2xl flex-col gap-8 px-5 py-8 sm:py-14"
      >
        <header className="anim-reveal flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <VaultBrandMark markRef={brandMarkRef} />
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-foreground">
                Metadata Cleaner
              </h1>
              <p className="text-sm text-muted-foreground">
                Strip hidden photo &amp; AI metadata privately in your browser.
              </p>
            </div>
          </div>

          <Button
            id="theme-toggle"
            variant="ghost"
            size="sm"
            onClick={cycleTheme}
            aria-label={`Color theme: ${themeLabel}. Click to switch`}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <ThemeIcon className="size-4" />
            <span className="hidden sm:inline">{themeLabel}</span>
          </Button>
        </header>

        <main className="flex flex-col gap-8">
          <Tabs
            value={activeTab}
            onValueChange={(val) => {
              if (val === 'clean' || val === 'ai-check') {
                setActiveTab(val);
              }
            }}
            className="gap-6"
          >
            <TabsList
              variant="line"
              className="w-full justify-start gap-6 border-b border-border pb-0"
              aria-label="Workspace mode"
            >
              <TabsTrigger value="clean" className="flex-none px-0 pb-3 text-sm">
                Clean metadata
                {items.length > 0 && (
                  <span className="ml-1.5 font-mono text-xs text-muted-foreground tabular-nums">
                    {items.length}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger
                value="ai-check"
                className="flex-none px-0 pb-3 text-sm"
              >
                AI check
                {aiItems.length > 0 && (
                  <span className="ml-1.5 font-mono text-xs text-muted-foreground tabular-nums">
                    {aiItems.length}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            {purgeNotice && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300"
              >
                <span>{purgeNotice}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Dismiss notification"
                  onClick={() => setPurgeNotice(null)}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            )}

            {errors.length > 0 && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex flex-col gap-2"
              >
                {errors.map((err) => (
                  <div
                    key={err.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-xs text-destructive"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                      <span className="break-words">
                        {err.fileName}: {err.reason}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Dismiss error for ${err.fileName}`}
                      onClick={() =>
                        setErrors((prev) => prev.filter((e) => e.id !== err.id))
                      }
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <TabsContent value="clean" className="flex flex-col gap-6">
              <section
                aria-label="Clean metadata input"
                className="anim-reveal flex flex-col gap-4"
              >
                <VaultDropZone
                  dropzoneId="dropzone"
                  testId="file-input"
                  isProcessing={cleanProcessing.length > 0}
                  onFilesSelected={(files) => void processCleanFiles(files)}
                />

                {/* Quiet, spacious controls row */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <div
                    role="radiogroup"
                    aria-label="Cleaning mode"
                    className="inline-flex items-center rounded-lg bg-muted p-1"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'redraw'}
                      onClick={() => setMode('redraw')}
                      className={cn(
                        'rounded-md px-3 py-1.5 text-xs font-medium transition-all',
                        mode === 'redraw'
                          ? 'bg-background text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Redraw image
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'preserve'}
                      onClick={() => setMode('preserve')}
                      className={cn(
                        'rounded-md px-3 py-1.5 text-xs font-medium transition-all',
                        mode === 'preserve'
                          ? 'bg-background text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Preserve pixels
                    </button>
                  </div>

                  {/* FR-7: Hidden when Preserve mode is selected */}
                  {mode === 'redraw' && (
                    <label
                      id="fingerprint-row"
                      htmlFor="fingerprint-toggle"
                      className="flex cursor-pointer items-center gap-2.5 text-xs text-muted-foreground select-none"
                    >
                      <Switch
                        id="fingerprint-toggle"
                        checked={fingerprint}
                        onCheckedChange={setFingerprint}
                      />
                      <span className="font-medium text-foreground">
                        Slightly alter fingerprint
                      </span>
                    </label>
                  )}
                </div>
              </section>

              {(items.length > 0 || cleanProcessing.length > 0) && (
                <section
                  aria-label="Cleaned files"
                  className="flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      {items.length} {items.length === 1 ? 'file' : 'files'}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={items.length === 0}
                        onClick={() => void handleCopyReport()}
                      >
                        {copiedReport ? (
                          <Check className="size-3.5" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                        {copiedReport ? 'Copied' : 'Copy report'}
                      </Button>

                      {items.length >= 2 && (
                        <Button
                          id="download-zip-btn"
                          size="xs"
                          onClick={() => void handleDownloadZip()}
                        >
                          <Download className="size-3.5" />
                          Download all (.zip)
                        </Button>
                      )}

                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={handleClearClean}
                        className="text-muted-foreground"
                      >
                        Clear
                      </Button>
                    </div>
                  </div>

                  <div aria-live="polite" className="flex flex-col gap-3">
                    {cleanProcessing.map((job) => (
                      <div
                        key={job.id}
                        className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3.5 text-xs text-muted-foreground"
                      >
                        <Loader2 className="size-4 animate-spin text-primary" />
                        <span className="truncate">Cleaning {job.name}…</span>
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
            </TabsContent>

            <TabsContent value="ai-check" className="flex flex-col gap-6">
              <section
                aria-label="AI check input"
                className="flex flex-col gap-3"
              >
                <VaultDropZone
                  dropzoneId="ai-dropzone"
                  testId="ai-file-input"
                  headline="Drop an image to inspect, or browse"
                  subline="Checks embedded AI prompts, C2PA credentials, camera EXIF, and pixel clues locally"
                  isProcessing={aiProcessing.length > 0}
                  onFilesSelected={(files) => void processAiCheckFiles(files)}
                />
              </section>

              {(aiItems.length > 0 || aiProcessing.length > 0) && (
                <section
                  aria-label="AI inspection results"
                  className="flex flex-col gap-4"
                >
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      {aiItems.length}{' '}
                      {aiItems.length === 1 ? 'image checked' : 'images checked'}
                    </span>

                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={handleClearAi}
                      className="text-muted-foreground"
                    >
                      Clear
                    </Button>
                  </div>

                  <div aria-live="polite" className="flex flex-col gap-3">
                    {aiProcessing.map((job) => (
                      <div
                        key={job.id}
                        className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3.5 text-xs text-muted-foreground"
                      >
                        <Loader2 className="size-4 animate-spin text-primary" />
                        <span className="truncate">
                          Inspecting {job.name}…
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
            </TabsContent>
          </Tabs>

          {/* Quiet persistent disclaimer & privacy promise (FR-16) */}
          <footer className="anim-reveal pt-2">
            <p className="text-center text-xs leading-relaxed text-muted-foreground">
              Images stay on your device, are never uploaded, and clear from browser memory 2 minutes after download. Container cleaning cannot remove invisible pixel watermarks like SynthID.
            </p>
          </footer>
        </main>
      </div>
    </>
  );
};
