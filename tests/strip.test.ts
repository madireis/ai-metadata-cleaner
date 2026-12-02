import { describe, expect, it } from 'vitest';
import { scanImageMetadata } from '../src/core/scanner';
import { stripMetadataBytes } from '../src/core/strip';
import {
  makeAvifFixture,
  makeJpegFixture,
  makePngFixture,
  makeWebpFixture,
} from './fixtures';

const ascii = new TextDecoder('latin1');

describe('stripMetadataBytes (Preserve mode)', () => {
  it('strips all metadata from JPEG while keeping APP0 (JFIF), APP2 (ICC), and SOS scan bytes', () => {
    const original = makeJpegFixture();
    const cleaned = stripMetadataBytes(original);
    const after = scanImageMetadata(cleaned);

    expect(after.format).toBe('jpeg');
    expect(after.clean).toBe(true);
    expect(after.entries).toHaveLength(0);

    const text = ascii.decode(cleaned);
    expect(text).toContain('JFIF');
    expect(text).toContain('ICC_PROFILE');
    expect(text).not.toContain('Secret camera note');
    expect(text).not.toContain('Photoshop 3.0');
    expect(text).not.toContain('c2pa-manifest');
    // Stuffed 0xFF 0x00 inside SOS scan data must survive intact
    expect(cleaned.slice(-7)).toEqual(
      new Uint8Array([0x12, 0xff, 0x00, 0x34, 0x56, 0xff, 0xd9]),
    );
  });

  it('strips all metadata chunks from PNG while preserving IHDR, sRGB, IDAT, and IEND', () => {
    const original = makePngFixture();
    const cleaned = stripMetadataBytes(original);
    const after = scanImageMetadata(cleaned);

    expect(after.format).toBe('png');
    expect(after.clean).toBe(true);
    expect(after.entries).toHaveLength(0);

    const text = ascii.decode(cleaned);
    expect(text).toContain('IHDR');
    expect(text).toContain('sRGB');
    expect(text).toContain('IDAT');
    expect(text).toContain('IEND');
    expect(text).not.toContain('parameters');
    expect(text).not.toContain('workflow');
    expect(text).not.toContain('Author');
    expect(text).not.toContain('eXIf');
    expect(text).not.toContain('caBX');
  });

  it('strips EXIF, XMP, and C2PA from WebP, updates RIFF size, and clears VP8X EXIF/XMP bits while keeping ICC/Alpha', () => {
    const original = makeWebpFixture();
    const cleaned = stripMetadataBytes(original);
    const after = scanImageMetadata(cleaned);

    expect(after.format).toBe('webp');
    expect(after.clean).toBe(true);
    expect(after.entries).toHaveLength(0);

    // RIFF header size must equal cleaned.length - 8
    const dv = new DataView(cleaned.buffer, cleaned.byteOffset, cleaned.byteLength);
    expect(dv.getUint32(4, true)).toBe(cleaned.length - 8);

    // VP8X flags at byte 20 (12 header + 8 chunk header): 0x3c & ~0x0c = 0x30 (ICC + Alpha preserved)
    expect(ascii.decode(cleaned.subarray(12, 16))).toBe('VP8X');
    expect(cleaned[20]).toBe(0x30);

    const text = ascii.decode(cleaned);
    expect(text).toContain('ICCP');
    expect(text).toContain('VP8 ');
    expect(text).not.toContain('xmpmeta');
  });

  it('rejects AVIF in byte-level stripper so caller can fall back to Redraw', () => {
    const avif = makeAvifFixture();
    expect(() => stripMetadataBytes(avif)).toThrow(/AVIF/i);
  });
});
