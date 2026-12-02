import type { MetadataEntry, ScanResult } from './types';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const asciiDecoder = new TextDecoder('latin1');
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  const end = Math.min(bytes.length, start + length);
  if (start >= end) return '';
  return asciiDecoder.decode(bytes.subarray(start, end));
}

function sanitizeText(value: string, maxLen = 96): string {
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

function startsWithAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function readU16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] +
    (bytes[offset + 1] << 8) +
    (bytes[offset + 2] << 16) +
    ((bytes[offset + 3] << 24) >>> 0)
  );
}

function readU16Tiff(bytes: Uint8Array, offset: number, le: boolean): number {
  if (offset + 2 > bytes.length) return 0;
  return le
    ? bytes[offset] | (bytes[offset + 1] << 8)
    : (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32Tiff(bytes: Uint8Array, offset: number, le: boolean): number {
  if (offset + 4 > bytes.length) return 0;
  return le ? readU32LE(bytes, offset) : readU32BE(bytes, offset);
}

/**
 * Lightweight, safe TIFF IFD inspector for EXIF blocks (v1.1 field-level hints).
 * Only checks tag IDs and short ASCII fields; never throws on malformed offsets.
 */
function summarizeExifTiff(tiff: Uint8Array): string {
  if (tiff.length < 8) return 'possibly GPS, camera, timestamps';

  const order = readAscii(tiff, 0, 2);
  const le = order === 'II';
  if (!le && order !== 'MM') return 'possibly GPS, camera, timestamps';

  if (readU16Tiff(tiff, 2, le) !== 42) return 'possibly GPS, camera, timestamps';

  const ifd0Rel = readU32Tiff(tiff, 4, le);
  const tagsFound: string[] = [];
  let hasGps = false;
  let make = '';
  let model = '';
  let hasTimestamp = false;
  let exifIfdRel = 0;

  const readAsciiValue = (entryOffset: number, count: number): string => {
    if (count <= 0 || count > 128) return '';
    const dataOffset =
      count <= 4 ? entryOffset + 8 : readU32Tiff(tiff, entryOffset + 8, le);
    if (dataOffset + count > tiff.length) return '';
    const raw = readAscii(tiff, dataOffset, count).replace(/\0+$/, '');
    return sanitizeText(raw, 40);
  };

  if (ifd0Rel >= 8 && ifd0Rel + 2 <= tiff.length) {
    const count = Math.min(readU16Tiff(tiff, ifd0Rel, le), 256);
    for (let i = 0; i < count; i++) {
      const entry = ifd0Rel + 2 + i * 12;
      if (entry + 12 > tiff.length) break;
      const tag = readU16Tiff(tiff, entry, le);
      const valCount = readU32Tiff(tiff, entry + 4, le);
      if (tag === 0x010f) make = readAsciiValue(entry, valCount);
      else if (tag === 0x0110) model = readAsciiValue(entry, valCount);
      else if (tag === 0x0132) hasTimestamp = true;
      else if (tag === 0x8769) exifIfdRel = readU32Tiff(tiff, entry + 8, le);
      else if (tag === 0x8825) hasGps = true;
      else if (tag === 0x0112) tagsFound.push('orientation');
    }
  }

  if (exifIfdRel >= 8 && exifIfdRel + 2 <= tiff.length) {
    const count = Math.min(readU16Tiff(tiff, exifIfdRel, le), 256);
    for (let i = 0; i < count; i++) {
      const entry = exifIfdRel + 2 + i * 12;
      if (entry + 12 > tiff.length) break;
      const tag = readU16Tiff(tiff, entry, le);
      if (tag === 0x9003 || tag === 0x9004) hasTimestamp = true;
      else if (tag === 0xa431 || tag === 0xa435) tagsFound.push('serial/lens');
    }
  }

  const parts: string[] = [];
  if (hasGps) parts.push('GPS coordinates');
  if (make || model) {
    const cam = [make, model].filter(Boolean).join(' ');
    parts.push(`camera: ${cam}`);
  }
  if (hasTimestamp) parts.push('timestamps');
  for (const extra of tagsFound) {
    if (!parts.includes(extra)) parts.push(extra);
  }

  return parts.length > 0 ? parts.join(', ') : 'possibly GPS, camera, timestamps';
}

export function detectFormat(
  bytes: Uint8Array,
): 'jpeg' | 'png' | 'webp' | 'avif' | 'unknown' {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'jpeg';
  }
  if (
    bytes.length >= 8 &&
    PNG_SIG.every((b, idx) => bytes[idx] === b)
  ) {
    return 'png';
  }
  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 4) === 'WEBP'
  ) {
    return 'webp';
  }
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    const brand = readAscii(bytes, 8, 4);
    if (
      brand === 'avif' ||
      brand === 'avis' ||
      brand === 'mif1' ||
      brand === 'msf1' ||
      brand === 'heic'
    ) {
      return 'avif';
    }
  }
  return 'unknown';
}

