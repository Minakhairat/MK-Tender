import { createWorker, OEM, PSM, Worker } from 'tesseract.js';
import { BarcodeFormat, DetectedVisualRegion, ExtractedTextObject } from '../types/label';
import { detectBarcodeBarsAboveLine } from './labelVision';

let cachedPageWorkerPromise: Promise<Worker> | null = null;
let cachedEngWorkerPromise: Promise<Worker> | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!cachedPageWorkerPromise) {
    cachedPageWorkerPromise = (async () => {
      const worker = await createWorker(['ara', 'eng'], OEM.LSTM_ONLY, {
        logger: () => {
          // silent worker logs
        },
      });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: '1',
      });
      return worker;
    })().catch((err) => {
      cachedPageWorkerPromise = null;
      throw err;
    });
  }
  return cachedPageWorkerPromise;
}

async function getEngLineWorker(): Promise<Worker> {
  if (!cachedEngWorkerPromise) {
    cachedEngWorkerPromise = (async () => {
      const worker = await createWorker('eng', OEM.LSTM_ONLY, {
        logger: () => {
          // silent
        },
      });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_LINE,
        preserve_interword_spaces: '1',
      });
      return worker;
    })().catch((err) => {
      cachedEngWorkerPromise = null;
      throw err;
    });
  }
  return cachedEngWorkerPromise;
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function normalizeForMatch(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[^\u0621-\u064AA-Za-z0-9]/g, '')
    .toLowerCase();
}

function diceSimilarity(a: string, b: string): number {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) return na === nb ? 1 : 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < na.length - 1; i++) {
    const bg = na.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < nb.length - 1; i++) {
    const bg = nb.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      matches++;
      bigramsA.set(bg, count - 1);
    }
  }
  return (2 * matches) / (na.length - 1 + (nb.length - 1));
}

function isBarcodeJunkText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return true;
  const meaningful = trimmed.replace(/[|!Il1i\[\]()/\\_\-=.,:;'`~*\s]/g, '');
  if (meaningful.length === 0 && trimmed.length >= 3 && /[|!Il]/.test(trimmed)) {
    return true;
  }
  if (!/[\u0621-\u064AA-Za-z0-9\u0660-\u0669]/.test(trimmed)) return true;
  return false;
}

/**
 * Reorders visually left-to-right words into proper logical Arabic/English reading order:
 * - English/LTR lines stay strictly left-to-right (never reversed!)
 * - Arabic/RTL lines read right-to-left while preserving internal LTR order of embedded
 *   English words, numbers, dates, and units (e.g. "الوزن الصافي: 500 gm").
 */
function orderVisualTokensLogically(tokensLeftToRight: string[]): string {
  const cleaned = tokensLeftToRight.map((t) => t.trim()).filter(Boolean);
  if (cleaned.length <= 1) return cleaned.join('');

  const joined = cleaned.join(' ');
  const arChars = (joined.match(/[\u0621-\u064A]/g) || []).length;
  const latChars = (joined.match(/[A-Za-z]/g) || []).length;

  // Pure English / Latin / Numeric line -> keep natural left-to-right order
  if (arChars === 0 || latChars > arChars * 1.4) {
    return joined.replace(/\s+/g, ' ').trim();
  }

  // Arabic-dominant RTL line: read right-to-left, keeping contiguous LTR runs in LTR order
  const isPureLtrToken = (tok: string) =>
    !/[\u0621-\u064A]/.test(tok) && /[A-Za-z0-9]/.test(tok);

  const rtlChunks: string[] = [];
  let i = cleaned.length - 1;
  while (i >= 0) {
    if (isPureLtrToken(cleaned[i])) {
      let start = i;
      while (start > 0 && isPureLtrToken(cleaned[start - 1])) {
        start--;
      }
      rtlChunks.push(cleaned.slice(start, i + 1).join(' '));
      i = start - 1;
    } else {
      rtlChunks.push(cleaned[i]);
      i--;
    }
  }
  return rtlChunks.join(' ').replace(/\s+/g, ' ').trim();
}

interface RectMm {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

function overlapAreaMm(a: RectMm, b: RectMm): number {
  const x0 = Math.max(a.xMm, b.xMm);
  const y0 = Math.max(a.yMm, b.yMm);
  const x1 = Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm);
  const y1 = Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm);
  if (x1 <= x0 || y1 <= y0) return 0;
  return (x1 - x0) * (y1 - y0);
}

