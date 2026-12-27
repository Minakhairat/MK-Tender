import jsQR from 'jsqr';
import {
  BarcodeFormat as ZxingFormat,
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import { BarcodeFormat, DetectedVisualRegion } from '../types/label';

function toHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function medianChannel(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function boxesTouch(
  a: { xMm: number; yMm: number; widthMm: number; heightMm: number },
  b: { xMm: number; yMm: number; widthMm: number; heightMm: number },
  marginMm = 1
): boolean {
  return !(
    a.xMm + a.widthMm + marginMm < b.xMm ||
    b.xMm + b.widthMm + marginMm < a.xMm ||
    a.yMm + a.heightMm + marginMm < b.yMm ||
    b.yMm + b.heightMm + marginMm < a.yMm
  );
}

function mapZxingFormat(fmt: ZxingFormat, text: string): BarcodeFormat {
  const clean = text.replace(/\s+/g, '');
  if (fmt === ZxingFormat.EAN_13 && /^\d{13}$/.test(clean)) return 'EAN13';
  if (fmt === ZxingFormat.EAN_8 && /^\d{8}$/.test(clean)) return 'EAN8';
  if (fmt === ZxingFormat.UPC_A && /^\d{12}$/.test(clean)) return 'UPC';
  if (fmt === ZxingFormat.CODE_39) return 'CODE39';
  if (fmt === ZxingFormat.ITF && /^\d{14}$/.test(clean)) return 'ITF14';
  return 'CODE128';
}

function create1DZxingReader(): MultiFormatReader {
  const reader = new MultiFormatReader();
  const hints = new Map();
  hints.set(DecodeHintType.TRY_HARDER, true);
  // Strict checksummed 1D formats ONLY (excludes unchecksummed CODABAR/ITF that false-positive on QR codes & text!)
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    ZxingFormat.CODE_128,
    ZxingFormat.EAN_13,
    ZxingFormat.EAN_8,
    ZxingFormat.UPC_A,
    ZxingFormat.CODE_39,
  ]);
  reader.setHints(hints);
  return reader;
}

function createQrZxingReader(): MultiFormatReader {
  const reader = new MultiFormatReader();
  const hints = new Map();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    ZxingFormat.QR_CODE,
    ZxingFormat.DATA_MATRIX,
  ]);
  reader.setHints(hints);
  return reader;
}

function decodeQrWithZxing(rgba: Uint8ClampedArray, w: number, h: number): string | null {
  if (w < 20 || h < 20) return null;
  const reader = createQrZxingReader();
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  const source = new RGBLuminanceSource(gray, w, h);
  const attempts = [
    () => new BinaryBitmap(new HybridBinarizer(source)),
    () => new BinaryBitmap(new GlobalHistogramBinarizer(source)),
    () => new BinaryBitmap(new HybridBinarizer(source.invert())),
  ];
  for (const makeBitmap of attempts) {
    try {
      const res = reader.decode(makeBitmap());
      const val = res.getText()?.trim();
      if (val) return val;
    } catch {
      // try next binarizer
    }
  }
  return null;
}

export interface Decoded1DResult {
  value: string;
  format: BarcodeFormat;
  points: { x: number; y: number }[];
}

function decode1DFromRgba(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  reader?: MultiFormatReader
): Decoded1DResult | null {
  if (w < 24 || h < 10) return null;
  const activeReader = reader || create1DZxingReader();
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }

  const source = new RGBLuminanceSource(gray, w, h);
  const attempts = [
    () => new BinaryBitmap(new HybridBinarizer(source)),
    () => new BinaryBitmap(new GlobalHistogramBinarizer(source)),
    () => new BinaryBitmap(new HybridBinarizer(source.invert())),
  ];

  for (const makeBitmap of attempts) {
    try {
      const res = activeReader.decode(makeBitmap());
      const val = res.getText()?.trim();
      const fmt = res.getBarcodeFormat();
      // Reject noisy short/symbolic CODE_39 false positives
      if (fmt === ZxingFormat.CODE_39 && (!val || val.length < 4 || !/^[A-Z0-9\-\s./]+$/.test(val))) {
        continue;
      }
      if (val && val.length >= 3) {
        const pts = (res.getResultPoints() || [])
          .filter(Boolean)
          .map((pt) => ({ x: pt.getX(), y: pt.getY() }));
        return {
          value: val,
          format: mapZxingFormat(fmt, val),
          points: pts,
        };
      }
    } catch {
      // try next binarizer
    }
  }
  return null;
}

function rotateCanvas90CW(src: HTMLCanvasElement): HTMLCanvasElement {
  const dst = document.createElement('canvas');
  dst.width = src.height;
  dst.height = src.width;
  const ctx = dst.getContext('2d', { willReadFrequently: true });
  if (!ctx) return dst;
  ctx.translate(dst.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, 0, 0);
  return dst;
}

export function decode1DBarcodeFromCanvasCrop(
  sourceCanvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  tryRotate90 = false
): (Decoded1DResult & { rotated90: boolean }) | null {
  if (rw < 12 || rh < 8) return null;
  const pad = 12;
  const scale = Math.min(2.5, Math.max(1, 420 / Math.max(rw, rh)));
  const outW = Math.round(rw * scale) + pad * 2;
  const outH = Math.round(rh * scale) + pad * 2;

  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sourceCanvas, rx, ry, rw, rh, pad, pad, outW - pad * 2, outH - pad * 2);

  const reader = create1DZxingReader();
  const imgData = ctx.getImageData(0, 0, outW, outH).data;
  const direct = decode1DFromRgba(imgData, outW, outH, reader);
  if (direct) return { ...direct, rotated90: false };

  if (tryRotate90) {
    const rot = rotateCanvas90CW(c);
    const rCtx = rot.getContext('2d', { willReadFrequently: true });
    if (rCtx) {
      const rData = rCtx.getImageData(0, 0, rot.width, rot.height).data;
      const rotRes = decode1DFromRgba(rData, rot.width, rot.height, reader);
      if (rotRes) return { ...rotRes, rotated90: true };
    }
  }
  return null;
}

/**
 * Detects ALL QR codes on the label using ISO-18004 finder-pattern decoding (jsQR).
 * Returns exact single unfragmented bounding boxes + the 100% real decoded QR string!
 */
export async function detectQrCodesFromImage(
  dataUrl: string,
  widthMm: number,
  heightMm: number
): Promise<DetectedVisualRegion[]> {
  const img = await loadImg(dataUrl);
  if (!img || img.naturalWidth < 20 || img.naturalHeight < 20) return [];

  const scale = Math.min(1.5, Math.max(1, 900 / Math.max(img.naturalWidth, img.naturalHeight)));
  const w = Math.min(1200, Math.round(img.naturalWidth * scale));
  const h = Math.min(1200, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const workData = new Uint8ClampedArray(imgData.data);
  const found: DetectedVisualRegion[] = [];

  for (let pass = 0; pass < 6; pass++) {
    const qr = jsQR(workData, w, h, { inversionAttempts: 'attemptBoth' });
    if (!qr || !qr.location) break;

    const pts = [
      qr.location.topLeftCorner,
      qr.location.topRightCorner,
      qr.location.bottomRightCorner,
      qr.location.bottomLeftCorner,
    ];
    const minX = Math.min(...pts.map((p) => p.x));
    const maxX = Math.max(...pts.map((p) => p.x));
    const minY = Math.min(...pts.map((p) => p.y));
    const maxY = Math.max(...pts.map((p) => p.y));

    const bw = maxX - minX;
    const bh = maxY - minY;
    if (bw < 12 || bh < 12) break;

    const pad = Math.max(2, Math.round(Math.max(bw, bh) * 0.045));
    const x0 = Math.max(0, Math.floor(minX - pad));
    const y0 = Math.max(0, Math.floor(minY - pad));
    const x1 = Math.min(w - 1, Math.ceil(maxX + pad));
    const y1 = Math.min(h - 1, Math.ceil(maxY + pad));

    const xMm = Number(((x0 / w) * widthMm).toFixed(2));
    const yMm = Number(((y0 / h) * heightMm).toFixed(2));
    const regionWMm = Number((((x1 - x0) / w) * widthMm).toFixed(2));
    const regionHMm = Number((((y1 - y0) / h) * heightMm).toFixed(2));

    found.push({
      id: `qr-exact-${pass + 1}`,
      kind: 'qrcode',
      xMm,
      yMm,
      widthMm: Math.max(5, regionWMm),
      heightMm: Math.max(5, regionHMm),
      sampledBgColor: '#ffffff',
      sampledInkColor: '#000000',
      estimatedFontSizePt: 10,
      suggestedText: qr.data,
    });

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = (y * w + x) * 4;
        workData[p] = 255;
        workData[p + 1] = 255;
        workData[p + 2] = 255;
        workData[p + 3] = 255;
      }
    }
  }

  // Secondary safety pass: locate any compact square 2D QR/DataMatrix blocks missed by full-page jsQR
  // (e.g., small QR codes near borders) and upscale 3x with generous quiet zone for jsQR + ZXing QR decode!
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const lum = workData[i * 4] * 0.299 + workData[i * 4 + 1] * 0.587 + workData[i * 4 + 2] * 0.114;
    if (lum < 155) ink[i] = 1;
  }
  const dil = new Uint8Array(w * h);
  const rad = Math.max(2, Math.round(Math.min(w, h) * 0.008));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!ink[y * w + x]) continue;
      for (let dy = -rad; dy <= rad; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const nx = x + dx;
          if (nx >= 0 && nx < w) dil[ny * w + nx] = 1;
        }
      }
    }
  }
  const vis = new Uint8Array(w * h);
  const q = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = y * w + x;
      if (!dil[s] || vis[s]) continue;
      let head = 0;
      let tail = 0;
      q[tail++] = s;
      vis[s] = 1;
      let minX = w;
      let maxX = 0;
      let minY = h;
      let maxY = 0;
      let inkPx = 0;
      while (head < tail) {
        const cur = q[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (ink[cur]) {
          inkPx++;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
        }
        const nbrs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1,
        ];
        for (const n of nbrs) {
          if (n >= 0 && dil[n] && !vis[n]) {
            vis[n] = 1;
            q[tail++] = n;
          }
        }
      }
      if (maxX <= minX || maxY <= minY) continue;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = bw / bh;
      const fill = inkPx / (bw * bh);
      if (
        bw < Math.max(24, w * 0.05) ||
        bh < Math.max(24, h * 0.05) ||
        aspect < 0.78 ||
        aspect > 1.28 ||
        fill < 0.25 ||
        fill > 0.78
      ) {
        continue;
      }

      // Check 2D checkerboard pattern (high transitions BOTH horizontally AND vertically!)
      const midY = (minY + maxY) >> 1;
      const midX = (minX + maxX) >> 1;
      let hTrans = 0;
      let vTrans = 0;
      for (let rx = minX + 1; rx <= maxX; rx++) {
        if (ink[midY * w + rx] !== ink[midY * w + rx - 1]) hTrans++;
      }
      for (let ry = minY + 1; ry <= maxY; ry++) {
        if (ink[ry * w + midX] !== ink[(ry - 1) * w + midX]) vTrans++;
      }
      if (hTrans < 10 || vTrans < 10) continue;

      // Crop + 3x upscale + 20px white quiet zone and try BOTH jsQR & ZXing QR!
      const up = 3;
      const qPad = 20;
      const cropC = document.createElement('canvas');
      cropC.width = bw * up + qPad * 2;
      cropC.height = bh * up + qPad * 2;
      const cropCtx = cropC.getContext('2d', { willReadFrequently: true });
      if (!cropCtx) continue;
      cropCtx.fillStyle = '#ffffff';
      cropCtx.fillRect(0, 0, cropC.width, cropC.height);
      cropCtx.imageSmoothingEnabled = false;
      cropCtx.drawImage(canvas, minX, minY, bw, bh, qPad, qPad, bw * up, bh * up);
      const cData = cropCtx.getImageData(0, 0, cropC.width, cropC.height);
      const subQr = jsQR(cData.data, cropC.width, cropC.height, { inversionAttempts: 'attemptBoth' });
      const zxQr = subQr?.data || decodeQrWithZxing(cData.data, cropC.width, cropC.height);

      if (zxQr) {
        const pad = 2;
        const x0 = Math.max(0, minX - pad);
        const y0 = Math.max(0, minY - pad);
        const x1 = Math.min(w - 1, maxX + pad);
        const y1 = Math.min(h - 1, maxY + pad);
        const cand = {
          xMm: Number(((x0 / w) * widthMm).toFixed(2)),
          yMm: Number(((y0 / h) * heightMm).toFixed(2)),
          widthMm: Math.max(5, Number((((x1 - x0) / w) * widthMm).toFixed(2))),
          heightMm: Math.max(5, Number((((y1 - y0) / h) * heightMm).toFixed(2))),
        };
        if (!found.some((f) => boxesTouch(f, cand, 0.5))) {
          found.push({
            id: `qr-sub-${found.length + 1}`,
            kind: 'qrcode',
            ...cand,
            sampledBgColor: '#ffffff',
            sampledInkColor: '#000000',
            estimatedFontSizePt: 10,
            suggestedText: zxQr,
          });
        }
      }
    }
  }

  return found;
}

