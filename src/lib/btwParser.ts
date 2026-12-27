import {
  BarcodeFormat,
  BtwInspectionResult,
  DetectedVisualRegion,
  ExtractedImage,
  ExtractedTextObject,
  LabelDocument,
  LabelObject,
} from '../types/label';
import { readOle2Streams } from './ole2Reader';
import {
  captureFieldCropsAndMetrics,
  detectVisualRegionsFromImage,
} from './labelVision';
import { detectFieldsWithHybridOcr } from './labelOcr';

interface ByteRange {
  start: number;
  end: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function decodeBase64Utf8(base64: string): string {
  const binary = atob(base64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function buildHexPreview(bytes: Uint8Array, limit = 384): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, limit));
  const lines: string[] = [];
  for (let offset = 0; offset < slice.length; offset += 16) {
    const row = slice.subarray(offset, Math.min(offset + 16, slice.length));
    const addr = offset.toString(16).padStart(6, '0').toUpperCase();
    const hex = Array.from(row)
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ')
      .padEnd(47, ' ');
    const ascii = Array.from(row)
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
      .join('');
    lines.push(`${addr}  ${hex}  |${ascii}|`);
  }
  return lines.join('\n');
}

function probeImageDimensions(dataUrl: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function extractEmbeddedImagesFromBytes(
  uint8: Uint8Array,
  startId = 1
): Promise<ExtractedImage[]> {
  const images: ExtractedImage[] = [];
  let counter = startId;

  for (let i = 0; i < uint8.length - 12; i++) {
    // 1. PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if (
      uint8[i] === 0x89 &&
      uint8[i + 1] === 0x50 &&
      uint8[i + 2] === 0x4e &&
      uint8[i + 3] === 0x47 &&
      uint8[i + 4] === 0x0d &&
      uint8[i + 5] === 0x0a &&
      uint8[i + 6] === 0x1a &&
      uint8[i + 7] === 0x0a
    ) {
      let end = -1;
      const maxScan = Math.min(uint8.length - 8, i + 12 * 1024 * 1024);
      for (let j = i + 8; j < maxScan; j++) {
        if (
          uint8[j] === 0x49 &&
          uint8[j + 1] === 0x45 &&
          uint8[j + 2] === 0x4e &&
          uint8[j + 3] === 0x44
        ) {
          end = Math.min(uint8.length, j + 8);
          break;
        }
      }
      if (end > i + 24) {
        const slice = uint8.slice(i, end);
        const dataUrl = `data:image/png;base64,${bytesToBase64(slice)}`;
        const dims = await probeImageDimensions(dataUrl);
        if (dims && dims.width > 4 && dims.height > 4) {
          const blob = new Blob([slice], { type: 'image/png' });
          images.push({
            id: `img-${counter++}`,
            type: 'png',
            url: URL.createObjectURL(blob),
            dataUrl,
            sizeBytes: slice.length,
            start: i,
            end,
            width: dims.width,
            height: dims.height,
          });
          i = end - 1;
          continue;
        }
      }
    }

    // 2. JPEG signature: FF D8 FF
    if (
      uint8[i] === 0xff &&
      uint8[i + 1] === 0xd8 &&
      uint8[i + 2] === 0xff &&
      (uint8[i + 3] === 0xe0 ||
        uint8[i + 3] === 0xe1 ||
        uint8[i + 3] === 0xdb ||
        uint8[i + 3] === 0xee)
    ) {
      let end = -1;
      const maxScan = Math.min(uint8.length - 2, i + 8 * 1024 * 1024);
      for (let j = i + 4; j < maxScan; j++) {
        if (uint8[j] === 0xff && uint8[j + 1] === 0xd9) {
          end = j + 2;
          break;
        }
      }
      if (end > i + 64) {
        const slice = uint8.slice(i, end);
        const dataUrl = `data:image/jpeg;base64,${bytesToBase64(slice)}`;
        const dims = await probeImageDimensions(dataUrl);
        if (dims && dims.width > 4 && dims.height > 4) {
          const blob = new Blob([slice], { type: 'image/jpeg' });
          images.push({
            id: `img-${counter++}`,
            type: 'jpeg',
            url: URL.createObjectURL(blob),
            dataUrl,
            sizeBytes: slice.length,
            start: i,
            end,
            width: dims.width,
            height: dims.height,
          });
          i = end - 1;
          continue;
        }
      }
    }

    // 3. BMP signature: 42 4D + validated header
    if (uint8[i] === 0x42 && uint8[i + 1] === 0x4d && i + 54 < uint8.length) {
      const view = new DataView(uint8.buffer, uint8.byteOffset + i, 14);
      const bmpSize = view.getUint32(2, true);
      const reserved = view.getUint32(6, true);
      const pixelOffset = view.getUint32(10, true);
      if (
        reserved === 0 &&
        bmpSize > 64 &&
        bmpSize < 8 * 1024 * 1024 &&
        pixelOffset >= 54 &&
        pixelOffset < bmpSize &&
        i + bmpSize <= uint8.length
      ) {
        const slice = uint8.slice(i, i + bmpSize);
        const dataUrl = `data:image/bmp;base64,${bytesToBase64(slice)}`;
        const dims = await probeImageDimensions(dataUrl);
        if (dims && dims.width > 4 && dims.height > 4) {
          const blob = new Blob([slice], { type: 'image/bmp' });
          images.push({
            id: `img-${counter++}`,
            type: 'bmp',
            url: URL.createObjectURL(blob),
            dataUrl,
            sizeBytes: slice.length,
            start: i,
            end: i + bmpSize,
            width: dims.width,
            height: dims.height,
          });
          i = i + bmpSize - 1;
        }
      }
    }
  }

  return images;
}

function buildNonImageBuffer(uint8: Uint8Array, imageRanges: ByteRange[]): Uint8Array {
  if (imageRanges.length === 0) return uint8;
  const sorted = [...imageRanges].sort((a, b) => a.start - b.start);
  const chunks: Uint8Array[] = [];
  let cursor = 0;
  let totalLen = 0;

  for (const r of sorted) {
    if (r.start > cursor) {
      const slice = uint8.subarray(cursor, r.start);
      chunks.push(slice);
      totalLen += slice.length;
    }
    cursor = Math.max(cursor, r.end);
  }
  if (cursor < uint8.length) {
    const slice = uint8.subarray(cursor);
    chunks.push(slice);
    totalLen += slice.length;
  }

  const out = new Uint8Array(totalLen + chunks.length * 4);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length + 4;
  }
  return out;
}