function scanJpeg(bytes: Uint8Array): ScanResult {
  const entries: MetadataEntry[] = [];
  let offset = 2;
  let idx = 0;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return {
        format: 'jpeg',
        entries,
        clean: entries.length === 0,
        parseError: 'Malformed JPEG marker alignment.',
      };
    }

    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset];
    offset++;

    if (marker === 0xd9) {
      break;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xd8) {
      continue;
    }

    if (offset + 2 > bytes.length) {
      return {
        format: 'jpeg',
        entries,
        clean: entries.length === 0,
        parseError: 'Truncated JPEG segment length.',
      };
    }

    const segLen = readU16BE(bytes, offset);
    if (segLen < 2 || offset + segLen > bytes.length) {
      return {
        format: 'jpeg',
        entries,
        clean: entries.length === 0,
        parseError: 'Invalid JPEG segment length.',
      };
    }

    const payloadStart = offset + 2;
    const payloadEnd = offset + segLen;
    const payload = bytes.subarray(payloadStart, payloadEnd);
    const id = `jpeg-${idx++}`;

    if (marker === 0xe1) {
      if (startsWithAscii(payload, 0, 'Exif\0\0')) {
        entries.push({
          id,
          category: 'exif',
          label: 'EXIF (APP1)',
          detail: summarizeExifTiff(payload.subarray(6)),
          byteSize: segLen + 2,
        });
      } else if (
        startsWithAscii(payload, 0, 'http://ns.adobe.com/xap/1.0/\0') ||
        startsWithAscii(payload, 0, 'http://ns.adobe.com/xmp/extension/\0')
      ) {
        entries.push({
          id,
          category: 'xmp',
          label: 'XMP metadata (APP1)',
          detail: 'Adobe XMP packet',
          byteSize: segLen + 2,
        });
      } else {
        entries.push({
          id,
          category: 'unknown',
          label: 'APP1 application segment',
          detail: sanitizeText(readAscii(payload, 0, 24)) || 'unclassified payload',
          byteSize: segLen + 2,
        });
      }
    } else if (marker === 0xfe) {
      const commentPreview = sanitizeText(utf8Decoder.decode(payload), 64);
      entries.push({
        id,
        category: 'comment',
        label: 'JPEG comment (COM)',
        detail: commentPreview || `${payload.length} bytes`,
        byteSize: segLen + 2,
      });
    } else if (marker >= 0xe3 && marker <= 0xef) {
      const appNum = marker - 0xe0;
      if (marker === 0xed && startsWithAscii(payload, 0, 'Photoshop 3.0\0')) {
        entries.push({
          id,
          category: 'iptc',
          label: 'IPTC / Photoshop (APP13)',
          detail: 'Photoshop IRB / IPTC profile',
          byteSize: segLen + 2,
        });
      } else if (
        marker === 0xeb &&
        (startsWithAscii(payload, 0, 'JP') ||
          asciiDecoder.decode(payload.subarray(0, 32)).includes('jumb') ||
          asciiDecoder.decode(payload.subarray(0, 32)).includes('c2pa'))
      ) {
        entries.push({
          id,
          category: 'c2pa',
          label: 'C2PA / JUMBF (APP11)',
          detail: 'Content Credentials provenance',
          byteSize: segLen + 2,
        });
      } else {
        entries.push({
          id,
          category: 'unknown',
          label: `Unknown application segment (APP${appNum})`,
          detail: `${payload.length} bytes`,
          byteSize: segLen + 2,
        });
      }
    }

    offset = payloadEnd;

    // SOS (0xDA) starts entropy-coded scan data until next non-stuffed, non-RST marker
    if (marker === 0xda) {
      while (offset < bytes.length - 1) {
        if (bytes[offset] === 0xff) {
          const next = bytes[offset + 1];
          if (next === 0x00) {
            offset += 2;
            continue;
          }
          if (next >= 0xd0 && next <= 0xd7) {
            offset += 2;
            continue;
          }
          if (next === 0xff) {
            offset += 1;
            continue;
          }
          break;
        }
        offset++;
      }
    }
  }

  return {
    format: 'jpeg',
    entries,
    clean: entries.length === 0,
  };
}

function parsePngKeyword(payload: Uint8Array): string {
  const zeroIdx = payload.indexOf(0);
  const end = zeroIdx === -1 ? Math.min(payload.length, 79) : Math.min(zeroIdx, 79);
  return sanitizeText(readAscii(payload, 0, end), 79);
}

