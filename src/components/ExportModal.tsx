import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileCode2,
  FileImage,
  FolderArchive,
  Printer,
  Terminal,
  X,
} from 'lucide-react';
import { DynamicFieldContext, LabelDocument } from '../types/label';
import { getBarTenderFieldChanges } from '../lib/btwExporter';

interface ExportModalProps {
  open: boolean;
  doc: LabelDocument;
  fieldCtx: DynamicFieldContext;
  exporting: boolean;
  onClose: () => void;
  onExportBarTenderVbs: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onExportBtxml: () => void;
  onExportMkProject: () => void;
  onGoToPrint: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  doc,
  fieldCtx,
  exporting,
  onClose,
  onExportBarTenderVbs,
  onExportPng,
  onExportSvg,
  onExportBtxml,
  onExportMkProject,
  onGoToPrint,
}) => {
  const changes = useMemo(
    () => getBarTenderFieldChanges(doc, fieldCtx),
    [doc, fieldCtx]
  );

  if (!open) return null;

  const isFromBtw = Boolean(doc.isExternalBtw || doc.sourceFileName);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              تصدير التصميم لبرنامج BarTender 2016 R8 والطباعة
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {doc.name} · {doc.widthMm} × {doc.heightMm} مم ({doc.dpi || 300} DPI)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Honest technical notice */}
          <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/25 p-3.5 flex gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 dark:text-amber-100 leading-relaxed space-y-1">
              <p className="font-bold">
                ملاحظة مهمة حول صيغة <span className="font-mono">.btw</span> في BarTender 2016 R8:
              </p>
              <p className="text-amber-900/90 dark:text-amber-200/90">
                صيغة <span className="font-mono">.btw</span> الأصلية هي صيغة ثنائية مغلقة خاصة بشركة Seagull Scientific ولا يمكن إنشاؤها من الصفر خارج برنامج BarTender نفسه. لتشغيل التصميم المعدّل داخل <strong>BarTender 2016 R8</strong> بدون أي خطأ، اختر إحدى الطريقتين المضمونتين بالأسفل:
              </p>
            </div>
          </div>

          {/* Option 1: Native BarTender 2016 R8 COM Updater (.vbs) */}
          <div className="rounded-xl border-2 border-amber-500/60 dark:border-amber-500/40 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Terminal className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      1. حفظ ملف .btw أصلي عبر BarTender 2016 R8 مباشرة (.vbs)
                    </h3>
                    {isFromBtw && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        موصى به للتعديلات
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    بمجرد النقر المزدوج على هذا الملف على جهازك (Windows)، يفتح برنامج <strong>BarTender 2016 R8</strong> ملفك الأصلي تلقائياً، يطبّق تعديلات النصوص والباركود و QR والخطوط، ويحفظ نسخة <span className="font-mono font-semibold">_MK_Updated.btw</span> أصلية 100% تعمل على BarTender 2016 R8.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    يعمل على نسخ <strong>BarTender 2016 Automation / Enterprise</strong> (يدعم العربية بالكامل).
                  </p>
                </div>
              </div>
            </div>

            {/* Preview of tracked changes */}
            {changes.length > 0 ? (
              <div className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5 max-h-32 overflow-y-auto">
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>تم رصد {changes.length} تعديل جاهز للتطبيق داخل BarTender 2016 R8:</span>
                </div>
                {changes.slice(0, 8).map((ch) => (
                  <div
                    key={ch.id}
                    className="text-[11px] text-slate-700 dark:text-slate-300 flex items-center gap-1.5 truncate"
                  >
                    <span className="text-slate-400 line-through truncate max-w-[40%]">
                      {ch.oldValue}
                    </span>
                    <ArrowLeft className="w-3 h-3 text-amber-500 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[45%]">
                      {ch.newValue}
                    </span>
                    {ch.fontChanged && ch.newFontName && (
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 shrink-0">
                        ({ch.newFontName})
                      </span>
                    )}
                  </div>
                ))}
                {changes.length > 8 && (
                  <div className="text-[10px] text-slate-400">
                    + {changes.length - 8} تعديلات أخرى...
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
                {isFromBtw
                  ? 'لم يتم تعديل أي حقل نصي أو باركود بعد مقارنة بالملف الأصلي — يمكنك تعديل أي حقل أولاً ثم تحميل أداة التحديث.'
                  : 'هذا التصميم مُنشأ من الصفر داخل MK Tender — لفتحه في BarTender 2016 R8 استخدم خيار الصورة 300 DPI بالأسفل بمقاس مم مضبوط 1:1.'}
              </div>
            )}

            <button
              type="button"
              disabled={exporting || changes.length === 0}
              onClick={onExportBarTenderVbs}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4" />
              <span>تحميل أداة التحديث التلقائي لـ BarTender 2016 R8 (.vbs)</span>
            </button>
          </div>

          {/* Option 2: Exact 1:1 mm 300-DPI PNG for ALL BarTender 2016 Editions */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <FileImage className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  2. صورة طباعة {doc.dpi || 300} DPI بمقاس مم مضبوط لـ BarTender (.png)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  يعمل على <strong>جميع نسخ BarTender 2016 R8</strong> (Basic / Pro / Automation) — الصورة مُدمج بداخلها بيانات دقة الطباعة (300 DPI) بحيث عند سحبها داخل BarTender تنزل بمقاس <span className="font-mono">{doc.widthMm}×{doc.heightMm}mm</span> تماماً.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={onExportPng}
              className="shrink-0 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل PNG</span>
            </button>
          </div>

          {/* Secondary options grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToPrint();
              }}
              className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-amber-500 text-right transition-colors space-y-1"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Printer className="w-4 h-4 text-amber-600 shrink-0" />
                <span>طباعة مباشرة</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                طباعة فورية على الطابعة الحرارية أو A4 بدون الحاجة لـ BarTender.
              </p>
            </button>

            <button
              type="button"
              onClick={onExportBtxml}
              className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-amber-500 text-right transition-colors space-y-1"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <FileCode2 className="w-4 h-4 text-slate-500 shrink-0" />
                <span>سكريبت (.btxml)</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                أوامر BarTender XML الرسمية لـ Integration Builder.
              </p>
            </button>

            <button
              type="button"
              onClick={onExportMkProject}
              className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-amber-500 text-right transition-colors space-y-1"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <FolderArchive className="w-4 h-4 text-slate-500 shrink-0" />
                <span>مشروع (.mkbtw)</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                حفظ التصميم بكل طبقاته لإعادة فتحه وتعديله داخل MK Tender.
              </p>
            </button>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onExportSvg}
              className="text-[11px] font-medium text-slate-500 hover:text-amber-600 dark:text-slate-400 dark:hover:text-amber-400 transition-colors"
            >
              أو تحميل ملف متجهي (SVG)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