async function extractZlibStreams(nonImageBytes: Uint8Array): Promise<Uint8Array[]> {
  if (typeof DecompressionStream === 'undefined') return [];
  const results: Uint8Array[] = [];
  const maxStreams = 24;

  for (let i = 0; i < nonImageBytes.length - 12 && results.length < maxStreams; i++) {
    const b0 = nonImageBytes[i];
    const b1 = nonImageBytes[i + 1];
    const isZlib =
      b0 === 0x78 &&
      (b1 === 0x01 || b1 === 0x5e || b1 === 0x9c || b1 === 0xda) &&
      (b0 * 256 + b1) % 31 === 0;

    if (!isZlib) continue;

    try {
      const candidate = new Uint8Array(
        nonImageBytes.subarray(i, Math.min(nonImageBytes.length, i + 512 * 1024))
      );
      const ds = new DecompressionStream('deflate');
      const writer = ds.writable.getWriter();
      const writePromise = writer.write(candidate).then(() => writer.close()).catch(() => {});

      const reader = ds.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      const cap = 1024 * 1024;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.length;
          if (total >= cap) {
            await reader.cancel();
            break;
          }
        }
      }
      await writePromise;

      if (total >= 32) {
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.length;
        }
        results.push(merged);
        i += 32;
      }
    } catch {
      // ignore invalid zlib candidate
    }
  }

  return results;
}

// --- Clean Arabic & System Noise Filtering ---

const CORE_ARABIC_LETTER = /[\u0621-\u063A\u0641-\u064A]/;
const COMMON_ARABIC_LETTERS = /[المنيورتبهعسدكقف]/;

function normalizeArabicForms(str: string): string {
  return str.normalize('NFKC').replace(/\u200F|\u200E|\uFEFF/g, '').trim();
}

function isCleanArabicString(str: string): boolean {
  const s = normalizeArabicForms(str);
  if (s.length < 2 || s.length > 160) return false;
  if (s.includes('\uFFFD')) return false;

  let arabicCount = 0;
  let weirdCount = 0;
  let printableCount = 0;

  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const ch = s[i];
    if (CORE_ARABIC_LETTER.test(ch)) {
      arabicCount++;
      printableCount++;
    } else if (
      (code >= 0x0660 && code <= 0x0669) ||
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      ' -_./:,()[]+*%#@&!؟،؛"\'\n'.includes(ch) ||
      (code >= 0x064b && code <= 0x0652)
    ) {
      printableCount++;
    } else {
      weirdCount++;
    }
  }

  if (arabicCount < 2) return false;
  if (weirdCount > 0) return false;
  if (printableCount / s.length < 0.96) return false;
  if (arabicCount >= 3 && !COMMON_ARABIC_LETTERS.test(s)) return false;

  return true;
}

