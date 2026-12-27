import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { DynamicFieldContext, LabelDocument, LabelObject } from '../types/label';
import { resolveDynamicTokens } from './dynamicFields';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }
    const words = paragraph.split(/\s+/);
    let current = words[0] || '';
    for (let i = 1; i < words.length; i++) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

export async function renderLabelToCanvas(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext,
  dpi = 300
): Promise<HTMLCanvasElement> {
  const pxPerMm = dpi / 25.4;
  const widthPx = Math.max(100, Math.round(doc.widthMm * pxPerMm));
  const heightPx = Math.max(100, Math.round(doc.heightMm * pxPerMm));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  drawRoundedRect(ctx, 0, 0, widthPx, heightPx, doc.cornerRadiusMm * pxPerMm);
  ctx.clip();

  ctx.fillStyle = doc.backgroundColor || '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // Render exact imported BTW base artwork when enabled (so in-place edits sit cleanly over the original design)
  if (doc.baseArtworkSrc && doc.showBaseArtwork) {
    const baseImg = await loadImage(doc.baseArtworkSrc);
    if (baseImg) {
      ctx.save();
      ctx.globalAlpha = doc.baseArtworkOpacity ?? 1;
      ctx.drawImage(baseImg, 0, 0, widthPx, heightPx);
      ctx.restore();
    }
  }

  for (const obj of doc.objects) {
    if (!obj.visible) continue;
    await drawObject(ctx, obj, pxPerMm, fieldCtx);
  }

  ctx.restore();
  return canvas;
}