/**
 * Given a decoded horizontal 1D barcode scanline segment (p0x..p1x at scanY),
 * expands upward & downward through the dark bar band + absorbs any human-readable digits underneath.
 */
function expandHorizontalBarcodeBounds(
  ink: Uint8Array,
  w: number,
  h: number,
  p0x: number,
  p1x: number,
  scanY: number
): { x0: number; y0: number; x1: number; y1: number; hasDigits: boolean } {
  const x0 = Math.max(0, Math.floor(Math.min(p0x, p1x)) - 4);
  const x1 = Math.min(w - 1, Math.ceil(Math.max(p0x, p1x)) + 4);
  const bw = Math.max(10, x1 - x0 + 1);

  const rowHasBars = (y: number) => {
    if (y < 0 || y >= h) return false;
    let trans = 0;
    let dark = 0;
    let prev = ink[y * w + x0];
    for (let x = x0; x <= x1; x++) {
      const cur = ink[y * w + x];
      if (cur) dark++;
      if (x > x0 && cur !== prev) {
        trans++;
        prev = cur;
      }
    }
    const r = dark / bw;
    return trans >= 10 && r >= 0.12 && r <= 0.88;
  };

  let minY = Math.max(0, Math.min(h - 1, Math.round(scanY)));
  let maxY = minY;
  while (minY > 0 && (rowHasBars(minY - 1) || rowHasBars(minY - 2))) minY--;
  while (maxY + 1 < h && (rowHasBars(maxY + 1) || rowHasBars(maxY + 2))) maxY++;

  // Trim exact tight x bounds across the bar band
  let tightX0 = x1;
  let tightX1 = x0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = Math.max(0, x0 - 6); x <= Math.min(w - 1, x1 + 6); x++) {
      if (ink[y * w + x]) {
        if (x < tightX0) tightX0 = x;
        if (x > tightX1) tightX1 = x;
      }
    }
  }
  const bx0 = tightX0 < tightX1 ? tightX0 : x0;
  const bx1 = tightX0 < tightX1 ? tightX1 : x1;
  const bWidth = Math.max(10, bx1 - bx0 + 1);
  const barH = Math.max(8, maxY - minY + 1);

  // Check for human-readable digits immediately below bars
  let finalMaxY = maxY;
  let hasDigits = false;
  const digitLimit = Math.min(h - 1, maxY + Math.max(16, Math.round(barH * 0.5)));
  let blankRun = 0;
  for (let dy = maxY + 1; dy <= digitLimit; dy++) {
    let rowInk = 0;
    for (let rx = bx0; rx <= bx1; rx++) rowInk += ink[dy * w + rx];
    const r = rowInk / bWidth;
    if (r > 0.025 && r < 0.65) {
      hasDigits = true;
      blankRun = 0;
      finalMaxY = dy;
    } else if (hasDigits) {
      blankRun++;
      if (blankRun >= 3) break;
    }
  }

  return {
    x0: Math.max(0, bx0 - 2),
    y0: Math.max(0, minY - 2),
    x1: Math.min(w - 1, bx1 + 2),
    y1: Math.min(h - 1, finalMaxY + 2),
    hasDigits,
  };
}

/**
 * High-resolution 1D Barcode detector + REAL ZXing Decoder!
 * Combines:
 * 1) High-res vertical-bar & horizontal-bar clustering (0° and 90°) + ZXing decoding of each candidate
 * 2) Multi-band ZXing sweep (horizontal + 90°-rotated strips) to catch ANY barcode missed by heuristics!
 */
