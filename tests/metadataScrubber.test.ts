import { describe, it, expect } from 'vitest';
import {
  buildPngChunk,
  buildSyntheticTiffExif,
  crc32,
  detectImageFormat,
  injectJpegMetadata,
  inspectImageMetadata,
  scrubImageMetadata,
  verifyPngCrcs,
} from '@/lib/engines/metadataScrubber';

const enc = new TextEncoder();

function createMinimalValidJpeg(): Uint8Array {
  // Minimal structurally valid JPEG: SOI + APP0(JFIF) + SOF0 + SOS + entropy bytes + EOI
  const jfifPayload = new Uint8Array([
    0x4a, 0x46, 0x49, 0x46, 0x00, // JFIF\0
    0x01, 0x01, // v1.1
    0x00, // aspect ratio units
    0x00, 0x01, 0x00, 0x01, // 1x1
    0x00, 0x00, // no thumbnail
  ]);
  const app0 = new Uint8Array([0xff, 0xe0, 0x00, jfifPayload.length + 2, ...jfifPayload]);
  const sof0 = new Uint8Array([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x08, 0x00, 0x08, 0x01, 0x01, 0x11, 0x00]);
  const sos = new Uint8Array([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]);
  // Include a stuffed 0xFF 0x00 inside scan data to test entropy scanning!
  const scanData = new Uint8Array([0x12, 0x34, 0xff, 0x00, 0x56, 0x78, 0xab, 0xcd]);
  const eoi = new Uint8Array([0xff, 0xd9]);

  const out = new Uint8Array(2 + app0.length + sof0.length + sos.length + scanData.length + eoi.length);
  let off = 0;
  out.set([0xff, 0xd8], off); off += 2;
  out.set(app0, off); off += app0.length;
  out.set(sof0, off); off += sof0.length;
  out.set(sos, off); off += sos.length;
  out.set(scanData, off); off += scanData.length;
  out.set(eoi, off);
  return out;
}