async function drawObject(
  ctx: CanvasRenderingContext2D,
  obj: LabelObject,
  pxPerMm: number,
  fieldCtx: DynamicFieldContext
) {
  const x = obj.xMm * pxPerMm;
  const y = obj.yMm * pxPerMm;
  const w = obj.widthMm * pxPerMm;
  const h = obj.heightMm * pxPerMm;

  ctx.save();
  ctx.globalAlpha = obj.opacity ?? 1;

  if (obj.rotation) {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate((obj.rotation * Math.PI) / 180);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  }

  // Untouched field still intact on baseArtworkSrc -> skip redraw for 0.00% seam!
  if (obj.isPristineOriginal && obj.erasedFromBase === false) {
    ctx.restore();
    return;
  }

  // Moved/resized untouched imported BTW field -> render crisp original crop in new spot
  if (obj.isPristineOriginal && obj.originalCropSrc) {
    const pristineImg = await loadImage(obj.originalCropSrc);
    if (pristineImg) {
      ctx.drawImage(pristineImg, x, y, w, h);
      ctx.restore();
      return;
    }
  }

  if (obj.type === 'rect') {
    const r = (obj.borderRadiusMm ?? 0) * pxPerMm;
    drawRoundedRect(ctx, x, y, w, h, r);
    if (obj.fillColor && obj.fillColor !== 'transparent') {
      ctx.fillStyle = obj.fillColor;
      ctx.fill();
    }
    const sw = (obj.strokeWidthMm ?? 0.4) * pxPerMm;
    if (sw > 0 && obj.strokeColor && obj.strokeColor !== 'transparent') {
      ctx.lineWidth = sw;
      ctx.strokeStyle = obj.strokeColor;
      if (obj.strokeStyle === 'dashed') ctx.setLineDash([sw * 3, sw * 2]);
      else if (obj.strokeStyle === 'dotted') ctx.setLineDash([sw, sw * 1.5]);
      ctx.stroke();
    }
  } else if (obj.type === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    if (obj.fillColor && obj.fillColor !== 'transparent') {
      ctx.fillStyle = obj.fillColor;
      ctx.fill();
    }
    const sw = (obj.strokeWidthMm ?? 0.4) * pxPerMm;
    if (sw > 0 && obj.strokeColor && obj.strokeColor !== 'transparent') {
      ctx.lineWidth = sw;
      ctx.strokeStyle = obj.strokeColor;
      if (obj.strokeStyle === 'dashed') ctx.setLineDash([sw * 3, sw * 2]);
      else if (obj.strokeStyle === 'dotted') ctx.setLineDash([sw, sw * 1.5]);
      ctx.stroke();
    }
  } else if (obj.type === 'line') {
    const sw = Math.max(1, (obj.strokeWidthMm ?? 0.5) * pxPerMm);
    ctx.beginPath();
    ctx.lineWidth = sw;
    ctx.strokeStyle = obj.strokeColor || '#0f172a';
    if (obj.strokeStyle === 'dashed') ctx.setLineDash([sw * 3, sw * 2]);
    else if (obj.strokeStyle === 'dotted') ctx.setLineDash([sw, sw * 1.5]);
    ctx.moveTo(x, y + h / 2);
    ctx.lineTo(x + w, y + h / 2);
    ctx.stroke();
  } else if (obj.type === 'image' && obj.imageSrc) {
    const img = await loadImage(obj.imageSrc);
    if (img) {
      const r = (obj.borderRadiusMm ?? 0) * pxPerMm;
      if (r > 0) {
        drawRoundedRect(ctx, x, y, w, h, r);
        ctx.clip();
      }
      const fit = obj.imageFit || 'contain';
      if (fit === 'fill') {
        ctx.drawImage(img, x, y, w, h);
      } else {
        const imgRatio = img.naturalWidth / img.naturalHeight;
        const boxRatio = w / h;
        let dw = w;
        let dh = h;
        if (fit === 'contain') {
          if (imgRatio > boxRatio) {
            dh = w / imgRatio;
          } else {
            dw = h * imgRatio;
          }
        } else {
          if (imgRatio > boxRatio) {
            dw = h * imgRatio;
          } else {
            dh = w / imgRatio;
          }
        }
        const dx = x + (w - dw) / 2;
        const dy = y + (h - dh) / 2;
        ctx.drawImage(img, dx, dy, dw, dh);
      }
    }
  } else if (obj.type === 'barcode') {
    const rawVal = resolveDynamicTokens(obj.barcodeValue || 'MK1234567890', fieldCtx).trim();
    const format = obj.barcodeFormat || 'CODE128';
    const bg = obj.barcodeBackground || '#ffffff';
    const fg = obj.barcodeLineColor || '#000000';
    const showDigits = obj.showBarcodeText ?? true;

    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    const padX = w * 0.015;
    const padY = h * 0.015;
    const digitFontPx = showDigits ? Math.min(h * 0.28, (obj.barcodeFontSizePt || 9) * 0.352778 * pxPerMm) : 0;
    const textBandH = showDigits && rawVal ? digitFontPx * 1.25 : 0;
    const barsH = Math.max(4, h - padY * 2 - textBandH);

    const bcCanvas = document.createElement('canvas');
    ctx.imageSmoothingEnabled = false;
    let rendered = false;
    try {
      JsBarcode(bcCanvas, rawVal || '000000', {
        format,
        lineColor: fg,
        background: bg,
        displayValue: false,
        margin: 0,
        width: 3,
        height: 120,
      });
      rendered = true;
    } catch {
      try {
        JsBarcode(bcCanvas, rawVal || '000000', {
          format: 'CODE128',
          lineColor: fg,
          background: bg,
          displayValue: false,
          margin: 0,
          width: 3,
          height: 120,
        });
        rendered = true;
      } catch {
        ctx.fillStyle = '#fef2f2';
        ctx.fillRect(x, y, w, h);
      }
    }

    if (rendered) {
      ctx.drawImage(bcCanvas, x + padX, y + padY, Math.max(4, w - padX * 2), barsH);
      if (showDigits && rawVal) {
        const fam = obj.fontFamily || 'Arial';
        ctx.fillStyle = fg;
        ctx.font = `500 ${digitFontPx}px "${fam}", Arial, "Courier New", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.direction = 'ltr';
        ctx.fillText(rawVal, x + w / 2, y + h - padY, Math.max(10, w - padX * 2));
      }
    }
  } else if (obj.type === 'qrcode') {
    const val = resolveDynamicTokens(obj.qrValue || 'MK-TENDER', fieldCtx);
    const qrCanvas = document.createElement('canvas');
    ctx.imageSmoothingEnabled = false;
    try {
      await QRCode.toCanvas(qrCanvas, val || 'MK', {
        errorCorrectionLevel: obj.qrErrorCorrection || 'M',
        margin: obj.qrMargin ?? 1,
        width: Math.max(256, Math.round(Math.max(w, h))),
        color: {
          dark: obj.qrForeground || '#000000',
          light: obj.qrBackground || '#ffffff',
        },
      });
      const size = Math.min(w, h);
      ctx.drawImage(qrCanvas, x + (w - size) / 2, y + (h - size) / 2, size, size);
    } catch {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(x, y, w, h);
    }
  } else if (obj.type === 'text') {
    const textVal = resolveDynamicTokens(obj.text || '', fieldCtx);
    if (obj.backgroundColor && obj.backgroundColor !== 'transparent') {
      ctx.fillStyle = obj.backgroundColor;
      ctx.fillRect(x, y, w, h);
    }
    const bw = (obj.borderWidthMm ?? 0) * pxPerMm;
    if (bw > 0 && obj.borderColor && obj.borderColor !== 'transparent') {
      ctx.lineWidth = bw;
      ctx.strokeStyle = obj.borderColor;
      ctx.strokeRect(x, y, w, h);
    }

    const pad = (obj.paddingMm ?? 0) * pxPerMm;
    const fontSizePx = ((obj.fontSizePt || 10) * 0.352778) * pxPerMm;
    const weight = obj.fontWeight || '400';
    const style = obj.italic ? 'italic' : 'normal';
    const family = obj.fontFamily || 'Arial';

    ctx.font = `${style} ${weight} ${fontSizePx}px "${family}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`;
    ctx.fillStyle = obj.color || '#000000';
    ctx.textBaseline = 'middle';
    ctx.direction = obj.direction || 'rtl';

    const align = obj.align || 'right';
    ctx.textAlign = align;

    const lines = wrapLines(ctx, textVal, Math.max(10, w - pad * 2));
    const lineHeight = fontSizePx * 1.18;
    const textX =
      align === 'center' ? x + w / 2 : align === 'left' ? x + pad : x + w - pad;

    const totalTextH = lines.length * lineHeight;
    const startY = y + Math.max(pad, (h - totalTextH) / 2) + lineHeight / 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    lines.forEach((line, idx) => {
      const ly = startY + idx * lineHeight;
      ctx.fillText(line, textX, ly);
      if (obj.underline && line.trim()) {
        const metrics = ctx.measureText(line);
        const uw = metrics.width;
        const ux =
          align === 'center'
            ? textX - uw / 2
            : align === 'left'
              ? textX
              : textX - uw;
        ctx.fillRect(ux, ly + fontSizePx * 0.45, uw, Math.max(1, fontSizePx * 0.07));
      }
    });

    ctx.restore();
  }

  ctx.restore();
}