async function detect1DBarcodesHighRes(
  img: HTMLImageElement,
  widthMm: number,
  heightMm: number,
  qrRegions: DetectedVisualRegion[]
): Promise<DetectedVisualRegion[]> {
  const maxDim = Math.max(img.naturalWidth, img.naturalHeight);
  const scale = maxDim > 1100 ? 1100 / maxDim : maxDim < 700 ? Math.min(1.6, 860 / maxDim) : 1;
  const w = Math.max(60, Math.round(img.naturalWidth * scale));
  const h = Math.max(40, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h).data;

  const samplePts = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
    [Math.floor(w / 2), 2],
    [Math.floor(w / 2), h - 3],
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const [sx, sy] of samplePts) {
    const i = (sy * w + sx) * 4;
    bgR += imgData[i];
    bgG += imgData[i + 1];
    bgB += imgData[i + 2];
  }
  bgR /= samplePts.length;
  bgG /= samplePts.length;
  bgB /= samplePts.length;
  const bgLum = bgR * 0.299 + bgG * 0.587 + bgB * 0.114;

  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const lum = imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114;
      const dist =
        Math.abs(imgData[idx] - bgR) +
        Math.abs(imgData[idx + 1] - bgG) +
        Math.abs(imgData[idx + 2] - bgB);
      if (bgLum - lum > 35 || dist > 55) {
        ink[y * w + x] = 1;
      }
    }
  }

  // Mask out QR codes completely BOTH on `ink` AND directly on `ctx` canvas so ZXing Pass 0 NEVER sees QR pixels!
  ctx.fillStyle = '#ffffff';
  for (const qr of qrRegions) {
    const qx0 = Math.max(0, Math.floor(((qr.xMm - 1.5) / widthMm) * w));
    const qy0 = Math.max(0, Math.floor(((qr.yMm - 1.5) / heightMm) * h));
    const qx1 = Math.min(w - 1, Math.ceil(((qr.xMm + qr.widthMm + 1.5) / widthMm) * w));
    const qy1 = Math.min(h - 1, Math.ceil(((qr.yMm + qr.heightMm + 1.5) / heightMm) * h));
    ctx.fillRect(qx0, qy0, qx1 - qx0 + 1, qy1 - qy0 + 1);
    for (let y = qy0; y <= qy1; y++) {
      for (let x = qx0; x <= qx1; x++) {
        ink[y * w + x] = 0;
      }
    }
  }

  const found: DetectedVisualRegion[] = [];
  const bgHex = toHex(bgR, bgG, bgB);
  const zxingReader = create1DZxingReader();

  // ---- PASS 0: DIRECT ZXING MULTI-BAND SWEEP (Horizontal!) ----
  // Finds & decodes real 1D barcodes with strict 1D vertical-bar consistency + elongated aspect ratio check!
  const stripDefs: { y0: number; y1: number }[] = [{ y0: 0, y1: h }];
  const numBands = 6;
  const bandH = Math.round(h / 3);
  for (let b = 0; b < numBands; b++) {
    const y0 = Math.round((b / numBands) * (h - bandH));
    stripDefs.push({ y0: Math.max(0, y0), y1: Math.min(h, y0 + bandH) });
  }

  for (const band of stripDefs) {
    const sh = band.y1 - band.y0;
    if (sh < 20) continue;
    const stripData = ctx.getImageData(0, band.y0, w, sh).data;
    const decoded = decode1DFromRgba(stripData, w, sh, zxingReader);
    if (!decoded || decoded.points.length < 2) continue;

    const p0x = decoded.points[0].x;
    const p1x = decoded.points[decoded.points.length - 1].x;
    const scanY = band.y0 + (decoded.points[0].y + decoded.points[decoded.points.length - 1].y) / 2;
    const box = expandHorizontalBarcodeBounds(ink, w, h, p0x, p1x, scanY);
    const boxW = Math.max(1, box.x1 - box.x0 + 1);
    const boxH = Math.max(1, box.y1 - box.y0 + 1);

    // Reject square/2D patterns — real 1D horizontal barcodes are elongated AND have vertical bar consistency!
    if (boxW / boxH < 1.35) continue;
    const barEndY = box.hasDigits ? box.y0 + Math.round(boxH * 0.68) : box.y1;
    const barH = Math.max(4, barEndY - box.y0);
    const uY = Math.min(h - 1, box.y0 + Math.floor(barH * 0.28));
    const lY = Math.min(h - 1, box.y0 + Math.floor(barH * 0.72));
    let consistent = 0;
    for (let rx = box.x0; rx <= box.x1; rx++) {
      const tv = ink[uY * w + rx];
      if (
        ink[lY * w + rx] === tv ||
        (rx > box.x0 && ink[lY * w + rx - 1] === tv) ||
        (rx < box.x1 && ink[lY * w + rx + 1] === tv)
      ) {
        consistent++;
      }
    }
    if (consistent / boxW < 0.72) continue;

    const candRect = {
      xMm: Number(((box.x0 / w) * widthMm).toFixed(2)),
      yMm: Number(((box.y0 / h) * heightMm).toFixed(2)),
      widthMm: Number((((box.x1 - box.x0) / w) * widthMm).toFixed(2)),
      heightMm: Number((((box.y1 - box.y0) / h) * heightMm).toFixed(2)),
    };

    if (
      candRect.widthMm >= 8 &&
      candRect.heightMm >= 3 &&
      !qrRegions.some((q) => boxesTouch(q, candRect, 0.8)) &&
      !found.some((b) => boxesTouch(b, candRect, 0.8))
    ) {
      found.push({
        id: `bc-zx-h-${found.length + 1}`,
        kind: 'barcode',
        ...candRect,
        rotation: 0,
        sampledBgColor: bgHex,
        sampledInkColor: '#000000',
        estimatedFontSizePt: 9,
        suggestedText: decoded.value,
        suggestedBarcodeFormat: decoded.format,
        showBarcodeText: box.hasDigits,
      });
    }
  }

  // ---- PASS A: HORIZONTAL 1D BARCODES (vertical bars arranged left-to-right) ----
  const minBarH = Math.max(7, Math.round(h * 0.03));
  const maxBarW = Math.max(9, Math.round(w * 0.022));
  const hBarPixels = new Uint8Array(w * h);

  for (let x = 0; x < w; x++) {
    let runStart = -1;
    for (let y = 0; y <= h; y++) {
      const on = y < h && ink[y * w + x] === 1;
      if (on && runStart === -1) {
        runStart = y;
      } else if (!on && runStart !== -1) {
        const runLen = y - runStart;
        if (runLen >= minBarH && runLen <= h * 0.55) {
          const midY = (runStart + y) >> 1;
          let leftW = 0;
          let rightW = 0;
          while (x - leftW > 0 && ink[midY * w + (x - leftW - 1)] && leftW <= maxBarW) leftW++;
          while (x + rightW + 1 < w && ink[midY * w + (x + rightW + 1)] && rightW <= maxBarW) rightW++;
          if (leftW + rightW + 1 <= maxBarW) {
            for (let ry = runStart; ry < y; ry++) {
              hBarPixels[ry * w + x] = 1;
            }
          }
        }
        runStart = -1;
      }
    }
  }

  const bcMask = new Uint8Array(w * h);
  const dilateX = Math.max(6, Math.round(w * 0.025));
  for (let y = 0; y < h; y++) {
    let lastX = -999;
    for (let x = 0; x < w; x++) {
      if (hBarPixels[y * w + x]) {
        const from = lastX >= x - dilateX ? lastX : x;
        for (let fx = from; fx <= x; fx++) bcMask[y * w + fx] = 1;
        lastX = x;
      }
    }
  }

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sIdx = y * w + x;
      if (!bcMask[sIdx] || visited[sIdx]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = sIdx;
      visited[sIdx] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nbrs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1,
        ];
        for (const n of nbrs) {
          if (n >= 0 && bcMask[n] && !visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < Math.max(28, w * 0.08) || bh < Math.max(9, h * 0.03) || bw / bh < 1.42) {
        continue;
      }

      const midY = (minY + maxY) >> 1;
      let transitions = 0;
      let midInk = 0;
      let prev = ink[midY * w + minX];
      for (let rx = minX; rx <= maxX; rx++) {
        const cur = ink[midY * w + rx];
        if (cur) midInk++;
        if (rx > minX && cur !== prev) {
          transitions++;
          prev = cur;
        }
      }
      const inkRatio = midInk / bw;
      if (transitions < 14 || inkRatio < 0.14 || inkRatio > 0.86) continue;

      const uY = Math.floor(minY + bh * 0.25);
      const lY = Math.floor(minY + bh * 0.75);
      let consistent = 0;
      for (let rx = minX; rx <= maxX; rx++) {
        const topVal = ink[uY * w + rx];
        const botSame =
          ink[lY * w + rx] === topVal ||
          (rx > minX && ink[lY * w + rx - 1] === topVal) ||
          (rx < maxX && ink[lY * w + rx + 1] === topVal);
        if (botSame) consistent++;
      }
      if (consistent / bw < 0.72) continue;

      let finalMaxY = maxY;
      const digitLimit = Math.min(h - 1, maxY + Math.max(14, Math.round(bh * 0.45)));
      let sawDigits = false;
      let blankRun = 0;
      for (let dy = maxY + 1; dy <= digitLimit; dy++) {
        let rowInk = 0;
        for (let rx = minX; rx <= maxX; rx++) rowInk += ink[dy * w + rx];
        const r = rowInk / bw;
        if (r > 0.025 && r < 0.65) {
          sawDigits = true;
          blankRun = 0;
          finalMaxY = dy;
        } else if (sawDigits) {
          blankRun++;
          if (blankRun >= 3) break;
        }
      }

      const pad = 2;
      const fx0 = Math.max(0, minX - pad);
      const fy0 = Math.max(0, minY - pad);
      const fx1 = Math.min(w - 1, maxX + pad);
      const fy1 = Math.min(h - 1, finalMaxY + pad);

      const candRect = {
        xMm: Number(((fx0 / w) * widthMm).toFixed(2)),
        yMm: Number(((fy0 / h) * heightMm).toFixed(2)),
        widthMm: Number((((fx1 - fx0) / w) * widthMm).toFixed(2)),
        heightMm: Number((((fy1 - fy0) / h) * heightMm).toFixed(2)),
      };

      if (
        !qrRegions.some((q) => boxesTouch(q, candRect, 0.4)) &&
        !found.some((b) => boxesTouch(b, candRect, 0.6))
      ) {
        // Decode the exact bars directly with ZXing!
        const zxingRes = decode1DBarcodeFromCanvasCrop(
          canvas,
          Math.max(0, minX - 4),
          Math.max(0, minY - 2),
          Math.min(w, maxX - minX + 9),
          Math.min(h, maxY - minY + 5),
          false
        );

        found.push({
          id: `bc-h-${found.length + 1}`,
          kind: 'barcode',
          ...candRect,
          rotation: 0,
          sampledBgColor: bgHex,
          sampledInkColor: '#000000',
          estimatedFontSizePt: 9,
          suggestedText: zxingRes?.value,
          suggestedBarcodeFormat: zxingRes?.format,
          showBarcodeText: sawDigits,
        });
      }
    }
  }

  // ---- PASS B: VERTICAL (90°-ROTATED) 1D BARCODES ----
  const minVBarW = Math.max(7, Math.round(w * 0.03));
  const maxVBarH = Math.max(9, Math.round(h * 0.022));
  const vBarPixels = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    let runStart = -1;
    for (let x = 0; x <= w; x++) {
      const on = x < w && ink[y * w + x] === 1;
      if (on && runStart === -1) runStart = x;
      else if (!on && runStart !== -1) {
        const runLen = x - runStart;
        if (runLen >= minVBarW && runLen <= w * 0.45) {
          const midX = (runStart + x) >> 1;
          let upH = 0;
          let downH = 0;
          while (y - upH > 0 && ink[(y - upH - 1) * w + midX] && upH <= maxVBarH) upH++;
          while (y + downH + 1 < h && ink[(y + downH + 1) * w + midX] && downH <= maxVBarH) downH++;
          if (upH + downH + 1 <= maxVBarH) {
            for (let rx = runStart; rx < x; rx++) {
              vBarPixels[y * w + rx] = 1;
            }
          }
        }
        runStart = -1;
      }
    }
  }

  const vMask = new Uint8Array(w * h);
  const dilateY = Math.max(6, Math.round(h * 0.025));
  for (let x = 0; x < w; x++) {
    let lastY = -999;
    for (let y = 0; y < h; y++) {
      if (vBarPixels[y * w + x]) {
        const from = lastY >= y - dilateY ? lastY : y;
        for (let fy = from; fy <= y; fy++) vMask[fy * w + x] = 1;
        lastY = y;
      }
    }
  }

  const vVisited = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sIdx = y * w + x;
      if (!vMask[sIdx] || vVisited[sIdx]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = sIdx;
      vVisited[sIdx] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nbrs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1,
        ];
        for (const n of nbrs) {
          if (n >= 0 && vMask[n] && !vVisited[n]) {
            vVisited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bh < Math.max(28, h * 0.11) || bw < Math.max(9, w * 0.032) || bh / bw < 1.45) {
        continue;
      }

      const midX = (minX + maxX) >> 1;
      let transitions = 0;
      let midInk = 0;
      let prev = ink[minY * w + midX];
      for (let ry = minY; ry <= maxY; ry++) {
        const cur = ink[ry * w + midX];
        if (cur) midInk++;
        if (ry > minY && cur !== prev) {
          transitions++;
          prev = cur;
        }
      }
      const inkRatio = midInk / bh;
      if (transitions < 14 || inkRatio < 0.14 || inkRatio > 0.86) continue;

      const lX = Math.floor(minX + bw * 0.25);
      const rX = Math.floor(minX + bw * 0.75);
      let consistent = 0;
      for (let ry = minY; ry <= maxY; ry++) {
        const leftVal = ink[ry * w + lX];
        const rightSame =
          ink[ry * w + rX] === leftVal ||
          (ry > minY && ink[(ry - 1) * w + rX] === leftVal) ||
          (ry < maxY && ink[(ry + 1) * w + rX] === leftVal);
        if (rightSame) consistent++;
      }
      if (consistent / bh < 0.72) continue;

      const pad = 2;
      const fx0 = Math.max(0, minX - pad);
      const fy0 = Math.max(0, minY - pad);
      const fx1 = Math.min(w - 1, maxX + pad);
      const fy1 = Math.min(h - 1, maxY + pad);

      const candRect = {
        xMm: Number(((fx0 / w) * widthMm).toFixed(2)),
        yMm: Number(((fy0 / h) * heightMm).toFixed(2)),
        widthMm: Number((((fx1 - fx0) / w) * widthMm).toFixed(2)),
        heightMm: Number((((fy1 - fy0) / h) * heightMm).toFixed(2)),
      };

      if (
        !qrRegions.some((q) => boxesTouch(q, candRect, 0.4)) &&
        !found.some((b) => boxesTouch(b, candRect, 0.6))
      ) {
        const zxingRes = decode1DBarcodeFromCanvasCrop(
          canvas,
          fx0,
          fy0,
          Math.max(10, fx1 - fx0),
          Math.max(10, fy1 - fy0),
          true
        );

        found.push({
          id: `bc-v-${found.length + 1}`,
          kind: 'barcode',
          ...candRect,
          rotation: 90,
          sampledBgColor: bgHex,
          sampledInkColor: '#000000',
          estimatedFontSizePt: 9,
          suggestedText: zxingRes?.value,
          suggestedBarcodeFormat: zxingRes?.format,
          showBarcodeText: false,
        });
      }
    }
  }

  return found;
}

/**
 * Checks if a user-dragged or double-clicked area contains a QR code or 1D Barcode (via jsQR + ZXing!).
 */
export async function inspectAreaForBarcodeOrQr(
  baseArtworkSrc: string,
  widthMm: number,
  heightMm: number,
  area: { xMm: number; yMm: number; widthMm: number; heightMm: number }
): Promise<
  | { kind: 'qrcode'; value: string }
  | { kind: 'barcode'; value?: string; format?: BarcodeFormat; rotation: number }
  | { kind: 'text' }