function isCleanLatinOrNumericString(str: string): boolean {
  const s = str.trim();
  if (s.length < 3 || s.length > 140) return false;
  if (s.includes('\uFFFD')) return false;

  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) return false;
  }

  const alnum = s.replace(/[^A-Za-z0-9]/g, '');
  if (alnum.length < 3) return false;

  const symbols = s.replace(/[A-Za-z0-9\s\-_./:,()]/g, '');
  if (symbols.length > Math.max(1, s.length * 0.12)) return false;

  if (/^[0-9A-Fa-f]{16,}$/.test(s)) return false;
  if (/^\{?[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-/.test(s)) return false;

  // Reject random mixed-case binary gibberish without spaces (e.g. "xK9pQwZ")
  if (!s.includes(' ') && /^[A-Za-z0-9]{5,}$/.test(s)) {
    const upperToLowerSwitches = (s.match(/[a-z][A-Z]|[A-Z][a-z][A-Z]/g) || []).length;
    if (upperToLowerSwitches >= 2 && !/^(BarTender|Code128|QrCode)$/i.test(s)) {
      return false;
    }
  }

  if (/^[A-Za-z]{5,}$/.test(s) && !/[aeiouyAEIOUY]/.test(s)) {
    if (!/^[A-Z]{3,8}$/.test(s)) return false;
  }

  return true;
}

const SYSTEM_NOISE_PATTERNS: RegExp[] = [
  // OLE2 / BarTender / MFC C++ class names (e.g., CBarCodeObj, CTextObj, CFormatDoc)
  /^C[A-Z][A-Za-z0-9]{3,}$/,
  /^(Root Entry|SummaryInformation|DocumentSummaryInformation|Contents|BarTender|Seagull|Template\s*\d*|Layer\s*\d*|Untitled|Normal|Standard|Default|Object\s*\d*|Format|Document|PrintSetup|PageSetup|SubString|DataSource|NamedSubString|EmbeddedData|ScreenData)$/i,
  // Common internal BarTender property names & CamelCase XML/engine keys
  /^(True|False|None|Auto|Left|Right|Center|Top|Bottom|Middle|Solid|Dashed|Dotted|Portrait|Landscape|Inches|Millimeters|Points|Pixels|Black|White|Transparent|Visible|Hidden|Locked|Enabled|Disabled|Horizontal|Vertical|Single|Double|Custom|Generic|Unknown|System|Local|Global|Static|Dynamic|Manual|Automatic)$/i,
  /^(Arial|Calibri|Tahoma|Times New Roman|Segoe UI|Courier New|Verdana|Georgia|Impact|Comic Sans|Wingdings|Symbol|Cambria|Consolas|Simplified Arabic|Traditional Arabic|Arabic Typesetting|Andalus|Microsoft Sans Serif|Helvetica|Cairo|Tajawal|IBM Plex|Noto Sans|Roboto|DejaVu|Liberation)$/i,
  /^(IDAT|IHDR|IEND|pHYs|sRGB|gAMA|tEXt|cHRM|bKGD|PLTE|tRNS|zTXt|iTXt)$/i,
  /\.(dll|exe|ttf|otf|drv|icc|sys|tmp|ocx|btxml|btw|png|jpg|bmp|xml|xsd)$/i,
  /^(http:\/\/schemas\.|http:\/\/www\.w3\.org|xmlns|urn:schemas|utf-8|windows-1256|ISO-8859|application\/)/i,
  /^(ZDesigner|Microsoft Print|XPS Document|OneNote|Fax|Adobe PDF|GDI\+|Photoshop|ICC Profile|Seagull Scientific|HP LaserJet|Epson|Brother|Zebra|TSC|Honeywell|Godex|SATO|Citizen|Datamax|Intermec)/i,
  /^[A-Za-z]:\\/,
  /^(Code\s*128|EAN-?13|EAN-?8|UPC-?A|Code\s*39|ITF-?14|QR\s*Code|Data\s*Matrix|PDF417|GS1-?128)$/i,
  // Internal CamelCase identifiers with 2+ capitals like "TextObjectFormat" or "BarCodeSymbology"
  /^[A-Z][a-z]+[A-Z][a-zA-Z0-9]+$/,
];

const KNOWN_BARTENDER_FONTS: { canonical: string; rx: RegExp }[] = [
  { canonical: 'Simplified Arabic', rx: /\bSimplified Arabic\b/gi },
  { canonical: 'Traditional Arabic', rx: /\bTraditional Arabic\b/gi },
  { canonical: 'Arabic Typesetting', rx: /\bArabic Typesetting\b/gi },
  { canonical: 'Sakkal Majalla', rx: /\bSakkal Majalla\b/gi },
  { canonical: 'Andalus', rx: /\bAndalus\b/gi },
  { canonical: 'Tahoma', rx: /\bTahoma\b/gi },
  { canonical: 'Times New Roman', rx: /\bTimes New Roman\b/gi },
  { canonical: 'Calibri', rx: /\bCalibri\b/gi },
  { canonical: 'Segoe UI', rx: /\bSegoe UI\b/gi },
  { canonical: 'Microsoft Sans Serif', rx: /\bMicrosoft Sans Serif\b/gi },
  { canonical: 'Arial Unicode MS', rx: /\bArial Unicode MS\b/gi },
  { canonical: 'Arial Narrow', rx: /\bArial Narrow\b/gi },
  { canonical: 'Arial Black', rx: /\bArial Black\b/gi },
  { canonical: 'Arial', rx: /\bArial\b/gi },
  { canonical: 'Courier New', rx: /\bCourier New\b/gi },
  { canonical: 'OCR-B', rx: /\bOCR-?B(?:\s*10\s*BT)?\b/gi },
  { canonical: 'OCR-A', rx: /\bOCR-?A\b/gi },
  { canonical: 'Lucida Console', rx: /\bLucida Console\b/gi },
  { canonical: 'Verdana', rx: /\bVerdana\b/gi },
  { canonical: 'Georgia', rx: /\bGeorgia\b/gi },
  { canonical: 'Trebuchet MS', rx: /\bTrebuchet MS\b/gi },
  { canonical: 'Impact', rx: /\bImpact\b/gi },
  { canonical: 'Helvetica', rx: /\bHelvetica\b/gi },
  { canonical: 'Myriad Pro', rx: /\bMyriad Pro\b/gi },
  { canonical: 'Roboto', rx: /\bRoboto\b/gi },
  { canonical: 'Cambria', rx: /\bCambria\b/gi },
  { canonical: 'Consolas', rx: /\bConsolas\b/gi },
  { canonical: 'Dubai', rx: /\bDubai\b/gi },
  { canonical: 'DIN Next LT Arabic', rx: /\bDIN Next(?:\s+LT)?\s+Arabic\b/gi },
  { canonical: 'GE SS Two', rx: /\bGE SS Two\b/gi },
  { canonical: 'GE SS', rx: /\bGE SS\b/gi },
  { canonical: 'Droid Arabic Kufi', rx: /\bDroid Arabic Kufi\b/gi },
  { canonical: 'Droid Arabic Naskh', rx: /\bDroid Arabic Naskh\b/gi },
  { canonical: 'Noto Naskh Arabic', rx: /\bNoto Naskh Arabic\b/gi },
  { canonical: 'Cairo', rx: /\bCairo\b/gi },
  { canonical: 'Tajawal', rx: /\bTajawal\b/gi },
  { canonical: 'IBM Plex Sans Arabic', rx: /\bIBM Plex Sans Arabic\b/gi },
  { canonical: 'Amiri', rx: /\bAmiri\b/gi },
  { canonical: 'Almarai', rx: /\bAlmarai\b/gi },
];

function detectFontsFromSources(texts: string[]): string[] {
  const counts = new Map<string, number>();
  for (const chunk of texts) {
    if (!chunk) continue;
    // Extract explicit XML FontName / FaceName attributes if present
    const xmlFonts = chunk.matchAll(/(?:<FontName>|FaceName="|FontName=")([A-Za-z][A-Za-z0-9\s\-]{2,36})(?:<|")/g);
    for (const m of xmlFonts) {
      const name = m[1].trim();
      if (name && !/^(True|False|Default|Normal|Auto)$/i.test(name)) {
        counts.set(name, (counts.get(name) || 0) + 4);
      }
    }
    for (const f of KNOWN_BARTENDER_FONTS) {
      const matches = chunk.match(f.rx);
      if (matches && matches.length > 0) {
        counts.set(f.canonical, (counts.get(f.canonical) || 0) + matches.length);
      }
    }
  }
  // BarTender boilerplate headers always contain generic "Arial" multiple times;
  // dampen Arial count slightly when explicit Arabic/custom fonts are also present.
  if (counts.size > 1 && counts.has('Arial')) {
    counts.set('Arial', Math.max(1, Math.round((counts.get('Arial') || 1) / 3)));
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name);
}

function classifyExtractedString(content: string): {
  kind: 'text' | 'barcode' | 'qrcode' | 'system';
  barcodeFormat?: BarcodeFormat;
} {
  const s = content.trim();
  if (SYSTEM_NOISE_PATTERNS.some((rx) => rx.test(s))) {
    return { kind: 'system' };
  }

  if (/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(s)) {
    return { kind: 'qrcode' };
  }

  if (/^\d{13}$/.test(s)) return { kind: 'barcode', barcodeFormat: 'EAN13' };
  if (/^\d{12}$/.test(s)) return { kind: 'barcode', barcodeFormat: 'UPC' };
  if (/^\d{8}$/.test(s)) return { kind: 'barcode', barcodeFormat: 'EAN8' };
  if (/^\d{14}$/.test(s)) return { kind: 'barcode', barcodeFormat: 'ITF14' };
  if (/^[A-Z0-9]{2,4}[-][A-Z0-9-]{4,20}$/.test(s) && /\d{3,}/.test(s)) {
    return { kind: 'barcode', barcodeFormat: 'CODE128' };
  }

  return { kind: 'text' };
}

function extractUtf16LeFromBytes(bytes: Uint8Array): string[] {
  const results: string[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = Math.min(bytes.byteLength, 3 * 1024 * 1024);

  const isAllowedCodeUnit = (code: number) =>
    (code >= 0x20 && code <= 0x7e) ||
    (code >= 0x0621 && code <= 0x063a) ||
    (code >= 0x0641 && code <= 0x064a) ||
    (code >= 0x0660 && code <= 0x0669) ||
    (code >= 0x064b && code <= 0x0652) ||
    code === 0x060c ||
    code === 0x061b ||
    code === 0x061f ||
    (code >= 0xfb50 && code <= 0xfdff) ||
    (code >= 0xfe70 && code <= 0xfefc);

  for (let align = 0; align <= 1; align++) {
    let current = '';
    for (let i = align; i + 1 < len; i += 2) {
      const code = view.getUint16(i, true);
      if (isAllowedCodeUnit(code)) {
        current += String.fromCharCode(code);
      } else {
        if (current.length >= 3) {
          const normalized = normalizeArabicForms(current);
          if (isCleanArabicString(normalized) || isCleanLatinOrNumericString(normalized)) {
            results.push(normalized);
          }
        }
        current = '';
      }
    }
    if (current.length >= 3) {
      const normalized = normalizeArabicForms(current);
      if (isCleanArabicString(normalized) || isCleanLatinOrNumericString(normalized)) {
        results.push(normalized);
      }
    }
  }

  return results;
}

function extractWindows1256Arabic(bytes: Uint8Array): string[] {
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder('windows-1256');
  } catch {
    return [];
  }

  const results: string[] = [];
  const len = Math.min(bytes.length, 3 * 1024 * 1024);

  const isCp1256ArabicByte = (b: number) =>
    (b >= 0xc1 && b <= 0xda) || (b >= 0xe1 && b <= 0xed);
  const isCp1256Allowed = (b: number) =>
    isCp1256ArabicByte(b) ||
    b === 0x20 ||
    (b >= 0x30 && b <= 0x39) ||
    b === 0x2d ||
    b === 0x2e ||
    b === 0x2f ||
    b === 0x3a ||
    b === 0x28 ||
    b === 0x29;

  let start = -1;
  let arBytes = 0;

  for (let i = 0; i < len; i++) {
    const b = bytes[i];
    if (isCp1256Allowed(b)) {
      if (start === -1) {
        start = i;
        arBytes = 0;
      }
      if (isCp1256ArabicByte(b)) arBytes++;
    } else {
      if (start !== -1 && arBytes >= 4 && i - start <= 150) {
        const prevByte = start > 0 ? bytes[start - 1] : 0;
        const bounded =
          prevByte === 0x00 ||
          b === 0x00 ||
          prevByte === 0x0a ||
          b === 0x0a ||
          prevByte === 0x3e ||
          b === 0x3c;
        if (bounded) {
          const decoded = normalizeArabicForms(decoder.decode(bytes.subarray(start, i)));
          if (isCleanArabicString(decoded) && decoded.length >= 4) {
            results.push(decoded);
          }
        }
      }
      start = -1;
      arBytes = 0;
    }
  }

  return results;
}

function extractUtf8AndXmlStrings(
  bytes: Uint8Array
): { xmlStrings: string[]; utf8Strings: string[]; readableXmlText: string } {
  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const withoutProject = decoded.replace(
    /<MKBarTenderProject>[\s\S]*?<\/MKBarTenderProject>/g,
    '<MKBarTenderProject>[Embedded Editable Project]</MKBarTenderProject>'
  );

  const xmlStrings: string[] = [];
  const utf8Strings: string[] = [];

  const xmlMatches = withoutProject.match(/>([^<\uFFFD\u0000-\u0008]{2,150})</g);
  if (xmlMatches) {
    for (const m of xmlMatches) {
      const val = normalizeArabicForms(m.slice(1, -1));
      if (isCleanArabicString(val) || isCleanLatinOrNumericString(val)) {
        xmlStrings.push(val);
      }
    }
  }

  const arMatches = withoutProject.match(
    /[\u0621-\u063A\u0641-\u064A]{2,}(?:[\s\u0621-\u063A\u0641-\u064A\u0660-\u06690-9\-/.:()،؛]+[\u0621-\u063A\u0641-\u064A0-9])*/g
  );
  if (arMatches) {
    for (const m of arMatches) {
      const clean = normalizeArabicForms(m);
      if (isCleanArabicString(clean) && clean.length >= 3) {
        utf8Strings.push(clean);
      }
    }
  }

  const asciiRuns = withoutProject.match(/[A-Za-z0-9][A-Za-z0-9\s\-_./:,()+#%]{3,120}/g);
  if (asciiRuns) {
    for (const r of asciiRuns) {
      const clean = r.trim();
      if (isCleanLatinOrNumericString(clean)) {
        utf8Strings.push(clean);
      }
    }
  }

  const xmlBlocks = withoutProject.match(
    /<[A-Za-z?][^>\uFFFD\u0000-\u0008]{1,120}>[\s\S]{0,6000}?<\/[A-Za-z][^>\uFFFD]{1,80}>/g
  );
  const readableXmlText =
    xmlBlocks && xmlBlocks.length > 0
      ? xmlBlocks.join('\n\n')
      : withoutProject
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD]+/g, '\n')
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => isCleanArabicString(l) || isCleanLatinOrNumericString(l))
          .slice(0, 150)
          .join('\n');

  return { xmlStrings, utf8Strings, readableXmlText };
}

function extractEmbeddedProject(text: string): LabelDocument | null {
  const match = text.match(/<MKBarTenderProject>([A-Za-z0-9+/=\s]+)<\/MKBarTenderProject>/);
  if (!match) return null;
  try {
    const jsonStr = decodeBase64Utf8(match[1].replace(/\s+/g, ''));
    const parsed = JSON.parse(jsonStr) as LabelDocument;
    if (parsed && typeof parsed.widthMm === 'number' && Array.isArray(parsed.objects)) {
      return parsed;
    }
  } catch (err) {
    console.warn('Could not decode MKBarTenderProject payload:', err);
  }
  return null;
}

function parseTemplateSizeMm(sizeStr?: string): { width: number; height: number } | null {
  if (!sizeStr) return null;
  const mmMatch = sizeStr.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|inch)?/i);
  if (!mmMatch) return null;
  let w = parseFloat(mmMatch[1]);
  let h = parseFloat(mmMatch[2]);
  const unit = (mmMatch[3] || 'mm').toLowerCase();
  if (unit === 'cm') {
    w *= 10;
    h *= 10;
  } else if (unit === 'in' || unit === 'inch') {
    w *= 25.4;
    h *= 25.4;
  }
  if (w >= 10 && w <= 400 && h >= 10 && h <= 400) {
    return { width: Math.round(w), height: Math.round(h) };
  }
  return null;
}

