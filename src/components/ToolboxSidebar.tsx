import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Barcode,
  Circle,
  Copy,
  Eye,
  EyeOff,
  Hash,
  Image as ImageIcon,
  Layers,
  Lock,
  Minus,
  PanelRightClose,
  PlusSquare,
  QrCode,
  ShieldCheck,
  Square,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import {
  ExtractedTextObject,
  LabelObject,
  LabelObjectType,
} from '../types/label';
import { DYNAMIC_TOKENS } from '../lib/dynamicFields';
import { MK_SEAL_SVG_DATA_URL } from '../data/templates';

interface ToolboxSidebarProps {
  objects: LabelObject[];
  selectedId: string | null;
  importedFields?: ExtractedTextObject[];
  onAddObject: (type: LabelObjectType, preset?: Partial<LabelObject>) => void;
  onApplyImportedField?: (field: ExtractedTextObject) => void;
  onSelect: (id: string) => void;
  onToggleLock: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onMoveLayer: (id: string, dir: 'up' | 'down') => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onClosePanel?: () => void;
}

export const ToolboxSidebar: React.FC<ToolboxSidebarProps> = ({
  objects,
  selectedId,
  importedFields = [],
  onAddObject,
  onApplyImportedField,
  onSelect,
  onToggleLock,
  onToggleVisible,
  onMoveLayer,
  onDuplicate,
  onDelete,
  onClosePanel,
}) => {
  const [panelTab, setPanelTab] = useState<'tools' | 'layers' | 'fields'>('tools');
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onAddObject('image', {
          name: file.name.replace(/\.[^.]+$/, ''),
          imageSrc: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const orderedLayers = [...objects].reverse();

  return (
    <aside className="w-[260px] shrink-0 bg-white dark:bg-[#121824] border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
      {/* Segmented Switch: Insert Tools / Layers / Imported BTW Fields + Collapse Button */}
      <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5">
        <div
          className={`flex-1 grid gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg ${
            importedFields.length > 0 ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => setPanelTab('tools')}
            className={`flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
              panelTab === 'tools'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <PlusSquare className="w-3.5 h-3.5 shrink-0" />
            <span>العناصر</span>
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('layers')}
            className={`flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
              panelTab === 'layers'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>الطبقات ({objects.length})</span>
          </button>
          {importedFields.length > 0 && (
            <button
              type="button"
              onClick={() => setPanelTab('fields')}
              className={`flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                panelTab === 'fields'
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>حقول ({importedFields.length})</span>
            </button>
          )}
        </div>
        {onClosePanel && (
          <button
            type="button"
            title="إغلاق قائمة العناصر والطبقات"
            onClick={onClosePanel}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <PanelRightClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {panelTab === 'fields' ? (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1 leading-relaxed">
            اضغط على أي حقل مستخرج لتطبيقه على العنصر المحدد أو إضافته مباشرة للتصميم:
          </p>
          {importedFields.map((field, idx) => (
            <button
              key={`${field.content}-${idx}`}
              type="button"
              onClick={() => onApplyImportedField?.(field)}
              className="w-full text-right p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-500/10 transition-colors"
            >
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 break-words">
                {field.content}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                {field.kind === 'barcode'
                  ? `باركود ${field.barcodeFormat || 'CODE128'}`
                  : field.kind === 'qrcode'
                    ? 'رابط / QR'
                    : field.hasArabic
                      ? 'نص عربي'
                      : 'نص لاتيني'}
              </div>
            </button>
          ))}
        </div>
      ) : panelTab === 'tools' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-5">
          {/* Primary BarTender Objects */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">
              إدراج عناصر التصميم
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onAddObject('text')}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-500/10 transition-colors text-slate-800 dark:text-slate-200"
              >
                <Type className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <span className="text-xs font-medium">نص عربي/إنجليزي</span>
              </button>

              <button
                type="button"
                onClick={() => onAddObject('barcode')}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-500/10 transition-colors text-slate-800 dark:text-slate-200"
              >
                <Barcode className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <span className="text-xs font-medium">باركود 1D</span>
              </button>

              <button
                type="button"
                onClick={() => onAddObject('qrcode')}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-500/10 transition-colors text-slate-800 dark:text-slate-200"
              >
                <QrCode className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <span className="text-xs font-medium">رمز QR 2D</span>
              </button>

              <button
                type="button"
                onClick={() => imgInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-500/10 transition-colors text-slate-800 dark:text-slate-200"
              >
                <ImageIcon className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <span className="text-xs font-medium">صورة / شعار</span>
              </button>
              <input
                ref={imgInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
            </div>
          </div>

          {/* Geometric Shapes */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">
              الأشكال والإطارات
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onAddObject('rect')}
                className="flex flex-col items-center gap-1 py-2.5 px-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500 text-slate-700 dark:text-slate-300 transition-colors"
              >
                <Square className="w-4 h-4" />
                <span className="text-[11px] font-medium">مستطيل</span>
              </button>
              <button
                type="button"
                onClick={() => onAddObject('ellipse')}
                className="flex flex-col items-center gap-1 py-2.5 px-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500 text-slate-700 dark:text-slate-300 transition-colors"
              >
                <Circle className="w-4 h-4" />
                <span className="text-[11px] font-medium">دائرة</span>
              </button>
              <button
                type="button"
                onClick={() => onAddObject('line')}
                className="flex flex-col items-center gap-1 py-2.5 px-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500 text-slate-700 dark:text-slate-300 transition-colors"
              >
                <Minus className="w-4 h-4" />
                <span className="text-[11px] font-medium">خط فاصل</span>
              </button>
            </div>
          </div>

          {/* MK Brand Seal Stamp */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">
              ختم الهوية
            </h3>
            <button
              type="button"
              onClick={() =>
                onAddObject('image', {
                  name: 'شعار MK الرسمي',
                  widthMm: 12,
                  heightMm: 12,
                  imageSrc: MK_SEAL_SVG_DATA_URL,
                  imageFit: 'contain',
                })
              }
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500 bg-slate-50 dark:bg-slate-900/60 transition-colors text-right"
            >
              <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  إدراج شعار MK الرسمي
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  شعار متجهي عالي الدقة
                </div>
              </div>
            </button>
          </div>

          {/* Dynamic Serialization Data Fields */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">
              حقول بيانات ديناميكية
            </h3>
            <div className="space-y-1.5">
              {DYNAMIC_TOKENS.map((item) => (
                <button
                  key={item.token}
                  type="button"
                  onClick={() =>
                    onAddObject('text', {
                      name: item.label,
                      text: `${item.label}: ${item.token}`,
                      fontSizePt: 8.5,
                      widthMm: 42,
                      heightMm: 6.5,
                    })
                  }
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500 text-xs transition-colors"
                >
                  <span className="flex items-center gap-1.5 text-slate-800 dark:text-slate-200 font-medium">
                    <Hash className="w-3.5 h-3.5 text-slate-400" />
                    {item.label}
                  </span>
                  <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400" dir="ltr">
                    {item.token}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {orderedLayers.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد عناصر في التسمية بعد. انتقل لتبويب «العناصر» لإضافة نصوص أو باركود.
            </div>
          ) : (
            orderedLayers.map((obj) => {
              const isSelected = obj.id === selectedId;
              return (
                <div
                  key={obj.id}
                  onClick={() => onSelect(obj.id)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/10 text-slate-900 dark:text-white'
                      : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{obj.name}</div>
                    <div className="text-[10px] font-mono text-slate-400 tabular-nums" dir="ltr">
                      {obj.type} · {obj.widthMm}×{obj.heightMm}mm
                    </div>
                  </div>
                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      title="رفع الطبقة"
                      onClick={() => onMoveLayer(obj.id, 'up')}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="خفض الطبقة"
                      onClick={() => onMoveLayer(obj.id, 'down')}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title={obj.visible ? 'إخفاء' : 'إظهار'}
                      onClick={() => onToggleVisible(obj.id)}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                    >
                      {obj.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-slate-400" />}
                    </button>
                    <button
                      type="button"
                      title={obj.locked ? 'فك القفل' : 'قفل'}
                      onClick={() => onToggleLock(obj.id)}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                    >
                      {obj.locked ? <Lock className="w-3 h-3 text-amber-600" /> : <Unlock className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      title="تكرار"
                      onClick={() => onDuplicate(obj.id)}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="حذف"
                      onClick={() => onDelete(obj.id)}
                      className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-900/40 text-red-500"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
};
