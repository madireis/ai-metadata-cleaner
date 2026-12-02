import { describe, expect, it } from 'vitest';
import {
  buildAICheckSummary,
  computePixelMetricsFromRgba,
} from '../src/core/aiCheck';
import { stripMetadataBytes } from '../src/core/strip';
import {
  makeJpegFixture,
  makePngFixture,
  makeWebpFixture,
} from './fixtures';

describe('buildAICheckSummary', () => {
  it('flags PNG with Stable Diffusion / ComfyUI metadata as ai-detected', () => {
    const png = makePngFixture();
    const res = buildAICheckSummary(png);

    expect(res.verdict).toBe('ai-detected');
    expect(res.aiScore).toBeGreaterThanOrEqual(50);
    expect(res.signals.some((s) => s.title.includes('Stable Diffusion'))).toBe(
      true,
    );
    expect(res.signals.some((s) => s.title.includes('ComfyUI'))).toBe(true);
  });

  it('flags camera EXIF JPEG (with no AI tags) as likely-camera', () => {
    const jpeg = makeJpegFixture();
    const res = buildAICheckSummary(jpeg);

    expect(res.verdict).toBe('likely-camera');
    expect(res.signals.some((s) => s.direction === 'camera')).toBe(true);
  });

  it('returns inconclusive when metadata has been stripped (even if pixels match 1024x1024)', () => {
    const strippedPng = stripMetadataBytes(makePngFixture());
    const res = buildAICheckSummary(strippedPng, undefined, {
      width: 1024,
      height: 1024,
      noiseResidualMean: 2.0,
      smoothRatio: 0.8,
      saturationRatio: 0.2,
    });

    expect(res.verdict).toBe('inconclusive');
    expect(res.signals.some((s) => s.id === 'px-res-exact')).toBe(true);
    expect(res.signals.some((s) => s.id === 'meta-stripped')).toBe(true);
  });

  it('detects C2PA trainedAlgorithmicMedia in WebP/container bytes', () => {
    const base = makeWebpFixture();
    const extra = new TextEncoder().encode(
      'c2pa.actions trainedAlgorithmicMedia',
    );
    const combined = new Uint8Array(base.length + extra.length);
    combined.set(base, 0);
    combined.set(extra, base.length);

    const res = buildAICheckSummary(combined);
    expect(res.verdict).toBe('ai-detected');
    expect(res.signals.some((s) => s.id === 'prov-c2pa-ai')).toBe(true);
  });
});

describe('computePixelMetricsFromRgba', () => {
  it('distinguishes flat smooth regions from textured high-frequency noise', () => {
    const w = 32;
    const h = 32;
    const flat = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < flat.length; i += 4) {
      flat[i] = 120;
      flat[i + 1] = 140;
      flat[i + 2] = 160;
      flat[i + 3] = 255;
    }

    const noisy = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const v = ((x + y) % 2 === 0 ? 40 : 210);
        noisy[i] = v;
        noisy[i + 1] = v;
        noisy[i + 2] = v;
        noisy[i + 3] = 255;
      }
    }

    const flatMetrics = computePixelMetricsFromRgba(flat, w, h);
    const noisyMetrics = computePixelMetricsFromRgba(noisy, w, h);

    expect(flatMetrics.smoothRatio).toBe(1);
    expect(flatMetrics.noiseResidualMean).toBeCloseTo(0, 10);
    expect(noisyMetrics.noiseResidualMean).toBeGreaterThan(100);
    expect(noisyMetrics.smoothRatio).toBe(0);
  });
});