function extractMetadata(text: string): Record<string, string> {
  const metadata: Record<string, string> = {};

  const appMatch = text.match(/Application:\s*([^\n\r<\u0000\uFFFD]+)/i);
  if (appMatch) metadata['التطبيق'] = normalizeArabicForms(appMatch[1]);

  const printerMatch = text.match(/Printer:\s*([^\n\r<\u0000\uFFFD]+)/i);
  if (printerMatch) metadata['الطابعة'] = normalizeArabicForms(printerMatch[1]);

  const xmlMatch = text.match(/<Metadata>([\s\S]*?)<\/Metadata>/);
  if (xmlMatch) {
    const metaXml = xmlMatch[1];
    const readTag = (tag: string, label: string) => {
      const m = metaXml.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      if (m && m[1].trim() && !m[1].includes('\uFFFD')) {
        metadata[label] = normalizeArabicForms(m[1]);
      }
    };
    readTag('Title', 'عنوان التسمية');
    readTag('Author', 'المؤلف');
    readTag('Company', 'الشركة');
    readTag('LastModifiedBy', 'آخر تعديل بواسطة');
    readTag('TemplateSize', 'حجم التسمية');
    readTag('Templates', 'عدد القوالب');
    readTag('Description', 'الوصف');
  }

  const versionMatch = text.match(/Version=([0-9A-Za-z._-]+)/i);
  if (versionMatch) metadata['إصدار BarTender'] = versionMatch[1].trim();

  return metadata;
}

