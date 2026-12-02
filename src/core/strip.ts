import { detectFormat } from './scanner';

const PNG_REMOVED_CHUNKS = new Set([
  'tEXt',
  'iTXt',
  'zTXt',
  'eXIf',
  'caBX',
  'tIME',
]);

const WEBP_REMOVED_CHUNKS = new Set(['EXIF', 'XMP ', 'C2PA']);

function concatSlices(slices: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const s of slices) total += s.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const s of slices) {
    out.set(s, pos);
    pos += s.length;
  }
  return out;
}

/**
 * Byte-level JPEG metadata removal (FR-6):
 * Removes APP1 (EXIF, XMP), APP3..APP15 (including APP11 C2PA/JUMBF and APP13 IPTC), and COM.
 * Keeps APP0 (JFIF), APP2 (ICC profile), and all image scan/table segments intact.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('File header is not a valid JPEG SOI marker.');
  }

  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      throw new Error('Malformed JPEG structure: expected marker prefix.');
    }

    const markerStart = offset;
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset];
    offset++;

    if (marker === 0xd9) {
      parts.push(new Uint8Array([0xff, 0xd9]));
      break;
    }

    if (
      marker === 0x00 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7) ||
      marker === 0xd8
    ) {
      parts.push(bytes.subarray(markerStart, offset));
      continue;
    }

    if (offset + 2 > bytes.length) {
      throw new Error('Truncated JPEG segment header.');
    }

    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > bytes.length) {
      throw new Error('Invalid JPEG segment length.');
    }

    const segmentEnd = offset + segLen;

    const shouldStrip =
      marker === 0xe1 ||
      marker === 0xfe ||
      (marker >= 0xe3 && marker <= 0xef);

    if (!shouldStrip) {
      parts.push(new Uint8Array([0xff, marker]), bytes.subarray(offset, segmentEnd));
    }

    offset = segmentEnd;

    if (marker === 0xda) {
      const scanStart = offset;
      while (offset < bytes.length - 1) {
        if (bytes[offset] === 0xff) {
          const next = bytes[offset + 1];
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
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
      if (offset > scanStart) {
        parts.push(bytes.subarray(scanStart, offset));
      }
    }
  }

  return concatSlices(parts);
}

/**
 * Byte-level PNG metadata removal (FR-6):
 * Removes tEXt, iTXt, zTXt, eXIf, caBX, and tIME chunks while preserving pixel IDAT and color chunks.
 */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8) {
    throw new Error('File is too small to be a valid PNG.');
  }

  const ascii = new TextDecoder('latin1');
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const length =
      ((bytes[offset] << 24) >>> 0) +
      (bytes[offset + 1] << 16) +
      (bytes[offset + 2] << 8) +
      bytes[offset + 3];
    const type = ascii.decode(bytes.subarray(offset + 4, offset + 8));
    const chunkEnd = offset + 12 + length;

    if (chunkEnd > bytes.length) {
      throw new Error(`Truncated PNG ${type} chunk.`);
    }

    if (!PNG_REMOVED_CHUNKS.has(type)) {
      parts.push(bytes.subarray(offset, chunkEnd));
    }

    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  return concatSlices(parts);
}

/**
 * Byte-level WebP metadata removal (FR-6):
 * Removes EXIF, "XMP ", and C2PA chunks, updates RIFF size, and clears EXIF/XMP flags in VP8X.
 */
export function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12) {
    throw new Error('File is too small to be a valid WebP.');
  }

  const ascii = new TextDecoder('latin1');
  const chunks: Uint8Array[] = [];
  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const fourCC = ascii.decode(bytes.subarray(offset, offset + 4));
    const chunkSize =
      bytes[offset + 4] +
      (bytes[offset + 5] << 8) +
      (bytes[offset + 6] << 16) +
      ((bytes[offset + 7] << 24) >>> 0);
    const pad = chunkSize % 2;
    const chunkEnd = offset + 8 + chunkSize + pad;

    if (offset + 8 + chunkSize > bytes.length) {
      throw new Error(`Truncated WebP ${fourCC} chunk.`);
    }

    if (!WEBP_REMOVED_CHUNKS.has(fourCC)) {
      const slice = bytes.subarray(offset, Math.min(chunkEnd, bytes.length));
      if (fourCC === 'VP8X' && chunkSize >= 1) {
        const copy = new Uint8Array(slice);
        // Clear EXIF (0x08) and XMP (0x04) flag bits in VP8X header byte 0
        copy[8] = copy[8] & ~0x0c;
        chunks.push(copy);
      } else if (slice.length < 8 + chunkSize + pad) {
        const padded = new Uint8Array(8 + chunkSize + pad);
        padded.set(slice, 0);
        chunks.push(padded);
      } else {
        chunks.push(slice);
      }
    }

    offset = chunkEnd;
  }

  const body = concatSlices(chunks);
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.subarray(0, 4), 0); // "RIFF"
  const riffSize = 4 + body.length;
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >>> 8) & 0xff;
  out[6] = (riffSize >>> 16) & 0xff;
  out[7] = (riffSize >>> 24) & 0xff;
  out.set(bytes.subarray(8, 12), 8); // "WEBP"
  out.set(body, 12);

  return out;
}

export function stripMetadataBytes(bytes: Uint8Array): Uint8Array {
  const format = detectFormat(bytes);
  switch (format) {
    case 'jpeg':
      return stripJpegMetadata(bytes);
    case 'png':
      return stripPngMetadata(bytes);
    case 'webp':
      return stripWebpMetadata(bytes);
    case 'avif':
      throw new Error('AVIF byte-level stripping is not supported.');
    default:
      throw new Error('Unsupported or unrecognized image format.');
  }
}
