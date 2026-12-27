import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { DynamicFieldContext, LabelDocument } from '../types/label';
import { resolveDynamicTokens } from '../lib/dynamicFields';
import { LiveBarcode } from './LiveBarcode';
import { LiveQrCode } from './LiveQrCode';

interface PrintStudioProps {
  doc: LabelDocument;
  fieldCtx: DynamicFieldContext;
  onUpdateFieldCtx: (patch: Partial<DynamicFieldContext>) => void;
  onExportBtw: () => void;
}

const inputCls =
  'w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500';
const labelCls = 'block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1';

export const PrintStudio: React.FC<PrintStudioProps> = ({
  doc,
  fieldCtx,
  onUpdateFieldCtx,
  onExportBtw,
}) => {
  const [copies, setCopies] = useState(6);
  const [step, setStep] = useState(1);
  const [layoutMode, setLayoutMode] = useState<'thermal' | 'a4'>('a4');
  const [columns, setColumns] = useState(2);
  const [gapMm, setGapMm] = useState(4);

  const labelInstances = useMemo(() => {
    const count = Math.min(40, Math.max(1, copies));
    return Array.from({ length: count }, (_, idx) => ({
      index: idx,
      ctx: {
        ...fieldCtx,
        serialNumber: fieldCtx.serialNumber + idx * step,
      },
    }));
  }, [copies, step, fieldCtx]);

  // 1mm = 3.7795px at 96dpi screen print scale
  const pxPerMm = 3.7795;

  return (
    <div className="flex-1 flex overflow-hidden bg-[#F3F4F6] dark:bg-[#0B0F17]">
      {/* Right Settings Dock (no-print) */}
      <aside className="no-print w-[310px] shrink-0 bg-white dark:bg-[#121824] border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            إعدادات الطباعة والتسلسل
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {doc.metadata.printer} · {doc.widthMm}×{doc.heightMm} مم
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Print Layout */}
          <div className="space-y-3">
            <label className={labelCls}>وضع الورق والطابعة</label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setLayoutMode('a4')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  layoutMode === 'a4'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                شبكة ورق A4
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('thermal')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  layoutMode === 'thermal'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                رول حراري (1-Up)
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>عدد الملصقات</label>
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={copies}
                  onChange={(e) => setCopies(Math.min(40, Math.max(1, Number(e.target.value) || 1)))}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>الزيادة التسلسلية</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={step}
                  onChange={(e) => setStep(Math.max(0, Number(e.target.value) || 0))}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
            </div>

            {layoutMode === 'a4' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>عدد الأعمدة</label>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={columns}
                    onChange={(e) => setColumns(Math.min(4, Math.max(1, Number(e.target.value) || 1)))}
                    className={`${inputCls} font-mono tabular-nums`}
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className={labelCls}>المسافة البينية (مم)</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={gapMm}
                    onChange={(e) => setGapMm(Math.max(0, Number(e.target.value) || 0))}
                    className={`${inputCls} font-mono tabular-nums`}
                    dir="ltr"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Serialization Data Source */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              مصدر البيانات المتسلسلة (Serialization)
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>بداية الترقيم</label>
                <input
                  type="number"
                  value={fieldCtx.serialNumber}
                  onChange={(e) =>
                    onUpdateFieldCtx({ serialNumber: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>عدد الخانات</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={fieldCtx.serialPad}
                  onChange={(e) =>
                    onUpdateFieldCtx({ serialPad: Math.min(12, Math.max(1, Number(e.target.value) || 1)) })
                  }
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>البادئة (Prefix)</label>
                <input
                  type="text"
                  value={fieldCtx.serialPrefix}
                  onChange={(e) => onUpdateFieldCtx({ serialPrefix: e.target.value })}
                  className={`${inputCls} font-mono`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>اللاحقة (Suffix)</label>
                <input
                  type="text"
                  value={fieldCtx.serialSuffix}
                  onChange={(e) => onUpdateFieldCtx({ serialSuffix: e.target.value })}
                  className={`${inputCls} font-mono`}
                  dir="ltr"
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>رقم التشغيلة {'{{LOT}}'}</label>
              <input
                type="text"
                value={fieldCtx.lot}
                onChange={(e) => onUpdateFieldCtx({ lot: e.target.value })}
                className={`${inputCls} font-mono`}
                dir="ltr"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>تاريخ الإنتاج {'{{DATE}}'}</label>
                <input
                  type="date"
                  value={fieldCtx.printDate}
                  onChange={(e) => onUpdateFieldCtx({ printDate: e.target.value })}
                  className={`${inputCls} font-mono`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>تاريخ الانتهاء {'{{EXP}}'}</label>
                <input
                  type="date"
                  value={fieldCtx.expiryDate}
                  onChange={(e) => onUpdateFieldCtx({ expiryDate: e.target.value })}
                  className={`${inputCls} font-mono`}
                  dir="ltr"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة الملصقات الآن ({copies})</span>
            </button>
            <button
              type="button"
              onClick={onExportBtw}
              className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>تصدير لبرنامج BarTender 2016 R8</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Live Print Sheet Preview */}
      <div className="flex-1 overflow-auto p-8 flex justify-center items-start">
        <div
          id="mk-print-sheet"
          dir="ltr"
          className="bg-white shadow-xl border border-slate-200 dark:border-slate-700 p-6"
          style={{
            display: 'grid',
            gridTemplateColumns:
              layoutMode === 'thermal'
                ? `repeat(1, ${doc.widthMm * pxPerMm}px)`
                : `repeat(${columns}, ${doc.widthMm * pxPerMm}px)`,
            gap: `${gapMm * pxPerMm}px`,
          }}
        >
          {labelInstances.map(({ index, ctx }) => (
            <div
              key={index}
              className="relative overflow-hidden ring-1 ring-slate-200"
              style={{
                width: doc.widthMm * pxPerMm,
                height: doc.heightMm * pxPerMm,
                backgroundColor: doc.backgroundColor || '#ffffff',
                borderRadius: doc.cornerRadiusMm * pxPerMm,
                breakInside: 'avoid',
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
                      left: obj.xMm * pxPerMm,
                      top: obj.yMm * pxPerMm,
                      width: obj.widthMm * pxPerMm,
                      height: obj.heightMm * pxPerMm,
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
                          borderWidth: `${(obj.borderWidthMm ?? 0) * pxPerMm}px`,
                          borderStyle: (obj.borderWidthMm ?? 0) > 0 ? 'solid' : 'none',
                          padding: `${(obj.paddingMm ?? 0) * pxPerMm}px`,
                        }}
                      >
                        <div
                          className="w-full whitespace-pre-wrap break-words"
                          style={{
                            fontFamily: `"${obj.fontFamily || 'Arial'}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`,
                            fontSize: `${(obj.fontSizePt || 10) * 0.352778 * pxPerMm}px`,
                            fontWeight: obj.fontWeight || '400',
                            fontStyle: obj.italic ? 'italic' : 'normal',
                            textDecoration: obj.underline ? 'underline' : 'none',
                            color: obj.color || '#000000',
                            textAlign: obj.align || 'right',
                            lineHeight: 1.18,
                          }}
                        >
                          {resolveDynamicTokens(obj.text, ctx)}
                        </div>
                      </div>
                    )}
                    {obj.type === 'barcode' && (
                      <LiveBarcode
                        value={resolveDynamicTokens(obj.barcodeValue || 'MK1234', ctx)}
                        format={obj.barcodeFormat || 'CODE128'}
                        lineColor={obj.barcodeLineColor}
                        background={obj.barcodeBackground}
                        displayValue={obj.showBarcodeText}
                        fontSizePt={obj.barcodeFontSizePt}
                      />
                    )}
                    {obj.type === 'qrcode' && (
                      <LiveQrCode
                        value={resolveDynamicTokens(obj.qrValue || 'MK', ctx)}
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
                          borderWidth: `${(obj.strokeWidthMm ?? 0.4) * pxPerMm}px`,
                          borderStyle: obj.strokeStyle || 'solid',
                          borderRadius: `${(obj.borderRadiusMm ?? 0) * pxPerMm}px`,
                        }}
                      />
                    )}
                    {obj.type === 'ellipse' && (
                      <div
                        className="w-full h-full rounded-full"
                        style={{
                          backgroundColor: obj.fillColor || 'transparent',
                          borderColor: obj.strokeColor || '#0f172a',
                          borderWidth: `${(obj.strokeWidthMm ?? 0.4) * pxPerMm}px`,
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
                            borderTopWidth: `${Math.max(1, (obj.strokeWidthMm ?? 0.5) * pxPerMm)}px`,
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
          ))}
        </div>
      </div>
    </div>
  );
};