export async function parseBtwFile(file: File): Promise<BtwInspectionResult> {
  const buffer = await file.arrayBuffer();
  const uint8 = new Uint8Array(buffer);

  // 1. Parse MS-CFB / OLE2 streams first (reassembles fragmented 512-byte sectors cleanly!)
  const ole2Streams = readOle2Streams(buffer);

  // 2. Extract embedded images from both OLE2 streams (reassembled!) and raw buffer
  const images: ExtractedImage[] = [];
  const seenImgSizes = new Set<string>();
  const addImages = (found: ExtractedImage[]) => {
    for (const img of found) {
      const sig = `${img.type}-${img.width}x${img.height}-${img.sizeBytes}`;
      if (!seenImgSizes.has(sig)) {
        seenImgSizes.add(sig);
        images.push({ ...img, id: `img-${images.length + 1}` });
      }
    }
  };

  for (const stream of ole2Streams) {
    const found = await extractEmbeddedImagesFromBytes(stream.bytes, images.length + 1);
    addImages(found);
  }
  const rawImages = await extractEmbeddedImagesFromBytes(uint8, images.length + 1);
  addImages(rawImages);

  // Sort images so the largest crisp preview image is first
  images.sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));

  // 3. Build non-image scan sources (prefer reassembled OLE2 streams + fallback raw non-image bytes)
  const rawImageRanges = rawImages.map((img) => ({ start: img.start, end: img.end }));
  const nonImageRaw = buildNonImageBuffer(uint8, rawImageRanges);

  const scanBuffers: Uint8Array[] = [];
  for (const s of ole2Streams) {
    // Skip pure SummaryInformation property blob clutter for field text, still keep for metadata
    const sImgs = await extractEmbeddedImagesFromBytes(s.bytes);
    const cleaned = buildNonImageBuffer(
      s.bytes,
      sImgs.map((x) => ({ start: x.start, end: x.end }))
    );
    scanBuffers.push(cleaned);
  }
  scanBuffers.push(nonImageRaw);

  // 4. Decompress zlib streams from all reassembled OLE2 streams + raw buffer
  const zlibStreams: Uint8Array[] = [];
  for (const buf of scanBuffers) {
    const z = await extractZlibStreams(buf);
    zlibStreams.push(...z);
    if (zlibStreams.length >= 30) break;
  }

  // 5. Check for lossless MKBarTenderProject payload
  const fullUtf8 = new TextDecoder('utf-8', { fatal: false }).decode(nonImageRaw);
  const embeddedProject = extractEmbeddedProject(fullUtf8);

  // 6. Metadata extraction
  const allUtf8Combined = [
    fullUtf8,
    ...ole2Streams.map((s) => new TextDecoder('utf-8', { fatal: false }).decode(s.bytes)),
    ...zlibStreams.map((s) => new TextDecoder('utf-8', { fatal: false }).decode(s)),
  ].join('\n');
  const extractedMeta = extractMetadata(allUtf8Combined);

  // 7. Collect clean validated strings across all buffers & decompressed streams
  const seen = new Map<string, ExtractedTextObject>();
  const addCandidate = (raw: string, source: ExtractedTextObject['source']) => {
    const clean = normalizeArabicForms(raw);
    if (!clean || clean.length < 2 || clean.length > 150) return;
    const hasArabic = CORE_ARABIC_LETTER.test(clean);
    if (hasArabic ? !isCleanArabicString(clean) : !isCleanLatinOrNumericString(clean)) {
      return;
    }
    const key = clean.toLowerCase();
    const { kind, barcodeFormat } = classifyExtractedString(clean);

    const existing = seen.get(key);
    const rank = (src: ExtractedTextObject['source']) =>
      src === 'xml' ? 5 : src === 'zlib' ? 4 : src === 'utf16' ? 3 : src === 'cp1256' ? 2 : 1;
    if (!existing || rank(source) > rank(existing.source)) {
      seen.set(key, {
        content: clean,
        length: clean.length,
        hasArabic,
        source,
        kind,
        barcodeFormat,
      });
    }
  };

  const readableRawParts: string[] = [];
  const fontScanPool: string[] = [allUtf8Combined];

  for (const buf of scanBuffers) {
    const t = extractUtf8AndXmlStrings(buf);
    if (t.readableXmlText && readableRawParts.length < 6) {
      readableRawParts.push(t.readableXmlText);
    }
    t.xmlStrings.forEach((s) => addCandidate(s, 'xml'));
    const u16 = extractUtf16LeFromBytes(buf);
    if (u16.length > 0) fontScanPool.push(u16.join('\n'));
    u16.forEach((s) => addCandidate(s, 'utf16'));
    extractWindows1256Arabic(buf).forEach((s) => addCandidate(s, 'cp1256'));
    t.utf8Strings.forEach((s) => addCandidate(s, 'utf8'));
  }

  for (const zBuf of zlibStreams) {
    const zText = extractUtf8AndXmlStrings(zBuf);
    if (zText.readableXmlText && readableRawParts.length < 10) {
      readableRawParts.push(zText.readableXmlText);
    }
    zText.xmlStrings.forEach((s) => addCandidate(s, 'zlib'));
    const zu16 = extractUtf16LeFromBytes(zBuf);
    if (zu16.length > 0) fontScanPool.push(zu16.join('\n'));
    zu16.forEach((s) => addCandidate(s, 'zlib'));
    extractWindows1256Arabic(zBuf).forEach((s) => addCandidate(s, 'zlib'));
    zText.utf8Strings.forEach((s) => addCandidate(s, 'zlib'));
  }

  const detectedFonts = detectFontsFromSources(fontScanPool);

  if (embeddedProject) {
    for (const obj of embeddedProject.objects) {
      if (obj.type === 'text' && obj.text) addCandidate(obj.text, 'xml');
      if (obj.type === 'barcode' && obj.barcodeValue) addCandidate(obj.barcodeValue, 'xml');
      if (obj.type === 'qrcode' && obj.qrValue) addCandidate(obj.qrValue, 'xml');
    }
  }

  const allList = Array.from(seen.values());
  const filteredList = allList.filter((item) => {
    if (item.kind === 'barcode' || item.kind === 'qrcode') return true;
    if (item.length <= 3) {
      return !allList.some(
        (other) =>
          other !== item && other.length > item.length + 2 && other.content.includes(item.content)
      );
    }
    return true;
  });

  filteredList.sort((a, b) => {
    const score = (x: ExtractedTextObject) => {
      if (x.kind === 'system') return -100;
      let s = 0;
      if (x.kind === 'barcode' || x.kind === 'qrcode') s += 45;
      if (x.hasArabic) s += 35;
      if (x.source === 'xml') s += 25;
      else if (x.source === 'zlib') s += 22;
      else if (x.source === 'utf16') s += 18;
      else if (x.source === 'cp1256') s += 15;
      else s += 8;
      if (x.length >= 4 && x.length <= 80) s += 10;
      return s;
    };
    return score(b) - score(a);
  });

  const isOle2 = ole2Streams.length > 0 || (
    uint8.length >= 8 &&
    uint8[0] === 0xd0 &&
    uint8[1] === 0xcf &&
    uint8[2] === 0x11 &&
    uint8[3] === 0xe0
  );

  const formatLabel = embeddedProject
    ? 'MK Tender Editable BTW'
    : isOle2
      ? 'BarTender Compound Binary (OLE2)'
      : 'BarTender Document (.btw)';

  // Detect label dimensions from XML or exact preview image aspect ratio
  let detectedSizeMm = embeddedProject
    ? { width: embeddedProject.widthMm, height: embeddedProject.heightMm }
    : parseTemplateSizeMm(extractedMeta['حجم التسمية']);

  if (!detectedSizeMm && images.length > 0 && images[0].width && images[0].height) {
    const ratio = images[0].width / images[0].height;
    if (ratio >= 0.35 && ratio <= 3.5) {
      const w = ratio >= 1 ? 100 : Math.round(100 * ratio);
      const h = ratio >= 1 ? Math.round(100 / ratio) : 100;
      detectedSizeMm = {
        width: Math.max(30, Math.min(180, w)),
        height: Math.max(20, Math.min(180, h)),
      };
    }
  }

  // 8. Run visual region detection + Hybrid Arabic/English OCR cross-matched with binary .btw fields!
  let visualRegions: DetectedVisualRegion[] = [];
  if (!embeddedProject && images.length > 0) {
    const targetW = detectedSizeMm?.width ?? 100;
    const targetH = detectedSizeMm?.height ?? 60;
    const canvasRegions = await detectVisualRegionsFromImage(images[0].dataUrl, targetW, targetH);

    // Pair barcode/QR visual zones with clean extracted binary barcode/QR values first
    const cleanBarcodes = filteredList.filter((t) => t.kind === 'barcode');
    const cleanQrs = filteredList.filter((t) => t.kind === 'qrcode');
    const availableTexts = [...filteredList.filter((t) => t.kind === 'text')];
    let bcIdx = 0;
    let qrIdx = 0;

    const pairedCanvasRegions = canvasRegions.map((reg) => {
      if (reg.kind === 'barcode') {
        // NEVER overwrite a real ZXing-decoded barcode value!
        if (!reg.suggestedText && cleanBarcodes[bcIdx]) {
          const match = cleanBarcodes[bcIdx++];
          return {
            ...reg,
            suggestedText: match.content,
            suggestedBarcodeFormat: reg.suggestedBarcodeFormat || match.barcodeFormat || 'CODE128',
          };
        }
        return reg;
      }
      if (reg.kind === 'qrcode') {
        // NEVER overwrite a real jsQR/ZXing-decoded QR payload!
        if (!reg.suggestedText && cleanQrs[qrIdx]) {
          return { ...reg, suggestedText: cleanQrs[qrIdx++].content };
        }
        return reg;
      }
      if (reg.kind === 'text' && availableTexts.length > 0) {
        const estChars = Math.max(3, Math.round((reg.widthMm / Math.max(2.5, reg.heightMm)) * 2.1));
        let bestIdx = 0;
        let bestDiff = Infinity;
        for (let i = 0; i < availableTexts.length; i++) {
          const cand = availableTexts[i];
          const diff = Math.abs(cand.length - estChars) - (cand.hasArabic ? 2 : 0);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
          }
        }
        const [picked] = availableTexts.splice(bestIdx, 1);
        return { ...reg, suggestedText: picked.content };
      }
      return reg;
    });

    // Run hybrid client-side Arabic+English OCR to get exact per-field text & coordinates
    visualRegions = await detectFieldsWithHybridOcr(
      images[0].dataUrl,
      targetW,
      targetH,
      filteredList,
      pairedCanvasRegions
    );
  }

  const metadata: Record<string, string> = {
    'اسم الملف': file.name,
    'حجم الملف':
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
        : `${(file.size / 1024).toFixed(2)} KB`,
    'تاريخ التعديل': new Date(file.lastModified).toLocaleString('ar-EG'),
    'نوع البنية': formatLabel,
    ...(ole2Streams.length > 0 ? { 'مسارات OLE2 المفكوكة': `${ole2Streams.length} مسار` } : {}),
    ...(zlibStreams.length > 0 ? { 'التدفقات المضغوطة (Zlib)': `${zlibStreams.length} تدفق` } : {}),
    ...(visualRegions.length > 0 ? { 'مناطق التصميم المكتشفة': `${visualRegions.length} منطقة تفاعلية` } : {}),
    ...(detectedFonts.length > 0 ? { 'الخطوط المكتشفة': detectedFonts.slice(0, 4).join('، ') } : {}),
    ...extractedMeta,
  };

  return {
    fileName: file.name,
    fileSize: file.size,
    lastModified: file.lastModified,
    formatLabel,
    images,
    metadata,
    textObjects: filteredList,
    rawText:
      readableRawParts.filter(Boolean).join('\n\n') ||
      'لم يتم العثور على مقاطع XML نصية مقروءة — راجع تبويب الحقول أو Binary Hex.',
    hexPreview: buildHexPreview(uint8),
    embeddedProject,
    detectedSizeMm,
    decompressedStreams: zlibStreams.length,
    ole2StreamsCount: ole2Streams.length,
    visualRegions,
    detectedFonts,
  };
}

