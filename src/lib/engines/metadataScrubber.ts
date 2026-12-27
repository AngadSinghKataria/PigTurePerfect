export type ImageContainerFormat = 'jpeg' | 'png' | 'webp' | 'unknown';

export type MetadataCategory =
  | 'gps'
  | 'camera'
  | 'timestamp'
  | 'software'
  | 'xmp'
  | 'iptc'
  | 'comment'
  | 'icc'
  | 'trailing'
  | 'other';

export interface GpsCoordinates {
  latitude: number;
  longitude: number;
  altitude?: number;
  latRef: 'N' | 'S';
  lonRef: 'E' | 'W';
  dateStamp?: string;
  timeStamp?: string;
}

export interface MetadataEntry {
  id: string;
  source: string;
  category: MetadataCategory;
  label: string;
  value: string;
  sensitive: boolean;
  byteLength?: number;
}

export interface MetadataReport {
  format: ImageContainerFormat;
  fileSize: number;
  gps: GpsCoordinates | null;
  orientation: number | null;
  needsUprightBake: boolean;
  hasIccProfile: boolean;
  trailingBytes: number;
  entries: MetadataEntry[];
  privacyTagCount: number;
  riskLevel: 'high' | 'medium' | 'low' | 'clean';
  summary: {
    hasGps: boolean;
    cameraSummary: string | null;
    dateTaken: string | null;
    software: string | null;
    commentCount: number;
    xmpPresent: boolean;
    iptcPresent: boolean;
    hiddenChunks: string[];
  };
}

export interface ScrubOptions {
  /** Keep ICC color profile (`APP2` in JPEG, `iCCP` in PNG, `ICCP` in WebP). Default: true. */
  keepIccProfile?: boolean;
}

export interface ScrubResult {
  bytes: Uint8Array;
  format: ImageContainerFormat;
  originalSize: number;
  scrubbedSize: number;
  bytesRemoved: number;
  removedChunks: string[];
  beforeReport: MetadataReport;
  afterReport: MetadataReport;
  verifiedClean: boolean;
  lossless: boolean;
}

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const textDecoderUtf8 = new TextDecoder('utf-8', { fatal: false });
const textDecoderLatin1 = new TextDecoder('latin1');
const textEncoder = new TextEncoder();