function scanPng(bytes: Uint8Array): ScanResult {
  const entries: MetadataEntry[] = [];
  let offset = 8;
  let idx = 0;

  while (offset + 12 <= bytes.length) {
    const length = readU32BE(bytes, offset);
    const type = readAscii(bytes, offset + 4, 4);
    const payloadStart = offset + 8;
    const payloadEnd = payloadStart + length;

    if (payloadEnd + 4 > bytes.length) {
      return {
        format: 'png',
        entries,
        clean: entries.length === 0,
        parseError: `Truncated PNG ${sanitizeText(type, 8)} chunk.`,
      };
    }

    const payload = bytes.subarray(payloadStart, payloadEnd);
    const id = `png-${idx++}`;

    if (type === 'eXIf') {
      entries.push({
        id,
        category: 'exif',
        label: 'EXIF (eXIf)',
        detail: summarizeExifTiff(payload),
        byteSize: length + 12,
      });
    } else if (type === 'caBX') {
      entries.push({
        id,
        category: 'c2pa',
        label: 'C2PA / JUMBF (caBX)',
        detail: 'Content Credentials provenance',
        byteSize: length + 12,
      });
    } else if (type === 'tIME') {
      let detail = 'last-modification timestamp';
      if (payload.length === 7) {
        const year = readU16BE(payload, 0);
        const month = String(payload[2]).padStart(2, '0');
        const day = String(payload[3]).padStart(2, '0');
        detail = `${year}-${month}-${day}`;
      }
      entries.push({
        id,
        category: 'time',
        label: 'Timestamp (tIME)',
        detail,
        byteSize: length + 12,
      });
    } else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
      const keyword = parsePngKeyword(payload) || '(unnamed)';
      const lower = keyword.toLowerCase();

      if (lower === 'parameters') {
        entries.push({
          id,
          category: 'ai',
          label: 'Stable Diffusion parameters',
          detail: `PNG ${type} keyword "parameters"`,
          byteSize: length + 12,
        });
      } else if (lower === 'prompt' || lower === 'workflow') {
        entries.push({
          id,
          category: 'ai',
          label: `ComfyUI ${lower}`,
          detail: `PNG ${type} keyword "${keyword}"`,
          byteSize: length + 12,
        });
      } else if (lower === 'xml:com.adobe.xmp') {
        entries.push({
          id,
          category: 'xmp',
          label: 'XMP metadata (iTXt)',
          detail: 'XML:com.adobe.xmp',
          byteSize: length + 12,
        });
      } else {
        entries.push({
          id,
          category: 'text',
          label: `PNG ${type}: ${keyword}`,
          detail: `${length} bytes`,
          byteSize: length + 12,
        });
      }
    }

    offset = payloadEnd + 4;
    if (type === 'IEND') break;
  }

  return {
    format: 'png',
    entries,
    clean: entries.length === 0,
  };
}

function scanWebp(bytes: Uint8Array): ScanResult {
  const entries: MetadataEntry[] = [];
  let offset = 12;
  let idx = 0;

  while (offset + 8 <= bytes.length) {
    const fourCC = readAscii(bytes, offset, 4);
    const chunkSize = readU32LE(bytes, offset + 4);
    const payloadStart = offset + 8;
    const payloadEnd = payloadStart + chunkSize;

    if (payloadEnd > bytes.length) {
      return {
        format: 'webp',
        entries,
        clean: entries.length === 0,
        parseError: `Truncated WebP ${sanitizeText(fourCC, 8)} chunk.`,
      };
    }

    const payload = bytes.subarray(payloadStart, payloadEnd);
    const id = `webp-${idx++}`;

    if (fourCC === 'EXIF') {
      const tiffSlice = startsWithAscii(payload, 0, 'Exif\0\0')
        ? payload.subarray(6)
        : payload;
      entries.push({
        id,
        category: 'exif',
        label: 'EXIF (WebP chunk)',
        detail: summarizeExifTiff(tiffSlice),
        byteSize: chunkSize + 8,
      });
    } else if (fourCC === 'XMP ') {
      entries.push({
        id,
        category: 'xmp',
        label: 'XMP metadata (WebP chunk)',
        detail: 'Adobe XMP packet',
        byteSize: chunkSize + 8,
      });
    } else if (fourCC === 'C2PA') {
      entries.push({
        id,
        category: 'c2pa',
        label: 'C2PA / JUMBF (WebP chunk)',
        detail: 'Content Credentials provenance',
        byteSize: chunkSize + 8,
      });
    } else if (fourCC === 'VP8X' && payload.length >= 1) {
      const flags = payload[0];
      if ((flags & 0x08) !== 0) {
        entries.push({
          id: `${id}-flag-exif`,
          category: 'exif',
          label: 'VP8X EXIF flag bit',
          detail: 'header flag indicates EXIF',
        });
      }
      if ((flags & 0x04) !== 0) {
        entries.push({
          id: `${id}-flag-xmp`,
          category: 'xmp',
          label: 'VP8X XMP flag bit',
          detail: 'header flag indicates XMP',
        });
      }
    }

    offset = payloadEnd + (chunkSize % 2);
  }

  return {
    format: 'webp',
    entries,
    clean: entries.length === 0,
  };
}