function overlapRatioOfA(a: RectMm, b: RectMm): number {
  const areaA = Math.max(0.01, a.widthMm * a.heightMm);
  return overlapAreaMm(a, b) / areaA;
}

function hasVerticalDividerBetween(
  imgData: Uint8ClampedArray,
  cw: number,
  ch: number,
  leftX1: number,
  rightX0: number,
  y0: number,
  y1: number
): boolean {
  const xStart = Math.max(0, Math.floor(leftX1) + 1);
  const xEnd = Math.min(cw - 1, Math.ceil(rightX0) - 1);
  if (xEnd <= xStart) return false;

  const spanH = Math.max(6, Math.round(y1 - y0));
  const checkY0 = Math.max(0, Math.floor(y0 - spanH * 0.25));
  const checkY1 = Math.min(ch - 1, Math.ceil(y1 + spanH * 0.25));
  const checkH = Math.max(1, checkY1 - checkY0 + 1);

  for (let x = xStart; x <= xEnd; x++) {
    let darkCount = 0;
    for (let y = checkY0; y <= checkY1; y++) {
      const p = (y * cw + x) * 4;
      const lum = imgData[p] * 0.299 + imgData[p + 1] * 0.587 + imgData[p + 2] * 0.114;
      if (lum < 165) darkCount++;
    }
    if (darkCount / checkH >= 0.72) {
      return true;
    }
  }
  return false;
}

function sampleCoreColorsFromCanvas(
  imgData: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { bg: string; ink: string } {
  const cx0 = Math.max(0, Math.min(w - 1, Math.floor(x0)));
  const cy0 = Math.max(0, Math.min(h - 1, Math.floor(y0)));
  const cx1 = Math.max(cx0 + 1, Math.min(w - 1, Math.ceil(x1)));
  const cy1 = Math.max(cy0 + 1, Math.min(h - 1, Math.ceil(y1)));

  const ring: { r: number; g: number; b: number; lum: number }[] = [];
  const pushRing = (sx: number, sy: number) => {
    const x = Math.max(0, Math.min(w - 1, sx));
    const y = Math.max(0, Math.min(h - 1, sy));
    const p = (y * w + x) * 4;
    const r = imgData[p];
    const g = imgData[p + 1];
    const b = imgData[p + 2];
    ring.push({ r, g, b, lum: r * 0.299 + g * 0.587 + b * 0.114 });
  };

  const stepX = Math.max(1, Math.floor((cx1 - cx0) / 20));
  const stepY = Math.max(1, Math.floor((cy1 - cy0) / 10));
  for (let x = cx0; x <= cx1; x += stepX) {
    pushRing(x, cy0 - 2);
    pushRing(x, cy1 + 2);
  }
  for (let y = cy0; y <= cy1; y += stepY) {
    pushRing(cx0 - 2, y);
    pushRing(cx1 + 2, y);
  }

  ring.sort((a, b) => a.lum - b.lum);
  const medLum = ring[Math.floor(ring.length * 0.5)]?.lum ?? 255;
  const mid =
    medLum < 120
      ? ring[Math.floor(ring.length * 0.35)] || { r: 15, g: 23, b: 42 }
      : ring[Math.floor(ring.length * 0.65)] || { r: 255, g: 255, b: 255 };

  const inkSamples: { r: number; g: number; b: number; dist: number }[] = [];
  for (let y = cy0; y <= cy1; y += Math.max(1, Math.floor((cy1 - cy0) / 14))) {
    for (let x = cx0; x <= cx1; x += Math.max(1, Math.floor((cx1 - cx0) / 28))) {
      const p = (y * w + x) * 4;
      const dist =
        Math.abs(imgData[p] - mid.r) +
        Math.abs(imgData[p + 1] - mid.g) +
        Math.abs(imgData[p + 2] - mid.b);
      if (dist > 58) {
        inkSamples.push({ r: imgData[p], g: imgData[p + 1], b: imgData[p + 2], dist });
      }
    }
  }

  inkSamples.sort((a, b) => b.dist - a.dist);
  const core = inkSamples.slice(0, Math.max(1, Math.ceil(inkSamples.length * 0.25)));
  const ir = core.reduce((s, p) => s + p.r, 0) / core.length;
  const ig = core.reduce((s, p) => s + p.g, 0) / core.length;
  const ib = core.reduce((s, p) => s + p.b, 0) / core.length;

  return {
    bg: toHex(mid.r, mid.g, mid.b),
    ink: inkSamples.length > 2 ? toHex(ir, ig, ib) : medLum < 120 ? '#ffffff' : '#000000',
  };
}

export function guessBarcodeFormatFromValue(val: string): BarcodeFormat {
  const clean = val.replace(/\s+/g, '');
  if (/^\d{13}$/.test(clean)) return 'EAN13';
  if (/^\d{12}$/.test(clean)) return 'UPC';
  if (/^\d{8}$/.test(clean)) return 'EAN8';
  if (/^\d{14}$/.test(clean)) return 'ITF14';
  return 'CODE128';
}

function prepareCropForOcr(
  origCanvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): HTMLCanvasElement | null {
  if (rw < 4 || rh < 4) return null;
  const scale = Math.min(3, Math.max(1.4, 240 / Math.max(rw, rh)));
  const pad = 12;
  const outW = Math.round(rw * scale) + pad * 2;
  const outH = Math.round(rh * scale) + pad * 2;

  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(origCanvas, rx, ry, rw, rh, pad, pad, outW - pad * 2, outH - pad * 2);

  // Detect dark-background white-text banner -> invert to crisp black-on-white for OCR!
  const imgData = ctx.getImageData(pad, pad, outW - pad * 2, outH - pad * 2);
  const d = imgData.data;
  let lumSum = 0;
  let cnt = 0;
  for (let i = 0; i < d.length; i += 16) {
    lumSum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    cnt++;
  }
  const avgLum = cnt > 0 ? lumSum / cnt : 255;
  if (avgLum < 125) {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i];
      d[i + 1] = 255 - d[i + 1];
      d[i + 2] = 255 - d[i + 2];
    }
    ctx.putImageData(imgData, pad, pad);
  }

  return c;
}

