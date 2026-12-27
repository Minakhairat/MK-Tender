import React, { useMemo, useState } from 'react';
import { Copy, FilePlus2, FolderOpen, Trash2 } from 'lucide-react';
import { DynamicFieldContext, LabelDocument } from '../types/label';
import { BUILT_IN_TEMPLATES } from '../data/templates';
import { resolveDynamicTokens } from '../lib/dynamicFields';
import { LiveBarcode } from './LiveBarcode';
import { LiveQrCode } from './LiveQrCode';

interface TemplatesGalleryProps {
  savedDesigns: LabelDocument[];
  fieldCtx: DynamicFieldContext;
  onSelectDocument: (doc: LabelDocument) => void;
  onCreateBlank: () => void;
  onDeleteSaved: (id: string) => void;
  onDuplicateSaved: (doc: LabelDocument) => void;
}

const MiniLabelPreview: React.FC<{ doc: LabelDocument; fieldCtx: DynamicFieldContext }> = ({
  doc,
  fieldCtx,
}) => {
  // Fit neatly inside a 260x155 box while keeping exact aspect ratio
  const maxW = 240;
  const maxH = 148;
  const scale = Math.min(maxW / doc.widthMm, maxH / doc.heightMm);
  const wPx = doc.widthMm * scale;
  const hPx = doc.heightMm * scale;

  return (
    <div
      dir="ltr"
      className="relative shadow-sm ring-1 ring-slate-300 dark:ring-slate-700 overflow-hidden shrink-0"
      style={{
        width: wPx,
        height: hPx,
        backgroundColor: doc.backgroundColor || '#ffffff',
        borderRadius: doc.cornerRadiusMm * scale,
      }}
    >
      {doc.baseArtworkSrc && doc.showBaseArtwork && (
        <img
          src={doc.baseArtworkSrc}
          alt="التصميم الأساسي"
          className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
          style={{ opacity: doc.baseArtworkOpacity ?? 1 }}
        />
      )}
      {doc.objects
        .filter((o) => o.visible)
        .map((obj) => (
          <div
            key={obj.id}
            className="absolute overflow-hidden"
            style={{
              left: obj.xMm * scale,
              top: obj.yMm * scale,
              width: obj.widthMm * scale,
              height: obj.heightMm * scale,
              transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
              opacity: obj.opacity ?? 1,
            }}
          >
            {obj.isPristineOriginal && obj.erasedFromBase === false ? null : obj.isPristineOriginal &&
              obj.originalCropSrc ? (
              <img
                src={obj.originalCropSrc}
                alt={obj.name}
                className="w-full h-full object-fill"
              />
            ) : (
              <>
            {obj.type === 'text' && (
              <div
                dir={obj.direction || 'rtl'}
                className="w-full h-full overflow-hidden flex items-center"
                style={{
                  backgroundColor: obj.backgroundColor || 'transparent',
                  borderColor: obj.borderColor || 'transparent',
                  borderWidth: `${(obj.borderWidthMm ?? 0) * scale}px`,
                  borderStyle: (obj.borderWidthMm ?? 0) > 0 ? 'solid' : 'none',
                  padding: `${(obj.paddingMm ?? 0) * scale}px`,
                }}
              >
                <div
                  className="w-full whitespace-pre-wrap break-words"
                  style={{
                    fontFamily: `"${obj.fontFamily || 'Arial'}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`,
                    fontSize: `${(obj.fontSizePt || 10) * 0.352778 * scale}px`,
                    fontWeight: obj.fontWeight || '400',
                    color: obj.color || '#000000',
                    textAlign: obj.align || 'right',
                    lineHeight: 1.18,
                  }}
                >
                  {resolveDynamicTokens(obj.text, fieldCtx)}
                </div>
              </div>
            )}
            {obj.type === 'barcode' && (
              <LiveBarcode
                value={resolveDynamicTokens(obj.barcodeValue || 'MK1234', fieldCtx)}
                format={obj.barcodeFormat || 'CODE128'}
                lineColor={obj.barcodeLineColor}
                background={obj.barcodeBackground}
                displayValue={obj.showBarcodeText}
                fontSizePt={obj.barcodeFontSizePt}
              />
            )}
            {obj.type === 'qrcode' && (
              <LiveQrCode
                value={resolveDynamicTokens(obj.qrValue || 'MK', fieldCtx)}
                errorCorrection={obj.qrErrorCorrection}
                foreground={obj.qrForeground}
                background={obj.qrBackground}
                margin={obj.qrMargin}
              />
            )}
              </>
            )}
            {obj.type === 'rect' && (
              <div
                className="w-full h-full"
                style={{
                  backgroundColor: obj.fillColor || 'transparent',
                  borderColor: obj.strokeColor || '#0f172a',
                  borderWidth: `${(obj.strokeWidthMm ?? 0.4) * scale}px`,
                  borderStyle: obj.strokeStyle || 'solid',
                  borderRadius: `${(obj.borderRadiusMm ?? 0) * scale}px`,
                }}
              />
            )}
            {obj.type === 'ellipse' && (
              <div
                className="w-full h-full rounded-full"
                style={{
                  backgroundColor: obj.fillColor || 'transparent',
                  borderColor: obj.strokeColor || '#0f172a',
                  borderWidth: `${(obj.strokeWidthMm ?? 0.4) * scale}px`,
                  borderStyle: obj.strokeStyle || 'solid',
                }}
              />
            )}
            {obj.type === 'line' && (
              <div className="w-full h-full flex items-center">
                <div
                  className="w-full"
                  style={{
                    borderTopColor: obj.strokeColor || '#0f172a',
                    borderTopWidth: `${Math.max(1, (obj.strokeWidthMm ?? 0.5) * scale)}px`,
                    borderTopStyle: obj.strokeStyle || 'solid',
                  }}
                />
              </div>
            )}
            {obj.type === 'image' && obj.imageSrc && (
              <img
                src={obj.imageSrc}
                alt={obj.name}
                className="w-full h-full"
                style={{ objectFit: obj.imageFit || 'contain' }}
              />
            )}
          </div>
        ))}
    </div>
  );
};

