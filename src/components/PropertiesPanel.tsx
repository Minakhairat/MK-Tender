import React, { useRef } from 'react';
import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  ArrowLeftRight,
  Bold,
  Italic,
  PanelLeftClose,
  Trash2,
  Underline,
  Upload,
} from 'lucide-react';
import { BarcodeFormat, LabelDocument, LabelObject, StrokeStyle } from '../types/label';
import { LABEL_SIZE_PRESETS, MK_SEAL_SVG_DATA_URL, PRINTER_PRESETS } from '../data/templates';
import { DYNAMIC_TOKENS } from '../lib/dynamicFields';

interface PropertiesPanelProps {
  doc: LabelDocument;
  selectedObject: LabelObject | null;
  onUpdateDoc: (patch: Partial<LabelDocument>) => void;
  onUpdateMetadata: (patch: Partial<LabelDocument['metadata']>) => void;
  onUpdateObject: (id: string, patch: Partial<LabelObject>, commitHistory?: boolean) => void;
  onApplyFontToAll?: (fontFamily: string) => void;
  onDeleteObject: (id: string) => void;
  onClosePanel?: () => void;
}

const FONT_FAMILIES = [
  { label: 'Arial (قياسي بارتندر)', value: 'Arial' },
  { label: 'Tahoma (ويندوز عربي/إنجليزي)', value: 'Tahoma' },
  { label: 'Times New Roman', value: 'Times New Roman' },
  { label: 'Calibri', value: 'Calibri' },
  { label: 'Segoe UI', value: 'Segoe UI' },
  { label: 'Simplified Arabic', value: 'Simplified Arabic' },
  { label: 'Traditional Arabic', value: 'Traditional Arabic' },
  { label: 'Sakkal Majalla', value: 'Sakkal Majalla' },
  { label: 'Andalus', value: 'Andalus' },
  { label: 'Arabic Typesetting', value: 'Arabic Typesetting' },
  { label: 'Microsoft Sans Serif', value: 'Microsoft Sans Serif' },
  { label: 'Courier New (ثابت العرض)', value: 'Courier New' },
  { label: 'Verdana', value: 'Verdana' },
  { label: 'Georgia', value: 'Georgia' },
  { label: 'Helvetica', value: 'Helvetica' },
  { label: 'Cambria', value: 'Cambria' },
  { label: 'Consolas', value: 'Consolas' },
  { label: 'Noto Naskh Arabic (نسخ كلاسيكي)', value: 'Noto Naskh Arabic' },
  { label: 'Amiri (نسخ تقليدي)', value: 'Amiri' },
  { label: 'Cairo (عربي حديث)', value: 'Cairo' },
  { label: 'IBM Plex Sans Arabic', value: 'IBM Plex Sans Arabic' },
  { label: 'Tajawal', value: 'Tajawal' },
  { label: 'IBM Plex Mono (أكواد)', value: 'IBM Plex Mono' },
];

const BARCODE_FORMATS: { label: string; value: BarcodeFormat }[] = [
  { label: 'CODE 128 (صناعي شامل)', value: 'CODE128' },
  { label: 'EAN-13 (تجاري 13 رقم)', value: 'EAN13' },
  { label: 'EAN-8 (مضغوط 8 أرقام)', value: 'EAN8' },
  { label: 'UPC-A (أمريكي 12 رقم)', value: 'UPC' },
  { label: 'CODE 39 (مخازن/لوجستيات)', value: 'CODE39' },
  { label: 'ITF-14 (كراتين وشحن)', value: 'ITF14' },
];

const inputCls =
  'w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500';