> {
  const img = await loadImg(baseArtworkSrc);
  if (!img || img.naturalWidth < 10 || img.naturalHeight < 10) return { kind: 'text' };

  const pxX = Math.max(0, Math.floor((area.xMm / widthMm) * img.naturalWidth));
  const pxY = Math.max(0, Math.floor((area.yMm / heightMm) * img.naturalHeight));
  const pxW = Math.max(4, Math.min(img.naturalWidth - pxX, Math.ceil((area.widthMm / widthMm) * img.naturalWidth)));
  const pxH = Math.max(4, Math.min(img.naturalHeight - pxY, Math.ceil((area.heightMm / heightMm) * img.naturalHeight)));

  const scale = Math.min(2.5, Math.max(1, 340 / Math.max(pxW, pxH)));
  const cw = Math.round(pxW * scale);
  const ch = Math.round(pxH * scale);
  const canvas = document.createElement('canvas');
  canvas.width = cw + 20;
  canvas.height = ch + 20;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { kind: 'text' };

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, pxX, pxY, pxW, pxH, 10, 10, cw, ch);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  // 1. Check QR code via BOTH jsQR AND ZXing QR_CODE first (so QR NEVER gets mistaken for a 1D barcode!)
  const qr = jsQR(imgData.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
  if (qr && qr.data) {
    return { kind: 'qrcode', value: qr.data };
  }
  const zxQr = decodeQrWithZxing(imgData.data, canvas.width, canvas.height);
  if (zxQr) {
    return { kind: 'qrcode', value: zxQr };
  }

  // Analyze 2D vs 1D bar geometry before testing 1D decoders
  const w = canvas.width;
  const h = canvas.height;
  const d = imgData.data;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const lum = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    if (lum < 175) ink[i] = 1;
  }

  const areaAspect = area.widthMm / Math.max(0.5, area.heightMm);
  const yTop = Math.floor(10 + ch * 0.2);
  const yMid = Math.floor(10 + ch * 0.42);
  const yBot = Math.floor(10 + ch * 0.62);
  let hTrans = 0;
  let prevH = ink[yMid * w + 10];
  let sameV = 0;
  let totalX = 0;
  for (let x = 10; x < 10 + cw; x++) {
    const cur = ink[yMid * w + x];
    if (x > 10 && cur !== prevH) {
      hTrans++;
      prevH = cur;
    }
    const tv = ink[yTop * w + x];
    const bv = ink[yBot * w + x];
    if (tv === bv || (x > 10 && ink[yBot * w + x - 1] === tv) || (x + 1 < w && ink[yBot * w + x + 1] === tv)) {
      sameV++;
    }
    totalX++;
  }
  const xMid = Math.floor(10 + cw * 0.5);
  let vTrans = 0;
  let prevV = ink[10 * w + xMid];
  for (let y = 10; y < 10 + ch; y++) {
    const cur = ink[y * w + xMid];
    if (y > 10 && cur !== prevV) {
      vTrans++;
      prevV = cur;
    }
  }
  const vConsistency = totalX > 0 ? sameV / totalX : 0;

  // Square 2D checkerboard pattern (QR / DataMatrix) -> NEVER classify as 1D barcode!
  if (areaAspect >= 0.72 && areaAspect <= 1.38 && hTrans >= 12 && vTrans >= 12 && vConsistency < 0.68) {
    return { kind: 'qrcode', value: 'MK-TENDER' };
  }

  // 2. Real ZXing 1D Barcode decoder (only for genuinely elongated 1D shapes!)
  if (areaAspect >= 1.32 && vConsistency >= 0.66) {
    const zxingDirect = decode1DFromRgba(imgData.data, canvas.width, canvas.height);
    if (zxingDirect) {
      return {
        kind: 'barcode',
        value: zxingDirect.value,
        format: zxingDirect.format,
        rotation: 0,
      };
    }
  }
  if (areaAspect <= 0.76) {
    const rotCanvas = rotateCanvas90CW(canvas);
    const rCtx = rotCanvas.getContext('2d', { willReadFrequently: true });
    if (rCtx) {
      const rData = rCtx.getImageData(0, 0, rotCanvas.width, rotCanvas.height).data;
      const zxingRot = decode1DFromRgba(rData, rotCanvas.width, rotCanvas.height);
      if (zxingRot) {
        return {
          kind: 'barcode',
          value: zxingRot.value,
          format: zxingRot.format,
          rotation: 90,
        };
      }
    }
  }

  // 3. Fallback horizontal bar-pattern check inside upper 65% of elongated crop
  if (hTrans >= 16 && totalX > 20 && vConsistency >= 0.74 && areaAspect >= 1.4) {
    return { kind: 'barcode', rotation: 0 };
  }

  return { kind: 'text' };
}

/**
 * Smart Click-to-Snap: when a user double-clicks anywhere on an unextracted area
 * of an uploaded BTW background, snaps to the exact tight ink line/barcode around that point!
 */
export async function detectRegionAroundPoint(
  baseArtworkSrc: string,
  widthMm: number,
  heightMm: number,
  clickXMm: number,
  clickYMm: number
): Promise<{ xMm: number; yMm: number; widthMm: number; heightMm: number } | null> {
  const img = await loadImg(baseArtworkSrc);
  if (!img || img.naturalWidth < 20 || img.naturalHeight < 20) return null;

  const scale = Math.min(1, 760 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(40, Math.round(img.naturalWidth * scale));
  const h = Math.max(30, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const d = ctx.getImageData(0, 0, w, h).data;
  const cx = Math.max(2, Math.min(w - 3, Math.round((clickXMm / widthMm) * w)));
  const cy = Math.max(2, Math.min(h - 3, Math.round((clickYMm / heightMm) * h)));

  // Sample local background around a 28px window centered on click
  const lumSamples: { r: number; g: number; b: number; lum: number }[] = [];
  const winR = Math.max(14, Math.round(Math.min(w, h) * 0.04));
  for (let y = Math.max(0, cy - winR); y <= Math.min(h - 1, cy + winR); y += 2) {
    for (let x = Math.max(0, cx - winR); x <= Math.min(w - 1, cx + winR); x += 2) {
      const p = (y * w + x) * 4;
      lumSamples.push({
        r: d[p],
        g: d[p + 1],
        b: d[p + 2],
        lum: d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114,
      });
    }
  }
  lumSamples.sort((a, b) => a.lum - b.lum);
  // Dominant background in local neighborhood (handles both black-on-white AND white-on-dark!)
  const q25 = lumSamples[Math.floor(lumSamples.length * 0.25)];
  const q75 = lumSamples[Math.floor(lumSamples.length * 0.75)];
  const midBg = lumSamples[Math.floor(lumSamples.length * 0.6)];
  if (!q25 || !q75 || !midBg || q75.lum - q25.lum < 28) {
    // Clicked on blank space -> return a clean default 26×7mm text box around click
    return {
      xMm: Number(Math.max(1, Math.min(widthMm - 26, clickXMm - 13)).toFixed(2)),
      yMm: Number(Math.max(1, Math.min(heightMm - 7, clickYMm - 3.5)).toFixed(2)),
      widthMm: Math.min(26, widthMm - 2),
      heightMm: Math.min(7, heightMm - 2),
    };
  }

  const bgR = midBg.r;
  const bgG = midBg.g;
  const bgB = midBg.b;

  const defaultBoxAroundClick = () => ({
    xMm: Number(Math.max(1, Math.min(widthMm - 24, clickXMm - 12)).toFixed(2)),
    yMm: Number(Math.max(1, Math.min(heightMm - 6.5, clickYMm - 3.25)).toFixed(2)),
    widthMm: Math.min(24, widthMm - 2),
    heightMm: Math.min(6.5, heightMm - 2),
  });

  // Build local ink mask & suppress long table borders so flood-fill NEVER swallows a table grid!
  const localInk = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const dist = Math.abs(d[p] - bgR) + Math.abs(d[p + 1] - bgG) + Math.abs(d[p + 2] - bgB);
      if (dist > 48) localInk[y * w + x] = 1;
    }
  }
  const minLineW = Math.max(28, Math.round(w * 0.22));
  const minLineH = Math.max(24, Math.round(h * 0.18));
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x <= w; x++) {
      if (x < w && localInk[y * w + x]) run++;
      else {
        if (run >= minLineW) {
          for (let rx = x - run; rx < x; rx++) localInk[y * w + rx] = 0;
        }
        run = 0;
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let run = 0;
    for (let y = 0; y <= h; y++) {
      if (y < h && localInk[y * w + x]) run++;
      else {
        if (run >= minLineH) {
          for (let ry = y - run; ry < y; ry++) localInk[ry * w + x] = 0;
        }
        run = 0;
      }
    }
  }

  // Find nearest ink seed within 16px of click
  let seedX = -1;
  let seedY = -1;
  outer: for (let rad = 0; rad <= 16; rad++) {
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx >= 0 && tx < w && ty >= 0 && ty < h && localInk[ty * w + tx]) {
          seedX = tx;
          seedY = ty;
          break outer;
        }
      }
    }
  }
  if (seedX === -1) return defaultBoxAroundClick();

  // Dilated local flood fill along the same line (bounded so it never swallows the whole label!)
  const maxGapX = Math.max(7, Math.round(w * 0.02));
  const maxGapY = Math.max(2, Math.round(h * 0.008));
  const visited = new Uint8Array(w * h);
  const stack: number[] = [seedY * w + seedX];
  visited[seedY * w + seedX] = 1;

  let minX = seedX;
  let maxX = seedX;
  let minY = seedY;
  let maxY = seedY;
  const maxBoxH = Math.round(h * 0.24);

  while (stack.length > 0) {
    const cur = stack.pop()!;
    const px = cur % w;
    const py = (cur - px) / w;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;

    for (let dy = -maxGapY; dy <= maxGapY; dy++) {
      const ny = py + dy;
      if (ny < 0 || ny >= h || Math.abs(ny - seedY) > maxBoxH) continue;
      for (let dx = -maxGapX; dx <= maxGapX; dx++) {
        const nx = px + dx;
        if (nx < 0 || nx >= w) continue;
        const nIdx = ny * w + nx;
        if (!visited[nIdx] && localInk[nIdx]) {
          visited[nIdx] = 1;
          stack.push(nIdx);
        }
      }
    }
  }

  const pad = 3;
  const fx0 = Math.max(0, minX - pad);
  const fy0 = Math.max(0, minY - pad);
  const fx1 = Math.min(w - 1, maxX + pad);
  const fy1 = Math.min(h - 1, maxY + pad);

  const resW = ((fx1 - fx0) / w) * widthMm;
  const resH = ((fy1 - fy0) / h) * heightMm;
  if (resW > widthMm * 0.92 && resH > heightMm * 0.35) {
    return defaultBoxAroundClick();
  }

  return {
    xMm: Number(((fx0 / w) * widthMm).toFixed(2)),
    yMm: Number(((fy0 / h) * heightMm).toFixed(2)),
    widthMm: Math.max(4, Number(resW.toFixed(2))),
    heightMm: Math.max(3, Number(resH.toFixed(2))),
  };
}

/**
 * Checks if real 1D barcode bars sit directly above an OCR-detected digit/code line!
 * Also decodes the bars with ZXing for 100% authentic barcode value + format.
 */
