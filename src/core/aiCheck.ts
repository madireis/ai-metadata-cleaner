import { scanImageMetadata } from './scanner';
import type {
  AICheckSummary,
  AISignal,
  AIVerdict,
  ScanResult,
  SupportedMime,
} from './types';

const latin1Decoder = new TextDecoder('latin1');

const KNOWN_AI_RESOLUTIONS = new Set([
  '512x512',
  '512x768',
  '768x512',
  '768x768',
  '1024x1024',
  '896x1152',
  '1152x896',
  '832x1216',
  '1216x832',
  '1024x1792',
  '1792x1024',
  '1344x768',
  '768x1344',
  '1024x1536',
  '1536x1024',
  '1408x768',
  '768x1408',
  '1200x1200',
  '1440x1440',
  '2048x2048',
]);

const AI_SIGNATURE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Stable Diffusion / A1111', regex: /stable\s*diffusion|automatic1111|sdxl|negative prompt:/i },
  { label: 'ComfyUI workflow', regex: /comfyui|"class_type"\s*:\s*"ksampler"/i },
  { label: 'Midjourney', regex: /midjourney/i },
  { label: 'OpenAI / DALL-E', regex: /dall[·\-\s]?e|openai|chatgpt\s*image/i },
  { label: 'Adobe Firefly', regex: /adobe\s*firefly/i },
  { label: 'Google Imagen', regex: /google\s*imagen|trainedalgorithmicmedia/i },
  { label: 'Flux / Black Forest Labs', regex: /black\s*forest\s*labs|flux\.1/i },
  { label: 'Ideogram', regex: /\bideogram\b/i },
  { label: 'Leonardo AI', regex: /leonardo\.ai/i },
  { label: 'NovelAI', regex: /\bnovelai\b/i },
  { label: 'InvokeAI / Fooocus', regex: /\binvokeai\b|\bfooocus\b/i },
  { label: 'IPTC Trained Algorithmic Media', regex: /digitalsourcetype\/(?:compositeWith)?trainedAlgorithmicMedia/i },
];

const CAMERA_EXIF_INDICATORS = [
  'camera:',
  'serial/lens',
  'GPS coordinates',
];

export interface PixelMetrics {
  width: number;
  height: number;
  noiseResidualMean: number;
  smoothRatio: number;
  saturationRatio: number;
}

function extractPrintableAsciiChunks(bytes: Uint8Array): string {
  // Inspect up to first 512 KB + last 128 KB to keep scanning instantaneous on large files
  const head = bytes.subarray(0, Math.min(bytes.length, 524288));
  const raw = latin1Decoder.decode(head);
  return raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]+/g, ' ');
}

export function computePixelMetricsFromRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): PixelMetrics {
  if (width < 4 || height < 4) {
    return {
      width,
      height,
      noiseResidualMean: 0,
      smoothRatio: 0,
      saturationRatio: 0,
    };
  }

  // Sample interior pixels cleanly on a bounded grid
  const stepX = Math.max(1, Math.floor(width / 192));
  const stepY = Math.max(1, Math.floor(height / 192));

  let samples = 0;
  let laplacianSum = 0;
  let ultraSmoothCount = 0;
  let highSatCount = 0;

  for (let y = 1; y < height - 1; y += stepY) {
    for (let x = 1; x < width - 1; x += stepX) {
      const idx = (y * width + x) * 4;
      const alpha = data[idx + 3];
      if (alpha < 16) continue;

      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const upIdx = ((y - 1) * width + x) * 4;
      const dnIdx = ((y + 1) * width + x) * 4;
      const lfIdx = (y * width + (x - 1)) * 4;
      const rtIdx = (y * width + (x + 1)) * 4;

      const lumUp = 0.299 * data[upIdx] + 0.587 * data[upIdx + 1] + 0.114 * data[upIdx + 2];
      const lumDn = 0.299 * data[dnIdx] + 0.587 * data[dnIdx + 1] + 0.114 * data[dnIdx + 2];
      const lumLf = 0.299 * data[lfIdx] + 0.587 * data[lfIdx + 1] + 0.114 * data[lfIdx + 2];
      const lumRt = 0.299 * data[rtIdx] + 0.587 * data[rtIdx + 1] + 0.114 * data[rtIdx + 2];

      const lap = Math.abs(4 * lum - lumUp - lumDn - lumLf - lumRt);
      laplacianSum += lap;
      if (lap < 2.2) ultraSmoothCount++;

      const maxC = Math.max(data[idx], data[idx + 1], data[idx + 2]);
      const minC = Math.min(data[idx], data[idx + 1], data[idx + 2]);
      if (maxC > 24 && (maxC - minC) / maxC > 0.72) {
        highSatCount++;
      }

      samples++;
    }
  }

  if (samples === 0) {
    return {
      width,
      height,
      noiseResidualMean: 0,
      smoothRatio: 0,
      saturationRatio: 0,
    };
  }

  return {
    width,
    height,
    noiseResidualMean: laplacianSum / samples,
    smoothRatio: ultraSmoothCount / samples,
    saturationRatio: highSatCount / samples,
  };
}

