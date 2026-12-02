import type { SupportedMime } from './types';

const FIVE_MB = 5 * 1024 * 1024;

export interface RedrawResult {
  buffer: ArrayBuffer;
  outputMime: 'image/jpeg' | 'image/png' | 'image/webp';
  qualityUsed?: number;
  fingerprintApplied: boolean;
}

export function resolveOutputMime(
  inputMime: SupportedMime,
): 'image/jpeg' | 'image/png' | 'image/webp' {
  if (inputMime === 'image/jpeg') return 'image/jpeg';
  if (inputMime === 'image/png') return 'image/png';
  return 'image/webp';
}

export function buildCleanFilename(
  originalName: string,
  outputMime: 'image/jpeg' | 'image/png' | 'image/webp',
): string {
  const lastDot = originalName.lastIndexOf('.');
  const stem = lastDot > 0 ? originalName.slice(0, lastDot) : originalName;
  const origExt = lastDot > 0 ? originalName.slice(lastDot + 1).toLowerCase() : '';

  let ext = 'webp';
  if (outputMime === 'image/jpeg') {
    ext = origExt === 'jpeg' ? 'jpeg' : 'jpg';
  } else if (outputMime === 'image/png') {
    ext = 'png';
  }

  return `${stem}-clean.${ext}`;
}

function applyPixelNoise(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Simple fast xorshift32 PRNG seeded per image for ±1 per RGB channel noise
  let seed = (Date.now() ^ (width * 73856093) ^ (height * 19349663)) >>> 0;
  if (seed === 0) seed = 0x9e3779b9;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;

    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;

    const rDelta = (seed % 3) - 1;
    const gDelta = ((seed >>> 4) % 3) - 1;
    const bDelta = ((seed >>> 8) % 3) - 1;

    const r = data[i] + rDelta;
    const g = data[i + 1] + gDelta;
    const b = data[i + 2] + bDelta;

    data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  ctx.putImageData(imageData, 0, 0);
}

function drawBitmapWithOptionalFingerprint(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  width: number,
  height: number,
  fingerprint: boolean,
): void {
  ctx.clearRect(0, 0, width, height);

  if (!fingerprint) {
    ctx.drawImage(bitmap, 0, 0, width, height);
    return;
  }

  // Random rotation strictly under 0.25 degrees + slight scale up to ~0.5% to prevent edge gaps
  const angleDeg = (Math.random() * 2 - 1) * 0.24;
  const angleRad = (angleDeg * Math.PI) / 180;
  const aspect = Math.max(width / height, height / width);
  const minScaleForRotation =
    Math.cos(angleRad) + aspect * Math.abs(Math.sin(angleRad));
  const scale = Math.max(1.001 + Math.random() * 0.004, minScaleForRotation);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(width / 2, height / 2);
  ctx.rotate(angleRad);
  ctx.scale(scale, scale);
  ctx.drawImage(bitmap, -width / 2, -height / 2, width, height);
  ctx.restore();

  applyPixelNoise(ctx, width, height);
}

async function encodeWithQualitySteps(
  encode: (quality?: number) => Promise<Blob>,
  outputMime: 'image/jpeg' | 'image/png' | 'image/webp',
): Promise<{ blob: Blob; qualityUsed?: number }> {
  if (outputMime === 'image/png') {
    const blob = await encode(undefined);
    return { blob };
  }

  const qualities = [0.95, 0.85, 0.75, 0.65, 0.55, 0.5];
  let lastBlob: Blob | null = null;
  let lastQuality = 0.95;

  for (const q of qualities) {
    const blob = await encode(q);
    lastBlob = blob;
    lastQuality = q;
    if (blob.size <= FIVE_MB) {
      return { blob, qualityUsed: q };
    }
  }

  return { blob: lastBlob!, qualityUsed: lastQuality };
}

async function decodeOrientedBitmap(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(blob);
  }
}

export async function redrawInWorker(
  inputBuffer: ArrayBuffer,
  inputMime: SupportedMime,
  fingerprint: boolean,
): Promise<RedrawResult> {
  if (
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap === 'undefined'
  ) {
    throw new Error('OFFSCREEN_UNAVAILABLE');
  }

  const inputBlob = new Blob([inputBuffer], { type: inputMime });
  const bitmap = await decodeOrientedBitmap(inputBlob);

  try {
    const width = bitmap.width;
    const height = bitmap.height;
    if (width <= 0 || height <= 0) {
      throw new Error('Decoded image has invalid dimensions.');
    }

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: fingerprint });
    if (!ctx) {
      throw new Error('OFFSCREEN_UNAVAILABLE');
    }

    drawBitmapWithOptionalFingerprint(ctx, bitmap, width, height, fingerprint);

    const outputMime = resolveOutputMime(inputMime);
    const { blob, qualityUsed } = await encodeWithQualitySteps(
      (q) =>
        canvas.convertToBlob({
          type: outputMime,
          ...(q !== undefined ? { quality: q } : {}),
        }),
      outputMime,
    );

    const buffer = await blob.arrayBuffer();
    return {
      buffer,
      outputMime,
      qualityUsed,
      fingerprintApplied: fingerprint,
    };
  } finally {
    bitmap.close();
  }
}

export async function redrawOnMainThread(
  inputBuffer: ArrayBuffer,
  inputMime: SupportedMime,
  fingerprint: boolean,
): Promise<RedrawResult> {
  const inputBlob = new Blob([inputBuffer], { type: inputMime });
  const bitmap = await decodeOrientedBitmap(inputBlob);

  try {
    const width = bitmap.width;
    const height = bitmap.height;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { willReadFrequently: fingerprint });
    if (!ctx) {
      throw new Error('Browser 2D canvas context is unavailable.');
    }

    drawBitmapWithOptionalFingerprint(ctx, bitmap, width, height, fingerprint);

    const outputMime = resolveOutputMime(inputMime);
    const { blob, qualityUsed } = await encodeWithQualitySteps(
      (q) =>
        new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error(`Failed to encode ${outputMime} output.`));
            },
            outputMime,
            q,
          );
        }),
      outputMime,
    );

    const buffer = await blob.arrayBuffer();
    return {
      buffer,
      outputMime,
      qualityUsed,
      fingerprintApplied: fingerprint,
    };
  } finally {
    bitmap.close();
  }
}