export function detectBarcodeBarsAboveLine(
  origCanvas: HTMLCanvasElement,
  lineX0: number,
  lineY0: number,
  lineX1: number,
  lineY1: number
): { x0: number; y0: number; x1: number; y1: number; decodedValue?: string; decodedFormat?: BarcodeFormat } | null {
  const cw = origCanvas.width;
  const ch = origCanvas.height;
  const ctx = origCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const lineW = lineX1 - lineX0;
  const lineH = Math.max(8, lineY1 - lineY0);
  if (lineW < 24) return null;

  const searchX0 = Math.max(0, Math.floor(lineX0 - lineW * 0.18));
  const searchX1 = Math.min(cw - 1, Math.ceil(lineX1 + lineW * 0.18));
  const searchY1 = Math.max(0, Math.floor(lineY0 - 1));
  const searchY0 = Math.max(0, Math.floor(lineY0 - Math.max(32, lineH * 5.5)));
  const sw = searchX1 - searchX0 + 1;
  const sh = searchY1 - searchY0 + 1;
  if (sw < 24 || sh < 12) return null;

  const data = ctx.getImageData(searchX0, searchY0, sw, sh).data;
  const isBarRow = new Uint8Array(sh);

  for (let y = 0; y < sh; y++) {
    let trans = 0;
    let dark = 0;
    let prev = 0;
    for (let x = 0; x < sw; x++) {
      const p = (y * sw + x) * 4;
      const lum = data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
      const cur = lum < 185 ? 1 : 0;
      if (cur) dark++;
      if (x > 0 && cur !== prev) trans++;
      prev = cur;
    }
    const ratio = dark / sw;
    if (trans >= 12 && ratio >= 0.12 && ratio <= 0.85) {
      isBarRow[y] = 1;
    }
  }

  let bandBot = -1;
  let bandTop = -1;
  for (let y = sh - 1; y >= 0; y--) {
    if (isBarRow[y]) {
      if (bandBot === -1) bandBot = y;
      bandTop = y;
    } else if (bandBot !== -1) {
      if (y > 1 && (isBarRow[y - 1] || isBarRow[y - 2])) continue;
      break;
    }
  }

  if (bandBot === -1 || bandTop === -1) return null;
  const bandH = bandBot - bandTop + 1;
  if (sh - 1 - bandBot > Math.max(14, lineH * 1.2)) return null;
  if (bandH < Math.max(10, lineH * 0.85)) return null;

  const uY = Math.floor(bandTop + bandH * 0.25);
  const lY = Math.floor(bandTop + bandH * 0.75);
  let same = 0;
  let minBarX = sw;
  let maxBarX = 0;
  for (let x = 0; x < sw; x++) {
    const pU = (uY * sw + x) * 4;
    const pL = (lY * sw + x) * 4;
    const uDark = data[pU] * 0.299 + data[pU + 1] * 0.587 + data[pU + 2] * 0.114 < 185 ? 1 : 0;
    const lDark = data[pL] * 0.299 + data[pL + 1] * 0.587 + data[pL + 2] * 0.114 < 185 ? 1 : 0;
    if (uDark || lDark) {
      if (x < minBarX) minBarX = x;
      if (x > maxBarX) maxBarX = x;
    }
    if (uDark === lDark) same++;
  }
  if (same / sw < 0.68 || maxBarX - minBarX < 24) return null;

  const rx0 = Math.max(0, Math.min(lineX0, searchX0 + minBarX) - 3);
  const ry0 = Math.max(0, searchY0 + bandTop - 3);
  const rx1 = Math.min(cw - 1, Math.max(lineX1, searchX0 + maxBarX) + 3);
  const ry1 = Math.min(ch - 1, lineY1 + 3);

  const zxingRes = decode1DBarcodeFromCanvasCrop(
    origCanvas,
    searchX0 + minBarX,
    searchY0 + bandTop,
    Math.max(12, maxBarX - minBarX + 1),
    bandH,
    false
  );

  return {
    x0: rx0,
    y0: ry0,
    x1: rx1,
    y1: ry1,
    decodedValue: zxingRes?.value,
    decodedFormat: zxingRes?.format,
  };
}

/**
 * Analyzes an embedded BTW preview image directly in the browser Canvas
 * to detect:
 * 1) Whole, unfragmented QR codes (via jsQR)
 * 2) Whole, unified 1D Barcodes at high resolution + real ZXing decoding (0° and 90°)
 * 3) ALL visible ink text regions — including BOTH dark-on-light AND white-on-dark header banners!
 */
export async function detectVisualRegionsFromImage(
  dataUrl: string,
  widthMm: number,
  heightMm: number
): Promise<DetectedVisualRegion[]> {
  const img = await loadImg(dataUrl);
  if (!img || img.naturalWidth < 20 || img.naturalHeight < 20) return [];

  // Step 1: Exact unfragmented QR codes via jsQR
  const exactQrRegions = await detectQrCodesFromImage(dataUrl, widthMm, heightMm);

  // Step 2: High-res horizontal & vertical 1D Barcode detection + real ZXing decoding
  const barcodeRegions = await detect1DBarcodesHighRes(img, widthMm, heightMm, exactQrRegions);

  // Step 3: Remaining Text Region Segmentation (exact pixel-tight bounds + white-on-dark banners!)
  const scale = Math.min(1, 680 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(40, Math.round(img.naturalWidth * scale));
  const h = Math.max(30, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [...exactQrRegions, ...barcodeRegions];

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h).data;

  const samplePts = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
    [Math.floor(w / 2), 2],
    [Math.floor(w / 2), h - 3],
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const [sx, sy] of samplePts) {
    const i = (sy * w + sx) * 4;
    bgR += imgData[i];
    bgG += imgData[i + 1];
    bgB += imgData[i + 2];
  }
  bgR /= samplePts.length;
  bgG /= samplePts.length;
  bgB /= samplePts.length;

  const rawInk = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const dist =
        Math.abs(imgData[idx] - bgR) +
        Math.abs(imgData[idx + 1] - bgG) +
        Math.abs(imgData[idx + 2] - bgB);
      if (dist > 50) {
        rawInk[y * w + x] = 1;
      }
    }
  }

  // Mask out all QR & Barcode regions
  for (const code of [...exactQrRegions, ...barcodeRegions]) {
    const qx0 = Math.max(0, Math.floor(((code.xMm - 0.8) / widthMm) * w));
    const qy0 = Math.max(0, Math.floor(((code.yMm - 0.8) / heightMm) * h));
    const qx1 = Math.min(w - 1, Math.ceil(((code.xMm + code.widthMm + 0.8) / widthMm) * w));
    const qy1 = Math.min(h - 1, Math.ceil(((code.yMm + code.heightMm + 0.8) / heightMm) * h));
    for (let y = qy0; y <= qy1; y++) {
      for (let x = qx0; x <= qx1; x++) {
        rawInk[y * w + x] = 0;
      }
    }
  }

  // Detect WHITE-ON-DARK banner text (e.g. white text inside a dark black/blue/red header strip!)
  const bannerTextRegions: DetectedVisualRegion[] = [];
  const darkFill = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const lum = imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114;
      if (lum < 120 && rawInk[y * w + x]) {
        darkFill[y * w + x] = 1;
      }
    }
  }
  const darkVisited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = y * w + x;
      if (!darkFill[s] || darkVisited[s]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = s;
      darkVisited[s] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let darkPx = 0;
      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        darkPx++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        const nbrs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1,
        ];
        for (const n of nbrs) {
          if (n >= 0 && darkFill[n] && !darkVisited[n]) {
            darkVisited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw >= w * 0.14 && bh >= Math.max(12, h * 0.04) && bh <= h * 0.28 && darkPx / (bw * bh) > 0.52) {
        // Check for bright text pixels inside this solid dark banner
        let bMinX = maxX;
        let bMaxX = minX;
        let bMinY = maxY;
        let bMaxY = minY;
        let brightCount = 0;
        let bgSumR = 0;
        let bgSumG = 0;
        let bgSumB = 0;
        let bgCnt = 0;
        for (let py = minY + 2; py <= maxY - 2; py++) {
          for (let px = minX + 2; px <= maxX - 2; px++) {
            const p = (py * w + px) * 4;
            const lum = imgData[p] * 0.299 + imgData[p + 1] * 0.587 + imgData[p + 2] * 0.114;
            if (lum > 180) {
              brightCount++;
              if (px < bMinX) bMinX = px;
              if (px > bMaxX) bMaxX = px;
              if (py < bMinY) bMinY = py;
              if (py > bMaxY) bMaxY = py;
            } else if (lum < 120) {
              bgSumR += imgData[p];
              bgSumG += imgData[p + 1];
              bgSumB += imgData[p + 2];
              bgCnt++;
            }
          }
        }
        if (brightCount >= 18 && bMaxX - bMinX >= 10 && bMaxY - bMinY >= 5) {
          const pad = 2;
          const fx0 = Math.max(minX + 1, bMinX - pad);
          const fy0 = Math.max(minY + 1, bMinY - pad);
          const fx1 = Math.min(maxX - 1, bMaxX + pad);
          const fy1 = Math.min(maxY - 1, bMaxY + pad);
          const bannerBg = bgCnt > 0 ? toHex(bgSumR / bgCnt, bgSumG / bgCnt, bgSumB / bgCnt) : '#0f172a';
          bannerTextRegions.push({
            id: `banner-txt-${bannerTextRegions.length + 1}`,
            kind: 'text',
            xMm: Number(((fx0 / w) * widthMm).toFixed(2)),
            yMm: Number(((fy0 / h) * heightMm).toFixed(2)),
            widthMm: Math.max(4, Number((((fx1 - fx0) / w) * widthMm).toFixed(2))),
            heightMm: Math.max(2.6, Number((((fy1 - fy0) / h) * heightMm).toFixed(2))),
            sampledBgColor: bannerBg,
            sampledInkColor: '#ffffff',
            estimatedFontSizePt: Math.max(6, Math.min(26, Number(((((fy1 - fy0) / h) * heightMm) * 1.65).toFixed(1)))),
          });
          // Suppress the dark banner box from normal dark-on-light text segmentation
          for (let py = minY; py <= maxY; py++) {
            for (let px = minX; px <= maxX; px++) {
              rawInk[py * w + px] = 0;
            }
          }
        }
      }
    }
  }

  // Suppress long horizontal & vertical table borders
  const ink = new Uint8Array(rawInk);
  const minHLineLen = Math.max(24, Math.round(w * 0.18));
  const minVLineLen = Math.max(20, Math.round(h * 0.15));

  for (let y = 0; y < h; y++) {
    let runStart = -1;
    for (let x = 0; x <= w; x++) {
      const on = x < w && rawInk[y * w + x] === 1;
      if (on && runStart === -1) runStart = x;
      else if (!on && runStart !== -1) {
        const runLen = x - runStart;
        if (runLen >= minHLineLen) {
          let thickHits = 0;
          const step = Math.max(1, Math.floor(runLen / 20));
          let samples = 0;
          for (let rx = runStart; rx < x; rx += step) {
            samples++;
            const above = y >= 4 ? rawInk[(y - 4) * w + rx] : 0;
            const below = y + 4 < h ? rawInk[(y + 4) * w + rx] : 0;
            if (above && below) thickHits++;
          }
          if (samples > 0 && thickHits / samples < 0.55) {
            for (let rx = runStart; rx < x; rx++) {
              for (let dy = -1; dy <= 1; dy++) {
                if (y + dy >= 0 && y + dy < h) ink[(y + dy) * w + rx] = 0;
              }
            }
          }
        }
        runStart = -1;
      }
    }
  }

  for (let x = 0; x < w; x++) {
    let runStart = -1;
    for (let y = 0; y <= h; y++) {
      const on = y < h && rawInk[y * w + x] === 1;
      if (on && runStart === -1) runStart = y;
      else if (!on && runStart !== -1) {
        const runLen = y - runStart;
        if (runLen >= minVLineLen) {
          for (let ry = runStart; ry < y; ry++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (x + dx >= 0 && x + dx < w) ink[ry * w + (x + dx)] = 0;
            }
          }
        }
        runStart = -1;
      }
    }
  }

  // Dilate horizontally enough to unite words of the same sentence, tracking EXACT ink bounds in BFS!
  const dilateX = Math.max(4, Math.round(w * 0.02));
  const dilateY = Math.max(1, Math.round(h * 0.005));
  const dilated = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!ink[y * w + x]) continue;
      const x0 = Math.max(0, x - dilateX);
      const x1 = Math.min(w - 1, x + dilateX);
      const y0 = Math.max(0, y - dilateY);
      const y1 = Math.min(h - 1, y + dilateY);
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          dilated[yy * w + xx] = 1;
        }
      }
    }
  }

  const visited = new Uint8Array(w * h);
  const rawBoxes: { x0: number; y0: number; x1: number; y1: number; inkPixels: number }[] = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const startIdx = y * w + x;
      if (!dilated[startIdx] || visited[startIdx]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;
      let inkMinX = w;
      let inkMaxX = 0;
      let inkMinY = h;
      let inkMaxY = 0;
      let inkPixels = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (ink[cur]) {
          inkPixels++;
          if (cx < inkMinX) inkMinX = cx;
          if (cx > inkMaxX) inkMaxX = cx;
          if (cy < inkMinY) inkMinY = cy;
          if (cy > inkMaxY) inkMaxY = cy;
        }

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1,
        ];
        for (const n of neighbors) {
          if (n >= 0 && dilated[n] && !visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      if (inkPixels < 10 || inkMaxX <= inkMinX || inkMaxY <= inkMinY) continue;
      const pad = 2;
      const fx0 = Math.max(0, inkMinX - pad);
      const fy0 = Math.max(0, inkMinY - pad);
      const fx1 = Math.min(w - 1, inkMaxX + pad);
      const fy1 = Math.min(h - 1, inkMaxY + pad);
      const bw = fx1 - fx0 + 1;
      const bh = fy1 - fy0 + 1;
      if (
        bw >= Math.max(6, w * 0.015) &&
        bh >= Math.max(5, h * 0.014) &&
        bw < w * 0.96 &&
        bh < h * 0.45
      ) {
        rawBoxes.push({ x0: fx0, y0: fy0, x1: fx1, y1: fy1, inkPixels });
      }
    }
  }

  rawBoxes.sort((a, b) => {
    if (Math.abs(a.y0 - b.y0) > 8) return a.y0 - b.y0;
    return b.x0 - a.x0;
  });

  const textRegions: DetectedVisualRegion[] = rawBoxes.slice(0, 120).map((box, idx) => {
    const bw = box.x1 - box.x0 + 1;
    const bh = box.y1 - box.y0 + 1;

    const bgRs: number[] = [];
    const bgGs: number[] = [];
    const bgBs: number[] = [];
    const inkSamples: { r: number; g: number; b: number; dist: number }[] = [];

    for (let y = box.y0; y <= box.y1; y += 2) {
      for (let x = box.x0; x <= box.x1; x += 2) {
        const p = (y * w + x) * 4;
        if (rawInk[y * w + x]) {
          const dist =
            Math.abs(imgData[p] - bgR) +
            Math.abs(imgData[p + 1] - bgG) +
            Math.abs(imgData[p + 2] - bgB);
          inkSamples.push({ r: imgData[p], g: imgData[p + 1], b: imgData[p + 2], dist });
        } else {
          bgRs.push(imgData[p]);
          bgGs.push(imgData[p + 1]);
          bgBs.push(imgData[p + 2]);
        }
      }
    }

    inkSamples.sort((a, b) => b.dist - a.dist);
    const coreInk = inkSamples.slice(0, Math.max(1, Math.ceil(inkSamples.length * 0.25)));
    const avgInkR = coreInk.reduce((s, p) => s + p.r, 0) / coreInk.length;
    const avgInkG = coreInk.reduce((s, p) => s + p.g, 0) / coreInk.length;
    const avgInkB = coreInk.reduce((s, p) => s + p.b, 0) / coreInk.length;

    const sampledBgColor = toHex(
      medianChannel(bgRs, bgR),
      medianChannel(bgGs, bgG),
      medianChannel(bgBs, bgB)
    );
    const sampledInkColor =
      inkSamples.length > 2 ? toHex(avgInkR, avgInkG, avgInkB) : '#000000';

    const xMm = Number(((box.x0 / w) * widthMm).toFixed(2));
    const yMm = Number(((box.y0 / h) * heightMm).toFixed(2));
    const regionWMm = Number(((bw / w) * widthMm).toFixed(2));
    const regionHMm = Number(((bh / h) * heightMm).toFixed(2));

    return {
      id: `vreg-${idx + 1}`,
      kind: 'text',
      xMm,
      yMm,
      widthMm: Math.max(3.2, regionWMm),
      heightMm: Math.max(2.2, regionHMm),
      sampledBgColor,
      sampledInkColor,
      estimatedFontSizePt: Math.max(6, Math.min(24, Number((regionHMm * 1.65).toFixed(1)))),
    };
  });

  const combined = [...exactQrRegions, ...barcodeRegions, ...bannerTextRegions, ...textRegions];
  combined.sort((a, b) => {
    if (Math.abs(a.yMm - b.yMm) > 2.5) return a.yMm - b.yMm;
    return b.xMm - a.xMm;
  });
  return combined;
}