export async function extractPixelMetricsInWorker(
  buffer: ArrayBuffer,
  mimeType: SupportedMime,
): Promise<PixelMetrics> {
  if (
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap === 'undefined'
  ) {
    throw new Error('OFFSCREEN_UNAVAILABLE');
  }

  const blob = new Blob([buffer], { type: mimeType });
  const bitmap = await createImageBitmap(blob);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    // Measure at native size up to 1024px max side so noise/smoothness isn't distorted by heavy downscaling
    const maxDim = Math.max(width, height);
    const scale = maxDim > 1024 ? 1024 / maxDim : 1;
    const sw = Math.max(4, Math.round(width * scale));
    const sh = Math.max(4, Math.round(height * scale));

    const canvas = new OffscreenCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('OFFSCREEN_UNAVAILABLE');
    ctx.drawImage(bitmap, 0, 0, sw, sh);
    const imgData = ctx.getImageData(0, 0, sw, sh);
    const metrics = computePixelMetricsFromRgba(imgData.data, sw, sh);
    return { ...metrics, width, height };
  } finally {
    bitmap.close();
  }
}

export async function extractPixelMetricsOnMainThread(
  buffer: ArrayBuffer,
  mimeType: SupportedMime,
): Promise<PixelMetrics> {
  const blob = new Blob([buffer], { type: mimeType });
  const bitmap = await createImageBitmap(blob);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    const maxDim = Math.max(width, height);
    const scale = maxDim > 1024 ? 1024 / maxDim : 1;
    const sw = Math.max(4, Math.round(width * scale));
    const sh = Math.max(4, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Browser 2D canvas context is unavailable.');
    }
    ctx.drawImage(bitmap, 0, 0, sw, sh);
    const imgData = ctx.getImageData(0, 0, sw, sh);
    const metrics = computePixelMetricsFromRgba(imgData.data, sw, sh);
    return { ...metrics, width, height };
  } finally {
    bitmap.close();
  }
}