const labelCls = 'block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1';

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  doc,
  selectedObject,
  onUpdateDoc,
  onUpdateMetadata,
  onUpdateObject,
  onApplyFontToAll,
  onDeleteObject,
  onClosePanel,
}) => {
  const replaceImgRef = useRef<HTMLInputElement | null>(null);

  const handleReplaceImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedObject) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateObject(selectedObject.id, { imageSrc: reader.result }, true);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  if (!selectedObject) {
    return (
      <aside className="w-[300px] shrink-0 bg-white dark:bg-[#121824] border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              إعدادات التسمية والملف
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              اضغط على أي عنصر لتعديل خصائصه
            </p>
          </div>
          {onClosePanel && (
            <button
              type="button"
              title="إغلاق قائمة الخصائص"
              onClick={onClosePanel}
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Preset Dimensions */}
          <div className="space-y-3">
            <div>
              <label className={labelCls}>مقاسات جاهزة قياسية</label>
              <select
                className={inputCls}
                value={`${doc.widthMm}x${doc.heightMm}`}
                onChange={(e) => {
                  const preset = LABEL_SIZE_PRESETS.find(
                    (p) => `${p.widthMm}x${p.heightMm}` === e.target.value
                  );
                  if (preset) {
                    onUpdateDoc({ widthMm: preset.widthMm, heightMm: preset.heightMm });
                  }
                }}
              >
                <option value="custom">مقاس مخصص ({doc.widthMm} × {doc.heightMm} مم)</option>
                {LABEL_SIZE_PRESETS.map((p) => (
                  <option key={p.label} value={`${p.widthMm}x${p.heightMm}`}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={labelCls}>العرض (مم)</label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={doc.widthMm}
                  onChange={(e) =>
                    onUpdateDoc({ widthMm: Math.max(15, Number(e.target.value) || 50) })
                  }
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>الارتفاع (مم)</label>
                <input
                  type="number"
                  min={10}
                  max={300}
                  value={doc.heightMm}
                  onChange={(e) =>
                    onUpdateDoc({ heightMm: Math.max(10, Number(e.target.value) || 30) })
                  }
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => onUpdateDoc({ widthMm: doc.heightMm, heightMm: doc.widthMm })}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-slate-700 dark:text-slate-300 transition-colors"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>تبديل الاتجاه (طولي / عرضي)</span>
            </button>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={labelCls}>الحواف (مم)</label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  step={0.5}
                  value={doc.cornerRadiusMm}
                  onChange={(e) => onUpdateDoc({ cornerRadiusMm: Math.max(0, Number(e.target.value) || 0) })}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>الهامش (مم)</label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  step={0.5}
                  value={doc.marginMm}
                  onChange={(e) => onUpdateDoc({ marginMm: Math.max(0, Number(e.target.value) || 0) })}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>دقة DPI</label>
                <select
                  value={doc.dpi}
                  onChange={(e) => onUpdateDoc({ dpi: Number(e.target.value) })}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                >
                  <option value={203}>203</option>
                  <option value={300}>300</option>
                  <option value={600}>600</option>
                </select>
              </div>
            </div>

            <div>
              <label className={labelCls}>لون خلفية الملصق</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={doc.backgroundColor}
                  onChange={(e) => onUpdateDoc({ backgroundColor: e.target.value })}
                  className="w-9 h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent"
                />
                <input
                  type="text"
                  value={doc.backgroundColor}
                  onChange={(e) => onUpdateDoc({ backgroundColor: e.target.value })}
                  className={`${inputCls} font-mono`}
                  dir="ltr"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              البيانات الوصفية لملف .btw
            </h3>
            <div>
              <label className={labelCls}>اسم ملف التصميم</label>
              <input
                type="text"
                value={doc.name}
                onChange={(e) => onUpdateDoc({ name: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>الطابعة المستهدفة</label>
              <select
                value={doc.metadata.printer}
                onChange={(e) => onUpdateMetadata({ printer: e.target.value })}
                className={inputCls}
              >
                {PRINTER_PRESETS.map((pr) => (
                  <option key={pr} value={pr}>
                    {pr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>عنوان التسمية (Title)</label>
              <input
                type="text"
                value={doc.metadata.title}
                onChange={(e) => onUpdateMetadata({ title: e.target.value })}
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>الشركة (Company)</label>
                <input
                  type="text"
                  value={doc.metadata.company}
                  onChange={(e) => onUpdateMetadata({ company: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>المصمم (Author)</label>
                <input
                  type="text"
                  value={doc.metadata.author}
                  onChange={(e) => onUpdateMetadata({ author: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  const upd = (patch: Partial<LabelObject>, commit = true) =>
    onUpdateObject(selectedObject.id, patch, commit);

  return (
    <aside className="w-[300px] shrink-0 bg-white dark:bg-[#121824] border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
      {/* Selected Object Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <input
            type="text"
            value={selectedObject.name}
            onChange={(e) => upd({ name: e.target.value }, false)}
            onBlur={() => upd({}, true)}
            className="w-full text-sm font-bold bg-transparent text-slate-900 dark:text-white focus:outline-none focus:underline"
          />
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            {selectedObject.type}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="حذف العنصر"
            onClick={() => onDeleteObject(selectedObject.id)}
            className="p-1.5 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          {onClosePanel && (
            <button
              type="button"
              title="إغلاق قائمة الخصائص"
              onClick={onClosePanel}
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {selectedObject.originalCropSrc && (
          <div className="p-2.5 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/50 dark:bg-amber-500/5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                {selectedObject.isPristineOriginal
                  ? 'الحقل الأصلي (مطابق 100%)'
                  : 'تم التعديل على الحقل'}
              </span>
              {!selectedObject.isPristineOriginal && (
                <button
                  type="button"
                  onClick={() => upd({ isPristineOriginal: true })}
                  className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-semibold transition-colors"
                >
                  استعادة الأصل
                </button>
              )}
            </div>
            <div className="bg-white rounded border border-slate-200 p-1.5 flex items-center justify-center max-h-16 overflow-hidden">
              <img
                src={selectedObject.originalCropSrc}
                alt="الحقل الأصلي"
                className="max-h-12 max-w-full object-contain"
              />
            </div>
          </div>
        )}
        {/* Geometry & Alignment */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              الموضع والأبعاد (مم)
            </h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="توسيط أفقي داخل التسمية"
                onClick={() =>
                  upd({ xMm: Number(((doc.widthMm - selectedObject.widthMm) / 2).toFixed(1)) })
                }
                className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-slate-600 dark:text-slate-300"
              >
                <AlignHorizontalJustifyCenter className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="توسيط عمودي داخل التسمية"
                onClick={() =>
                  upd({ yMm: Number(((doc.heightMm - selectedObject.heightMm) / 2).toFixed(1)) })
                }
                className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-slate-600 dark:text-slate-300"
              >
                <AlignVerticalJustifyCenter className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>X (مم)</label>
              <input
                type="number"
                step={0.5}
                value={selectedObject.xMm}
                onChange={(e) => upd({ xMm: Number(e.target.value) || 0 })}
                className={`${inputCls} font-mono tabular-nums`}
                dir="ltr"
              />
            </div>
            <div>
              <label className={labelCls}>Y (مم)</label>
              <input
                type="number"
                step={0.5}
                value={selectedObject.yMm}
                onChange={(e) => upd({ yMm: Number(e.target.value) || 0 })}
                className={`${inputCls} font-mono tabular-nums`}
                dir="ltr"
              />
            </div>
            <div>
              <label className={labelCls}>العرض W (مم)</label>
              <input
                type="number"
                min={2}
                step={0.5}
                value={selectedObject.widthMm}
                onChange={(e) => upd({ widthMm: Math.max(2, Number(e.target.value) || 2) })}
                className={`${inputCls} font-mono tabular-nums`}
                dir="ltr"
              />
            </div>
            <div>
              <label className={labelCls}>الارتفاع H (مم)</label>
              <input
                type="number"
                min={1}
                step={0.5}
                value={selectedObject.heightMm}
                onChange={(e) => upd({ heightMm: Math.max(1, Number(e.target.value) || 1) })}
                className={`${inputCls} font-mono tabular-nums`}
                dir="ltr"
              />
            </div>
            <div>
              <label className={labelCls}>الدوران (°)</label>
              <input
                type="number"
                step={5}
                value={selectedObject.rotation || 0}
                onChange={(e) => upd({ rotation: Number(e.target.value) || 0 })}
                className={`${inputCls} font-mono tabular-nums`}
                dir="ltr"
              />
            </div>
            <div>
              <label className={labelCls}>الشفافية (%)</label>
              <input
                type="number"
                min={10}
                max={100}
                step={5}
                value={Math.round((selectedObject.opacity ?? 1) * 100)}
                onChange={(e) =>
                  upd({ opacity: Math.min(1, Math.max(0.1, (Number(e.target.value) || 100) / 100)) })
                }
                className={`${inputCls} font-mono tabular-nums`}
                dir="ltr"
              />
            </div>
          </div>
        </div>

        {/* TEXT INSPECTOR */}
        {selectedObject.type === 'text' && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              محتوى النص والتنسيق
            </h3>
            <div>
              <label className={labelCls}>النص</label>
              <textarea
                rows={3}
                value={selectedObject.text || ''}
                onChange={(e) => upd({ text: e.target.value }, false)}
                onBlur={() => upd({}, true)}
                dir={selectedObject.direction || 'rtl'}
                className={inputCls}
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {DYNAMIC_TOKENS.map((t) => (
                  <button
                    key={t.token}
                    type="button"
                    onClick={() => upd({ text: `${selectedObject.text || ''} ${t.token}`.trim() })}
                    className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-500/20 text-slate-700 dark:text-slate-300"
                  >
                    +{t.label}
                  </button>
                ))}
              </div>
              {doc.importedFields && doc.importedFields.length > 0 && (
                <div className="mt-2">
                  <label className={labelCls}>تعبئة سريعة من حقول ملف BTW</label>
                  <select
                    value=""
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      const isAr = /[\u0600-\u06FF]/.test(val);
                      upd({
                        text: val,
                        direction: isAr ? 'rtl' : 'ltr',
                        align: isAr ? 'right' : 'left',
                      });
                    }}
                    className={inputCls}
                  >
                    <option value="">— اختر نصاً مستخرجاً من الملف —</option>
                    {doc.importedFields.map((f, i) => (
                      <option key={`${f.content}-${i}`} value={f.content}>
                        {f.content.slice(0, 60)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  نوع الخط
                </label>
                {onApplyFontToAll && doc.objects.filter((o) => o.type === 'text').length > 1 && (
                  <button
                    type="button"
                    onClick={() => onApplyFontToAll(selectedObject.fontFamily || 'Arial')}
                    className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 hover:underline"
                  >
                    تطبيق على كل النصوص
                  </button>
                )}
              </div>
              <select
                value={selectedObject.fontFamily || 'Arial'}
                onChange={(e) => upd({ fontFamily: e.target.value })}
                className={inputCls}
              >
                {selectedObject.fontFamily &&
                  !FONT_FAMILIES.some((f) => f.value === selectedObject.fontFamily) && (
                    <option value={selectedObject.fontFamily}>
                      {selectedObject.fontFamily} (الخط الأصلي)
                    </option>
                  )}
                {FONT_FAMILIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>حجم الخط (pt)</label>
                <input
                  type="number"
                  min={5}
                  max={72}
                  step={0.5}
                  value={selectedObject.fontSizePt || 10}
                  onChange={(e) => upd({ fontSizePt: Math.max(5, Number(e.target.value) || 10) })}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>الاتجاه</label>
                <select
                  value={selectedObject.direction || 'rtl'}
                  onChange={(e) => upd({ direction: e.target.value as 'rtl' | 'ltr' })}
                  className={inputCls}
                >
                  <option value="rtl">عربي (RTL)</option>
                  <option value="ltr">إنجليزي (LTR)</option>
                </select>
              </div>
            </div>

            {/* Style & Alignment Toggles */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    upd({ fontWeight: selectedObject.fontWeight === '700' || selectedObject.fontWeight === '800' ? '400' : '700' })
                  }
                  className={`p-1.5 rounded border ${
                    selectedObject.fontWeight === '700' || selectedObject.fontWeight === '800'
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => upd({ italic: !selectedObject.italic })}
                  className={`p-1.5 rounded border ${
                    selectedObject.italic
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => upd({ underline: !selectedObject.underline })}
                  className={`p-1.5 rounded border ${
                    selectedObject.underline
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                {(['right', 'center', 'left'] as const).map((al) => {
                  const Icon = al === 'right' ? AlignRight : al === 'center' ? AlignCenter : AlignLeft;
                  return (
                    <button
                      key={al}
                      type="button"
                      onClick={() => upd({ align: al })}
                      className={`p-1.5 rounded border ${
                        (selectedObject.align || 'right') === al
                          ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>لون النص</label>
                <input
                  type="color"
                  value={selectedObject.color || '#0f172a'}
                  onChange={(e) => upd({ color: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                />
              </div>
              <div>
                <label className={labelCls}>لون الخلفية</label>
                <div className="flex items-center gap-1">
                  <input
                    type="color"
                    value={
                      selectedObject.backgroundColor && selectedObject.backgroundColor !== 'transparent'
                        ? selectedObject.backgroundColor
                        : '#ffffff'
                    }
                    onChange={(e) => upd({ backgroundColor: e.target.value })}
                    className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => upd({ backgroundColor: 'transparent' })}
                    className="px-2 py-1.5 text-[10px] rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 whitespace-nowrap"
                  >
                    شفاف
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>سمك الإطار (مم)</label>
                <input
                  type="number"
                  min={0}
                  max={3}
                  step={0.1}
                  value={selectedObject.borderWidthMm ?? 0}
                  onChange={(e) => upd({ borderWidthMm: Math.max(0, Number(e.target.value) || 0) })}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
              <div>
                <label className={labelCls}>لون الإطار</label>
                <input
                  type="color"
                  value={
                    selectedObject.borderColor && selectedObject.borderColor !== 'transparent'
                      ? selectedObject.borderColor
                      : '#0f172a'
                  }
                  onChange={(e) => upd({ borderColor: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* BARCODE INSPECTOR */}
        {selectedObject.type === 'barcode' && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              إعدادات الباركود 1D
            </h3>
            <div>
              <label className={labelCls}>نظام التشفير (Symbology)</label>
              <select
                value={selectedObject.barcodeFormat || 'CODE128'}
                onChange={(e) => upd({ barcodeFormat: e.target.value as BarcodeFormat })}
                className={inputCls}
              >
                {BARCODE_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>بيانات الباركود</label>
              <input
                type="text"
                value={selectedObject.barcodeValue || ''}
                onChange={(e) => upd({ barcodeValue: e.target.value }, false)}
                onBlur={() => upd({}, true)}
                className={`${inputCls} font-mono`}
                dir="ltr"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                <button
                  type="button"
                  onClick={() => upd({ barcodeValue: '{{SERIAL}}' })}
                  className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-500/20 text-slate-700 dark:text-slate-300"
                >
                  تسلسل تلقائي {'{{SERIAL}}'}
                </button>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedObject.showBarcodeText ?? true}
                onChange={(e) => upd({ showBarcodeText: e.target.checked })}
                className="rounded accent-amber-600"
              />
              <span>عرض الأرقام أسفل الباركود</span>
            </label>
            {(selectedObject.showBarcodeText ?? true) && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>خط أرقام الباركود</label>
                  <select
                    value={selectedObject.fontFamily || doc.detectedFonts?.[0] || 'Arial'}
                    onChange={(e) => upd({ fontFamily: e.target.value })}
                    className={inputCls}
                  >
                    <option value="Arial">Arial</option>
                    <option value="OCR-B">OCR-B</option>
                    <option value="Courier New">Courier New</option>
                    <option value="Tahoma">Tahoma</option>
                    <option value="Calibri">Calibri</option>
                    <option value="Consolas">Consolas</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>حجم الأرقام (pt)</label>
                  <input
                    type="number"
                    min={5}
                    max={24}
                    step={0.5}
                    value={selectedObject.barcodeFontSizePt || 9}
                    onChange={(e) =>
                      upd({ barcodeFontSizePt: Math.max(5, Number(e.target.value) || 9) })
                    }
                    className={`${inputCls} font-mono tabular-nums`}
                    dir="ltr"
                  />
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>لون الخطوط</label>
                <input
                  type="color"
                  value={selectedObject.barcodeLineColor || '#000000'}
                  onChange={(e) => upd({ barcodeLineColor: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                />
              </div>
              <div>
                <label className={labelCls}>خلفية الباركود</label>
                <input
                  type="color"
                  value={selectedObject.barcodeBackground || '#ffffff'}
                  onChange={(e) => upd({ barcodeBackground: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* QR CODE INSPECTOR */}
        {selectedObject.type === 'qrcode' && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              إعدادات رمز QR
            </h3>
            <div>
              <label className={labelCls}>الرابط أو النص المشفر</label>
              <textarea
                rows={3}
                value={selectedObject.qrValue || ''}
                onChange={(e) => upd({ qrValue: e.target.value }, false)}
                onBlur={() => upd({}, true)}
                className={`${inputCls} font-mono`}
                dir="ltr"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>تصحيح الخطأ (ECC)</label>
                <select
                  value={selectedObject.qrErrorCorrection || 'M'}
                  onChange={(e) =>
                    upd({ qrErrorCorrection: e.target.value as 'L' | 'M' | 'Q' | 'H' })
                  }
                  className={inputCls}
                >
                  <option value="L">L (7%)</option>
                  <option value="M">M (15%)</option>
                  <option value="Q">Q (25%)</option>
                  <option value="H">H (30%)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>الهامش الهادئ</label>
                <input
                  type="number"
                  min={0}
                  max={4}
                  value={selectedObject.qrMargin ?? 1}
                  onChange={(e) => upd({ qrMargin: Math.max(0, Number(e.target.value) || 0) })}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>لون الرمز</label>
                <input
                  type="color"
                  value={selectedObject.qrForeground || '#000000'}
                  onChange={(e) => upd({ qrForeground: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                />
              </div>
              <div>
                <label className={labelCls}>لون الخلفية</label>
                <input
                  type="color"
                  value={selectedObject.qrBackground || '#ffffff'}
                  onChange={(e) => upd({ qrBackground: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* SHAPE INSPECTOR */}
        {(selectedObject.type === 'rect' ||
          selectedObject.type === 'ellipse' ||
          selectedObject.type === 'line') && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              خصائص الشكل والخطوط
            </h3>
            {selectedObject.type !== 'line' && (
              <div>
                <label className={labelCls}>لون التعبئة</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={
                      selectedObject.fillColor && selectedObject.fillColor !== 'transparent'
                        ? selectedObject.fillColor
                        : '#f8fafc'
                    }
                    onChange={(e) => upd({ fillColor: e.target.value })}
                    className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => upd({ fillColor: 'transparent' })}
                    className="px-2.5 py-1.5 text-[11px] rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 whitespace-nowrap"
                  >
                    بدون تعبئة
                  </button>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>لون الحدود / الخط</label>
                <input
                  type="color"
                  value={selectedObject.strokeColor || '#0f172a'}
                  onChange={(e) => upd({ strokeColor: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                />
              </div>
              <div>
                <label className={labelCls}>السمك (مم)</label>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.1}
                  value={selectedObject.strokeWidthMm ?? 0.4}
                  onChange={(e) => upd({ strokeWidthMm: Math.max(0, Number(e.target.value) || 0) })}
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>نمط الخط</label>
                <select
                  value={selectedObject.strokeStyle || 'solid'}
                  onChange={(e) => upd({ strokeStyle: e.target.value as StrokeStyle })}
                  className={inputCls}
                >
                  <option value="solid">متصل</option>
                  <option value="dashed">متقطع</option>
                  <option value="dotted">منقط</option>
                </select>
              </div>
              {selectedObject.type === 'rect' && (
                <div>
                  <label className={labelCls}>تدوير الحواف (مم)</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={0.5}
                    value={selectedObject.borderRadiusMm ?? 0}
                    onChange={(e) =>
                      upd({ borderRadiusMm: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className={`${inputCls} font-mono tabular-nums`}
                    dir="ltr"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* IMAGE INSPECTOR */}
        {selectedObject.type === 'image' && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              إعدادات الصورة
            </h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => replaceImgRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-md border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>تغيير الصورة</span>
              </button>
              <button
                type="button"
                onClick={() => upd({ imageSrc: MK_SEAL_SVG_DATA_URL })}
                className="px-2.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-xs font-medium text-amber-700 dark:text-amber-400"
              >
                شعار MK
              </button>
              <input
                ref={replaceImgRef}
                type="file"
                accept="image/*"
                onChange={handleReplaceImage}
                className="hidden"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>ملاءمة الإطار</label>
                <select
                  value={selectedObject.imageFit || 'contain'}
                  onChange={(e) =>
                    upd({ imageFit: e.target.value as 'contain' | 'cover' | 'fill' })
                  }
                  className={inputCls}
                >
                  <option value="contain">احتواء كامل</option>
                  <option value="cover">تغطية (Cover)</option>
                  <option value="fill">تمديد (Fill)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>تدوير الحواف (مم)</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  step={0.5}
                  value={selectedObject.borderRadiusMm ?? 0}
                  onChange={(e) =>
                    upd({ borderRadiusMm: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className={`${inputCls} font-mono tabular-nums`}
                  dir="ltr"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