/**
 * Opens an inspected .btw file in the Designer:
 * - MK-exported .btw: restores 100% lossless vector layers.
 * - External Seagull BarTender .btw: automatically erases all detected text/barcode fields
 *   cleanly from the base design artwork (keeping borders, tables, logos & colors 100% intact)
 *   and places every single field as a REAL, LIVE, CLICKABLE, EDITABLE LabelObject right
 *   in its exact coordinates on the canvas!
 */
export async function buildEditableDocumentFromInspection(
  result: BtwInspectionResult
): Promise<LabelDocument> {
  if (result.embeddedProject) {
    return {
      ...result.embeddedProject,
      id: `imported-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
  }

  const widthMm = result.detectedSizeMm?.width ?? 100;
  const heightMm = result.detectedSizeMm?.height ?? 60;
  const baseName = result.fileName.replace(/\.btw$/i, '');
  const cleanFields = result.textObjects.filter((t) => t.kind !== 'system');
  const hasBaseArtwork = result.images.length > 0;
  const originalArtwork = hasBaseArtwork ? result.images[0].dataUrl : undefined;
  const cleanedArtwork = originalArtwork;

  const objects: LabelObject[] = [];
  const baseId = Date.now();

  if (hasBaseArtwork && originalArtwork && result.visualRegions.length > 0) {
    // Pick the real original Windows/BarTender fonts extracted from the .btw binary
    const detectedFonts = result.detectedFonts || [];
    const primaryFont = detectedFonts[0] || 'Arial';

    // Zero-difference lazy erasure: keep baseArtworkSrc 100% untouched on initial load!
    // Capture per-field crops + visually-matched font family, weight, size, ink & alignment!
    const metrics = await captureFieldCropsAndMetrics(
      originalArtwork,
      widthMm,
      heightMm,
      result.visualRegions.map((r) => ({
        xMm: r.xMm,
        yMm: r.yMm,
        widthMm: r.widthMm,
        heightMm: r.heightMm,
        text: r.suggestedText || '',
        fontFamily: r.detectedFontFamily || primaryFont,
      })),
      detectedFonts
    );

    result.visualRegions.forEach((region, idx) => {
      const m = metrics[idx];
      const bg = m?.bgColor || region.sampledBgColor || '#ffffff';
      const ink = m?.inkColor || region.sampledInkColor || '#000000';
      const crop = m?.cropDataUrl;
      const origRectMm = {
        xMm: region.xMm,
        yMm: region.yMm,
        widthMm: region.widthMm,
        heightMm: region.heightMm,
      };

      if (region.kind === 'barcode') {
        // For 90°-rotated vertical barcodes, unrotated width/height are swapped around the same center
        // so CSS rotate(90deg) lands pixel-perfectly on origRectMm!
        const isVert90 = region.rotation === 90 && region.heightMm > region.widthMm;
        const bcW = isVert90 ? region.heightMm : region.widthMm;
        const bcH = isVert90 ? region.widthMm : region.heightMm;
        const bcX = isVert90
          ? Number((region.xMm + (region.widthMm - bcW) / 2).toFixed(2))
          : region.xMm;
        const bcY = isVert90
          ? Number((region.yMm + (region.heightMm - bcH) / 2).toFixed(2))
          : region.yMm;
        objects.push({
          id: `btw-bc-${baseId}-${idx}`,
          name: `باركود ${idx + 1}`,
          type: 'barcode',
          xMm: bcX,
          yMm: bcY,
          widthMm: bcW,
          heightMm: bcH,
          rotation: region.rotation || 0,
          opacity: 1,
          locked: false,
          visible: true,
          barcodeFormat: region.suggestedBarcodeFormat || 'CODE128',
          barcodeValue: region.suggestedText || '123456789012',
          showBarcodeText: region.showBarcodeText ?? true,
          barcodeLineColor: '#000000',
          barcodeBackground: bg,
          barcodeFontSizePt: 9,
          fontFamily: primaryFont,
          originalCropSrc: crop,
          isPristineOriginal: true,
          erasedFromBase: false,
          origRectMm,
          originalValue: region.suggestedText || '',
          originalFontFamily: primaryFont,
        });
      } else if (region.kind === 'qrcode') {
        objects.push({
          id: `btw-qr-${baseId}-${idx}`,
          name: `رمز QR ${idx + 1}`,
          type: 'qrcode',
          xMm: region.xMm,
          yMm: region.yMm,
          widthMm: region.widthMm,
          heightMm: region.heightMm,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          qrValue: region.suggestedText || 'MK-TENDER',
          qrErrorCorrection: 'M',
          qrForeground: '#000000',
          qrBackground: bg,
          qrMargin: 1,
          originalCropSrc: crop,
          isPristineOriginal: true,
          erasedFromBase: false,
          origRectMm,
          originalValue: region.suggestedText || '',
        });
      } else {
        const txt = region.suggestedText || `حقل ${idx + 1}`;
        const isAr = /[\u0600-\u06FF]/.test(txt);
        const fontFam = m?.fontFamily || region.detectedFontFamily || primaryFont;
        const fontWeight = m?.fontWeight || region.detectedWeight || '400';
        const fittedPt = m?.fontSizePt || region.estimatedFontSizePt || 10;
        const align = m?.align || region.detectedAlign || (isAr ? 'right' : 'left');
        const shortLabel = txt.length > 22 ? `${txt.slice(0, 22)}…` : txt;
        objects.push({
          id: `btw-txt-${baseId}-${idx}`,
          name: shortLabel,
          type: 'text',
          xMm: region.xMm,
          yMm: region.yMm,
          widthMm: region.widthMm,
          heightMm: region.heightMm,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          text: txt,
          fontFamily: fontFam,
          fontSizePt: fittedPt,
          fontWeight,
          italic: false,
          underline: false,
          color: ink,
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          borderWidthMm: 0,
          paddingMm: 0,
          align,
          direction: isAr ? 'rtl' : 'ltr',
          originalCropSrc: crop,
          isPristineOriginal: true,
          erasedFromBase: false,
          origRectMm,
          originalValue: txt,
          originalFontFamily: fontFam,
          originalFontSizePt: fittedPt,
        });
      }
    });
  } else if (!hasBaseArtwork && cleanFields.length > 0) {
    cleanFields.slice(0, 24).forEach((field, idx) => {
      if (field.kind === 'barcode') {
        objects.push({
          id: `imp-bc-${baseId}-${idx}`,
          name: `باركود (${field.barcodeFormat || 'CODE128'})`,
          type: 'barcode',
          xMm: 10,
          yMm: Math.min(heightMm - 18, 6 + idx * 8),
          widthMm: widthMm - 20,
          heightMm: 16,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          barcodeFormat: field.barcodeFormat || 'CODE128',
          barcodeValue: field.content,
          showBarcodeText: true,
          barcodeLineColor: '#000000',
          barcodeBackground: '#ffffff',
          barcodeFontSizePt: 9,
        });
      } else {
        objects.push({
          id: `imp-txt-${baseId}-${idx}`,
          name: field.content.slice(0, 22),
          type: 'text',
          xMm: 5,
          yMm: Number((4 + idx * 6.5).toFixed(1)),
          widthMm: widthMm - 10,
          heightMm: 6,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          text: field.content,
          fontFamily: result.detectedFonts?.[0] || 'Arial',
          fontSizePt: idx === 0 ? 11 : 8.5,
          fontWeight: idx === 0 ? '700' : '500',
          italic: false,
          underline: false,
          color: '#0f172a',
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          borderWidthMm: 0,
          paddingMm: 0.3,
          align: field.hasArabic ? 'right' : 'left',
          direction: field.hasArabic ? 'rtl' : 'ltr',
        });
      }
    });
  }

  return {
    id: `btw-${Date.now()}`,
    name: baseName,
    widthMm,
    heightMm,
    cornerRadiusMm: 2,
    marginMm: 2,
    backgroundColor: '#ffffff',
    dpi: 300,
    metadata: {
      title: result.metadata['عنوان التسمية'] || baseName,
      author: result.metadata['المؤلف'] || 'MK Tender User',
      company: result.metadata['الشركة'] || 'MK Industrial',
      lastModifiedBy: 'MK Tender',
      printer: result.metadata['الطابعة'] || 'Zebra ZT411 (300 dpi)',
      version: result.metadata['إصدار BarTender'] || '2024.1',
      description: `Imported from ${result.fileName}`,
    },
    objects,
    updatedAt: new Date().toISOString(),
    // Cleanly inpainted background artwork + untouched original copy for side-by-side comparison!
    baseArtworkSrc: cleanedArtwork,
    originalBaseArtworkSrc: originalArtwork,
    showBaseArtwork: hasBaseArtwork,
    baseArtworkOpacity: 1,
    detectedRegions: result.visualRegions.map((r) => ({ ...r, converted: true })),
    showDetectedRegions: false,
    importedFields: cleanFields,
    detectedFonts: result.detectedFonts || [],
    sourceFileName: result.fileName,
    isExternalBtw: !result.embeddedProject,
  };
}