export function buildAICheckSummary(
  bytes: Uint8Array,
  beforeScan?: ScanResult,
  pixels?: PixelMetrics,
): AICheckSummary {
  const scan = beforeScan ?? scanImageMetadata(bytes);
  const signals: AISignal[] = [];
  let aiConfirmed = false;
  let cameraDetected = false;
  let aiScore = 0;

  // 1. Direct AI entries already classified by shared scanner (Stable Diffusion, ComfyUI)
  const aiEntries = scan.entries.filter((e) => e.category === 'ai');
  for (const entry of aiEntries) {
    aiConfirmed = true;
    aiScore += 55;
    signals.push({
      id: `meta-${entry.id}`,
      title: entry.label,
      detail: entry.detail ?? 'Embedded AI generation chunk detected.',
      direction: 'ai',
      strength: 'strong',
      source: 'metadata',
    });
  }

  // 2. C2PA / JUMBF provenance inspection
  const printable = extractPrintableAsciiChunks(bytes);
  const c2paEntries = scan.entries.filter((e) => e.category === 'c2pa');
  if (c2paEntries.length > 0) {
    const hasTrainedMedia =
      /trainedalgorithmicmedia|compositeWithTrainedAlgorithmicMedia/i.test(
        printable,
      );
    const hasDigitalCapture = /digitalcapture/i.test(printable);

    if (hasTrainedMedia) {
      aiConfirmed = true;
      aiScore += 55;
      signals.push({
        id: 'prov-c2pa-ai',
        title: 'C2PA Content Credentials: AI assertion',
        detail: 'JUMBF / C2PA manifest contains trainedAlgorithmicMedia assertion.',
        direction: 'ai',
        strength: 'strong',
        source: 'provenance',
      });
    } else if (hasDigitalCapture) {
      cameraDetected = true;
      signals.push({
        id: 'prov-c2pa-cam',
        title: 'C2PA Content Credentials: digitalCapture',
        detail: 'JUMBF / C2PA manifest indicates physical camera capture.',
        direction: 'camera',
        strength: 'strong',
        source: 'provenance',
      });
    } else {
      signals.push({
        id: 'prov-c2pa-neutral',
        title: 'C2PA / JUMBF provenance present',
        detail: 'Content Credentials block found, but assertion type could not be verified locally.',
        direction: 'neutral',
        strength: 'moderate',
        source: 'provenance',
      });
    }
  }

  // 3. Scan metadata / text blocks for generator software signatures
  const matchedGenerators = new Set<string>();
  for (const sig of AI_SIGNATURE_PATTERNS) {
    if (sig.regex.test(printable)) {
      matchedGenerators.add(sig.label);
    }
  }
  // Avoid duplicating Stable Diffusion / ComfyUI if already added from PNG chunk scanner
  if (aiEntries.some((e) => e.label.includes('Stable Diffusion'))) {
    matchedGenerators.delete('Stable Diffusion / A1111');
  }
  if (aiEntries.some((e) => e.label.includes('ComfyUI'))) {
    matchedGenerators.delete('ComfyUI workflow');
  }
  if (c2paEntries.length > 0) {
    matchedGenerators.delete('IPTC Trained Algorithmic Media');
  }

  for (const gen of matchedGenerators) {
    aiConfirmed = true;
    aiScore += 45;
    signals.push({
      id: `sig-${gen}`,
      title: `AI generator signature: ${gen}`,
      detail: 'Matched explicit generator or model string inside image metadata.',
      direction: 'ai',
      strength: 'strong',
      source: 'metadata',
    });
  }

  // 4. Camera EXIF hardware/capture inspection
  const exifEntry = scan.entries.find((e) => e.category === 'exif');
  if (exifEntry) {
    const detail = exifEntry.detail ?? '';
    const hasCameraInfo = CAMERA_EXIF_INDICATORS.some((k) =>
      detail.includes(k),
    );
    if (hasCameraInfo) {
      cameraDetected = true;
      aiScore = Math.max(0, aiScore - 20);
      signals.push({
        id: 'meta-camera-exif',
        title: 'Camera EXIF hardware/capture tags',
        detail,
        direction: 'camera',
        strength: 'moderate',
        source: 'metadata',
      });
    } else {
      signals.push({
        id: 'meta-basic-exif',
        title: 'EXIF block present without camera model',
        detail: detail || 'No camera Make/Model tags extracted.',
        direction: 'neutral',
        strength: 'advisory',
        source: 'metadata',
      });
    }
  } else if (scan.entries.length === 0) {
    signals.push({
      id: 'meta-stripped',
      title: 'No container metadata found',
      detail:
        'Image has no EXIF, XMP, IPTC, C2PA, or AI text chunks (stripped, exported, or saved cleanly).',
      direction: 'neutral',
      strength: 'advisory',
      source: 'metadata',
    });
  }

  // 5. Pixel & dimension heuristics (strictly advisory)
  if (pixels) {
    const dimKey = `${pixels.width}x${pixels.height}`;
    const mult64 = pixels.width % 64 === 0 && pixels.height % 64 === 0;

    if (KNOWN_AI_RESOLUTIONS.has(dimKey)) {
      aiScore += 18;
      signals.push({
        id: 'px-res-exact',
        title: `Common AI output dimensions (${dimKey})`,
        detail: 'Exact resolution commonly produced by diffusion/image-gen models (advisory).',
        direction: 'ai',
        strength: 'advisory',
        source: 'pixels',
      });
    } else if (mult64 && pixels.width >= 512 && pixels.height >= 512) {
      aiScore += 8;
      signals.push({
        id: 'px-res-64',
        title: `Dimensions aligned to 64px grid (${dimKey})`,
        detail: 'Matches common latent-diffusion stride, though cropped/resized photos can too (advisory).',
        direction: 'neutral',
        strength: 'advisory',
        source: 'pixels',
      });
    } else {
      signals.push({
        id: 'px-res-standard',
        title: `Dimensions: ${pixels.width} × ${pixels.height}`,
        detail: 'Does not match default square/portrait AI preset dimensions.',
        direction: 'neutral',
        strength: 'advisory',
        source: 'pixels',
      });
    }

    if (pixels.smoothRatio > 0.68 && pixels.noiseResidualMean < 4.5) {
      aiScore += 12;
      signals.push({
        id: 'px-smooth',
        title: 'Low micro-noise / ultra-smooth regions',
        detail: `Mean gradient residual ${pixels.noiseResidualMean.toFixed(1)}, smooth area ${(pixels.smoothRatio * 100).toFixed(0)}% (seen in synthetic renders, illustrations, or heavy denoising).`,
        direction: 'ai',
        strength: 'advisory',
        source: 'pixels',
      });
    } else if (pixels.noiseResidualMean >= 7.5 && pixels.smoothRatio < 0.45) {
      aiScore = Math.max(0, aiScore - 10);
      signals.push({
        id: 'px-grain',
        title: 'Natural high-frequency texture / sensor variance',
        detail: `Mean gradient residual ${pixels.noiseResidualMean.toFixed(1)} (consistent with camera grain or detailed textures).`,
        direction: 'camera',
        strength: 'advisory',
        source: 'pixels',
      });
    }
  }

  aiScore = Math.max(0, Math.min(100, Math.round(aiScore)));

  let verdict: AIVerdict = 'inconclusive';
  let headline = 'Inconclusive — no AI provenance found';
  let explanation =
    'No embedded AI prompts, generator signatures, or C2PA AI assertions were found. Pixel heuristics alone cannot confirm or rule out AI generation, especially if metadata was stripped or an invisible watermark (e.g. SynthID) is used.';

  if (aiConfirmed) {
    verdict = 'ai-detected';
    headline = 'AI-generated (confirmed in metadata)';
    explanation =
      'Explicit AI generation metadata, workflow parameters, or C2PA provenance credentials were found inside this file.';
  } else if (cameraDetected) {
    verdict = 'likely-camera';
    headline = 'Camera metadata present (no AI tags found)';
    explanation =
      'Camera hardware or digital-capture EXIF/C2PA tags are present and no AI generator signatures were found. Note that EXIF tags can be edited or copied.';
  }

  return {
    verdict,
    headline,
    explanation,
    aiScore,
    width: pixels?.width,
    height: pixels?.height,
    signals,
    beforeScan: scan,
  };
}

export async function analyzeImageInWorker(
  buffer: ArrayBuffer,
  mimeType: SupportedMime,
): Promise<{ summary: AICheckSummary; needsMainThreadPixels: boolean; beforeScan: ScanResult }> {
  const bytes = new Uint8Array(buffer);
  const beforeScan = scanImageMetadata(bytes);

  try {
    const pixels = await extractPixelMetricsInWorker(buffer, mimeType);
    return {
      summary: buildAICheckSummary(bytes, beforeScan, pixels),
      needsMainThreadPixels: false,
      beforeScan,
    };
  } catch (err) {
    if (err instanceof Error && err.message === 'OFFSCREEN_UNAVAILABLE') {
      return {
        summary: buildAICheckSummary(bytes, beforeScan),
        needsMainThreadPixels: true,
        beforeScan,
      };
    }
    // If pixel decoding fails for a corrupt/unsupported image, still return metadata check
    return {
      summary: buildAICheckSummary(bytes, beforeScan),
      needsMainThreadPixels: false,
      beforeScan,
    };
  }
}