function matchAgainstBinaryFields(raw: string, binaryFields: ExtractedTextObject[]): string {
  let bestScore = 0;
  let bestMatch = raw;
  for (const bf of binaryFields) {
    if (bf.kind === 'system') continue;
    const sim = diceSimilarity(raw, bf.content);
    if (sim > bestScore) {
      bestScore = sim;
      bestMatch = bf.content;
    }
  }
  return bestScore >= 0.54 ? bestMatch : raw;
}

/**
 * Recognizes a single cropped field using PSM.SINGLE_LINE (7) — dramatically more accurate
 * than SPARSE_TEXT for individual English words, codes, and Arabic phrases!
 * Automatically falls back to dedicated English worker if Arabic+English returns empty or weak Latin!
 */
async function recognizeCanvasCrop(
  worker: Worker,
  origCanvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  binaryFields: ExtractedTextObject[],
  timeoutMs = 3200,
  preferEnglish = false
): Promise<string | null> {
  const c = prepareCropForOcr(origCanvas, rx, ry, rw, rh);
  if (!c) return null;

  try {
    // Switch ara+eng worker to SINGLE_LINE for crisp single-field reading
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });

    const runWith = async (w: Worker) => {
      const res = await Promise.race([
        w.recognize(c),
        new Promise<null>((r) => window.setTimeout(() => r(null), timeoutMs)),
      ]);
      const raw = res?.data?.text?.replace(/\s+/g, ' ').trim() || '';
      const conf = res?.data?.confidence ?? 0;
      return { raw, conf };
    };

    let primary = await runWith(worker);

    // If ara+eng failed, returned low confidence, or we prefer English (e.g. digits/Latin), try dedicated English worker!
    const needEngFallback =
      preferEnglish ||
      !primary.raw ||
      isBarcodeJunkText(primary.raw) ||
      (primary.conf < 45 && !/[\u0621-\u064A]{2,}/.test(primary.raw));

    if (needEngFallback) {
      try {
        const engWorker = await getEngLineWorker();
        const engRes = await runWith(engWorker);
        if (
          engRes.raw &&
          !isBarcodeJunkText(engRes.raw) &&
          (preferEnglish ||
            !primary.raw ||
            isBarcodeJunkText(primary.raw) ||
            engRes.conf > primary.conf + 10)
        ) {
          primary = engRes;
        }
      } catch {
        // ignore eng fallback failure
      }
    }

    if (!primary.raw || isBarcodeJunkText(primary.raw)) return null;
    return matchAgainstBinaryFields(primary.raw, binaryFields);
  } catch {
    return null;
  }
}