// Precomputed IEEE 802.3 CRC-32 table (standard PNG polynomial 0xEDB88320)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array, start = 0, length = data.length - start): number {
  let c = 0xffffffff;
  const end = Math.min(data.length, start + length);
  for (let i = start; i < end; i++) {
    c = CRC32_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function detectImageFormat(bytes: Uint8Array): ImageContainerFormat {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'jpeg';
  }
  if (bytes.length >= 8) {
    let isPng = true;
    for (let i = 0; i < 8; i++) {
      if (bytes[i] !== PNG_SIG[i]) {
        isPng = false;
        break;
      }
    }
    if (isPng) return 'png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'webp';
  }
  return 'unknown';
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  const end = Math.min(bytes.length, offset + length);
  let out = '';
  for (let i = offset; i < end; i++) {
    const c = bytes[i];
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

function readExactAscii(bytes: Uint8Array, offset: number, length: number): string {
  const end = Math.min(bytes.length, offset + length);
  let out = '';
  for (let i = offset; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function sanitizeText(raw: string, maxLen = 180): string {
  const cleaned = raw.replace(/\0/g, '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

function concatUint8Arrays(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

// ============================================================================
// TIFF / EXIF / GPS IFD Parser (shared by JPEG APP1, PNG eXIf, WebP EXIF)
// ============================================================================

const TIFF_TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8, // DOUBLE
};

interface ParsedTiffResult {
  entries: MetadataEntry[];
  gps: GpsCoordinates | null;
  orientation: number | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lensModel: string | null;
  dateTaken: string | null;
  software: string | null;
}

function parseTiffExif(tiffBytes: Uint8Array, sourceLabel: string): ParsedTiffResult {
  const entries: MetadataEntry[] = [];
  let orientation: number | null = null;
  let cameraMake: string | null = null;
  let cameraModel: string | null = null;
  let lensModel: string | null = null;
  let dateTaken: string | null = null;
  let software: string | null = null;

  if (tiffBytes.length < 8) {
    return { entries, gps: null, orientation, cameraMake, cameraModel, lensModel, dateTaken, software };
  }

  const endian0 = tiffBytes[0];
  const endian1 = tiffBytes[1];
  let littleEndian: boolean;
  if (endian0 === 0x49 && endian1 === 0x49) {
    littleEndian = true; // 'II'
  } else if (endian0 === 0x4d && endian1 === 0x4d) {
    littleEndian = false; // 'MM'
  } else {
    return { entries, gps: null, orientation, cameraMake, cameraModel, lensModel, dateTaken, software };
  }

  const view = new DataView(tiffBytes.buffer, tiffBytes.byteOffset, tiffBytes.byteLength);
  const magic = view.getUint16(2, littleEndian);
  if (magic !== 42) {
    return { entries, gps: null, orientation, cameraMake, cameraModel, lensModel, dateTaken, software };
  }

  const ifd0Offset = view.getUint32(4, littleEndian);

  const readIfd = (offset: number): Map<number, { type: number; count: number; valueOffset: number; totalBytes: number }> => {
    const map = new Map<number, { type: number; count: number; valueOffset: number; totalBytes: number }>();
    if (offset < 8 || offset + 2 > tiffBytes.length) return map;
    const count = view.getUint16(offset, littleEndian);
    const maxEntries = Math.min(count, 256);
    for (let i = 0; i < maxEntries; i++) {
      const entryOff = offset + 2 + i * 12;
      if (entryOff + 12 > tiffBytes.length) break;
      const tag = view.getUint16(entryOff, littleEndian);
      const type = view.getUint16(entryOff + 2, littleEndian);
      const valCount = view.getUint32(entryOff + 4, littleEndian);
      const typeSize = TIFF_TYPE_SIZES[type] ?? 1;
      const totalBytes = valCount * typeSize;
      const valueOffset = totalBytes <= 4 ? entryOff + 8 : view.getUint32(entryOff + 8, littleEndian);
      if (valueOffset >= 0 && valueOffset + totalBytes <= tiffBytes.length) {
        map.set(tag, { type, count: valCount, valueOffset, totalBytes });
      }
    }
    return map;
  };

  const getAscii = (ifd: Map<number, { type: number; count: number; valueOffset: number; totalBytes: number }>, tag: number): string | null => {
    const item = ifd.get(tag);
    if (!item || item.totalBytes <= 0) return null;
    const str = sanitizeText(readAscii(tiffBytes, item.valueOffset, item.totalBytes));
    return str.length > 0 ? str : null;
  };

  const getUint = (ifd: Map<number, { type: number; count: number; valueOffset: number; totalBytes: number }>, tag: number): number | null => {
    const item = ifd.get(tag);
    if (!item) return null;
    if (item.type === 1 && item.totalBytes >= 1) return view.getUint8(item.valueOffset);
    if (item.type === 3 && item.totalBytes >= 2) return view.getUint16(item.valueOffset, littleEndian);
    if (item.type === 4 && item.totalBytes >= 4) return view.getUint32(item.valueOffset, littleEndian);
    return null;
  };

  const getRationals = (ifd: Map<number, { type: number; count: number; valueOffset: number; totalBytes: number }>, tag: number): number[] | null => {
    const item = ifd.get(tag);
    if (!item || (item.type !== 5 && item.type !== 10)) return null;
    const vals: number[] = [];
    const n = Math.min(item.count, 16);
    for (let i = 0; i < n; i++) {
      const off = item.valueOffset + i * 8;
      if (off + 8 > tiffBytes.length) break;
      const num = item.type === 10 ? view.getInt32(off, littleEndian) : view.getUint32(off, littleEndian);
      const den = item.type === 10 ? view.getInt32(off + 4, littleEndian) : view.getUint32(off + 4, littleEndian);
      vals.push(den !== 0 ? num / den : 0);
    }
    return vals.length > 0 ? vals : null;
  };

  const getUserComment = (ifd: Map<number, { type: number; count: number; valueOffset: number; totalBytes: number }>, tag: number): string | null => {
    const item = ifd.get(tag);
    if (!item || item.totalBytes <= 0) return null;
    const slice = tiffBytes.subarray(item.valueOffset, item.valueOffset + item.totalBytes);
    if (slice.length > 8) {
      const prefix = readExactAscii(slice, 0, 5);
      if (prefix === 'ASCII') {
        const txt = sanitizeText(textDecoderLatin1.decode(slice.subarray(8)));
        return txt || null;
      }
      if (prefix === 'UNICO') {
        const txt = sanitizeText(textDecoderUtf8.decode(slice.subarray(8)));
        return txt || null;
      }
    }
    const txt = sanitizeText(textDecoderUtf8.decode(slice));
    return txt || null;
  };

  const pushEntry = (
    id: string,
    category: MetadataCategory,
    label: string,
    value: string | null,
    sensitive = true
  ) => {
    if (!value) return;
    entries.push({ id, source: sourceLabel, category, label, value, sensitive });
  };

  // IFD0
  const ifd0 = readIfd(ifd0Offset);
  cameraMake = getAscii(ifd0, 0x010f);
  cameraModel = getAscii(ifd0, 0x0110);
  orientation = getUint(ifd0, 0x0112);
  software = getAscii(ifd0, 0x0131);
  const modifyDate = getAscii(ifd0, 0x0132);
  const artist = getAscii(ifd0, 0x013b);
  const hostComputer = getAscii(ifd0, 0x013c);
  const copyright = getAscii(ifd0, 0x8298);
  const imageDesc = getAscii(ifd0, 0x010e);

  pushEntry('exif-make', 'camera', 'Camera / Phone Brand', cameraMake);
  pushEntry('exif-model', 'camera', 'Device Model', cameraModel);
  pushEntry('exif-software', 'software', 'Editing App / OS', software);
  pushEntry('exif-host', 'software', 'Host Device', hostComputer);
  pushEntry('exif-artist', 'other', 'Author / Artist Name', artist);
  pushEntry('exif-copyright', 'other', 'Copyright Tag', copyright);
  pushEntry('exif-desc', 'comment', 'Photo Description', imageDesc);
  pushEntry('exif-modify-date', 'timestamp', 'Last Modified Time', modifyDate);
  if (orientation !== null && orientation !== 1) {
    pushEntry('exif-orientation', 'other', 'Rotation Flag (EXIF Orientation)', `Value ${orientation} (rotated)`, false);
  }

  // ExifIFD
  const exifIfdPtr = getUint(ifd0, 0x8769);
  if (exifIfdPtr !== null) {
    const exifIfd = readIfd(exifIfdPtr);
    const dtOrig = getAscii(exifIfd, 0x9003);
    const dtDig = getAscii(exifIfd, 0x9004);
    dateTaken = dtOrig ?? dtDig ?? modifyDate;
    const lensMake = getAscii(exifIfd, 0xa433);
    lensModel = getAscii(exifIfd, 0xa434);
    const bodySerial = getAscii(exifIfd, 0xa431);
    const lensSerial = getAscii(exifIfd, 0xa435);
    const ownerName = getAscii(exifIfd, 0xa430);
    const userComment = getUserComment(exifIfd, 0x9286);
    const iso = getUint(exifIfd, 0x8827);
    const fNum = getRationals(exifIfd, 0x829d);
    const focal = getRationals(exifIfd, 0x920a);
    const exp = getRationals(exifIfd, 0x829a);

    pushEntry('exif-date-orig', 'timestamp', 'Date & Time Taken', dtOrig);
    if (dtDig && dtDig !== dtOrig) {
      pushEntry('exif-date-dig', 'timestamp', 'Digitized Time', dtDig);
    }
    pushEntry('exif-lens', 'camera', 'Camera Lens', [lensMake, lensModel].filter(Boolean).join(' ') || null);
    pushEntry('exif-owner', 'other', 'Camera Owner Name', ownerName);
    pushEntry('exif-body-serial', 'camera', 'Camera Serial Number', bodySerial);
    pushEntry('exif-lens-serial', 'camera', 'Lens Serial Number', lensSerial);
    pushEntry('exif-user-comment', 'comment', 'Hidden User Comment', userComment);

    const shotParts: string[] = [];
    if (focal && focal[0] > 0) shotParts.push(`${focal[0].toFixed(1).replace(/\.0$/, '')}mm`);
    if (fNum && fNum[0] > 0) shotParts.push(`f/${fNum[0].toFixed(1).replace(/\.0$/, '')}`);
    if (exp && exp[0] > 0) {
      shotParts.push(exp[0] < 1 ? `1/${Math.round(1 / exp[0])}s` : `${exp[0].toFixed(1)}s`);
    }
    if (iso !== null) shotParts.push(`ISO ${iso}`);
    if (shotParts.length > 0) {
      pushEntry('exif-shot', 'camera', 'Camera Settings', shotParts.join(' · '));
    }
  } else {
    dateTaken = modifyDate;
  }

  // GPSIFD
  let gps: GpsCoordinates | null = null;
  const gpsIfdPtr = getUint(ifd0, 0x8825);
  if (gpsIfdPtr !== null) {
    const gpsIfd = readIfd(gpsIfdPtr);
    const latRefRaw = (getAscii(gpsIfd, 0x0001) ?? 'N').toUpperCase();
    const lonRefRaw = (getAscii(gpsIfd, 0x0003) ?? 'E').toUpperCase();
    const latDms = getRationals(gpsIfd, 0x0002);
    const lonDms = getRationals(gpsIfd, 0x0004);
    const altRef = getUint(gpsIfd, 0x0005);
    const altVals = getRationals(gpsIfd, 0x0006);
    const gpsTime = getRationals(gpsIfd, 0x0007);
    const gpsDate = getAscii(gpsIfd, 0x001d);

    if (latDms && latDms.length >= 3 && lonDms && lonDms.length >= 3) {
      const latRef: 'N' | 'S' = latRefRaw.startsWith('S') ? 'S' : 'N';
      const lonRef: 'E' | 'W' = lonRefRaw.startsWith('W') ? 'W' : 'E';
      let latitude = latDms[0] + latDms[1] / 60 + latDms[2] / 3600;
      let longitude = lonDms[0] + lonDms[1] / 60 + lonDms[2] / 3600;
      if (latRef === 'S') latitude = -Math.abs(latitude);
      if (lonRef === 'W') longitude = -Math.abs(longitude);

      if (Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
        let altitude: number | undefined;
        if (altVals && Number.isFinite(altVals[0])) {
          altitude = altRef === 1 ? -Math.abs(altVals[0]) : altVals[0];
        }
        const timeStamp =
          gpsTime && gpsTime.length >= 3
            ? `${String(Math.floor(gpsTime[0])).padStart(2, '0')}:${String(Math.floor(gpsTime[1])).padStart(2, '0')}:${String(Math.floor(gpsTime[2])).padStart(2, '0')} UTC`
            : undefined;

        gps = {
          latitude: Number(latitude.toFixed(6)),
          longitude: Number(longitude.toFixed(6)),
          altitude: altitude !== undefined ? Number(altitude.toFixed(1)) : undefined,
          latRef,
          lonRef,
          dateStamp: gpsDate ?? undefined,
          timeStamp,
        };

        entries.push({
          id: 'exif-gps-coords',
          source: sourceLabel,
          category: 'gps',
          label: 'Exact GPS Location',
          value: `${Math.abs(gps.latitude).toFixed(5)}° ${latRef}, ${Math.abs(gps.longitude).toFixed(5)}° ${lonRef}${
            gps.altitude !== undefined ? ` (${gps.altitude}m alt)` : ''
          }`,
          sensitive: true,
        });
        if (gpsDate || timeStamp) {
          pushEntry('exif-gps-time', 'timestamp', 'GPS Timestamp', [gpsDate, timeStamp].filter(Boolean).join(' '));
        }
      }
    }
  }

  return { entries, gps, orientation, cameraMake, cameraModel, lensModel, dateTaken, software };
}

function parseXmpString(xml: string, sourceLabel: string, byteLength: number): MetadataEntry[] {
  const out: MetadataEntry[] = [];
  const patterns: Array<{ id: string; label: string; category: MetadataCategory; regex: RegExp }> = [
    {
      id: 'xmp-creator-tool',
      label: 'XMP Editing App',
      category: 'software',
      regex: /(?:xmp:CreatorTool=["']([^"']+)["']|<xmp:CreatorTool[^>]*>([^<]+)<\/xmp:CreatorTool>)/i,
    },
    {
      id: 'xmp-create-date',
      label: 'XMP Created Date',
      category: 'timestamp',
      regex: /(?:xmp:CreateDate=["']([^"']+)["']|<xmp:CreateDate[^>]*>([^<]+)<\/xmp:CreateDate>)/i,
    },
    {
      id: 'xmp-creator',
      label: 'XMP Author / Creator',
      category: 'xmp',
      regex: /<dc:creator[^>]*>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i,
    },
    {
      id: 'xmp-desc',
      label: 'XMP Description',
      category: 'xmp',
      regex: /<dc:description[^>]*>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i,
    },
    {
      id: 'xmp-city',
      label: 'XMP Location / City',
      category: 'gps',
      regex: /(?:photoshop:City=["']([^"']+)["']|<photoshop:City[^>]*>([^<]+)<\/photoshop:City>)/i,
    },
  ];

  for (const p of patterns) {
    const m = xml.match(p.regex);
    const val = sanitizeText((m?.[1] || m?.[2] || '').trim());
    if (val) {
      out.push({
        id: `${sourceLabel}-${p.id}`,
        source: sourceLabel,
        category: p.category,
        label: p.label,
        value: val,
        sensitive: true,
      });
    }
  }

  out.push({
    id: `${sourceLabel}-xmp-block`,
    source: sourceLabel,
    category: 'xmp',
    label: 'Hidden XMP Packet',
    value: `${byteLength.toLocaleString()} bytes of Adobe XMP XML metadata`,
    sensitive: true,
    byteLength,
  });

  return out;
}

function parseIptcBlock(payload: Uint8Array, sourceLabel: string): MetadataEntry[] {
  const entries: MetadataEntry[] = [];
  // Scan for standard IPTC IIM marker 0x1C 0x02 <datasetId> <lenHi> <lenLo>
  const datasetLabels: Record<number, string> = {
    5: 'IPTC Title',
    25: 'IPTC Keyword',
    80: 'IPTC Creator / By-line',
    90: 'IPTC City',
    95: 'IPTC State / Province',
    101: 'IPTC Country',
    105: 'IPTC Headline',
    110: 'IPTC Credit',
    115: 'IPTC Source',
    116: 'IPTC Copyright',
    120: 'IPTC Caption',
  };

  let foundFields = 0;
  for (let i = 0; i + 5 < payload.length; i++) {
    if (payload[i] === 0x1c && payload[i + 1] === 0x02) {
      const ds = payload[i + 2];
      const len = (payload[i + 3] << 8) | payload[i + 4];
      if (len > 0 && i + 5 + len <= payload.length) {
        const label = datasetLabels[ds];
        if (label) {
          const val = sanitizeText(textDecoderUtf8.decode(payload.subarray(i + 5, i + 5 + len)));
          if (val) {
            entries.push({
              id: `${sourceLabel}-iptc-${ds}-${i}`,
              source: sourceLabel,
              category: ds === 90 || ds === 95 || ds === 101 ? 'gps' : 'iptc',
              label,
              value: val,
              sensitive: true,
            });
            foundFields++;
          }
        }
        i += 4 + len;
      }
    }
  }

  entries.push({
    id: `${sourceLabel}-iptc-block`,
    source: sourceLabel,
    category: 'iptc',
    label: 'Photoshop / IPTC Metadata',
    value:
      foundFields > 0
        ? `${foundFields} IPTC field${foundFields === 1 ? '' : 's'} (${payload.length.toLocaleString()} bytes)`
        : `${payload.length.toLocaleString()} bytes of Photoshop / IPTC data`,
    sensitive: true,
    byteLength: payload.length,
  });

  return entries;
}

// ============================================================================
// JPEG Segment Walker & Lossless Scrubber
// ============================================================================

interface JpegWalkResult {
  report: MetadataReport;
  scrubbedBytes: Uint8Array;
  removedChunks: string[];
}

function isStandaloneJpegMarker(marker: number): boolean {
  return (marker >= 0xd0 && marker <= 0xd9) || marker === 0x01;
}

function processJpeg(bytes: Uint8Array, keepIccProfile: boolean): JpegWalkResult {
  const entries: MetadataEntry[] = [];
  const hiddenChunks: string[] = [];
  const removedChunks: string[] = [];
  let gps: GpsCoordinates | null = null;
  let orientation: number | null = null;
  let hasIccProfile = false;
  let trailingBytes = 0;
  let cameraMake: string | null = null;
  let cameraModel: string | null = null;
  let dateTaken: string | null = null;
  let software: string | null = null;
  let commentCount = 0;
  let xmpPresent = false;
  let iptcPresent = false;

  const keptParts: Uint8Array[] = [bytes.subarray(0, 2)]; // SOI FF D8
  let pos = 2;
  let sawEoi = false;

  while (pos < bytes.length) {
    // Skip any non-0xFF bytes or padding 0xFF bytes until marker
    if (bytes[pos] !== 0xff) {
      pos++;
      continue;
    }
    while (pos < bytes.length && bytes[pos] === 0xff) {
      pos++;
    }
    if (pos >= bytes.length) break;

    const marker = bytes[pos];
    pos++;

    if (marker === 0xd9) {
      // EOI
      keptParts.push(new Uint8Array([0xff, 0xd9]));
      sawEoi = true;
      if (pos < bytes.length) {
        trailingBytes = bytes.length - pos;
        entries.push({
          id: 'jpeg-trailing',
          source: 'Post-EOI',
          category: 'trailing',
          label: 'Hidden Trailing Bytes After Image End',
          value: `${trailingBytes.toLocaleString()} extra byte${trailingBytes === 1 ? '' : 's'} hidden after JPEG EOI`,
          sensitive: true,
          byteLength: trailingBytes,
        });
        hiddenChunks.push('Trailing Bytes');
        removedChunks.push(`Trailing Bytes (${trailingBytes} B)`);
      }
      break;
    }

    if (isStandaloneJpegMarker(marker)) {
      keptParts.push(new Uint8Array([0xff, marker]));
      continue;
    }

    if (pos + 2 > bytes.length) break;
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > bytes.length) break;

    const segStart = pos - 2; // 0xFF <marker>
    const payloadStart = pos + 2;
    const payloadEnd = pos + segLen;
    const payload = bytes.subarray(payloadStart, payloadEnd);
    const fullSegment = bytes.subarray(segStart, payloadEnd);

    if (marker === 0xda) {
      // SOS: keep SOS header + entropy-coded scan until next real marker
      let scanPos = payloadEnd;
      while (scanPos < bytes.length - 1) {
        if (bytes[scanPos] === 0xff) {
          let nextIdx = scanPos + 1;
          while (nextIdx < bytes.length && bytes[nextIdx] === 0xff) nextIdx++;
          if (nextIdx >= bytes.length) {
            scanPos = bytes.length;
            break;
          }
          const nextMarker = bytes[nextIdx];
          if (nextMarker === 0x00 || (nextMarker >= 0xd0 && nextMarker <= 0xd7)) {
            // Stuffed byte 0xFF 0x00 or restart marker RST0..7 inside entropy scan
            scanPos = nextIdx + 1;
            continue;
          }
          // Hit next real marker!
          break;
        }
        scanPos++;
      }
      keptParts.push(bytes.subarray(segStart, scanPos));
      pos = scanPos;
      continue;
    }

    pos = payloadEnd;

    // Inspect & decide whether to keep or strip
    if (marker === 0xe1) {
      // APP1: EXIF or XMP
      const header6 = readExactAscii(payload, 0, 6);
      if (header6 === 'Exif\0\0') {
        const parsed = parseTiffExif(payload.subarray(6), 'JPEG APP1 (EXIF)');
        entries.push(...parsed.entries);
        if (parsed.gps) gps = parsed.gps;
        if (parsed.orientation !== null) orientation = parsed.orientation;
        if (parsed.cameraMake) cameraMake = parsed.cameraMake;
        if (parsed.cameraModel) cameraModel = parsed.cameraModel;
        if (parsed.dateTaken) dateTaken = parsed.dateTaken;
        if (parsed.software) software = parsed.software;
        if (parsed.entries.length === 0) {
          entries.push({
            id: 'jpeg-app1-exif-raw',
            source: 'JPEG APP1 (EXIF)',
            category: 'other',
            label: 'EXIF Block',
            value: `${payload.length.toLocaleString()} bytes`,
            sensitive: true,
            byteLength: payload.length,
          });
        }
        hiddenChunks.push('EXIF');
        removedChunks.push(`APP1 EXIF (${fullSegment.length} B)`);
        continue;
      }
      const xmpSig = 'http://ns.adobe.com/xap/1.0/\0';
      if (payload.length >= xmpSig.length && readExactAscii(payload, 0, xmpSig.length) === xmpSig) {
        const xml = textDecoderUtf8.decode(payload.subarray(xmpSig.length));
        entries.push(...parseXmpString(xml, 'JPEG APP1 (XMP)', payload.length));
        xmpPresent = true;
        hiddenChunks.push('XMP');
        removedChunks.push(`APP1 XMP (${fullSegment.length} B)`);
        continue;
      }
      // Extended XMP or unknown APP1
      entries.push({
        id: `jpeg-app1-other-${segStart}`,
        source: 'JPEG APP1',
        category: 'other',
        label: 'Extra APP1 Metadata',
        value: `${payload.length.toLocaleString()} bytes`,
        sensitive: true,
        byteLength: payload.length,
      });
      hiddenChunks.push('APP1');
      removedChunks.push(`APP1 (${fullSegment.length} B)`);
      continue;
    }

    if (marker === 0xe2) {
      // APP2: ICC_PROFILE or MPF
      const isIcc = payload.length >= 12 && readExactAscii(payload, 0, 12) === 'ICC_PROFILE\0';
      if (isIcc) {
        hasIccProfile = true;
        entries.push({
          id: `jpeg-icc-${segStart}`,
          source: 'JPEG APP2',
          category: 'icc',
          label: 'Color Profile (ICC)',
          value: `Keeps colors true across screens (${payload.length.toLocaleString()} bytes)`,
          sensitive: false,
          byteLength: payload.length,
        });
        if (keepIccProfile) {
          keptParts.push(fullSegment);
        } else {
          removedChunks.push(`APP2 ICC (${fullSegment.length} B)`);
        }
        continue;
      }
      entries.push({
        id: `jpeg-app2-${segStart}`,
        source: 'JPEG APP2',
        category: 'other',
        label: 'Extra APP2 Segment',
        value: `${payload.length.toLocaleString()} bytes`,
        sensitive: true,
        byteLength: payload.length,
      });
      hiddenChunks.push('APP2');
      removedChunks.push(`APP2 (${fullSegment.length} B)`);
      continue;
    }

    if (marker === 0xed) {
      // APP13: IPTC / Photoshop
      entries.push(...parseIptcBlock(payload, 'JPEG APP13 (IPTC)'));
      iptcPresent = true;
      hiddenChunks.push('IPTC/Photoshop');
      removedChunks.push(`APP13 IPTC (${fullSegment.length} B)`);
      continue;
    }

    if (marker === 0xfe) {
      // COM: JPEG Comment
      const text = sanitizeText(textDecoderUtf8.decode(payload));
      commentCount++;
      entries.push({
        id: `jpeg-com-${segStart}`,
        source: 'JPEG COM',
        category: 'comment',
        label: 'Hidden File Comment',
        value: text || `${payload.length} bytes`,
        sensitive: true,
        byteLength: payload.length,
      });
      hiddenChunks.push('COM');
      removedChunks.push(`COM (${fullSegment.length} B)`);
      continue;
    }

    if (marker === 0xe0) {
      // APP0: Keep JFIF\0, strip JFXX thumbnail extension
      const isJfxx = payload.length >= 5 && readExactAscii(payload, 0, 5) === 'JFXX\0';
      if (isJfxx) {
        entries.push({
          id: `jpeg-jfxx-${segStart}`,
          source: 'JPEG APP0',
          category: 'other',
          label: 'Embedded JFXX Thumbnail',
          value: `${payload.length.toLocaleString()} bytes`,
          sensitive: true,
          byteLength: payload.length,
        });
        hiddenChunks.push('JFXX');
        removedChunks.push(`APP0 JFXX (${fullSegment.length} B)`);
        continue;
      }
      keptParts.push(fullSegment);
      continue;
    }

    if (marker === 0xee) {
      // APP14: Adobe color transform marker (required for proper YCCK/CMYK decoding)
      keptParts.push(fullSegment);
      continue;
    }

    if (marker >= 0xe3 && marker <= 0xef) {
      // Other APPn metadata segments (APP3..APP12, APP15)
      const appNum = marker - 0xe0;
      entries.push({
        id: `jpeg-app${appNum}-${segStart}`,
        source: `JPEG APP${appNum}`,
        category: 'other',
        label: `Extra APP${appNum} Metadata`,
        value: `${payload.length.toLocaleString()} bytes`,
        sensitive: true,
        byteLength: payload.length,
      });
      hiddenChunks.push(`APP${appNum}`);
      removedChunks.push(`APP${appNum} (${fullSegment.length} B)`);
      continue;
    }

    // All critical coding segments (DQT, DHT, DRI, DAC, SOF*, etc.) are preserved byte-for-byte
    keptParts.push(fullSegment);
  }

  if (!sawEoi) {
    keptParts.push(new Uint8Array([0xff, 0xd9]));
  }

  const scrubbedBytes = concatUint8Arrays(keptParts);
  const report = finalizeReport({
    format: 'jpeg',
    fileSize: bytes.length,
    gps,
    orientation,
    hasIccProfile,
    trailingBytes,
    entries,
    cameraMake,
    cameraModel,
    dateTaken,
    software,
    commentCount,
    xmpPresent,
    iptcPresent,
    hiddenChunks,
  });

  return { report, scrubbedBytes, removedChunks };
}

// ============================================================================
// PNG Chunk Walker & Lossless Scrubber (with IEEE CRC-32 validation)
// ============================================================================

const PNG_SAFE_KEEP_CHUNKS = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'bKGD',
  'pHYs',
  'sBIT',
  'acTL',
  'fcTL',
  'fdAT',
]);

export function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk, 4, 4 + data.length);
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

export function verifyPngCrcs(bytes: Uint8Array): boolean {
  if (detectImageFormat(bytes) !== 'png') return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let sawIend = false;
  while (pos + 12 <= bytes.length) {
    const len = view.getUint32(pos, false);
    if (pos + 12 + len > bytes.length) return false;
    const expectedCrc = view.getUint32(pos + 8 + len, false);
    const actualCrc = crc32(bytes, pos + 4, 4 + len);
    if (expectedCrc !== actualCrc) return false;
    const type = readExactAscii(bytes, pos + 4, 4);
    pos += 12 + len;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }
  return sawIend;
}

function processPng(bytes: Uint8Array, keepIccProfile: boolean): JpegWalkResult {
  const entries: MetadataEntry[] = [];
  const hiddenChunks: string[] = [];
  const removedChunks: string[] = [];
  let gps: GpsCoordinates | null = null;
  let orientation: number | null = null;
  let hasIccProfile = false;
  let trailingBytes = 0;
  let cameraMake: string | null = null;
  let cameraModel: string | null = null;
  let dateTaken: string | null = null;
  let software: string | null = null;
  let commentCount = 0;
  let xmpPresent = false;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const keptParts: Uint8Array[] = [bytes.subarray(0, 8)];
  let pos = 8;

  while (pos + 12 <= bytes.length) {
    const len = view.getUint32(pos, false);
    if (pos + 12 + len > bytes.length) break;
    const type = readExactAscii(bytes, pos + 4, 4);
    const data = bytes.subarray(pos + 8, pos + 8 + len);
    const fullChunk = bytes.subarray(pos, pos + 12 + len);
    pos += 12 + len;

    if (type === 'iCCP') {
      hasIccProfile = true;
      const nul = data.indexOf(0);
      const profName = nul > 0 ? sanitizeText(readAscii(data, 0, nul)) : 'ICC Profile';
      entries.push({
        id: `png-iccp-${pos}`,
        source: 'PNG iCCP',
        category: 'icc',
        label: 'Color Profile (ICC)',
        value: `${profName} (${len.toLocaleString()} bytes)`,
        sensitive: false,
        byteLength: len,
      });
      if (keepIccProfile) {
        keptParts.push(fullChunk);
      } else {
        removedChunks.push(`iCCP (${fullChunk.length} B)`);
      }
      continue;
    }

    if (PNG_SAFE_KEEP_CHUNKS.has(type)) {
      keptParts.push(fullChunk);
      if (type === 'IEND') {
        if (pos < bytes.length) {
          trailingBytes = bytes.length - pos;
          entries.push({
            id: 'png-trailing',
            source: 'Post-IEND',
            category: 'trailing',
            label: 'Hidden Trailing Bytes After PNG End',
            value: `${trailingBytes.toLocaleString()} extra byte${trailingBytes === 1 ? '' : 's'} after IEND`,
            sensitive: true,
            byteLength: trailingBytes,
          });
          hiddenChunks.push('Trailing Bytes');
          removedChunks.push(`Trailing Bytes (${trailingBytes} B)`);
        }
        break;
      }
      continue;
    }

    // Ancillary metadata chunks to inspect and strip
    if (type === 'tEXt') {
      const nul = data.indexOf(0);
      const key = nul >= 0 ? sanitizeText(textDecoderLatin1.decode(data.subarray(0, nul))) : 'Text';
      const val = nul >= 0 ? sanitizeText(textDecoderLatin1.decode(data.subarray(nul + 1))) : sanitizeText(textDecoderLatin1.decode(data));
      if (key.toLowerCase().includes('software') || key.toLowerCase().includes('creator')) {
        software = software ?? val;
      }
      commentCount++;
      entries.push({
        id: `png-text-${pos}`,
        source: 'PNG tEXt',
        category: key.toLowerCase().includes('software') ? 'software' : 'comment',
        label: `PNG Text (${key || 'Note'})`,
        value: val || '(empty)',
        sensitive: true,
        byteLength: len,
      });
      hiddenChunks.push('tEXt');
      removedChunks.push(`tEXt:${key} (${fullChunk.length} B)`);
      continue;
    }

    if (type === 'iTXt') {
      const nul1 = data.indexOf(0);
      const key = nul1 >= 0 ? sanitizeText(textDecoderLatin1.decode(data.subarray(0, nul1))) : 'iTXt';
      const compFlag = nul1 >= 0 && nul1 + 1 < data.length ? data[nul1 + 1] : 0;
      // After keyword\0 compFlag(1) compMethod(1) lang\0 translatedKey\0 text
      let textStart = nul1 >= 0 ? nul1 + 3 : 0;
      if (textStart < data.length) {
        const nul2 = data.indexOf(0, textStart);
        if (nul2 >= 0) {
          const nul3 = data.indexOf(0, nul2 + 1);
          textStart = nul3 >= 0 ? nul3 + 1 : nul2 + 1;
        }
      }
      const rawTextBytes = data.subarray(Math.min(textStart, data.length));
      if (key === 'XML:com.adobe.xmp' && compFlag === 0) {
        const xml = textDecoderUtf8.decode(rawTextBytes);
        entries.push(...parseXmpString(xml, 'PNG iTXt (XMP)', len));
        xmpPresent = true;
      } else {
        const val =
          compFlag === 0
            ? sanitizeText(textDecoderUtf8.decode(rawTextBytes))
            : `Compressed UTF-8 text (${rawTextBytes.length} bytes)`;
        commentCount++;
        entries.push({
          id: `png-itxt-${pos}`,
          source: 'PNG iTXt',
          category: 'comment',
          label: `PNG Text (${key || 'iTXt'})`,
          value: val || '(empty)',
          sensitive: true,
          byteLength: len,
        });
      }
      hiddenChunks.push('iTXt');
      removedChunks.push(`iTXt:${key} (${fullChunk.length} B)`);
      continue;
    }

    if (type === 'zTXt') {
      const nul = data.indexOf(0);
      const key = nul >= 0 ? sanitizeText(textDecoderLatin1.decode(data.subarray(0, nul))) : 'zTXt';
      commentCount++;
      entries.push({
        id: `png-ztxt-${pos}`,
        source: 'PNG zTXt',
        category: 'comment',
        label: `Compressed PNG Note (${key})`,
        value: `Zlib-compressed text (${len.toLocaleString()} bytes)`,
        sensitive: true,
        byteLength: len,
      });
      hiddenChunks.push('zTXt');
      removedChunks.push(`zTXt:${key} (${fullChunk.length} B)`);
      continue;
    }

    if (type === 'eXIf') {
      const parsed = parseTiffExif(data, 'PNG eXIf');
      entries.push(...parsed.entries);
      if (parsed.gps) gps = parsed.gps;
      if (parsed.orientation !== null) orientation = parsed.orientation;
      if (parsed.cameraMake) cameraMake = parsed.cameraMake;
      if (parsed.cameraModel) cameraModel = parsed.cameraModel;
      if (parsed.dateTaken) dateTaken = parsed.dateTaken;
      if (parsed.software) software = parsed.software;
      if (parsed.entries.length === 0) {
        entries.push({
          id: `png-exif-raw-${pos}`,
          source: 'PNG eXIf',
          category: 'other',
          label: 'PNG EXIF Chunk',
          value: `${len.toLocaleString()} bytes`,
          sensitive: true,
          byteLength: len,
        });
      }
      hiddenChunks.push('eXIf');
      removedChunks.push(`eXIf (${fullChunk.length} B)`);
      continue;
    }

    if (type === 'tIME' && data.length >= 7) {
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const yr = dv.getUint16(0, false);
      const mo = String(data[2]).padStart(2, '0');
      const dy = String(data[3]).padStart(2, '0');
      const hr = String(data[4]).padStart(2, '0');
      const mi = String(data[5]).padStart(2, '0');
      const sc = String(data[6]).padStart(2, '0');
      const formatted = `${yr}-${mo}-${dy} ${hr}:${mi}:${sc} UTC`;
      dateTaken = dateTaken ?? formatted;
      entries.push({
        id: `png-time-${pos}`,
        source: 'PNG tIME',
        category: 'timestamp',
        label: 'PNG File Timestamp',
        value: formatted,
        sensitive: true,
        byteLength: len,
      });
      hiddenChunks.push('tIME');
      removedChunks.push(`tIME (${fullChunk.length} B)`);
      continue;
    }

    // Any other non-essential ancillary chunk (lowercase first letter = ancillary)
    const isAncillary = (type.charCodeAt(0) & 0x20) !== 0;
    if (isAncillary) {
      entries.push({
        id: `png-anc-${type}-${pos}`,
        source: `PNG ${type}`,
        category: 'other',
        label: `Extra PNG Chunk (${type})`,
        value: `${len.toLocaleString()} bytes`,
        sensitive: true,
        byteLength: len,
      });
      hiddenChunks.push(type);
      removedChunks.push(`${type} (${fullChunk.length} B)`);
    } else {
      keptParts.push(fullChunk);
    }
  }

  const scrubbedBytes = concatUint8Arrays(keptParts);
  const report = finalizeReport({
    format: 'png',
    fileSize: bytes.length,
    gps,
    orientation,
    hasIccProfile,
    trailingBytes,
    entries,
    cameraMake,
    cameraModel,
    dateTaken,
    software,
    commentCount,
    xmpPresent,
    iptcPresent: false,
    hiddenChunks,
  });

  return { report, scrubbedBytes, removedChunks };
}

// ============================================================================
// WebP RIFF / VP8X / EXIF / XMP Walker & Lossless Scrubber
// ============================================================================

function processWebp(bytes: Uint8Array, keepIccProfile: boolean): JpegWalkResult {
  const entries: MetadataEntry[] = [];
  const hiddenChunks: string[] = [];
  const removedChunks: string[] = [];
  let gps: GpsCoordinates | null = null;
  let orientation: number | null = null;
  let hasIccProfile = false;
  let trailingBytes = 0;
  let cameraMake: string | null = null;
  let cameraModel: string | null = null;
  let dateTaken: string | null = null;
  let software: string | null = null;
  let xmpPresent = false;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const declaredRiffSize = view.getUint32(4, true);
  const riffEnd = Math.min(bytes.length, 8 + declaredRiffSize);

  if (bytes.length > riffEnd) {
    trailingBytes = bytes.length - riffEnd;
    entries.push({
      id: 'webp-trailing',
      source: 'Post-RIFF',
      category: 'trailing',
      label: 'Hidden Trailing Bytes After WebP End',
      value: `${trailingBytes.toLocaleString()} extra byte${trailingBytes === 1 ? '' : 's'} after RIFF container`,
      sensitive: true,
      byteLength: trailingBytes,
    });
    hiddenChunks.push('Trailing Bytes');
    removedChunks.push(`Trailing Bytes (${trailingBytes} B)`);
  }

  const keptChunks: Uint8Array[] = [];
  let pos = 12;

  while (pos + 8 <= riffEnd) {
    const fourCC = readExactAscii(bytes, pos, 4);
    const chunkSize = view.getUint32(pos + 4, true);
    const paddedSize = chunkSize + (chunkSize & 1);
    const payloadStart = pos + 8;
    const payloadEnd = Math.min(riffEnd, payloadStart + chunkSize);
    const chunkEnd = Math.min(riffEnd, payloadStart + paddedSize);
    const payload = bytes.subarray(payloadStart, payloadEnd);
    const fullChunk = bytes.subarray(pos, chunkEnd);
    pos = chunkEnd;

    if (fourCC === 'EXIF') {
      const hasExifPrefix = payload.length >= 6 && readExactAscii(payload, 0, 6) === 'Exif\0\0';
      const tiffSlice = hasExifPrefix ? payload.subarray(6) : payload;
      const parsed = parseTiffExif(tiffSlice, 'WebP EXIF');
      entries.push(...parsed.entries);
      if (parsed.gps) gps = parsed.gps;
      if (parsed.orientation !== null) orientation = parsed.orientation;
      if (parsed.cameraMake) cameraMake = parsed.cameraMake;
      if (parsed.cameraModel) cameraModel = parsed.cameraModel;
      if (parsed.dateTaken) dateTaken = parsed.dateTaken;
      if (parsed.software) software = parsed.software;
      if (parsed.entries.length === 0) {
        entries.push({
          id: `webp-exif-raw-${pos}`,
          source: 'WebP EXIF',
          category: 'other',
          label: 'WebP EXIF Chunk',
          value: `${chunkSize.toLocaleString()} bytes`,
          sensitive: true,
          byteLength: chunkSize,
        });
      }
      hiddenChunks.push('EXIF');
      removedChunks.push(`EXIF (${fullChunk.length} B)`);
      continue;
    }

    if (fourCC === 'XMP ') {
      const xml = textDecoderUtf8.decode(payload);
      entries.push(...parseXmpString(xml, 'WebP XMP', chunkSize));
      xmpPresent = true;
      hiddenChunks.push('XMP');
      removedChunks.push(`XMP (${fullChunk.length} B)`);
      continue;
    }

    if (fourCC === 'ICCP') {
      hasIccProfile = true;
      entries.push({
        id: `webp-iccp-${pos}`,
        source: 'WebP ICCP',
        category: 'icc',
        label: 'Color Profile (ICC)',
        value: `${chunkSize.toLocaleString()} bytes`,
        sensitive: false,
        byteLength: chunkSize,
      });
      if (keepIccProfile) {
        keptChunks.push(fullChunk);
      } else {
        removedChunks.push(`ICCP (${fullChunk.length} B)`);
      }
      continue;
    }

    if (fourCC === 'VP8X' && fullChunk.length >= 18) {
      // Clone VP8X chunk and clear EXIF (bit 3 = 0x08) & XMP (bit 2 = 0x04), plus ICCP (bit 5 = 0x20) if stripped
      const cloned = new Uint8Array(fullChunk);
      let flags = cloned[8];
      flags &= ~0x08; // clear EXIF bit
      flags &= ~0x04; // clear XMP bit
      if (!keepIccProfile) {
        flags &= ~0x20; // clear ICCP bit
      }
      cloned[8] = flags;
      keptChunks.push(cloned);
      continue;
    }

    keptChunks.push(fullChunk);
  }

  let bodyLen = 4; // 'WEBP'
  for (const c of keptChunks) bodyLen += c.byteLength;
  const header = new Uint8Array(12);
  header.set(textEncoder.encode('RIFF'), 0);
  new DataView(header.buffer).setUint32(4, bodyLen, true);
  header.set(textEncoder.encode('WEBP'), 8);

  const scrubbedBytes = concatUint8Arrays([header, ...keptChunks]);
  const report = finalizeReport({
    format: 'webp',
    fileSize: bytes.length,
    gps,
    orientation,
    hasIccProfile,
    trailingBytes,
    entries,
    cameraMake,
    cameraModel,
    dateTaken,
    software,
    commentCount: 0,
    xmpPresent,
    iptcPresent: false,
    hiddenChunks,
  });

  return { report, scrubbedBytes, removedChunks };
}

function finalizeReport(input: {
  format: ImageContainerFormat;
  fileSize: number;
  gps: GpsCoordinates | null;
  orientation: number | null;
  hasIccProfile: boolean;
  trailingBytes: number;
  entries: MetadataEntry[];
  cameraMake: string | null;
  cameraModel: string | null;
  dateTaken: string | null;
  software: string | null;
  commentCount: number;
  xmpPresent: boolean;
  iptcPresent: boolean;
  hiddenChunks: string[];
}): MetadataReport {
  const privacyTagCount = input.entries.filter((e) => e.sensitive).length;
  const cameraParts = [input.cameraMake, input.cameraModel].filter(Boolean);
  const cameraSummary =
    cameraParts.length === 2 && input.cameraModel!.toLowerCase().includes(input.cameraMake!.toLowerCase())
      ? input.cameraModel
      : cameraParts.join(' ') || null;

  let riskLevel: MetadataReport['riskLevel'] = 'clean';
  if (input.gps || input.trailingBytes > 0) {
    riskLevel = 'high';
  } else if (privacyTagCount > 0) {
    riskLevel = 'medium';
  } else if (input.entries.length > 0) {
    riskLevel = 'low';
  }

  return {
    format: input.format,
    fileSize: input.fileSize,
    gps: input.gps,
    orientation: input.orientation,
    needsUprightBake: input.orientation !== null && input.orientation !== 1,
    hasIccProfile: input.hasIccProfile,
    trailingBytes: input.trailingBytes,
    entries: input.entries,
    privacyTagCount,
    riskLevel,
    summary: {
      hasGps: Boolean(input.gps),
      cameraSummary,
      dateTaken: input.dateTaken,
      software: input.software,
      commentCount: input.commentCount,
      xmpPresent: input.xmpPresent,
      iptcPresent: input.iptcPresent,
      hiddenChunks: Array.from(new Set(input.hiddenChunks)),
    },
  };
}

// ============================================================================
// Public Inspect & Scrub API
// ============================================================================

export function inspectImageMetadata(bytes: Uint8Array): MetadataReport {
  const format = detectImageFormat(bytes);
  if (format === 'jpeg') {
    return processJpeg(bytes, true).report;
  }
  if (format === 'png') {
    return processPng(bytes, true).report;
  }
  if (format === 'webp') {
    return processWebp(bytes, true).report;
  }
  return finalizeReport({
    format: 'unknown',
    fileSize: bytes.length,
    gps: null,
    orientation: null,
    hasIccProfile: false,
    trailingBytes: 0,
    entries: [],
    cameraMake: null,
    cameraModel: null,
    dateTaken: null,
    software: null,
    commentCount: 0,
    xmpPresent: false,
    iptcPresent: false,
    hiddenChunks: [],
  });
}

/**
 * Losslessly scrubs EXIF, GPS, XMP, IPTC, COM, PNG text/time/exif chunks, WebP EXIF/XMP chunks,
 * and hidden trailing bytes — then runs an automatic re-parse verification pass confirming
 * 0 remaining privacy tags and reporting exact bytes removed.
 */
export function scrubImageMetadata(bytes: Uint8Array, options: ScrubOptions = {}): ScrubResult {
  const keepIccProfile = options.keepIccProfile ?? true;
  const format = detectImageFormat(bytes);

  let walk: JpegWalkResult;
  if (format === 'jpeg') {
    walk = processJpeg(bytes, keepIccProfile);
  } else if (format === 'png') {
    walk = processPng(bytes, keepIccProfile);
  } else if (format === 'webp') {
    walk = processWebp(bytes, keepIccProfile);
  } else {
    const rep = inspectImageMetadata(bytes);
    return {
      bytes: new Uint8Array(bytes),
      format: 'unknown',
      originalSize: bytes.length,
      scrubbedSize: bytes.length,
      bytesRemoved: 0,
      removedChunks: [],
      beforeReport: rep,
      afterReport: rep,
      verifiedClean: false,
      lossless: false,
    };
  }

  // Post-scrub re-parse verification pass!
  const afterReport = inspectImageMetadata(walk.scrubbedBytes);
  const verifiedClean =
    afterReport.privacyTagCount === 0 &&
    afterReport.gps === null &&
    afterReport.trailingBytes === 0;

  return {
    bytes: walk.scrubbedBytes,
    format,
    originalSize: bytes.length,
    scrubbedSize: walk.scrubbedBytes.length,
    bytesRemoved: Math.max(0, bytes.length - walk.scrubbedBytes.length),
    removedChunks: walk.removedChunks,
    beforeReport: walk.report,
    afterReport,
    verifiedClean,
    lossless: true,
  };
}

// ============================================================================
// Synthetic EXIF / XMP / COM Builder (used for instant sample photo & unit tests)
// ============================================================================

export interface SyntheticExifOptions {
  make?: string;
  model?: string;
  software?: string;
  dateTimeOriginal?: string;
  artist?: string;
  lensModel?: string;
  orientation?: number;
  gps?: { latitude: number; longitude: number; altitude?: number; dateStamp?: string };
}

function toDmsRationals(decimalDeg: number): [number, number, number, number, number, number] {
  const abs = Math.abs(decimalDeg);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const secScaled = Math.round((minFloat - min) * 60 * 100);
  return [deg, 1, min, 1, secScaled, 100];
}

/**
 * Builds a valid little-endian TIFF/EXIF binary payload (starts with `II\x2a\x00`).
 * Can be wrapped in JPEG APP1 (`Exif\0\0` + payload), PNG `eXIf`, or WebP `EXIF`.
 */
export function buildSyntheticTiffExif(opts: SyntheticExifOptions): Uint8Array {
  type EntrySpec = { tag: number; type: number; count: number; data: Uint8Array };
  const makeAscii = (s: string): Uint8Array => {
    const raw = textEncoder.encode(s);
    const out = new Uint8Array(raw.length + 1);
    out.set(raw, 0);
    return out;
  };
  const makeShort = (v: number): Uint8Array => {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v, true);
    return b;
  };
  const makeLong = (v: number): Uint8Array => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    return b;
  };
  const makeRationals = (pairs: number[]): Uint8Array => {
    const b = new Uint8Array(pairs.length * 4);
    const dv = new DataView(b.buffer);
    for (let i = 0; i < pairs.length; i++) {
      dv.setUint32(i * 4, pairs[i], true);
    }
    return b;
  };

  const ifd0Entries: EntrySpec[] = [];
  if (opts.make) {
    const d = makeAscii(opts.make);
    ifd0Entries.push({ tag: 0x010f, type: 2, count: d.length, data: d });
  }
  if (opts.model) {
    const d = makeAscii(opts.model);
    ifd0Entries.push({ tag: 0x0110, type: 2, count: d.length, data: d });
  }
  if (opts.orientation !== undefined) {
    ifd0Entries.push({ tag: 0x0112, type: 3, count: 1, data: makeShort(opts.orientation) });
  }
  if (opts.software) {
    const d = makeAscii(opts.software);
    ifd0Entries.push({ tag: 0x0131, type: 2, count: d.length, data: d });
  }
  if (opts.dateTimeOriginal) {
    const d = makeAscii(opts.dateTimeOriginal);
    ifd0Entries.push({ tag: 0x0132, type: 2, count: d.length, data: d });
  }
  if (opts.artist) {
    const d = makeAscii(opts.artist);
    ifd0Entries.push({ tag: 0x013b, type: 2, count: d.length, data: d });
  }

  const exifEntries: EntrySpec[] = [];
  if (opts.dateTimeOriginal) {
    const d = makeAscii(opts.dateTimeOriginal);
    exifEntries.push({ tag: 0x9003, type: 2, count: d.length, data: d });
  }
  if (opts.lensModel) {
    const d = makeAscii(opts.lensModel);
    exifEntries.push({ tag: 0xa434, type: 2, count: d.length, data: d });
  }

  const gpsEntries: EntrySpec[] = [];
  if (opts.gps) {
    const latRef = makeAscii(opts.gps.latitude < 0 ? 'S' : 'N');
    const lonRef = makeAscii(opts.gps.longitude < 0 ? 'W' : 'E');
    gpsEntries.push({ tag: 0x0001, type: 2, count: latRef.length, data: latRef });
    gpsEntries.push({ tag: 0x0002, type: 5, count: 3, data: makeRationals(toDmsRationals(opts.gps.latitude)) });
    gpsEntries.push({ tag: 0x0003, type: 2, count: lonRef.length, data: lonRef });
    gpsEntries.push({ tag: 0x0004, type: 5, count: 3, data: makeRationals(toDmsRationals(opts.gps.longitude)) });
    if (opts.gps.altitude !== undefined) {
      gpsEntries.push({ tag: 0x0005, type: 1, count: 1, data: new Uint8Array([opts.gps.altitude < 0 ? 1 : 0]) });
      gpsEntries.push({
        tag: 0x0006,
        type: 5,
        count: 1,
        data: makeRationals([Math.round(Math.abs(opts.gps.altitude) * 10), 10]),
      });
    }
    if (opts.gps.dateStamp) {
      const ds = makeAscii(opts.gps.dateStamp);
      gpsEntries.push({ tag: 0x001d, type: 2, count: ds.length, data: ds });
    }
  }

  // Reserve placeholder pointer entries in IFD0 for ExifIFD and GPSIFD
  const hasExif = exifEntries.length > 0;
  const hasGps = gpsEntries.length > 0;
  if (hasExif) {
    ifd0Entries.push({ tag: 0x8769, type: 4, count: 1, data: makeLong(0) });
  }
  if (hasGps) {
    ifd0Entries.push({ tag: 0x8825, type: 4, count: 1, data: makeLong(0) });
  }

  ifd0Entries.sort((a, b) => a.tag - b.tag);
  exifEntries.sort((a, b) => a.tag - b.tag);
  gpsEntries.sort((a, b) => a.tag - b.tag);

  const measureIfd = (list: EntrySpec[]): number => {
    let size = 2 + list.length * 12 + 4;
    for (const e of list) {
      if (e.data.length > 4) {
        size += e.data.length + (e.data.length & 1);
      }
    }
    return size;
  };

  const ifd0Start = 8;
  const ifd0Size = measureIfd(ifd0Entries);
  const exifStart = ifd0Start + ifd0Size;
  const exifSize = hasExif ? measureIfd(exifEntries) : 0;
  const gpsStart = exifStart + exifSize;
  const gpsSize = hasGps ? measureIfd(gpsEntries) : 0;
  const totalSize = gpsStart + gpsSize;

  // Patch pointer values
  for (const e of ifd0Entries) {
    if (e.tag === 0x8769) e.data = makeLong(exifStart);
    if (e.tag === 0x8825) e.data = makeLong(gpsStart);
  }

  const out = new Uint8Array(totalSize);
  const dv = new DataView(out.buffer);
  out[0] = 0x49; // 'I'
  out[1] = 0x49; // 'I'
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifd0Start, true);

  const writeIfd = (start: number, list: EntrySpec[]) => {
    dv.setUint16(start, list.length, true);
    let dataCursor = start + 2 + list.length * 12 + 4;
    list.forEach((e, idx) => {
      const off = start + 2 + idx * 12;
      dv.setUint16(off, e.tag, true);
      dv.setUint16(off + 2, e.type, true);
      dv.setUint32(off + 4, e.count, true);
      if (e.data.length <= 4) {
        out.set(e.data, off + 8);
      } else {
        dv.setUint32(off + 8, dataCursor, true);
        out.set(e.data, dataCursor);
        dataCursor += e.data.length + (e.data.length & 1);
      }
    });
    // Next IFD offset = 0
    dv.setUint32(start + 2 + list.length * 12, 0, true);
  };

  writeIfd(ifd0Start, ifd0Entries);
  if (hasExif) writeIfd(exifStart, exifEntries);
  if (hasGps) writeIfd(gpsStart, gpsEntries);

  return out;
}