function scanAvif(bytes: Uint8Array): ScanResult {
  const entries: MetadataEntry[] = [];
  let idx = 0;

  const walkBoxes = (start: number, end: number, depth: number): void => {
    if (depth > 5) return;
    let offset = start;
    while (offset + 8 <= end) {
      const size32 = readU32BE(bytes, offset);
      const type = readAscii(bytes, offset + 4, 4);
      let headerSize = 8;
      let boxSize = size32;

      if (size32 === 1) {
        if (offset + 16 > end) break;
        headerSize = 16;
        // Upper 32 bits ignored unless huge; clamp safely
        const hi = readU32BE(bytes, offset + 8);
        const lo = readU32BE(bytes, offset + 12);
        boxSize = hi > 0 ? end - offset : lo;
      } else if (size32 === 0) {
        boxSize = end - offset;
      }

      if (boxSize < headerSize || offset + boxSize > end) break;

      const bodyStart = offset + headerSize;
      const bodyEnd = offset + boxSize;

      if (type === 'meta' && bodyStart + 4 <= bodyEnd) {
        walkBoxes(bodyStart + 4, bodyEnd, depth + 1);
      } else if (type === 'iinf' && bodyStart + 6 <= bodyEnd) {
        const version = bytes[bodyStart];
        const subStart = version === 0 ? bodyStart + 6 : bodyStart + 8;
        walkBoxes(subStart, bodyEnd, depth + 1);
      } else if (type === 'infe' && bodyStart + 8 <= bodyEnd) {
        const sliceText = sanitizeText(
          asciiDecoder.decode(bytes.subarray(bodyStart, Math.min(bodyEnd, bodyStart + 96))),
          80,
        );
        if (sliceText.includes('Exif')) {
          entries.push({
            id: `avif-${idx++}`,
            category: 'exif',
            label: 'EXIF (AVIF item)',
            detail: 'ISO BMFF Exif metadata item',
          });
        } else if (
          sliceText.includes('application/rdf+xml') ||
          sliceText.includes('XMP')
        ) {
          entries.push({
            id: `avif-${idx++}`,
            category: 'xmp',
            label: 'XMP metadata (AVIF item)',
            detail: 'application/rdf+xml',
          });
        } else if (sliceText.includes('c2pa') || sliceText.includes('jumb')) {
          entries.push({
            id: `avif-${idx++}`,
            category: 'c2pa',
            label: 'C2PA / JUMBF (AVIF item)',
            detail: 'Content Credentials provenance',
          });
        }
      } else if (type === 'jumb' || type === 'c2pa') {
        entries.push({
          id: `avif-${idx++}`,
          category: 'c2pa',
          label: `C2PA / JUMBF (${type} box)`,
          detail: 'Content Credentials provenance',
          byteSize: boxSize,
        });
      } else if (type === 'uuid') {
        const preview = sanitizeText(
          asciiDecoder.decode(bytes.subarray(bodyStart, Math.min(bodyEnd, bodyStart + 64))),
          48,
        );
        if (preview.includes('XMP') || preview.includes('Be7')) {
          entries.push({
            id: `avif-${idx++}`,
            category: 'xmp',
            label: 'XMP (UUID box)',
            byteSize: boxSize,
          });
        }
      }

      offset += boxSize;
    }
  };

  walkBoxes(0, bytes.length, 0);

  return {
    format: 'avif',
    entries,
    clean: entries.length === 0,
  };
}

/**
 * Shared metadata scanner used for both original inputs and cleaned outputs (FR-8, FR-9, FR-10).
 */
export function scanImageMetadata(bytes: Uint8Array): ScanResult {
  const format = detectFormat(bytes);
  switch (format) {
    case 'jpeg':
      return scanJpeg(bytes);
    case 'png':
      return scanPng(bytes);
    case 'webp':
      return scanWebp(bytes);
    case 'avif':
      return scanAvif(bytes);
    default:
      return {
        format: 'unknown',
        entries: [],
        clean: true,
        parseError: 'Unrecognized image container signature.',
      };
  }
}