/**
 * Hybrid Arabic + English OCR with:
 * 1) Complete QR & 1D Barcode masking BEFORE OCR
 * 2) Real ZXing + OCR barcode fusion
 * 3) Proper BiDi word ordering (never reverses English!)
 * 4) Full same-row sentence merging (pre-gap-fill AND post-gap-fill!)
 * 5) White-on-dark banner inversion + dedicated English SINGLE_LINE fallback!
 */
export async function detectFieldsWithHybridOcr(
  dataUrl: string,
  widthMm: number,
  heightMm: number,
  binaryFields: ExtractedTextObject[],
  canvasRegions: DetectedVisualRegion[],
  timeoutMs = 26000
): Promise<DetectedVisualRegion[]> {
  const img = await loadImg(dataUrl);
  if (!img || img.naturalWidth < 20 || img.naturalHeight < 20) {
    return canvasRegions;
  }

  const maxDim = Math.max(img.naturalWidth, img.naturalHeight);
  const upscale = maxDim < 1000 ? Math.min(2.4, 1280 / maxDim) : 1;
  const cw = Math.round(img.naturalWidth * upscale);
  const ch = Math.round(img.naturalHeight * upscale);

  const origCanvas = document.createElement('canvas');
  origCanvas.width = cw;
  origCanvas.height = ch;
  const origCtx = origCanvas.getContext('2d', { willReadFrequently: true });
  if (!origCtx) return canvasRegions;

  origCtx.fillStyle = '#ffffff';
  origCtx.fillRect(0, 0, cw, ch);
  origCtx.imageSmoothingEnabled = true;
  origCtx.imageSmoothingQuality = 'high';
  origCtx.drawImage(img, 0, 0, cw, ch);

  const imgData = origCtx.getImageData(0, 0, cw, ch).data;

  const barcodeAndQrRegions = canvasRegions.filter(
    (r) => r.kind === 'barcode' || r.kind === 'qrcode'
  );
  const canvasTextRegions = canvasRegions.filter((r) => r.kind === 'text');

  // Mask all detected QR codes and 1D barcodes on ocrCanvas
  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = cw;
  ocrCanvas.height = ch;
  const ocrCtx = ocrCanvas.getContext('2d');
  if (!ocrCtx) return canvasRegions;
  ocrCtx.drawImage(origCanvas, 0, 0);

  for (const reg of barcodeAndQrRegions) {
    const padX = (1.0 / widthMm) * cw;
    const padY = (1.0 / heightMm) * ch;
    const rx = Math.max(0, Math.floor((reg.xMm / widthMm) * cw - padX));
    const ry = Math.max(0, Math.floor((reg.yMm / heightMm) * ch - padY));
    const rw = Math.min(cw - rx, Math.ceil((reg.widthMm / widthMm) * cw + padX * 2));
    const rh = Math.min(ch - ry, Math.ceil((reg.heightMm / heightMm) * ch + padY * 2));
    ocrCtx.fillStyle = '#ffffff';
    ocrCtx.fillRect(rx, ry, rw, rh);
  }

  try {
    const worker = await getOcrWorker();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });

    const ocrTask = worker.recognize(ocrCanvas, {}, { blocks: true });
    const timeoutTask = new Promise<null>((resolve) =>
      window.setTimeout(() => resolve(null), timeoutMs)
    );

    const result = await Promise.race([ocrTask, timeoutTask]);
    if (!result || !result.data || !result.data.blocks) {
      return canvasRegions;
    }

    // Read human-readable digits underneath any 1D barcode that ZXing didn't already decode
    const enrichedCodes: DetectedVisualRegion[] = [];
    for (const reg of barcodeAndQrRegions) {
      if (reg.kind === 'barcode' && !reg.suggestedText) {
        try {
          const rx = Math.max(0, Math.floor((reg.xMm / widthMm) * cw));
          const ry = Math.max(0, Math.floor(((reg.yMm + reg.heightMm * 0.64) / heightMm) * ch));
          const rw = Math.max(10, Math.min(cw - rx, Math.ceil((reg.widthMm / widthMm) * cw)));
          const rh = Math.max(8, Math.min(ch - ry, Math.ceil(((reg.heightMm * 0.38) / heightMm) * ch)));

          const stripText = await recognizeCanvasCrop(
            worker,
            origCanvas,
            rx,
            ry,
            rw,
            rh,
            binaryFields,
            3200,
            true
          );
          const rawDigits = stripText?.replace(/[^A-Za-z0-9\-]/g, '').trim();
          if (rawDigits && rawDigits.length >= 4) {
            enrichedCodes.push({
              ...reg,
              suggestedText: rawDigits,
              suggestedBarcodeFormat: guessBarcodeFormatFromValue(rawDigits),
              showBarcodeText: true,
            });
            continue;
          }
        } catch {
          // keep barcode as-is
        }
      }
      enrichedCodes.push(reg);
    }

    interface RawOcrField {
      text: string;
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      confidence: number;
    }

    const rawOcrFields: RawOcrField[] = [];

    for (const block of result.data.blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          const words = (line.words || []).filter(
            (w) => w.text && w.text.trim().length > 0 && w.confidence >= 8
          );
          if (words.length === 0) continue;

          const lineH = Math.max(8, line.bbox.y1 - line.bbox.y0);
          const sortedWords = [...words].sort((a, b) => a.bbox.x0 - b.bbox.x0);
          const gapThreshold = Math.max(lineH * 2.2, cw * 0.06);

          const clusters: typeof sortedWords[] = [[sortedWords[0]]];
          for (let i = 1; i < sortedWords.length; i++) {
            const prev = sortedWords[i - 1];
            const cur = sortedWords[i];
            const gap = cur.bbox.x0 - prev.bbox.x1;
            const splitByGap =
              gap > gapThreshold ||
              (gap > lineH * 0.65 &&
                hasVerticalDividerBetween(
                  imgData,
                  cw,
                  ch,
                  prev.bbox.x1,
                  cur.bbox.x0,
                  Math.min(prev.bbox.y0, cur.bbox.y0),
                  Math.max(prev.bbox.y1, cur.bbox.y1)
                ));

            if (splitByGap) {
              clusters.push([cur]);
            } else {
              clusters[clusters.length - 1].push(cur);
            }
          }

          for (const cluster of clusters) {
            const avgConf =
              cluster.reduce((sum, w) => sum + w.confidence, 0) / cluster.length;
            if (avgConf < 12) continue;

            const text = orderVisualTokensLogically(cluster.map((w) => w.text));
            if (isBarcodeJunkText(text)) continue;

            const x0 = Math.min(...cluster.map((w) => w.bbox.x0));
            const y0 = Math.min(...cluster.map((w) => w.bbox.y0));
            const x1 = Math.max(...cluster.map((w) => w.bbox.x1));
            const y1 = Math.max(...cluster.map((w) => w.bbox.y1));

            rawOcrFields.push({ text, x0, y0, x1, y1, confidence: avgConf });
          }
        }
      }
    }

    // ---- SAME-ROW SENTENCE MERGER ----
    rawOcrFields.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    const ocrFields: RawOcrField[] = [];
    const consumed = new Uint8Array(rawOcrFields.length);

    for (let i = 0; i < rawOcrFields.length; i++) {
      if (consumed[i]) continue;
      const group: RawOcrField[] = [rawOcrFields[i]];
      consumed[i] = 1;

      let changed = true;
      while (changed) {
        changed = false;
        const gX0 = Math.min(...group.map((g) => g.x0));
        const gY0 = Math.min(...group.map((g) => g.y0));
        const gX1 = Math.max(...group.map((g) => g.x1));
        const gY1 = Math.max(...group.map((g) => g.y1));
        const gH = Math.max(8, gY1 - gY0);

        for (let j = 0; j < rawOcrFields.length; j++) {
          if (consumed[j]) continue;
          const cand = rawOcrFields[j];
          const cH = Math.max(8, cand.y1 - cand.y0);
          const vOverlap = Math.min(gY1, cand.y1) - Math.max(gY0, cand.y0);
          const minH = Math.min(gH, cH);
          if (vOverlap < minH * 0.42) continue;
          if (Math.max(gH, cH) / minH > 2.2) continue;

          const gap = cand.x0 > gX1 ? cand.x0 - gX1 : gX0 > cand.x1 ? gX0 - cand.x1 : 0;
          const maxSentenceGap = Math.max(minH * 2.2, cw * 0.05);
          if (gap > maxSentenceGap) continue;

          const leftEnd = cand.x0 >= gX1 ? gX1 : cand.x1;
          const rightStart = cand.x0 >= gX1 ? cand.x0 : gX0;
          if (
            rightStart > leftEnd + 2 &&
            hasVerticalDividerBetween(imgData, cw, ch, leftEnd, rightStart, Math.min(gY0, cand.y0), Math.max(gY1, cand.y1))
          ) {
            continue;
          }

          group.push(cand);
          consumed[j] = 1;
          changed = true;
        }
      }

      group.sort((a, b) => a.x0 - b.x0);
      ocrFields.push({
        text: orderVisualTokensLogically(group.map((g) => g.text)),
        x0: Math.min(...group.map((g) => g.x0)),
        y0: Math.min(...group.map((g) => g.y0)),
        x1: Math.max(...group.map((g) => g.x1)),
        y1: Math.max(...group.map((g) => g.y1)),
        confidence: group.reduce((s, g) => s + g.confidence, 0) / group.length,
      });
    }

    const unusedBinaryTexts = binaryFields
      .filter((f) => f.kind === 'text')
      .map((f) => f.content);

    const textRegions: DetectedVisualRegion[] = [];
    let counter = 1;

    for (const f of ocrFields) {
      // ---- BARCODE-ABOVE-DIGITS SAFETY NET ----
      const strippedCode = f.text.replace(/\s+/g, '');
      const looksLikeBarcodeDigits =
        /^[0-9]{6,18}$/.test(strippedCode) || /^[A-Z0-9\-]{6,22}$/.test(strippedCode);

      if (looksLikeBarcodeDigits) {
        const barRectPx = detectBarcodeBarsAboveLine(origCanvas, f.x0, f.y0, f.x1, f.y1);
        if (barRectPx) {
          const bcRect: RectMm = {
            xMm: Number(((barRectPx.x0 / cw) * widthMm).toFixed(2)),
            yMm: Number(((barRectPx.y0 / ch) * heightMm).toFixed(2)),
            widthMm: Number((((barRectPx.x1 - barRectPx.x0) / cw) * widthMm).toFixed(2)),
            heightMm: Number((((barRectPx.y1 - barRectPx.y0) / ch) * heightMm).toFixed(2)),
          };
          const bcAspect = bcRect.widthMm / Math.max(0.5, bcRect.heightMm);
          if (bcAspect >= 1.35 && !enrichedCodes.some((c) => overlapRatioOfA(bcRect, c) > 0.25)) {
            const bestVal = barRectPx.decodedValue || strippedCode;
            enrichedCodes.push({
              id: `bc-fused-${enrichedCodes.length + 1}`,
              kind: 'barcode',
              ...bcRect,
              rotation: 0,
              sampledBgColor: '#ffffff',
              sampledInkColor: '#000000',
              estimatedFontSizePt: 9,
              suggestedText: bestVal,
              suggestedBarcodeFormat:
                barRectPx.decodedFormat || guessBarcodeFormatFromValue(bestVal),
              showBarcodeText: true,
            });
            continue;
          }
        }
      }

      const padPx = Math.max(1.5, (f.y1 - f.y0) * 0.1);
      const xMm = Number((Math.max(0, f.x0 - padPx) * (widthMm / cw)).toFixed(2));
      const yMm = Number((Math.max(0, f.y0 - padPx) * (heightMm / ch)).toFixed(2));
      const wMm = Number(
        Math.min(widthMm - xMm, (f.x1 - f.x0 + padPx * 2) * (widthMm / cw)).toFixed(2)
      );
      const hMm = Number(
        Math.min(heightMm - yMm, (f.y1 - f.y0 + padPx * 2) * (heightMm / ch)).toFixed(2)
      );

      if (wMm < 2.2 || hMm < 1.6) continue;

      const candidateRect: RectMm = { xMm, yMm, widthMm: wMm, heightMm: hMm };

      if (enrichedCodes.some((bc) => overlapRatioOfA(candidateRect, bc) > 0.28)) {
        continue;
      }

      let finalText = f.text;
      let bestScore = 0;
      let bestIdx = -1;
      for (let i = 0; i < unusedBinaryTexts.length; i++) {
        const sim = diceSimilarity(f.text, unusedBinaryTexts[i]);
        if (sim > bestScore) {
          bestScore = sim;
          bestIdx = i;
        }
      }
      if (bestIdx !== -1 && bestScore >= 0.56) {
        finalText = unusedBinaryTexts[bestIdx];
        unusedBinaryTexts.splice(bestIdx, 1);
      }

      const colors = sampleCoreColorsFromCanvas(imgData, cw, ch, f.x0, f.y0, f.x1, f.y1);
      const estPt = Math.max(6, Math.min(28, Number((hMm * 1.65).toFixed(1))));

      textRegions.push({
        id: `ocr-txt-${counter++}`,
        kind: 'text',
        xMm,
        yMm,
        widthMm: Math.max(3.5, wMm),
        heightMm: Math.max(2.4, hMm),
        sampledBgColor: colors.bg,
        sampledInkColor: colors.ink,
        estimatedFontSizePt: estPt,
        suggestedText: finalText,
      });
    }

    // ---- PIXEL-COMPLETE GAP-FILL & HALF-SENTENCE EXPANSION ----
    // Uses PSM.SINGLE_LINE + dedicated English fallback + white-on-dark inversion!
    let extraOcrCount = 0;
    const MAX_EXTRA_OCR = 80;

    for (const vreg of canvasTextRegions) {
      if (enrichedCodes.some((c) => overlapRatioOfA(vreg, c) > 0.25)) continue;

      const overlappingOcr = textRegions.filter(
        (t) => overlapRatioOfA(t, vreg) > 0.32 || overlapRatioOfA(vreg, t) > 0.22
      );

      if (overlappingOcr.length === 1) {
        const t = overlappingOcr[0];
        const sameRow =
          Math.abs(t.yMm - vreg.yMm) <= Math.max(2.6, Math.min(t.heightMm, vreg.heightMm) * 0.72) &&
          Math.max(t.heightMm, vreg.heightMm) / Math.max(1, Math.min(t.heightMm, vreg.heightMm)) <= 2.2;

        if (sameRow && vreg.widthMm > t.widthMm * 1.18) {
          const newX0 = Math.min(t.xMm, vreg.xMm);
          const newY0 = Math.min(t.yMm, vreg.yMm);
          const newX1 = Math.max(t.xMm + t.widthMm, vreg.xMm + vreg.widthMm);
          const newY1 = Math.max(t.yMm + t.heightMm, vreg.yMm + vreg.heightMm);
          t.xMm = Number(newX0.toFixed(2));
          t.yMm = Number(newY0.toFixed(2));
          t.widthMm = Number((newX1 - newX0).toFixed(2));
          t.heightMm = Number((newY1 - newY0).toFixed(2));

          if (extraOcrCount < MAX_EXTRA_OCR) {
            extraOcrCount++;
            const rx = Math.max(0, Math.floor((t.xMm / widthMm) * cw));
            const ry = Math.max(0, Math.floor((t.yMm / heightMm) * ch));
            const rw = Math.min(cw - rx, Math.ceil((t.widthMm / widthMm) * cw));
            const rh = Math.min(ch - ry, Math.ceil((t.heightMm / heightMm) * ch));
            const fullTxt = await recognizeCanvasCrop(worker, origCanvas, rx, ry, rw, rh, binaryFields, 2800);
            if (fullTxt && fullTxt.length >= (t.suggestedText?.length || 0)) {
              t.suggestedText = fullTxt;
            }
          }
        }
        continue;
      }

      if (overlappingOcr.length > 1) {
        // Check if vreg is a single continuous sentence box spanning multiple tiny fragments on the same row!
        const allSameRow = overlappingOcr.every(
          (t) =>
            Math.abs(t.yMm - vreg.yMm) <= Math.max(2.4, vreg.heightMm * 0.65) &&
            t.heightMm <= vreg.heightMm * 1.6
        );
        if (allSameRow) {
          // Verify no vertical divider between the fragments
          const sortedFrags = [...overlappingOcr].sort((a, b) => a.xMm - b.xMm);
          let hasDivider = false;
          for (let k = 1; k < sortedFrags.length; k++) {
            const leftX1 = ((sortedFrags[k - 1].xMm + sortedFrags[k - 1].widthMm) / widthMm) * cw;
            const rightX0 = (sortedFrags[k].xMm / widthMm) * cw;
            const py0 = (vreg.yMm / heightMm) * ch;
            const py1 = ((vreg.yMm + vreg.heightMm) / heightMm) * ch;
            if (
              rightX0 > leftX1 + 2 &&
              hasVerticalDividerBetween(imgData, cw, ch, leftX1, rightX0, py0, py1)
            ) {
              hasDivider = true;
              break;
            }
          }
          if (!hasDivider) {
            const keep = sortedFrags[0];
            const combinedX0 = Math.min(vreg.xMm, ...sortedFrags.map((f) => f.xMm));
            const combinedY0 = Math.min(vreg.yMm, ...sortedFrags.map((f) => f.yMm));
            const combinedX1 = Math.max(
              vreg.xMm + vreg.widthMm,
              ...sortedFrags.map((f) => f.xMm + f.widthMm)
            );
            const combinedY1 = Math.max(
              vreg.yMm + vreg.heightMm,
              ...sortedFrags.map((f) => f.yMm + f.heightMm)
            );
            keep.xMm = Number(combinedX0.toFixed(2));
            keep.yMm = Number(combinedY0.toFixed(2));
            keep.widthMm = Number((combinedX1 - combinedX0).toFixed(2));
            keep.heightMm = Number((combinedY1 - combinedY0).toFixed(2));
            keep.suggestedText = orderVisualTokensLogically(
              sortedFrags.map((f) => f.suggestedText || '')
            );
            const removeSet = new Set(sortedFrags.slice(1).map((f) => f.id));
            for (let idx = textRegions.length - 1; idx >= 0; idx--) {
              if (removeSet.has(textRegions[idx].id)) textRegions.splice(idx, 1);
            }
          }
        }
        continue;
      }

      // CASE B: Completely missed English/Arabic text or white-on-dark banner!
      let recognized: string | null = null;
      if (extraOcrCount < MAX_EXTRA_OCR) {
        extraOcrCount++;
        const rx = Math.max(0, Math.floor((vreg.xMm / widthMm) * cw));
        const ry = Math.max(0, Math.floor((vreg.yMm / heightMm) * ch));
        const rw = Math.min(cw - rx, Math.ceil((vreg.widthMm / widthMm) * cw));
        const rh = Math.min(ch - ry, Math.ceil((vreg.heightMm / heightMm) * ch));
        recognized = await recognizeCanvasCrop(worker, origCanvas, rx, ry, rw, rh, binaryFields, 2600);
      }

      const fallbackText = recognized || vreg.suggestedText || '';
      if (vreg.widthMm < 2.2 || vreg.heightMm < 1.6) continue;

      textRegions.push({
        ...vreg,
        id: `gap-txt-${counter++}`,
        suggestedText: fallbackText || `حقل ${counter}`,
      });
    }

    // Restore worker default PSM back to SPARSE_TEXT for next document
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT }).catch(() => {});

    const finalTextRegions = textRegions.filter(
      (t) => !enrichedCodes.some((c) => overlapRatioOfA(t, c) > 0.28)
    );

    const merged = [...enrichedCodes, ...finalTextRegions];
    merged.sort((a, b) => {
      if (Math.abs(a.yMm - b.yMm) > 2.5) return a.yMm - b.yMm;
      return b.xMm - a.xMm;
    });

    return merged.length > 0 ? merged : canvasRegions;
  } catch (err) {
    console.warn('Hybrid OCR fallback to visual regions:', err);
    return canvasRegions;
  }
}

/**
 * Fast localized OCR on a single cropped field image using PSM.SINGLE_LINE + English fallback
 * + automatic white-on-dark inversion!
 */
export async function recognizeSingleFieldCrop(
  cropDataUrl: string,
  binaryFields: ExtractedTextObject[] = []
): Promise<string | null> {
  const img = await loadImg(cropDataUrl);
  if (!img || img.naturalWidth < 6 || img.naturalHeight < 6) return null;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = img.naturalWidth;
  srcCanvas.height = img.naturalHeight;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return null;
  sCtx.drawImage(img, 0, 0);

  try {
    const worker = await getOcrWorker();
    const text = await recognizeCanvasCrop(
      worker,
      srcCanvas,
      0,
      0,
      img.naturalWidth,
      img.naturalHeight,
      binaryFields,
      6500
    );
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT }).catch(() => {});
    return text;
  } catch {
    return null;
  }
}
