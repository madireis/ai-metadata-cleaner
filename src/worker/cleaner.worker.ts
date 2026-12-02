import { analyzeImageInWorker } from '../core/aiCheck';
import {
  buildCleanFilename,
  redrawInWorker,
  resolveOutputMime,
} from '../core/redraw';
import { scanImageMetadata } from '../core/scanner';
import { stripMetadataBytes } from '../core/strip';
import type { WorkerAnyRequest, WorkerAnyResponse } from '../core/types';

declare const self: DedicatedWorkerGlobalScope;

self.addEventListener('message', async (event: MessageEvent<WorkerAnyRequest>) => {
  const payload = event.data;

  if (payload.kind === 'analyze') {
    const { id, name, mimeType, buffer } = payload;
    try {
      const result = await analyzeImageInWorker(buffer, mimeType);
      if (result.needsMainThreadPixels) {
        const msg: WorkerAnyResponse = {
          kind: 'analyze',
          id,
          ok: true,
          needsMainThreadPixels: true,
          originalName: name,
          inputMime: mimeType,
          fileSize: buffer.byteLength,
          beforeScan: result.beforeScan,
          buffer,
        };
        self.postMessage(msg, [buffer]);
        return;
      }

      const msg: WorkerAnyResponse = {
        kind: 'analyze',
        id,
        ok: true,
        originalName: name,
        inputMime: mimeType,
        fileSize: buffer.byteLength,
        summary: result.summary,
      };
      self.postMessage(msg);
    } catch (err) {
      const errMsg: WorkerAnyResponse = {
        kind: 'analyze',
        id,
        ok: false,
        originalName: name,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to inspect this image file.',
      };
      self.postMessage(errMsg);
    }
    return;
  }

  const { id, name, mimeType, buffer, options } = payload;

  try {
    const inputBytes = new Uint8Array(buffer);
    const beforeScan = scanImageMetadata(inputBytes);

    let actualMode = options.mode;
    let fallbackReason: string | undefined;

    if (options.mode === 'preserve' && mimeType === 'image/avif') {
      actualMode = 'redraw';
      fallbackReason =
        'AVIF cannot be stripped at the byte level in Preserve mode; redrawn as WebP instead.';
    }

    if (actualMode === 'preserve') {
      const cleanedBytes = stripMetadataBytes(inputBytes);
      const afterScan = scanImageMetadata(cleanedBytes);
      const outputMime = resolveOutputMime(mimeType);
      const outputName = buildCleanFilename(name, outputMime);
      const cleanedBuffer = cleanedBytes.buffer.slice(
        cleanedBytes.byteOffset,
        cleanedBytes.byteOffset + cleanedBytes.byteLength,
      ) as ArrayBuffer;

      const msg: WorkerAnyResponse = {
        kind: 'clean',
        id,
        ok: true,
        originalName: name,
        outputName,
        inputMime: mimeType,
        outputMime,
        originalSize: buffer.byteLength,
        cleanedSize: cleanedBuffer.byteLength,
        actualMode: 'preserve',
        requestedMode: options.mode,
        fingerprintApplied: false,
        beforeScan,
        afterScan,
        cleanedBuffer,
      };
      self.postMessage(msg, [cleanedBuffer]);
      return;
    }

    try {
      const redrawn = await redrawInWorker(
        buffer,
        mimeType,
        options.fingerprint,
      );
      const afterScan = scanImageMetadata(new Uint8Array(redrawn.buffer));
      const outputName = buildCleanFilename(name, redrawn.outputMime);

      const msg: WorkerAnyResponse = {
        kind: 'clean',
        id,
        ok: true,
        originalName: name,
        outputName,
        inputMime: mimeType,
        outputMime: redrawn.outputMime,
        originalSize: buffer.byteLength,
        cleanedSize: redrawn.buffer.byteLength,
        actualMode: 'redraw',
        requestedMode: options.mode,
        fallbackReason,
        fingerprintApplied: redrawn.fingerprintApplied,
        qualityUsed: redrawn.qualityUsed,
        beforeScan,
        afterScan,
        cleanedBuffer: redrawn.buffer,
      };
      self.postMessage(msg, [redrawn.buffer]);
    } catch (err) {
      if (err instanceof Error && err.message === 'OFFSCREEN_UNAVAILABLE') {
        const fallbackMsg: WorkerAnyResponse = {
          kind: 'clean',
          id,
          ok: true,
          needsMainThreadRedraw: true,
          originalName: name,
          inputMime: mimeType,
          originalSize: buffer.byteLength,
          requestedMode: options.mode,
          fallbackReason,
          beforeScan,
          buffer,
        };
        self.postMessage(fallbackMsg, [buffer]);
        return;
      }
      throw err;
    }
  } catch (err) {
    const errorMessage =
      err instanceof Error
        ? err.message
        : 'Unable to decode or clean this image file.';
    const errMsg: WorkerAnyResponse = {
      kind: 'clean',
      id,
      ok: false,
      originalName: name,
      error: errorMessage,
    };
    self.postMessage(errMsg);
  }
});