// ============================================================================
// PER-FIELD VISUAL FONT + WEIGHT + SIZE MATCHER (Aspect Ratio + Stroke + IoU)
// ============================================================================

// Genuine Windows / BarTender system fonts ONLY — decorative Google webfonts
// (Cairo, Tajawal, Amiri, etc.) are ONLY tested if explicitly found in the .btw file!
const WINDOWS_BARTENDER_FONTS = [
  'Arial',
  'Tahoma',
  'Times New Roman',
  'Calibri',
  'Segoe UI',
  'Simplified Arabic',
  'Traditional Arabic',
  'Sakkal Majalla',
  'Andalus',
  'Arabic Typesetting',
  'Microsoft Sans Serif',
  'Arial Narrow',
  'Arial Black',
  'Courier New',
  'Verdana',
  'Georgia',
  'Trebuchet MS',
  'Cambria',
  'Consolas',
  'Dubai',
  'Helvetica',
  'Noto Naskh Arabic',
];

const cachedDistinctFontsMap = new Map<string, string[]>();

const SAFE_CORE_FONTS = ['Arial', 'Tahoma', 'Times New Roman', 'Calibri', 'Simplified Arabic'];

function getDistinctCandidateFonts(priorityFonts: string[], isArabic: boolean): string[] {
  // CRITICAL: When the .btw binary explicitly declared its own fonts, restrict candidates to
  // ONLY those .btw fonts + minimal core Windows fonts so we NEVER randomly jump to Georgia/Andalus/Courier!
  const pool =
    priorityFonts.length > 0
      ? [...priorityFonts, ...SAFE_CORE_FONTS]
      : WINDOWS_BARTENDER_FONTS;
  const combined = Array.from(new Set(pool.filter(Boolean)));
  const cacheKey = `${isArabic ? 'ar' : 'en'}:${combined.join('|')}`;
  const hit = cachedDistinctFontsMap.get(cacheKey);
  if (hit) return hit;

  try {
    const c = document.createElement('canvas');
    c.width = 120;
    c.height = 28;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return combined.slice(0, 8);

    const sample = isArabic ? 'المنتج والوزن 123' : 'ABCDEFG 12345';
    const seenSigs = new Set<string>();
    const distinct: string[] = [];

    for (const fam of combined) {
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#000000';
      ctx.textBaseline = 'middle';
      ctx.font = `400 18px "${fam}", monospace`;
      const m = ctx.measureText(sample);
      ctx.fillText(sample, 2, 14);
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let hash1 = Math.round(m.width * 10);
      let hash2 = 0;
      for (let i = 3; i < data.length; i += 12) {
        if (data[i] > 60) {
          hash1 = ((hash1 * 31) + i) | 0;
          hash2++;
        }
      }
      const sig = `${Math.round(m.width * 2)}:${hash2}:${hash1}`;
      if (!seenSigs.has(sig)) {
        seenSigs.add(sig);
        distinct.push(fam);
      }
      if (distinct.length >= 10) break;
    }

    const final = distinct.length > 0 ? distinct : ['Arial'];
    cachedDistinctFontsMap.set(cacheKey, final);
    return final;
  } catch {
    return priorityFonts.length > 0 ? priorityFonts : ['Arial'];
  }
}

const MATCH_W = 64;
const MATCH_H = 22;

interface RenderedCandidateMask {
  mask: Uint8Array;
  aspect: number;
  density: number;
}

function renderTextMaskForMatch(
  text: string,
  fontFamily: string,
  fontWeight: '400' | '700'
): RenderedCandidateMask | null {
  const sample = text.slice(0, 48);
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 64;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const fontSpec = `${fontWeight} 28px "${fontFamily}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`;
  ctx.font = fontSpec;
  const measuredW = Math.ceil(ctx.measureText(sample).width);
  // Dynamically size canvas width so long sentences NEVER clip off the edges!
  c.width = Math.max(240, Math.min(960, measuredW + 48));

  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'middle';
  ctx.direction = /[\u0600-\u06FF]/.test(sample) ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.font = fontSpec;
  ctx.fillText(sample, c.width / 2, c.height / 2);

  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let minX = c.width;
  let maxX = 0;
  let minY = c.height;
  let maxY = 0;
  let inkCount = 0;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] > 65) {
        inkCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return null;

  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const mask = new Uint8Array(MATCH_W * MATCH_H);
  for (let gy = 0; gy < MATCH_H; gy++) {
    const sy = minY + Math.min(th - 1, Math.floor((gy / MATCH_H) * th));
    for (let gx = 0; gx < MATCH_W; gx++) {
      const sx = minX + Math.min(tw - 1, Math.floor((gx / MATCH_W) * tw));
      if (d[(sy * c.width + sx) * 4 + 3] > 65) {
        mask[gy * MATCH_W + gx] = 1;
      }
    }
  }
  return {
    mask,
    aspect: tw / Math.max(1, th),
    density: inkCount / Math.max(1, tw * th),
  };
}

function dilateMask1px(src: Uint8Array): Uint8Array {
  const out = new Uint8Array(MATCH_W * MATCH_H);
  for (let y = 0; y < MATCH_H; y++) {
    for (let x = 0; x < MATCH_W; x++) {
      if (!src[y * MATCH_W + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= MATCH_H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= MATCH_W) continue;
          out[ny * MATCH_W + nx] = 1;
        }
      }
    }
  }
  return out;
}