function createSyntheticPngWithMetadata(): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array([
    0x00, 0x00, 0x00, 0x02, // width = 2
    0x00, 0x00, 0x00, 0x02, // height = 2
    0x08, // bit depth 8
    0x02, // RGB
    0x00, 0x00, 0x00,
  ]);
  const ihdr = buildPngChunk('IHDR', ihdrData);
  const iccp = buildPngChunk('iCCP', new Uint8Array([...enc.encode('sRGB'), 0, 0, 0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]));
  const textChunk = buildPngChunk('tEXt', new Uint8Array([...enc.encode('Author'), 0, ...enc.encode('Secret Piggy')]));
  const itxtChunk = buildPngChunk(
    'iTXt',
    new Uint8Array([...enc.encode('Comment'), 0, 0, 0, 0, 0, ...enc.encode('Hidden UTF-8 note')])
  );
  const ztxtChunk = buildPngChunk('zTXt', new Uint8Array([...enc.encode('Software'), 0, 0, 0x78, 0x9c, 0x03, 0x00]));
  const tiffExif = buildSyntheticTiffExif({
    make: 'PigCam',
    model: 'OinkOne',
    dateTimeOriginal: '2026:05:01 10:20:30',
    gps: { latitude: 48.8566, longitude: 2.3522 },
  });
  const exifChunk = buildPngChunk('eXIf', tiffExif);
  const timeChunk = buildPngChunk('tIME', new Uint8Array([0x07, 0xea, 0x05, 0x01, 0x0a, 0x14, 0x1e])); // 2026-05-01 10:20:30
  const idat = buildPngChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01]));
  const iend = buildPngChunk('IEND', new Uint8Array(0));

  const chunks = [sig, ihdr, iccp, textChunk, itxtChunk, ztxtChunk, exifChunk, timeChunk, idat, iend];
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function createSyntheticWebpWithMetadata(): Uint8Array {
  const makeChunk = (fourCC: string, payload: Uint8Array): Uint8Array => {
    const pad = payload.length & 1;
    const buf = new Uint8Array(8 + payload.length + pad);
    buf.set(enc.encode(fourCC), 0);
    new DataView(buf.buffer).setUint32(4, payload.length, true);
    buf.set(payload, 8);
    return buf;
  };

  // VP8X flags: ICCP (0x20) | EXIF (0x08) | XMP (0x04) = 0x2c
  const vp8xPayload = new Uint8Array([0x2c, 0, 0, 0, 0x07, 0, 0, 0x07, 0, 0]);
  const iccpPayload = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const vp8Payload = new Uint8Array([0x9d, 0x01, 0x2a, 0x08, 0x00, 0x08, 0x00, 0xde, 0xad, 0xbe, 0xef]);
  const exifPayload = buildSyntheticTiffExif({
    make: 'WebPCam',
    model: 'SnoutShot',
    gps: { latitude: -33.8688, longitude: 151.2093 },
  });
  const xmpPayload = enc.encode(
    '<x:xmpmeta><rdf:RDF><rdf:Description xmp:CreatorTool="PigEdit 3.0" photoshop:City="Sydney"/></rdf:RDF></x:xmpmeta>'
  );

  const chunks = [
    makeChunk('VP8X', vp8xPayload),
    makeChunk('ICCP', iccpPayload),
    makeChunk('VP8 ', vp8Payload),
    makeChunk('EXIF', exifPayload),
    makeChunk('XMP ', xmpPayload),
  ];

  const bodyLen = 4 + chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(8 + bodyLen);
  out.set(enc.encode('RIFF'), 0);
  new DataView(out.buffer).setUint32(4, bodyLen, true);
  out.set(enc.encode('WEBP'), 8);
  let off = 12;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

describe('metadataScrubber engine', () => {
  it('parses JPEG APP1 EXIF/GPS (DMS -> decimal), XMP, COM, Orientation, ICC, and trailing bytes, then scrubs losslessly', () => {
    const baseJpeg = createMinimalValidJpeg();
    const stuffed = injectJpegMetadata(baseJpeg, {
      exif: {
        make: 'PigCam',
        model: 'OinkPhone 16 Pro',
        software: 'SnoutOS 19.2',
        dateTimeOriginal: '2026:07:14 15:42:18',
        artist: 'Barnaby Pig',
        lensModel: '24mm f/1.8',
        orientation: 6,
        gps: { latitude: 37.7749, longitude: -122.4194, altitude: 18.5, dateStamp: '2026:07:14' },
      },
      xmpXml: '<x:xmpmeta><rdf:RDF><rdf:Description xmp:CreatorTool="PigRaw 4.0"/></rdf:RDF></x:xmpmeta>',
      comment: 'Secret barn Wi-Fi: Oink1234',
      iccProfileBytes: new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]),
      trailingBytes: new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02]),
    });

    expect(detectImageFormat(stuffed)).toBe('jpeg');
    const report = inspectImageMetadata(stuffed);
    expect(report.format).toBe('jpeg');
    expect(report.riskLevel).toBe('high');
    expect(report.gps).not.toBeNull();
    expect(report.gps!.latitude).toBeCloseTo(37.7749, 3);
    expect(report.gps!.longitude).toBeCloseTo(-122.4194, 3);
    expect(report.gps!.altitude).toBeCloseTo(18.5, 1);
    expect(report.orientation).toBe(6);
    expect(report.needsUprightBake).toBe(true);
    expect(report.hasIccProfile).toBe(true);
    expect(report.trailingBytes).toBe(6);
    expect(report.summary.cameraSummary).toBe('PigCam OinkPhone 16 Pro');
    expect(report.summary.dateTaken).toBe('2026:07:14 15:42:18');
    expect(report.summary.xmpPresent).toBe(true);
    expect(report.summary.commentCount).toBe(1);

    // Lossless scrub keeping ICC profile
    const resultKeepIcc = scrubImageMetadata(stuffed, { keepIccProfile: true });
    expect(resultKeepIcc.verifiedClean).toBe(true);
    expect(resultKeepIcc.lossless).toBe(true);
    expect(resultKeepIcc.bytesRemoved).toBeGreaterThan(100);
    expect(resultKeepIcc.afterReport.privacyTagCount).toBe(0);
    expect(resultKeepIcc.afterReport.gps).toBeNull();
    expect(resultKeepIcc.afterReport.trailingBytes).toBe(0);
    expect(resultKeepIcc.afterReport.hasIccProfile).toBe(true);

    // Lossless scrub removing ICC profile matches original base JPEG byte-for-byte!
    const resultDropIcc = scrubImageMetadata(stuffed, { keepIccProfile: false });
    expect(resultDropIcc.verifiedClean).toBe(true);
    expect(resultDropIcc.afterReport.hasIccProfile).toBe(false);
    expect(resultDropIcc.bytes).toEqual(baseJpeg);
  });

  it('parses PNG tEXt, iTXt, zTXt, eXIf (with GPS), and tIME, scrubs losslessly, and preserves valid IEEE CRC-32s', () => {
    // Standard CRC-32 check vector: "123456789" -> 0xCBF43926
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);

    const png = createSyntheticPngWithMetadata();
    expect(verifyPngCrcs(png)).toBe(true);

    const report = inspectImageMetadata(png);
    expect(report.format).toBe('png');
    expect(report.gps).not.toBeNull();
    expect(report.gps!.latitude).toBeCloseTo(48.8566, 3);
    expect(report.gps!.longitude).toBeCloseTo(2.3522, 3);
    expect(report.hasIccProfile).toBe(true);
    expect(report.summary.hiddenChunks).toEqual(
      expect.arrayContaining(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'])
    );

    const scrubbed = scrubImageMetadata(png, { keepIccProfile: true });
    expect(scrubbed.verifiedClean).toBe(true);
    expect(scrubbed.bytesRemoved).toBeGreaterThan(80);
    expect(scrubbed.afterReport.privacyTagCount).toBe(0);
    expect(scrubbed.afterReport.hasIccProfile).toBe(true);
    expect(verifyPngCrcs(scrubbed.bytes)).toBe(true);

    const scrubbedNoIcc = scrubImageMetadata(png, { keepIccProfile: false });
    expect(scrubbedNoIcc.verifiedClean).toBe(true);
    expect(scrubbedNoIcc.afterReport.hasIccProfile).toBe(false);
    expect(verifyPngCrcs(scrubbedNoIcc.bytes)).toBe(true);
  });

  it('parses WebP VP8X/EXIF/XMP, strips EXIF & XMP chunks, updates RIFF length & VP8X flags cleanly', () => {
    const webp = createSyntheticWebpWithMetadata();
    expect(detectImageFormat(webp)).toBe('webp');

    const report = inspectImageMetadata(webp);
    expect(report.format).toBe('webp');
    expect(report.gps).not.toBeNull();
    expect(report.gps!.latitude).toBeCloseTo(-33.8688, 3);
    expect(report.gps!.longitude).toBeCloseTo(151.2093, 3);
    expect(report.summary.xmpPresent).toBe(true);
    expect(report.hasIccProfile).toBe(true);

    const scrubbed = scrubImageMetadata(webp, { keepIccProfile: true });
    expect(scrubbed.verifiedClean).toBe(true);
    expect(scrubbed.bytesRemoved).toBeGreaterThan(80);
    expect(scrubbed.afterReport.privacyTagCount).toBe(0);
    expect(scrubbed.afterReport.gps).toBeNull();
    expect(scrubbed.afterReport.hasIccProfile).toBe(true);

    // Check RIFF header declared size matches exact scrubbed byte length - 8
    const riffSize = new DataView(scrubbed.bytes.buffer, scrubbed.bytes.byteOffset).getUint32(4, true);
    expect(riffSize).toBe(scrubbed.bytes.length - 8);

    // Check VP8X flags cleared EXIF (0x08) and XMP (0x04) while keeping ICCP (0x20)
    // VP8X starts right at offset 12, flags byte is at 12 + 8 = 20
    expect(scrubbed.bytes[20] & 0x08).toBe(0);
    expect(scrubbed.bytes[20] & 0x04).toBe(0);
    expect(scrubbed.bytes[20] & 0x20).toBe(0x20);
  });

  it('parses and scrubs JPEG APP13 IPTC metadata and big-endian MM TIFF EXIF', () => {
    const baseJpeg = createMinimalValidJpeg();
    // Build a minimal big-endian ('MM') TIFF EXIF segment containing Make = "Nikon\0"
    const mmTiff = new Uint8Array(40);
    const dv = new DataView(mmTiff.buffer);
    mmTiff[0] = 0x4d; mmTiff[1] = 0x4d; // 'MM' big-endian
    dv.setUint16(2, 42, false);
    dv.setUint32(4, 8, false); // IFD0 at offset 8
    dv.setUint16(8, 1, false); // 1 entry
    dv.setUint16(10, 0x010f, false); // Make
    dv.setUint16(12, 2, false); // ASCII
    dv.setUint32(14, 6, false); // 6 bytes
    dv.setUint32(18, 26, false); // value offset 26
    dv.setUint32(22, 0, false); // next IFD
    mmTiff.set(enc.encode('Nikon\0'), 26);

    const exifPayload = new Uint8Array(6 + mmTiff.length);
    exifPayload.set(enc.encode('Exif\0\0'), 0);
    exifPayload.set(mmTiff, 6);
    const app1 = new Uint8Array(4 + exifPayload.length);
    app1[0] = 0xff; app1[1] = 0xe1;
    app1[2] = ((exifPayload.length + 2) >> 8) & 0xff;
    app1[3] = (exifPayload.length + 2) & 0xff;
    app1.set(exifPayload, 4);

    // Build APP13 IPTC segment with City (dataset 90) = "Tokyo"
    const cityBytes = enc.encode('Tokyo');
    const iptcPayload = new Uint8Array([
      ...enc.encode('Photoshop 3.0\0'),
      0x1c, 0x02, 90, 0x00, cityBytes.length,
      ...cityBytes,
    ]);
    const app13 = new Uint8Array(4 + iptcPayload.length);
    app13[0] = 0xff; app13[1] = 0xed;
    app13[2] = ((iptcPayload.length + 2) >> 8) & 0xff;
    app13[3] = (iptcPayload.length + 2) & 0xff;
    app13.set(iptcPayload, 4);

    const combined = new Uint8Array(2 + app1.length + app13.length + (baseJpeg.length - 2));
    let off = 0;
    combined.set(baseJpeg.subarray(0, 2), off); off += 2;
    combined.set(app1, off); off += app1.length;
    combined.set(app13, off); off += app13.length;
    combined.set(baseJpeg.subarray(2), off);

    const report = inspectImageMetadata(combined);
    expect(report.summary.cameraSummary).toBe('Nikon');
    expect(report.summary.iptcPresent).toBe(true);
    expect(report.entries.some((e) => e.label === 'IPTC City' && e.value === 'Tokyo')).toBe(true);

    const scrubbed = scrubImageMetadata(combined);
    expect(scrubbed.verifiedClean).toBe(true);
    expect(scrubbed.bytes).toEqual(baseJpeg);
  });
});
