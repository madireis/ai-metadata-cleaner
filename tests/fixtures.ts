const enc = new TextEncoder();

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const len = payload.length + 2;
  const out = new Uint8Array(2 + len);
  out[0] = 0xff;
  out[1] = marker;
  out[2] = (len >>> 8) & 0xff;
  out[3] = len & 0xff;
  out.set(payload, 4);
  return out;
}

function buildMinimalExifTiffWithGpsAndCamera(): Uint8Array {
  // Little-endian TIFF header + IFD0 with Make (0x010f) and GPSInfoIFD (0x8825)
  const makeStr = enc.encode('TestCam\0');
  const ifd0Offset = 8;
  const entryCount = 2;
  const nextIfdOffset = ifd0Offset + 2 + entryCount * 12 + 4;
  const makeOffset = nextIfdOffset;

  const tiff = new Uint8Array(makeOffset + makeStr.length);
  const dv = new DataView(tiff.buffer);
  // "II" + 42 + offset 8
  tiff[0] = 0x49;
  tiff[1] = 0x49;
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifd0Offset, true);

  dv.setUint16(ifd0Offset, entryCount, true);
  // Entry 0: Make (0x010f), ASCII (2), count 8, offset makeOffset
  dv.setUint16(ifd0Offset + 2, 0x010f, true);
  dv.setUint16(ifd0Offset + 4, 2, true);
  dv.setUint32(ifd0Offset + 6, makeStr.length, true);
  dv.setUint32(ifd0Offset + 10, makeOffset, true);

  // Entry 1: GPSInfoIFDPointer (0x8825), LONG (4), count 1, dummy pointer 100
  dv.setUint16(ifd0Offset + 14, 0x8825, true);
  dv.setUint16(ifd0Offset + 16, 4, true);
  dv.setUint32(ifd0Offset + 18, 1, true);
  dv.setUint32(ifd0Offset + 22, 100, true);

  dv.setUint32(ifd0Offset + 2 + entryCount * 12, 0, true);
  tiff.set(makeStr, makeOffset);
  return tiff;
}

export function makeJpegFixture(): Uint8Array {
  const soi = new Uint8Array([0xff, 0xd8]);
  const app0 = jpegSegment(0xe0, enc.encode('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'));
  const app1Exif = jpegSegment(
    0xe1,
    concat([enc.encode('Exif\0\0'), buildMinimalExifTiffWithGpsAndCamera()]),
  );
  const app1Xmp = jpegSegment(
    0xe1,
    enc.encode('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>'),
  );
  const app2Icc = jpegSegment(0xe2, enc.encode('ICC_PROFILE\0\x01\x01iccdata'));
  const app11C2pa = jpegSegment(0xeb, enc.encode('JP\0\0jumbc2pa-manifest'));
  const app13Iptc = jpegSegment(0xed, enc.encode('Photoshop 3.0\x008BIM'));
  const app15Unknown = jpegSegment(0xef, enc.encode('VENDOR_BLOB'));
  const com = jpegSegment(0xfe, enc.encode('Secret camera note'));

  // Minimal SOS header + entropy scan containing stuffed 0xFF 0x00 + EOI
  const sos = jpegSegment(0xda, new Uint8Array([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]));
  const scanData = new Uint8Array([0x12, 0xff, 0x00, 0x34, 0x56]);
  const eoi = new Uint8Array([0xff, 0xd9]);

  return concat([
    soi,
    app0,
    app1Exif,
    app1Xmp,
    app2Icc,
    app11C2pa,
    app13Iptc,
    app15Unknown,
    com,
    sos,
    scanData,
    eoi,
  ]);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  out.set(enc.encode(type), 4);
  out.set(data, 8);
  // Dummy CRC (validates chunk framing in parser/stripper)
  dv.setUint32(8 + data.length, 0xdeadbeef, false);
  return out;
}

export function makePngFixture(): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = pngChunk('IHDR', new Uint8Array(13));
  const srgb = pngChunk('sRGB', new Uint8Array([0]));
  const exif = pngChunk('eXIf', buildMinimalExifTiffWithGpsAndCamera());
  const cabx = pngChunk('caBX', enc.encode('c2pa-png'));
  const time = pngChunk('tIME', new Uint8Array([0x07, 0xea, 12, 2, 10, 0, 0]));
  const sdText = pngChunk(
    'tEXt',
    enc.encode('parameters\0masterpiece, steps: 20, seed: 42'),
  );
  const comfyText = pngChunk(
    'iTXt',
    enc.encode('workflow\0\0\0\0\0{"nodes":[]}'),
  );
  const authorText = pngChunk('tEXt', enc.encode('Author\0Alice'));
  const idat = pngChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]));
  const iend = pngChunk('IEND', new Uint8Array(0));

  return concat([
    sig,
    ihdr,
    srgb,
    exif,
    cabx,
    time,
    sdText,
    comfyText,
    authorText,
    idat,
    iend,
  ]);
}

function webpChunk(fourCC: string, payload: Uint8Array): Uint8Array {
  const pad = payload.length % 2;
  const out = new Uint8Array(8 + payload.length + pad);
  const dv = new DataView(out.buffer);
  out.set(enc.encode(fourCC), 0);
  dv.setUint32(4, payload.length, true);
  out.set(payload, 8);
  return out;
}

export function makeWebpFixture(): Uint8Array {
  // VP8X with ICC (0x20) + Alpha (0x10) + EXIF (0x08) + XMP (0x04) = 0x3c
  const vp8xPayload = new Uint8Array(10);
  vp8xPayload[0] = 0x3c;
  const vp8x = webpChunk('VP8X', vp8xPayload);
  const iccp = webpChunk('ICCP', new Uint8Array([1, 2, 3, 4]));
  const vp8 = webpChunk('VP8 ', new Uint8Array([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a]));
  // Odd-length EXIF chunk to test RIFF even-padding handling
  const exif = webpChunk('EXIF', concat([enc.encode('Exif\0\0'), new Uint8Array([1, 2, 3])]));
  const xmp = webpChunk('XMP ', enc.encode('<x:xmpmeta/>'));
  const c2pa = webpChunk('C2PA', enc.encode('jumb'));

  const body = concat([vp8x, iccp, vp8, exif, xmp, c2pa]);
  const header = new Uint8Array(12);
  const dv = new DataView(header.buffer);
  header.set(enc.encode('RIFF'), 0);
  dv.setUint32(4, 4 + body.length, true);
  header.set(enc.encode('WEBP'), 8);
  return concat([header, body]);
}

function bmffBox(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, out.length, false);
  out.set(enc.encode(type), 4);
  out.set(body, 8);
  return out;
}

export function makeAvifFixture(): Uint8Array {
  const ftyp = bmffBox('ftyp', enc.encode('avif\0\0\0\0avifmif1'));
  const infeExif = bmffBox('infe', new Uint8Array([2, 0, 0, 0, 0, 1, 0, 0, ...enc.encode('Exif\0')]));
  const infeXmp = bmffBox(
    'infe',
    new Uint8Array([2, 0, 0, 0, 0, 2, 0, 0, ...enc.encode('mime\0\0application/rdf+xml\0')]),
  );
  const iinf = bmffBox('iinf', concat([new Uint8Array([0, 0, 0, 0, 0, 2]), infeExif, infeXmp]));
  const meta = bmffBox('meta', concat([new Uint8Array([0, 0, 0, 0]), iinf]));
  const c2pa = bmffBox('c2pa', enc.encode('manifest'));
  return concat([ftyp, meta, c2pa]);
}