/**
 * Injects synthetic EXIF, optional XMP, optional COM comment, optional ICC profile, and optional trailing bytes
 * right after the SOI (`FF D8`) of any valid JPEG. Used for the instant sample photo and unit tests.
 */
export function injectJpegMetadata(
  jpegBytes: Uint8Array,
  opts: {
    exif?: SyntheticExifOptions;
    xmpXml?: string;
    comment?: string;
    iccProfileBytes?: Uint8Array;
    trailingBytes?: Uint8Array;
  }
): Uint8Array {
  if (detectImageFormat(jpegBytes) !== 'jpeg') {
    throw new Error('injectJpegMetadata requires a valid JPEG starting with FF D8');
  }

  const wrapSegment = (marker: number, payload: Uint8Array): Uint8Array => {
    const seg = new Uint8Array(4 + payload.length);
    seg[0] = 0xff;
    seg[1] = marker;
    const len = payload.length + 2;
    seg[2] = (len >> 8) & 0xff;
    seg[3] = len & 0xff;
    seg.set(payload, 4);
    return seg;
  };

  const parts: Uint8Array[] = [jpegBytes.subarray(0, 2)];

  if (opts.exif) {
    const tiff = buildSyntheticTiffExif(opts.exif);
    const prefix = textEncoder.encode('Exif\0\0');
    parts.push(wrapSegment(0xe1, concatUint8Arrays([prefix, tiff])));
  }

  if (opts.xmpXml) {
    const prefix = textEncoder.encode('http://ns.adobe.com/xap/1.0/\0');
    parts.push(wrapSegment(0xe1, concatUint8Arrays([prefix, textEncoder.encode(opts.xmpXml)])));
  }

  if (opts.iccProfileBytes) {
    const prefix = textEncoder.encode('ICC_PROFILE\0');
    const hdr = new Uint8Array([1, 1]); // chunk 1 of 1
    parts.push(wrapSegment(0xe2, concatUint8Arrays([prefix, hdr, opts.iccProfileBytes])));
  }

  if (opts.comment) {
    parts.push(wrapSegment(0xfe, textEncoder.encode(opts.comment)));
  }

  parts.push(jpegBytes.subarray(2));

  if (opts.trailingBytes && opts.trailingBytes.length > 0) {
    parts.push(opts.trailingBytes);
  }

  return concatUint8Arrays(parts);
}