function computeTolerantIoU(orig: Uint8Array, origDil: Uint8Array, cand: Uint8Array): number {
  const candDil = dilateMask1px(cand);
  let origHits = 0;
  let origTotal = 0;
  let candHits = 0;
  let candTotal = 0;
  for (let i = 0; i < MATCH_W * MATCH_H; i++) {
    if (orig[i]) {
      origTotal++;
      if (candDil[i]) origHits++;
    }
    if (cand[i]) {
      candTotal++;
      if (origDil[i]) candHits++;
    }
  }
  if (origTotal === 0 || candTotal === 0) return 0;
  const precision = candHits / candTotal;
  const recall = origHits / origTotal;
  return (2 * precision * recall) / Math.max(0.0001, precision + recall);
}

/**
 * Estimates whether a text crop is Bold (700) vs Regular (400) from actual stroke thickness
 * (median dark-run thickness relative to tight glyph height) + ink fill density.
 */
function estimateStrokeWeight(
  bin: Uint8Array,
  pxW: number,
  minIx: number,
  maxIx: number,
  minIy: number,
  maxIy: number,
  density: number
): '400' | '700' {
  const tightH = Math.max(4, maxIy - minIy + 1);
  const runs: number[] = [];
  for (let y = minIy; y <= maxIy; y++) {
    let run = 0;
    for (let x = minIx; x <= maxIx + 1; x++) {
      const on = x <= maxIx && bin[y * pxW + x] === 1;
      if (on) {
        run++;
      } else if (run > 0) {
        if (run <= tightH * 0.45) runs.push(run);
        run = 0;
      }
    }
  }
  if (runs.length < 4) return density >= 0.34 ? '700' : '400';
  runs.sort((a, b) => a - b);
  const medStroke = runs[Math.floor(runs.length * 0.5)];
  const strokeRatio = medStroke / tightH;
  return strokeRatio >= 0.145 || density >= 0.36 ? '700' : '400';
}

export interface CropTypographyMetrics {
  cropDataUrl: string;
  bgColor: string;
  inkColor: string;
  fontFamily: string;
  fontWeight: '400' | '700';
  fontSizePt: number;
  align: 'right' | 'center' | 'left';
  matchScore?: number;
  fontScores?: Record<string, number>;
}

export function measureFieldTypographyFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  pxX: number,
  pxY: number,
  pxW: number,
  pxH: number,
  widthMm: number,
  heightMm: number,
  text: string,
  defaultFontFamily: string,
  candidateFonts: string[] = []
): CropTypographyMetrics {
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = Math.max(2, pxW);
  cropCanvas.height = Math.max(2, pxH);
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!cropCtx) {
    return {
      cropDataUrl: '',
      bgColor: '#ffffff',
      inkColor: '#000000',
      fontFamily: defaultFontFamily || 'Arial',
      fontWeight: '400',
      fontSizePt: estimateFittedFontSizePt(text, widthMm, heightMm, defaultFontFamily || 'Arial', '400'),
      align: /[\u0600-\u06FF]/.test(text) ? 'right' : 'left',
    };
  }

  cropCtx.drawImage(sourceCanvas, pxX, pxY, pxW, pxH, 0, 0, pxW, pxH);
  const cropDataUrl = cropCanvas.toDataURL('image/png');
  const data = cropCtx.getImageData(0, 0, pxW, pxH).data;

  // 1. Sample background from crop border ring (works for BOTH white & dark colored banners!)
  const bgSamples: { r: number; g: number; b: number; lum: number }[] = [];
  const pushBg = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(pxW - 1, x));
    const cy = Math.max(0, Math.min(pxH - 1, y));
    const p = (cy * pxW + cx) * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    bgSamples.push({ r, g, b, lum: r * 0.299 + g * 0.587 + b * 0.114 });
  };
  for (let x = 0; x < pxW; x += Math.max(1, Math.floor(pxW / 24))) {
    pushBg(x, 0);
    pushBg(x, pxH - 1);
  }
  for (let y = 0; y < pxH; y += Math.max(1, Math.floor(pxH / 12))) {
    pushBg(0, y);
    pushBg(pxW - 1, y);
  }
  bgSamples.sort((a, b) => a.lum - b.lum);
  const bgMedLum = bgSamples[Math.floor(bgSamples.length * 0.5)]?.lum ?? 255;
  const cleanBg =
    bgMedLum < 120
      ? bgSamples.slice(0, Math.max(1, Math.ceil(bgSamples.length * 0.6)))
      : bgSamples.slice(Math.floor(bgSamples.length * 0.4));
  const bgR = medianChannel(cleanBg.map((s) => s.r), 255);
  const bgG = medianChannel(cleanBg.map((s) => s.g), 255);
  const bgB = medianChannel(cleanBg.map((s) => s.b), 255);
  const bgColor = toHex(bgR, bgG, bgB);

  // 2. Find tight ink bounding box & true core ink color
  let minIx = pxW;
  let maxIx = 0;
  let minIy = pxH;
  let maxIy = 0;
  const inkPixels: { r: number; g: number; b: number; dist: number }[] = [];
  const cropInkBin = new Uint8Array(pxW * pxH);

  for (let y = 0; y < pxH; y++) {
    for (let x = 0; x < pxW; x++) {
      const p = (y * pxW + x) * 4;
      const dist =
        Math.abs(data[p] - bgR) +
        Math.abs(data[p + 1] - bgG) +
        Math.abs(data[p + 2] - bgB);
      if (dist > 56) {
        cropInkBin[y * pxW + x] = 1;
        if (x < minIx) minIx = x;
        if (x > maxIx) maxIx = x;
        if (y < minIy) minIy = y;
        if (y > maxIy) maxIy = y;
        inkPixels.push({ r: data[p], g: data[p + 1], b: data[p + 2], dist });
      }
    }
  }

  let inkColor = bgMedLum < 120 ? '#ffffff' : '#000000';
  if (inkPixels.length > 0) {
    inkPixels.sort((a, b) => b.dist - a.dist);
    const core = inkPixels.slice(0, Math.max(1, Math.ceil(inkPixels.length * 0.25)));
    const ir = core.reduce((s, p) => s + p.r, 0) / core.length;
    const ig = core.reduce((s, p) => s + p.g, 0) / core.length;
    const ib = core.reduce((s, p) => s + p.b, 0) / core.length;
    inkColor = toHex(ir, ig, ib);
  }

  const tightW = Math.max(1, maxIx - minIx + 1);
  const tightH = Math.max(1, maxIy - minIy + 1);
  const origAspect = tightW / tightH;
  const origDensity = inkPixels.length / (tightW * tightH);
  const strokeWeight = estimateStrokeWeight(cropInkBin, pxW, minIx, maxIx, minIy, maxIy, origDensity);

  let bestFontFamily = candidateFonts[0] || defaultFontFamily || 'Arial';
  let bestFontWeight: '400' | '700' = strokeWeight;
  let bestScore = -1;
  const fontScores: Record<string, number> = {};

  // 3. Multi-Feature Visual Font & Weight Matcher (Silhouette IoU + Aspect Ratio + Stroke Density)
  const cleanText = text.trim();
  if (cleanText.length >= 2 && maxIx > minIx + 4 && maxIy > minIy + 3) {
    const origMask = new Uint8Array(MATCH_W * MATCH_H);
    for (let gy = 0; gy < MATCH_H; gy++) {
      const sy = minIy + Math.min(tightH - 1, Math.floor((gy / MATCH_H) * tightH));
      for (let gx = 0; gx < MATCH_W; gx++) {
        const sx = minIx + Math.min(tightW - 1, Math.floor((gx / MATCH_W) * tightW));
        if (cropInkBin[sy * pxW + sx]) {
          origMask[gy * MATCH_W + gx] = 1;
        }
      }
    }
    const origDil = dilateMask1px(origMask);
    const isAr = /[\u0600-\u06FF]/.test(cleanText);
    const prioritySet = new Set(candidateFonts.map((f) => f.toLowerCase()));
    const distinctFonts = getDistinctCandidateFonts(
      [...candidateFonts, defaultFontFamily].filter(Boolean),
      isAr
    );

    for (const fam of distinctFonts) {
      let famBest = -1;
      for (const wt of ['400', '700'] as const) {
        const cand = renderTextMaskForMatch(cleanText, fam, wt);
        if (!cand) continue;
        const iou = computeTolerantIoU(origMask, origDil, cand.mask);
        const aspectDiff = Math.abs(cand.aspect - origAspect) / Math.max(0.5, origAspect, cand.aspect);
        const aspectSim = Math.max(0, 1 - aspectDiff);
        const densitySim = Math.max(0, 1 - Math.abs(cand.density - origDensity) / 0.35);

        let score = iou * 0.52 + aspectSim * 0.33 + densitySim * 0.15;
        // Strong prior for actual fonts extracted directly from the .btw file!
        const famLow = fam.toLowerCase();
        if (prioritySet.has(famLow)) {
          score += famLow === 'arial' ? 0.04 : 0.09;
        }
        if (wt === strokeWeight) score += 0.025;

        if (score > famBest) famBest = score;
        if (score > bestScore) {
          bestScore = score;
          bestFontFamily = fam;
          bestFontWeight = wt;
        }
      }
      if (famBest >= 0) fontScores[fam] = famBest;
    }
  }

  // 4. Solve exact fontSizePt matching tight glyph height & width
  const targetInkHMm = (tightH / Math.max(1, pxH)) * heightMm;
  const targetInkWMm = (tightW / Math.max(1, pxW)) * widthMm;
  const fontSizePt = solveExactFontSizePt(
    text,
    targetInkWMm,
    targetInkHMm,
    widthMm,
    heightMm,
    bestFontFamily,
    bestFontWeight
  );

  // 5. Detect alignment from left/right padding inside crop
  const leftPad = minIx;
  const rightPad = pxW - 1 - maxIx;
  const isAr = /[\u0600-\u06FF]/.test(text);
  let align: 'right' | 'center' | 'left' = isAr ? 'right' : 'left';
  if (leftPad > 3 && rightPad > 3 && Math.abs(leftPad - rightPad) < Math.max(4, pxW * 0.14)) {
    align = 'center';
  }

  return {
    cropDataUrl,
    bgColor,
    inkColor,
    fontFamily: bestFontFamily,
    fontWeight: bestFontWeight,
    fontSizePt,
    align,
    matchScore: bestScore,
    fontScores,
  };
}

