import { describe, expect, it } from 'vitest';
import { buildZipArchive, crc32 } from '../src/core/zip';

describe('buildZipArchive & crc32', () => {
  it('computes standard IEEE 802.3 CRC32 for "123456789"', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it('builds a valid PKZIP archive and deduplicates identical filenames', () => {
    const enc = new TextEncoder();
    const a = enc.encode('alpha-image-bytes');
    const b = enc.encode('beta-image-bytes');

    const zip = buildZipArchive([
      { name: 'photo-clean.jpg', data: a },
      { name: 'photo-clean.jpg', data: b },
    ]);

    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // First local header signature PK\x03\x04
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    // EOCD at end of archive
    const eocdOffset = zip.length - 22;
    expect(dv.getUint32(eocdOffset, true)).toBe(0x06054b50);
    expect(dv.getUint16(eocdOffset + 8, true)).toBe(2);
    expect(dv.getUint16(eocdOffset + 10, true)).toBe(2);

    const text = new TextDecoder('latin1').decode(zip);
    expect(text).toContain('photo-clean.jpg');
    expect(text).toContain('photo-clean (2).jpg');
  });
});
