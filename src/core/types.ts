export type SupportedMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/avif';

export type CleanMode = 'redraw' | 'preserve';

export type MetadataCategory =
  | 'exif'
  | 'xmp'
  | 'iptc'
  | 'c2pa'
  | 'ai'
  | 'comment'
  | 'text'
  | 'time'
  | 'unknown';

export interface MetadataEntry {
  id: string;
  category: MetadataCategory;
  label: string;
  detail?: string;
  byteSize?: number;
}

export interface ScanResult {
  format: 'jpeg' | 'png' | 'webp' | 'avif' | 'unknown';
  entries: MetadataEntry[];
  clean: boolean;
  parseError?: string;
}

export interface CleanOptions {
  mode: CleanMode;
  fingerprint: boolean;
}

export interface WorkerCleanRequest {
  id: string;
  name: string;
  mimeType: SupportedMime;
  buffer: ArrayBuffer;
  options: CleanOptions;
}

export interface WorkerCleanSuccess {
  kind: 'clean';
  id: string;
  ok: true;
  originalName: string;
  outputName: string;
  inputMime: SupportedMime;
  outputMime: 'image/jpeg' | 'image/png' | 'image/webp';
  originalSize: number;
  cleanedSize: number;
  actualMode: CleanMode;
  requestedMode: CleanMode;
  fallbackReason?: string;
  fingerprintApplied: boolean;
  qualityUsed?: number;
  beforeScan: ScanResult;
  afterScan: ScanResult;
  cleanedBuffer: ArrayBuffer;
  needsMainThreadRedraw?: false;
}

export interface WorkerNeedsMainThreadRedraw {
  kind: 'clean';
  id: string;
  ok: true;
  needsMainThreadRedraw: true;
  originalName: string;
  inputMime: SupportedMime;
  originalSize: number;
  requestedMode: CleanMode;
  fallbackReason?: string;
  beforeScan: ScanResult;
  buffer: ArrayBuffer;
}

export interface WorkerCleanError {
  kind: 'clean';
  id: string;
  ok: false;
  originalName: string;
  error: string;
}

export type WorkerResponse =
  | WorkerCleanSuccess
  | WorkerNeedsMainThreadRedraw
  | WorkerCleanError;

export interface ProcessedItem {
  id: string;
  originalName: string;
  outputName: string;
  inputMime: SupportedMime;
  outputMime: 'image/jpeg' | 'image/png' | 'image/webp';
  originalSize: number;
  cleanedSize: number;
  actualMode: CleanMode;
  requestedMode: CleanMode;
  fallbackReason?: string;
  fingerprintApplied: boolean;
  qualityUsed?: number;
  beforeScan: ScanResult;
  afterScan: ScanResult;
  cleanedBlob: Blob;
  thumbnailUrl: string;
  createdAt: number;
  downloadedAt?: number;
  purgeAt?: number;
  expanded: boolean;
}

export interface ValidationFailure {
  id: string;
  fileName: string;
  reason: string;
}

export type AIVerdict = 'ai-detected' | 'likely-camera' | 'inconclusive';

export type AISignalStrength = 'strong' | 'moderate' | 'advisory';

export type AISignalDirection = 'ai' | 'camera' | 'neutral';

export interface AISignal {
  id: string;
  title: string;
  detail: string;
  direction: AISignalDirection;
  strength: AISignalStrength;
  source: 'metadata' | 'provenance' | 'pixels';
}

export interface AICheckSummary {
  verdict: AIVerdict;
  headline: string;
  explanation: string;
  aiScore: number; // 0-100 indicative metadata/heuristic index
  width?: number;
  height?: number;
  signals: AISignal[];
  beforeScan: ScanResult;
}

export interface WorkerAnalyzeRequest {
  kind: 'analyze';
  id: string;
  name: string;
  mimeType: SupportedMime;
  buffer: ArrayBuffer;
}

export interface WorkerAnalyzeSuccess {
  kind: 'analyze';
  id: string;
  ok: true;
  originalName: string;
  inputMime: SupportedMime;
  fileSize: number;
  summary: AICheckSummary;
  needsMainThreadPixels?: false;
}

export interface WorkerAnalyzeNeedsPixels {
  kind: 'analyze';
  id: string;
  ok: true;
  needsMainThreadPixels: true;
  originalName: string;
  inputMime: SupportedMime;
  fileSize: number;
  beforeScan: ScanResult;
  buffer: ArrayBuffer;
}

export interface WorkerAnalyzeError {
  kind: 'analyze';
  id: string;
  ok: false;
  originalName: string;
  error: string;
}

export type WorkerAnyRequest =
  | (WorkerCleanRequest & { kind?: 'clean' })
  | WorkerAnalyzeRequest;

export type WorkerAnyResponse =
  | WorkerResponse
  | WorkerAnalyzeSuccess
  | WorkerAnalyzeNeedsPixels
  | WorkerAnalyzeError;