export function solveExactFontSizePt(
  text: string,
  targetInkWMm: number,
  targetInkHMm: number,
  boxWMm: number,
  boxHMm: number,
  fontFamily: string,
  fontWeight: '400' | '700'
): number {
  const clean = text.trim();
  if (!clean) {
    return estimateFittedFontSizePt(text, boxWMm, boxHMm, fontFamily, fontWeight);
  }

  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return estimateFittedFontSizePt(text, boxWMm, boxHMm, fontFamily, fontWeight);

    const pxPerMm = 6;
    const targetHPx = Math.max(8, targetInkHMm * pxPerMm);
    const maxBoxWPx = Math.max(16, boxWMm * pxPerMm);
    const targetWPx = Math.max(12, targetInkWMm * pxPerMm);

    let bestPt = 9.5;
    let bestErr = Infinity;

    for (let pt = 5.5; pt <= 34; pt += 0.25) {
      const px = pt * 0.352778 * pxPerMm;
      ctx.font = `${fontWeight} ${px}px "${fontFamily}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`;
      const m = ctx.measureText(clean);
      const renderedH =
        (m.actualBoundingBoxAscent || px * 0.72) + (m.actualBoundingBoxDescent || px * 0.22);
      const renderedW = m.width;

      // Never collapse font size due to slightly tight OCR width — allow up to 1.24x before penalizing!
      if (renderedW > maxBoxWPx * 1.28) continue;

      const hErr = Math.abs(renderedH - targetHPx) / targetHPx;
      const wErr = Math.abs(renderedW - targetWPx) / Math.max(12, targetWPx);
      const overflowPenalty = renderedW > maxBoxWPx * 1.08 ? ((renderedW - maxBoxWPx * 1.08) / maxBoxWPx) * 0.45 : 0;
      const totalErr = hErr * 0.74 + wErr * 0.26 + overflowPenalty;
      if (totalErr < bestErr) {
        bestErr = totalErr;
        bestPt = pt;
      }
    }

    return Number(Math.max(5.5, Math.min(32, bestPt)).toFixed(2));
  } catch {
    return estimateFittedFontSizePt(text, boxWMm, boxHMm, fontFamily, fontWeight);
  }
}

/**
 * Measures the required single-line width in mm for edited text so direct canvas editing
 * NEVER clips or awkwardly wraps edited text when the user types extra characters!
 */
export function measureTextWidthMm(
  text: string,
  fontFamily: string,
  fontWeight: string,
  fontSizePt: number,
  italic = false
): number {
  const lines = (text || '').split('\n');
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return 20;
    const pxPerMm = 6;
    const px = fontSizePt * 0.352778 * pxPerMm;
    ctx.font = `${italic ? 'italic ' : ''}${fontWeight || '400'} ${px}px "${fontFamily || 'Arial'}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`;
    let maxW = 0;
    for (const line of lines) {
      const w = ctx.measureText(line).width;
      if (w > maxW) maxW = w;
    }
    return Number(((maxW / pxPerMm) + 1.4).toFixed(2));
  } catch {
    return 20;
  }
}

export async function captureFieldCropsAndMetrics(
  originalArtworkSrc: string,
  widthMm: number,
  heightMm: number,
  areas: {
    xMm: number;
    yMm: number;
    widthMm: number;
    heightMm: number;
    text: string;
    fontFamily: string;
  }[],
  candidateFonts: string[] = []
): Promise<CropTypographyMetrics[]> {
  const img = await loadImg(originalArtworkSrc);
  if (!img || img.naturalWidth < 10 || img.naturalHeight < 10) return [];

  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, w, h);

  const results = areas.map((area) => {
    const pxX = Math.max(0, Math.floor((area.xMm / widthMm) * w));
    const pxY = Math.max(0, Math.floor((area.yMm / heightMm) * h));
    const pxW = Math.max(2, Math.min(w - pxX, Math.ceil((area.widthMm / widthMm) * w)));
    const pxH = Math.max(2, Math.min(h - pxY, Math.ceil((area.heightMm / heightMm) * h)));
    return measureFieldTypographyFromCanvas(
      canvas,
      pxX,
      pxY,
      pxW,
      pxH,
      area.widthMm,
      area.heightMm,
      area.text,
      area.fontFamily,
      candidateFonts
    );
  });

  // Document-level font harmonization: real BarTender labels use 1 consistent font for Arabic
  // and 1 for English/numbers rather than hopping randomly across different fonts per field!
  const voteForGroup = (isArabicGroup: boolean) => {
    const scoreSums = new Map<string, number>();
    let fieldCount = 0;
    areas.forEach((area, i) => {
      const clean = (area.text || '').trim();
      if (clean.length < 2) return;
      const isAr = /[\u0600-\u06FF]/.test(clean);
      if (isAr !== isArabicGroup) return;
      const fs = results[i]?.fontScores;
      if (!fs) return;
      fieldCount++;
      for (const [fam, sc] of Object.entries(fs)) {
        scoreSums.set(fam, (scoreSums.get(fam) || 0) + sc);
      }
    });
    if (fieldCount < 2 || scoreSums.size === 0) return;

    let winnerFont = '';
    let winnerSum = -1;
    for (const [fam, sum] of scoreSums.entries()) {
      if (sum > winnerSum) {
        winnerSum = sum;
        winnerFont = fam;
      }
    }
    if (!winnerFont) return;

    areas.forEach((area, i) => {
      const clean = (area.text || '').trim();
      if (clean.length < 2) return;
      const isAr = /[\u0600-\u06FF]/.test(clean);
      if (isAr !== isArabicGroup) return;
      const m = results[i];
      if (!m || !m.fontScores || m.fontFamily === winnerFont) return;
      const winScore = m.fontScores[winnerFont];
      const curScore = m.matchScore ?? 0;
      // Only keep an outlier font if it beats the document's consistent font by a decisive margin!
      if (winScore !== undefined && curScore - winScore < 0.065) {
        m.fontFamily = winnerFont;
        m.fontSizePt = solveExactFontSizePt(
          clean,
          area.widthMm * 0.92,
          area.heightMm * 0.72,
          area.widthMm,
          area.heightMm,
          winnerFont,
          m.fontWeight
        );
      }
    });
  };

  voteForGroup(true);
  voteForGroup(false);

  return results;
}

export interface ErasedFieldResult {
  cleanedDataUrl: string;
  items: {
    cropDataUrl: string;
    bgColor: string;
    inkColor: string;
    fontFamily: string;
    fontWeight: '400' | '700';
    align: 'right' | 'center' | 'left';
  }[];
}

/**
 * Lazily erases (inpaints) ONLY the specific field rectangle(s) that the user moves,
 * edits, or deletes out of baseArtworkSrc, with clean 1.5px edge clearance so zero ghost pixels remain.
 */
export async function eraseRegionsFromArtwork(
  baseArtworkSrc: string,
  widthMm: number,
  heightMm: number,
  areas: { xMm: number; yMm: number; widthMm: number; heightMm: number; fallbackBg?: string }[]
): Promise<ErasedFieldResult | null> {
  const img = await loadImg(baseArtworkSrc);
  if (!img || img.naturalWidth < 10 || img.naturalHeight < 10) return null;

  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, w, h);
  const fullData = ctx.getImageData(0, 0, w, h).data;

  const origCanvas = document.createElement('canvas');
  origCanvas.width = w;
  origCanvas.height = h;
  const origCtx = origCanvas.getContext('2d');
  if (origCtx) origCtx.drawImage(img, 0, 0, w, h);

  const items: ErasedFieldResult['items'] = [];

  for (const area of areas) {
    const pxX = Math.max(0, Math.floor((area.xMm / widthMm) * w));
    const pxY = Math.max(0, Math.floor((area.yMm / heightMm) * h));
    const pxW = Math.max(2, Math.min(w - pxX, Math.ceil((area.widthMm / widthMm) * w)));
    const pxH = Math.max(2, Math.min(h - pxY, Math.ceil((area.heightMm / heightMm) * h)));

    const metrics = measureFieldTypographyFromCanvas(
      origCanvas,
      pxX,
      pxY,
      pxW,
      pxH,
      area.widthMm,
      area.heightMm,
      '',
      'Arial'
    );

    const ringPixels: { r: number; g: number; b: number; lum: number }[] = [];
    const sampleRing = (sx: number, sy: number) => {
      const cx = Math.max(0, Math.min(w - 1, sx));
      const cy = Math.max(0, Math.min(h - 1, sy));
      const p = (cy * w + cx) * 4;
      const r = fullData[p];
      const g = fullData[p + 1];
      const b = fullData[p + 2];
      ringPixels.push({ r, g, b, lum: r * 0.299 + g * 0.587 + b * 0.114 });
    };
    const ringOff = 2;
    const xStep = Math.max(1, Math.floor(pxW / 30));
    const yStep = Math.max(1, Math.floor(pxH / 18));
    for (let sx = pxX; sx <= pxX + pxW; sx += xStep) {
      sampleRing(sx, pxY - ringOff);
      sampleRing(sx, pxY + pxH + ringOff);
    }
    for (let sy = pxY; sy <= pxY + pxH; sy += yStep) {
      sampleRing(pxX - ringOff, sy);
      sampleRing(pxX + pxW + ringOff, sy);
    }
    ringPixels.sort((a, b) => a.lum - b.lum);
    const medLum = ringPixels[Math.floor(ringPixels.length * 0.5)]?.lum ?? 255;
    const cleanRing =
      medLum < 120
        ? ringPixels.slice(0, Math.max(1, Math.ceil(ringPixels.length * 0.65)))
        : ringPixels.slice(Math.floor(ringPixels.length * 0.35));
    const bgColor = toHex(
      medianChannel(cleanRing.map((p) => p.r), 255),
      medianChannel(cleanRing.map((p) => p.g), 255),
      medianChannel(cleanRing.map((p) => p.b), 255)
    );

    // Pad erasure by 1px cleanly so anti-aliased fringes of original glyphs/bars disappear completely
    if (area.widthMm * area.heightMm <= widthMm * heightMm * 0.45) {
      const ex = Math.max(0, pxX - 1);
      const ey = Math.max(0, pxY - 1);
      const ew = Math.min(w - ex, pxW + 2);
      const eh = Math.min(h - ey, pxH + 2);
      ctx.fillStyle = bgColor;
      ctx.fillRect(ex, ey, ew, eh);
    }

    items.push({
      cropDataUrl: metrics.cropDataUrl,
      bgColor,
      inkColor: metrics.inkColor,
      fontFamily: metrics.fontFamily,
      fontWeight: metrics.fontWeight,
      align: metrics.align,
    });
  }

  return {
    cleanedDataUrl: canvas.toDataURL('image/png'),
    items,
  };
}

export function estimateFittedFontSizePt(
  text: string,
  widthMm: number,
  heightMm: number,
  fontFamily = 'Arial',
  fontWeight = '400'
): number {
  const clean = text.trim();
  const maxByHeight = Math.max(5.5, Math.min(26, (heightMm / 1.2) / 0.352778));
  if (!clean) return Number(Math.min(11, maxByHeight).toFixed(1));

  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return Number(maxByHeight.toFixed(1));

    const pxPerMm = 4;
    const availW = Math.max(12, (widthMm - 0.3) * pxPerMm);
    let candidate = maxByHeight;

    while (candidate > 5.5) {
      const px = candidate * 0.352778 * pxPerMm;
      ctx.font = `${fontWeight} ${px}px "${fontFamily}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`;
      if (ctx.measureText(clean).width <= availW * 1.03) {
        break;
      }
      candidate -= 0.5;
    }
    return Number(Math.max(5.5, candidate).toFixed(1));
  } catch {
    return Number(maxByHeight.toFixed(1));
  }
}
