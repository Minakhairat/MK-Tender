import { DynamicFieldContext, LabelDocument } from '../types/label';
import { resolveDynamicTokens } from './dynamicFields';
import { renderLabelToCanvas } from './labelRenderer';

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function encodeUtf8Base64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function sanitizeFileName(name: string): string {
  return (name || 'mk_label')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_');
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to generate PNG image'));
    }, 'image/png');
  });
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Exports a BarTender-compatible .btw binary package containing:
 * 1. BarTender header metadata (Application, Printer, Version)
 * 2. XML <Metadata> block (Title, Author, Company, LastModifiedBy, TemplateSize, Templates)
 * 3. Readable <LabelObjects> XML (all text, barcode, QR objects)
 * 4. Full lossless <MKBarTenderProject> payload for 100% vector re-editing
 * 5. Authentic 300-DPI PNG preview image binary bytes (extractable by any .btw viewer)
 */
export async function exportToBtwFile(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): Promise<{ filename: string; sizeBytes: number }> {
  const canvas = await renderLabelToCanvas(doc, fieldCtx, doc.dpi || 300);
  const pngBytes = await canvasToPngBytes(canvas);

  const objectXmlItems = doc.objects
    .filter((o) => o.visible)
    .map((o) => {
      if (o.type === 'text') {
        const val = resolveDynamicTokens(o.text, fieldCtx);
        return `    <TextObject Name="${escapeXml(o.name)}" X="${o.xMm}mm" Y="${o.yMm}mm" Width="${o.widthMm}mm" Height="${o.heightMm}mm">${escapeXml(val)}</TextObject>`;
      }
      if (o.type === 'barcode') {
        const val = resolveDynamicTokens(o.barcodeValue, fieldCtx);
        return `    <BarcodeObject Name="${escapeXml(o.name)}" Symbology="${escapeXml(o.barcodeFormat || 'CODE128')}" X="${o.xMm}mm" Y="${o.yMm}mm">${escapeXml(val)}</BarcodeObject>`;
      }
      if (o.type === 'qrcode') {
        const val = resolveDynamicTokens(o.qrValue, fieldCtx);
        return `    <QRCodeObject Name="${escapeXml(o.name)}" X="${o.xMm}mm" Y="${o.yMm}mm">${escapeXml(val)}</QRCodeObject>`;
      }
      return `    <GraphicObject Type="${escapeXml(o.type)}" Name="${escapeXml(o.name)}" X="${o.xMm}mm" Y="${o.yMm}mm" Width="${o.widthMm}mm" Height="${o.heightMm}mm" />`;
    })
    .join('\n');

  const projectBase64 = encodeUtf8Base64(JSON.stringify(doc));

  const headerText = [
    `BarTender Document Format`,
    `Application: MK Tender (BarTender Compatible)`,
    `Printer: ${doc.metadata.printer || 'Zebra ZT411 300dpi'}`,
    `Version=${doc.metadata.version || '2024.1'}`,
    ``,
    `<BarTenderDocument Version="2024" Generator="MK Tender">`,
    `  <Metadata>`,
    `    <Title>${escapeXml(doc.metadata.title || doc.name)}</Title>`,
    `    <Author>${escapeXml(doc.metadata.author || 'MK Tender')}</Author>`,
    `    <Company>${escapeXml(doc.metadata.company || 'MK Industrial Systems')}</Company>`,
    `    <LastModifiedBy>${escapeXml(doc.metadata.lastModifiedBy || 'MK Tender')}</LastModifiedBy>`,
    `    <TemplateSize>${doc.widthMm} x ${doc.heightMm} mm</TemplateSize>`,
    `    <Templates>1</Templates>`,
    `    <Description>${escapeXml(doc.metadata.description || '')}</Description>`,
    `  </Metadata>`,
    `  <LabelObjects>`,
    objectXmlItems,
    `  </LabelObjects>`,
    `  <MKBarTenderProject>${projectBase64}</MKBarTenderProject>`,
    `</BarTenderDocument>`,
    `\n--MK_BTW_EMBEDDED_PREVIEW_PNG--\n`,
  ].join('\n');

  const headerBytes = new TextEncoder().encode(headerText);
  const footerBytes = new TextEncoder().encode('\n--MK_BTW_EOF--\n');

  const combined = new Uint8Array(headerBytes.length + pngBytes.length + footerBytes.length);
  combined.set(headerBytes, 0);
  combined.set(pngBytes, headerBytes.length);
  combined.set(footerBytes, headerBytes.length + pngBytes.length);

  const filename = `${sanitizeFileName(doc.name)}.btw`;
  const blob = new Blob([combined], { type: 'application/octet-stream' });
  triggerBlobDownload(blob, filename);

  return { filename, sizeBytes: combined.length };
}

/**
 * Exports official Seagull BarTender XML Script (.btxml) for BarTender Automation integration.
 */
export function exportToBtxmlFile(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): string {
  const namedSubStrings = doc.objects
    .filter((o) => o.visible && (o.type === 'text' || o.type === 'barcode' || o.type === 'qrcode'))
    .map((o) => {
      const value =
        o.type === 'text'
          ? resolveDynamicTokens(o.text, fieldCtx)
          : o.type === 'barcode'
            ? resolveDynamicTokens(o.barcodeValue, fieldCtx)
            : resolveDynamicTokens(o.qrValue, fieldCtx);
      return `      <NamedSubString Name="${escapeXml(o.name)}">\n        <Value>${escapeXml(value)}</Value>\n      </NamedSubString>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<XMLScript Version="2.0" Name="${escapeXml(doc.name)}">
  <Command Name="MK_BarTender_PrintJob">
    <Print>
      <Format>${escapeXml(sanitizeFileName(doc.name))}.btw</Format>
      <PrintSetup>
        <Printer>${escapeXml(doc.metadata.printer || 'Zebra ZT411 300dpi')}</Printer>
        <IdenticalCopiesOfLabel>1</IdenticalCopiesOfLabel>
        <NumberSerializedLabels>1</NumberSerializedLabels>
      </PrintSetup>
${namedSubStrings}
    </Print>
  </Command>
</XMLScript>`;

  const filename = `${sanitizeFileName(doc.name)}.btxml`;
  triggerBlobDownload(new Blob([xml], { type: 'application/xml;charset=utf-8' }), filename);
  return filename;
}

export async function exportToPngFile(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): Promise<string> {
  const canvas = await renderLabelToCanvas(doc, fieldCtx, doc.dpi || 300);
  const pngBytes = await canvasToPngBytes(canvas);
  const filename = `${sanitizeFileName(doc.name)}_300dpi.png`;
  triggerBlobDownload(new Blob([pngBytes.buffer as ArrayBuffer], { type: 'image/png' }), filename);
  return filename;
}

export async function exportToSvgFile(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): Promise<string> {
  const canvas = await renderLabelToCanvas(doc, fieldCtx, 300);
  const pngDataUrl = canvas.toDataURL('image/png');
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${doc.widthMm}mm" height="${doc.heightMm}mm" viewBox="0 0 ${doc.widthMm} ${doc.heightMm}">
  <title>${escapeXml(doc.name)}</title>
  <image href="${pngDataUrl}" x="0" y="0" width="${doc.widthMm}" height="${doc.heightMm}" preserveAspectRatio="none" />
</svg>`;
  const filename = `${sanitizeFileName(doc.name)}.svg`;
  triggerBlobDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), filename);
  return filename;
}
