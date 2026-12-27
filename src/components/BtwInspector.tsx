import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  FileUp,
  Image as ImageIcon,
  Info,
  PenTool,
  Plus,
  Search,
} from 'lucide-react';
import { BarcodeFormat, BtwInspectionResult } from '../types/label';

interface BtwInspectorProps {
  result: BtwInspectionResult | null;
  loading: boolean;
  onUploadFile: (file: File) => void;
  onOpenInDesigner: (result: BtwInspectionResult) => void;
  onSendImageToDesigner: (dataUrl: string, name: string) => void;
  onSendTextToDesigner: (text: string) => void;
  onSendBarcodeToDesigner: (value: string, format?: BarcodeFormat) => void;
}

export const BtwInspector: React.FC<BtwInspectorProps> = ({
  result,
  loading,
  onUploadFile,
  onOpenInDesigner,
  onSendImageToDesigner,
  onSendTextToDesigner,
  onSendBarcodeToDesigner,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [detailTab, setDetailTab] = useState<'texts' | 'metadata' | 'raw' | 'hex'>('texts');
  const [textQuery, setTextQuery] = useState('');
  const [langFilter, setLangFilter] = useState<'all' | 'ar' | 'en'>('all');
  const [showSystemStrings, setShowSystemStrings] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) {
      setActiveImageIdx(0);
      onUploadFile(file);
    }
  };

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard blocked in iframe fallback
    }
  };

  const editableCount = useMemo(
    () => (result ? result.textObjects.filter((t) => t.kind !== 'system').length : 0),
    [result]
  );

  const filteredTexts = useMemo(() => {
    if (!result) return [];
    return result.textObjects.filter((item) => {
      if (!showSystemStrings && item.kind === 'system') return false;
      if (langFilter === 'ar' && !item.hasArabic) return false;
      if (langFilter === 'en' && item.hasArabic) return false;
      if (textQuery.trim() && !item.content.toLowerCase().includes(textQuery.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [result, langFilter, textQuery, showSystemStrings]);

  const currentImg = result?.images[activeImageIdx] ?? result?.images[0] ?? null;

  return (
    <div className="flex-1 overflow-y-auto bg-[#F3F4F6] dark:bg-[#0B0F17] p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Dropzone Header */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-xl border-2 border-dashed p-8 text-center cursor-pointer transition-colors ${
            dragOver
              ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/10'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] hover:border-amber-500/80'
          }`}
        >
          <div className="w-12 h-12 mx-auto mb-3 rounded-xl bg-slate-900 dark:bg-slate-800 text-amber-400 flex items-center justify-center">
            <FileUp className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            فاحص ومستخرج ملفات BarTender (.btw)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-xl mx-auto">
            اسحب أي ملف <span className="font-mono">.btw</span> هنا لاستخراج الصور المضمنة (PNG / JPEG / BMP)،
            قراءة النصوص العربية والإنجليزية (UTF-8 و UTF-16LE)، تحليل البيانات الوصفية، وفتحه مباشرة للتعديل وإعادة التصدير.
          </p>
          <div className="mt-4">
            <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-semibold hover:opacity-90 transition-opacity">
              <FileUp className="w-4 h-4" />
              <span>{loading ? 'جاري تحليل الملف...' : 'اختيار ملف .btw من جهازك'}</span>
            </span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".btw,.mkbtw"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
        </div>

        {/* Inspection Results */}
        {result && (
          <div className="space-y-6">
            {/* Summary Action Strip */}
            <div className="bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {result.fileName}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  <span>{result.formatLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.metadata['حجم الملف']}</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.images.length} صورة مضمنة</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.visualRegions.length} منطقة تفاعلية على التصميم</span>
                  <span aria-hidden="true">·</span>
                  <span>{editableCount} نص/باركود مستخرج</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenInDesigner(result)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <PenTool className="w-4 h-4" />
                <span>
                  {result.embeddedProject
                    ? 'فتح المشروع الكامل للتعديل في المصمم'
                    : 'فتح التصميم الأصلي للتعديل المباشر في المصمم'}
                </span>
              </button>
            </div>

            {/* Split Grid: Extracted Images + Key Metadata */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Embedded Images Showcase */}
              <div className="lg:col-span-7 bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      الصور المضمنة في التصميم ({result.images.length})
                    </h3>
                  </div>
                  {currentImg && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onSendImageToDesigner(
                            currentImg.dataUrl,
                            `${result.fileName}_${currentImg.id}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-xs font-medium text-slate-700 dark:text-slate-200"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>إدراج للمصمم</span>
                      </button>
                      <a
                        href={currentImg.url}
                        download={`${result.fileName.replace(/\.btw$/i, '')}_${currentImg.id}.${currentImg.type}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium hover:opacity-90"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>تحميل الصورة</span>
                      </a>
                    </div>
                  )}
                </div>

                {currentImg ? (
                  <>
                    <div className="flex-1 min-h-[260px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-col items-center justify-center">
                      <img
                        src={currentImg.url}
                        alt="معاينة الصورة المضمنة في BTW"
                        className="max-w-full max-h-[340px] object-contain rounded shadow-sm"
                      />
                      <div className="mt-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400" dir="ltr">
                        {currentImg.type.toUpperCase()} · {currentImg.width}×{currentImg.height}px ·{' '}
                        {(currentImg.sizeBytes / 1024).toFixed(1)} KB
                      </div>
                    </div>

                    {result.images.length > 1 && (
                      <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
                        {result.images.map((img, idx) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => setActiveImageIdx(idx)}
                            className={`w-16 h-16 shrink-0 rounded-md border overflow-hidden p-1 bg-white dark:bg-slate-900 ${
                              idx === activeImageIdx
                                ? 'border-amber-500 ring-1 ring-amber-500'
                                : 'border-slate-200 dark:border-slate-700 opacity-75 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={img.url}
                              alt={`صورة ${idx + 1}`}
                              className="w-full h-full object-contain"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex-1 min-h-[240px] rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center text-center p-6 text-slate-500 dark:text-slate-400">
                    <ImageIcon className="w-8 h-8 mb-2 opacity-40" />
                    <p className="text-sm font-medium">لا توجد صور PNG أو JPEG أو BMP مضمنة في هذا الملف</p>
                    <p className="text-xs mt-1">
                      يمكنك استعراض النصوص والبيانات الوصفية المستخرجة أدناه أو فتحه في المصمم.
                    </p>
                  </div>
                )}
              </div>

              {/* Metadata Overview Table */}
              <div className="lg:col-span-5 bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
                <div className="flex items-center gap-2 mb-4">
                  <Info className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    معلومات المستند والبيانات الوصفية
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs flex-1 overflow-y-auto">
                  {Object.entries(result.metadata).map(([key, value]) => (
                    <div key={key} className="py-2.5 flex items-start justify-between gap-4">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">{key}</span>
                      <span className="text-slate-900 dark:text-slate-100 font-medium text-left break-all tabular-nums">
                        {value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Detailed Tabs: Texts / Metadata / Raw XML / Hex */}
            <div className="bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1">
                  {[
                    { id: 'texts', label: `الحقول والنصوص (${editableCount})`, icon: FileText },
                    { id: 'metadata', label: 'البيانات الوصفية', icon: Info },
                    { id: 'raw', label: 'البيانات الخام و XML', icon: FileCode2 },
                    { id: 'hex', label: 'ترويسة Binary Hex', icon: Code2 },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = detailTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setDetailTab(tab.id as typeof detailTab)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                          active
                            ? 'border-amber-500 text-amber-700 dark:text-amber-400'
                            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {detailTab === 'texts' && (
                  <div className="flex flex-wrap items-center gap-2 pb-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="بحث داخل النصوص..."
                        value={textQuery}
                        onChange={(e) => setTextQuery(e.target.value)}
                        className="pr-8 pl-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                      {(['all', 'ar', 'en'] as const).map((lf) => (
                        <button
                          key={lf}
                          type="button"
                          onClick={() => setLangFilter(lf)}
                          className={`px-2 py-1 text-[11px] font-medium rounded ${
                            langFilter === lf
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {lf === 'all' ? 'الكل' : lf === 'ar' ? 'عربي' : 'إنجليزي'}
                        </button>
                      ))}
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showSystemStrings}
                        onChange={(e) => setShowSystemStrings(e.target.checked)}
                        className="rounded accent-amber-600"
                      />
                      <span>إظهار سلاسل النظام</span>
                    </label>
                  </div>
                )}
              </div>

              <div className="p-5">
                {detailTab === 'texts' && (
                  filteredTexts.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      لم يتم العثور على نصوص واضحة بهذا الفلتر. يمكنك تفعيل «إظهار سلاسل النظام» أو فتح الملف في المصمم للعمل فوق المعاينة الأصلية.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredTexts.map((obj, idx) => {
                        const key = `txt-${idx}`;
                        const kindLabel =
                          obj.kind === 'barcode'
                            ? `باركود ${obj.barcodeFormat || 'CODE128'}`
                            : obj.kind === 'qrcode'
                              ? 'رابط / QR'
                              : obj.kind === 'system'
                                ? 'سلسلة نظام'
                                : obj.hasArabic
                                  ? 'نص عربي'
                                  : 'نص لاتيني';
                        return (
                          <div
                            key={key}
                            className="py-3 flex items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 px-2 rounded"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
                                {obj.content}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                {kindLabel} · {obj.length} حرف · الترميز:{' '}
                                <span className="font-mono uppercase">{obj.source}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {obj.kind === 'barcode' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSendBarcodeToDesigner(obj.content, obj.barcodeFormat)
                                  }
                                  className="px-2.5 py-1.5 rounded-md border border-amber-500/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10 text-[11px] font-medium"
                                >
                                  إدراج كباركود
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onSendTextToDesigner(obj.content)}
                                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                                >
                                  إدراج للمصمم
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => copyText(obj.content, key)}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-slate-600 dark:text-slate-300"
                                title="نسخ النص"
                              >
                                {copiedKey === key ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                )}

                {detailTab === 'metadata' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {Object.entries(result.metadata).map(([key, value]) => (
                      <div
                        key={key}
                        className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40"
                      >
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{key}</div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white mt-1 break-all">
                          {value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {detailTab === 'raw' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span className="tabular-nums">
                        عرض أول 8,000 حرف من أصل {result.rawText.length.toLocaleString()} حرف
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(result.rawText.slice(0, 8000), 'raw')}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-slate-700 dark:text-slate-200"
                      >
                        {copiedKey === 'raw' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>نسخ المحتوى الخام</span>
                      </button>
                    </div>
                    <pre
                      dir="ltr"
                      className="p-4 rounded-lg bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed overflow-auto max-h-[420px] whitespace-pre-wrap break-all"
                    >
                      {result.rawText.slice(0, 8000)}
                    </pre>
                  </div>
                )}

                {detailTab === 'hex' && (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      معاينة أول 384 بايت من ترويسة الملف الثنائية للتحقق من بصمة OLE2 / BarTender.
                    </p>
                    <pre
                      dir="ltr"
                      className="p-4 rounded-lg bg-slate-950 text-amber-300 font-mono text-[11px] leading-relaxed overflow-x-auto"
                    >
                      {result.hexPreview}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