export const TemplatesGallery: React.FC<TemplatesGalleryProps> = ({
  savedDesigns,
  fieldCtx,
  onSelectDocument,
  onCreateBlank,
  onDeleteSaved,
  onDuplicateSaved,
}) => {
  const [selectedCat, setSelectedCat] = useState<string>('الكل');

  const categories = useMemo(() => {
    const set = new Set<string>(['الكل']);
    BUILT_IN_TEMPLATES.forEach((t) => set.add(t.category));
    return Array.from(set);
  }, []);

  const filteredTemplates = useMemo(() => {
    if (selectedCat === 'الكل') return BUILT_IN_TEMPLATES;
    return BUILT_IN_TEMPLATES.filter((t) => t.category === selectedCat);
  }, [selectedCat]);

  return (
    <div className="flex-1 overflow-y-auto bg-[#F3F4F6] dark:bg-[#0B0F17] p-6">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Top Section Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              مكتبة القوالب الصناعية والتصميمات المحفوظة
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              ابدأ من قالب جاهز مطابق لمقاسات الطابعات الحرارية أو افتح أحد تصميماتك المحفوظة لتعديله وتصديره بصيغة .btw
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateBlank}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>إنشاء تسمية فارغة جديدة</span>
          </button>
        </div>

        {/* Saved User Designs */}
        {savedDesigns.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              تصميماتي المحفوظة ({savedDesigns.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {savedDesigns.map((design) => (
                <div
                  key={design.id}
                  className="bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="h-44 bg-slate-100/80 dark:bg-slate-950/60 flex items-center justify-center p-4">
                    <MiniLabelPreview doc={design} fieldCtx={fieldCtx} />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {design.name}
                      </h3>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {design.widthMm} × {design.heightMm} مم · {design.objects.length} عناصر
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectDocument(design)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>فتح للتعديل</span>
                      </button>
                      <button
                        type="button"
                        title="نسخ التصميم"
                        onClick={() => onDuplicateSaved(design)}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-slate-600 dark:text-slate-300"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="حذف"
                        onClick={() => onDeleteSaved(design.id)}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-500 text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Built-in BarTender Templates */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              القوالب الاحترافية الجاهزة
            </h2>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-lg">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    selectedCat === cat
                      ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col hover:border-amber-500/70 transition-colors"
              >
                <div className="h-48 bg-slate-100/80 dark:bg-slate-950/60 flex items-center justify-center p-4">
                  <MiniLabelPreview doc={tpl.document} fieldCtx={fieldCtx} />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {tpl.category} · {tpl.sizeLabel}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                      {tpl.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      {tpl.subtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectDocument({
                        ...JSON.parse(JSON.stringify(tpl.document)),
                        id: `doc-${Date.now()}`,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full py-2 px-3 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-amber-600 dark:hover:bg-amber-500 text-white dark:hover:text-slate-950 text-xs font-semibold transition-colors"
                  >
                    استخدام القالب في المصمم
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
