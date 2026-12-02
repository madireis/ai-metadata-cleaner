import { describe, expect, it } from 'vitest';
import { detectFormat, scanImageMetadata } from '../src/core/scanner';
import {
  makeAvifFixture,
  makeJpegFixture,
  makePngFixture,
  makeWebpFixture,
} from './fixtures';

describe('scanImageMetadata', () => {
  it('detects EXIF (with GPS/camera hints), XMP, IPTC, C2PA, COM, and unknown APP segments in JPEG', () => {
    const jpeg = makeJpegFixture();
    const res = scanImageMetadata(jpeg);

    expect(res.format).toBe('jpeg');
    expect(res.clean).toBe(false);

    const labels = res.entries.map((e) => e.label);
    expect(labels).toContain('EXIF (APP1)');
    expect(labels).toContain('XMP metadata (APP1)');
    expect(labels).toContain('C2PA / JUMBF (APP11)');
    expect(labels).toContain('IPTC / Photoshop (APP13)');
    expect(labels).toContain('Unknown application segment (APP15)');
    expect(labels).toContain('JPEG comment (COM)');

    const exifEntry = res.entries.find((e) => e.category === 'exif');
    expect(exifEntry?.detail).toContain('GPS coordinates');
    expect(exifEntry?.detail).toContain('TestCam');
  });

  it('detects Stable Diffusion parameters, ComfyUI workflow, eXIf, caBX, tIME, and text chunks in PNG', () => {
    const png = makePngFixture();
    const res = scanImageMetadata(png);

    expect(res.format).toBe('png');
    expect(res.clean).toBe(false);

    const labels = res.entries.map((e) => e.label);
    expect(labels).toContain('EXIF (eXIf)');
    expect(labels).toContain('C2PA / JUMBF (caBX)');
    expect(labels).toContain('Timestamp (tIME)');
    expect(labels).toContain('Stable Diffusion parameters');
    expect(labels).toContain('ComfyUI workflow');
    expect(labels).toContain('PNG tEXt: Author');
  });

  it('detects EXIF, XMP, C2PA chunks and VP8X flags in WebP', () => {
    const webp = makeWebpFixture();
    const res = scanImageMetadata(webp);

    expect(res.format).toBe('webp');
    expect(res.clean).toBe(false);

    const labels = res.entries.map((e) => e.label);
    expect(labels).toContain('VP8X EXIF flag bit');
    expect(labels).toContain('VP8X XMP flag bit');
    expect(labels).toContain('EXIF (WebP chunk)');
    expect(labels).toContain('XMP metadata (WebP chunk)');
    expect(labels).toContain('C2PA / JUMBF (WebP chunk)');
  });

  it('detects EXIF, XMP, and C2PA items in AVIF ISO BMFF boxes', () => {
    const avif = makeAvifFixture();
    const res = scanImageMetadata(avif);

    expect(res.format).toBe('avif');
    expect(res.clean).toBe(false);

    const categories = res.entries.map((e) => e.category);
    expect(categories).toContain('exif');
    expect(categories).toContain('xmp');
    expect(categories).toContain('c2pa');
  });

  it('handles unknown or truncated bytes safely without throwing', () => {
    expect(detectFormat(new Uint8Array([1, 2, 3]))).toBe('unknown');
    const unknown = scanImageMetadata(new Uint8Array([1, 2, 3, 4]));
    expect(unknown.format).toBe('unknown');
    expect(unknown.parseError).toBeDefined();

    const truncatedJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x50, 0x45]);
    const truncRes = scanImageMetadata(truncatedJpeg);
    expect(truncRes.format).toBe('jpeg');
    expect(truncRes.parseError).toBeDefined();
  });
});
