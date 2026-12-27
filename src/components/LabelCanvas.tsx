import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalJustifyCenter,
  AlignVerticalJustifyCenter,
  ArrowDown,
  ArrowUp,
  Copy,
  Edit3,
  Lock,
  Minus,
  PanelLeftOpen,
  PanelRightOpen,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  BarcodeFormat,
  DetectedVisualRegion,
  DynamicFieldContext,
  LabelDocument,
  LabelObject,
} from '../types/label';
import { resolveDynamicTokens } from '../lib/dynamicFields';
import { LiveBarcode } from './LiveBarcode';
import { LiveQrCode } from './LiveQrCode';

export const BASE_PX_PER_MM = 4.2;

const BARCODE_FORMAT_OPTIONS: BarcodeFormat[] = [
  'CODE128',
  'EAN13',
  'EAN8',
  'UPC',
  'CODE39',
  'ITF14',
];

interface LabelCanvasProps {
  doc: LabelDocument;
  fieldCtx: DynamicFieldContext;
  selectedId: string | null;
  autoEditId?: string | null;
  zoom: number;
  showGrid: boolean;
  showRulers: boolean;
  snapToGrid: boolean;
  patchMode: boolean;
  showOriginalPreview?: boolean;
  rightPanelOpen: boolean;
  leftPanelOpen: boolean;
  onOpenRightPanel: () => void;
  onOpenLeftPanel: () => void;
  onSelect: (id: string | null) => void;
  onClearAutoEdit?: () => void;
  onBeginEditObject?: (id: string) => void;
  onDoubleClickBackground?: (xMm: number, yMm: number) => void;
  onUpdateObject: (id: string, patch: Partial<LabelObject>, commitHistory?: boolean) => void;
  onDeleteObject?: (id: string) => void;
  onDuplicateObject?: (id: string) => void;
  onMoveLayer?: (id: string, dir: 'up' | 'down') => void;
  onActivateRegion: (region: DetectedVisualRegion) => void;
  onCreatePatchArea: (area: { xMm: number; yMm: number; widthMm: number; heightMm: number }) => void;
}

type DragMode =
  | {
      kind: 'move';
      objId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      hasMoved: boolean;
    }
  | {
      kind: 'resize';
      objId: string;
      handle: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      hasMoved: boolean;
    }
  | {
      kind: 'rotate';
      objId: string;
      centerClientX: number;
      centerClientY: number;
      startAngle: number;
      origRotation: number;
      hasMoved: boolean;
    };

export const LabelCanvas: React.FC<LabelCanvasProps> = ({
  doc,
  fieldCtx,
  selectedId,
  autoEditId,
  zoom,
  showGrid,
  showRulers,
  snapToGrid,
  patchMode,
  showOriginalPreview = false,
  rightPanelOpen,
  leftPanelOpen,
  onOpenRightPanel,
  onOpenLeftPanel,
  onSelect,
  onClearAutoEdit,
  onBeginEditObject,
  onDoubleClickBackground,
  onUpdateObject,
  onDeleteObject,
  onDuplicateObject,
  onMoveLayer,
  onActivateRegion,
  onCreatePatchArea,
}) => {
  const pxPerMm = BASE_PX_PER_MM * zoom;
  const labelWidthPx = doc.widthMm * pxPerMm;
  const labelHeightPx = doc.heightMm * pxPerMm;

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragMovedRef = useRef(false);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const qrInputRef = useRef<HTMLInputElement | null>(null);
  const [dragState, setDragState] = useState<DragMode | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [guides, setGuides] = useState<{ xMm?: number; yMm?: number }>({});
  const [cursorMm, setCursorMm] = useState<{ x: number; y: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    objId: string;
  } | null>(null);
  const [patchDraft, setPatchDraft] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);

  const beginEdit = useCallback(
    (id: string) => {
      onBeginEditObject?.(id);
      setEditingTextId(id);
    },
    [onBeginEditObject]
  );

  const objectsRef = useRef<LabelObject[]>(doc.objects);
  objectsRef.current = doc.objects;

  useEffect(() => {
    if (!editingTextId) return;
    const obj = objectsRef.current.find((o) => o.id === editingTextId);
    if (obj?.type === 'barcode') {
      requestAnimationFrame(() => {
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
      });
    } else if (obj?.type === 'qrcode') {
      requestAnimationFrame(() => {
        qrInputRef.current?.focus();
        qrInputRef.current?.select();
      });
    }
  }, [editingTextId]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (autoEditId) {
      beginEdit(autoEditId);
      onClearAutoEdit?.();
    }
  }, [autoEditId, beginEdit, onClearAutoEdit]);

  const snapVal = useCallback(
    (v: number) => {
      if (!snapToGrid) return Math.round(v * 2) / 2;
      return Math.round(v);
    },
    [snapToGrid]
  );

  useEffect(() => {
    if (!dragState) return;
    dragMovedRef.current = false;

    const handlePointerMove = (e: PointerEvent) => {
      if (dragState.kind === 'move') {
        const rawDx = e.clientX - dragState.startClientX;
        const rawDy = e.clientY - dragState.startClientY;
        // 5px deadzone prevents accidental 0.5mm jumps when simply clicking or double-clicking a field!
        if (!dragMovedRef.current && Math.hypot(rawDx, rawDy) < 5) return;
        dragMovedRef.current = true;

        const dxMm = rawDx / pxPerMm;
        const dyMm = rawDy / pxPerMm;
        let nextX = snapVal(dragState.origX + dxMm);
        let nextY = snapVal(dragState.origY + dyMm);

        const targetObj = doc.objects.find((o) => o.id === dragState.objId);
        const nextGuides: { xMm?: number; yMm?: number } = {};

        if (targetObj) {
          const centerX = nextX + targetObj.widthMm / 2;
          const centerY = nextY + targetObj.heightMm / 2;
          if (Math.abs(centerX - doc.widthMm / 2) < 1.5) {
            nextX = Number((doc.widthMm / 2 - targetObj.widthMm / 2).toFixed(1));
            nextGuides.xMm = doc.widthMm / 2;
          }
          if (Math.abs(centerY - doc.heightMm / 2) < 1.5) {
            nextY = Number((doc.heightMm / 2 - targetObj.heightMm / 2).toFixed(1));
            nextGuides.yMm = doc.heightMm / 2;
          }
        }

        setGuides(nextGuides);
        onUpdateObject(dragState.objId, { xMm: nextX, yMm: nextY }, false);
      } else if (dragState.kind === 'resize') {
        const rawDx = e.clientX - dragState.startClientX;
        const rawDy = e.clientY - dragState.startClientY;
        if (!dragMovedRef.current && Math.hypot(rawDx, rawDy) < 2) return;
        dragMovedRef.current = true;

        const dxMm = rawDx / pxPerMm;
        const dyMm = rawDy / pxPerMm;
        let { origX: x, origY: y, origW: w, origH: h } = dragState;
        const hdl = dragState.handle;

        if (hdl.includes('e')) w = Math.max(3, snapVal(w + dxMm));
        if (hdl.includes('s')) h = Math.max(1, snapVal(h + dyMm));
        if (hdl.includes('w')) {
          const newX = snapVal(x + dxMm);
          const delta = newX - x;
          if (w - delta >= 3) {
            x = newX;
            w = Number((w - delta).toFixed(1));
          }
        }
        if (hdl.includes('n')) {
          const newY = snapVal(y + dyMm);
          const delta = newY - y;
          if (h - delta >= 1) {
            y = newY;
            h = Number((h - delta).toFixed(1));
          }
        }

        onUpdateObject(
          dragState.objId,
          { xMm: x, yMm: y, widthMm: w, heightMm: h },
          false
        );
      } else if (dragState.kind === 'rotate') {
        dragMovedRef.current = true;
        const angle =
          (Math.atan2(
            e.clientY - dragState.centerClientY,
            e.clientX - dragState.centerClientX
          ) *
            180) /
          Math.PI;
        let rot = Math.round(dragState.origRotation + (angle - dragState.startAngle));
        if (e.shiftKey) rot = Math.round(rot / 15) * 15;
        onUpdateObject(dragState.objId, { rotation: rot }, false);
      }
    };

    const handlePointerUp = () => {
      if (dragMovedRef.current) {
        const obj = doc.objects.find((o) => o.id === dragState.objId);
        if (obj) {
          onUpdateObject(dragState.objId, {}, true);
        }
      }
      dragMovedRef.current = false;
      setDragState(null);
      setGuides({});
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [dragState, pxPerMm, snapVal, doc.objects, doc.widthMm, doc.heightMm, onUpdateObject]);

  const startMove = (e: React.PointerEvent, obj: LabelObject) => {
    e.stopPropagation();
    onSelect(obj.id);
    if (obj.locked || editingTextId === obj.id) return;
    setDragState({
      kind: 'move',
      objId: obj.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: obj.xMm,
      origY: obj.yMm,
      hasMoved: false,
    });
  };

  const startResize = (e: React.PointerEvent, obj: LabelObject, handle: string) => {
    e.stopPropagation();
    if (obj.locked) return;
    setDragState({
      kind: 'resize',
      objId: obj.id,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: obj.xMm,
      origY: obj.yMm,
      origW: obj.widthMm,
      origH: obj.heightMm,
      hasMoved: false,
    });
  };

  const startRotate = (e: React.PointerEvent, obj: LabelObject) => {
    e.stopPropagation();
    if (obj.locked || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const centerClientX = rect.left + (obj.xMm + obj.widthMm / 2) * pxPerMm;
    const centerClientY = rect.top + (obj.yMm + obj.heightMm / 2) * pxPerMm;
    const startAngle =
      (Math.atan2(e.clientY - centerClientY, e.clientX - centerClientX) * 180) / Math.PI;
    setDragState({
      kind: 'rotate',
      objId: obj.id,
      centerClientX,
      centerClientY,
      startAngle,
      origRotation: obj.rotation || 0,
      hasMoved: false,
    });
  };

  const hTicks = useMemo(() => {
    const arr: number[] = [];
    for (let mm = 0; mm <= doc.widthMm; mm += 1) arr.push(mm);
    return arr;
  }, [doc.widthMm]);

  const vTicks = useMemo(() => {
    const arr: number[] = [];
    for (let mm = 0; mm <= doc.heightMm; mm += 1) arr.push(mm);
    return arr;
  }, [doc.heightMm]);

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Number(Math.max(0, Math.min(doc.widthMm, (e.clientX - rect.left) / pxPerMm)).toFixed(1));
    const y = Number(Math.max(0, Math.min(doc.heightMm, (e.clientY - rect.top) / pxPerMm)).toFixed(1));
    setCursorMm({ x, y });
    if (patchDraft) {
      setPatchDraft((prev) => (prev ? { ...prev, curX: x, curY: y } : null));
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (!patchMode || !canvasRef.current) return;
    e.stopPropagation();
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Number(Math.max(0, Math.min(doc.widthMm, (e.clientX - rect.left) / pxPerMm)).toFixed(1));
    const y = Number(Math.max(0, Math.min(doc.heightMm, (e.clientY - rect.top) / pxPerMm)).toFixed(1));
    setPatchDraft({ startX: x, startY: y, curX: x, curY: y });
  };

  const handleCanvasPointerUp = () => {
    if (!patchDraft) return;
    const xMm = Number(Math.min(patchDraft.startX, patchDraft.curX).toFixed(1));
    const yMm = Number(Math.min(patchDraft.startY, patchDraft.curY).toFixed(1));
    const widthMm = Number(Math.abs(patchDraft.curX - patchDraft.startX).toFixed(1));
    const heightMm = Number(Math.abs(patchDraft.curY - patchDraft.startY).toFixed(1));
    setPatchDraft(null);
    if (widthMm >= 4 && heightMm >= 3) {
      onCreatePatchArea({ xMm, yMm, widthMm, heightMm });
    }
  };

  return (
    <div
      className="relative flex-1 overflow-auto studio-drafting-bg flex items-center justify-center p-10 select-none"
      onPointerDown={() => {
        onSelect(null);
        setEditingTextId(null);
      }}
      dir="ltr"
    >
      {/* Floating Edge Tab to Re-open Right Panel (العناصر والطبقات) when closed */}
      {!rightPanelOpen && (
        <button
          type="button"
          dir="rtl"
          title="فتح قائمة العناصر والطبقات"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onOpenRightPanel}
          className="fixed right-2 top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-1.5 px-2 py-3 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-md hover:border-amber-500 text-slate-700 dark:text-slate-200 hover:text-amber-600 transition-colors"
        >
          <PanelRightOpen className="w-4 h-4" />
          <span className="text-[10px] font-bold [writing-mode:vertical-rl]">العناصر</span>
        </button>
      )}

      {/* Floating Edge Tab to Re-open Left Panel (الخصائص) when closed */}
      {!leftPanelOpen && (
        <button
          type="button"
          dir="rtl"
          title="فتح قائمة الخصائص والإعدادات"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onOpenLeftPanel}
          className="fixed left-2 top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-1.5 px-2 py-3 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-md hover:border-amber-500 text-slate-700 dark:text-slate-200 hover:text-amber-600 transition-colors"
        >
          <PanelLeftOpen className="w-4 h-4" />
          <span className="text-[10px] font-bold [writing-mode:vertical-rl]">الخصائص</span>
        </button>
      )}

      <div className="relative inline-block">
        {/* Top Millimeter Ruler */}
        {showRulers && (
          <div
            className="absolute -top-7 left-0 h-6 bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700 overflow-hidden select-none pointer-events-none"
            style={{ width: labelWidthPx }}
          >
            {hTicks.map((mm) => {
              const isMajor = mm % 10 === 0;
              const isMid = mm % 5 === 0 && !isMajor;
              return (
                <div
                  key={mm}
                  className="absolute bottom-0 border-l border-slate-400 dark:border-slate-500"
                  style={{
                    left: mm * pxPerMm,
                    height: isMajor ? 14 : isMid ? 9 : 5,
                  }}
                >
                  {isMajor && mm < doc.widthMm && (
                    <span className="absolute -top-2.5 left-1 text-[9px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {mm}
                    </span>
                  )}
                </div>
              );
            })}
            {cursorMm && cursorMm.x >= 0 && cursorMm.x <= doc.widthMm && (
              <div
                className="absolute top-0 bottom-0 w-px bg-amber-500"
                style={{ left: cursorMm.x * pxPerMm }}
              />
            )}
          </div>
        )}

        {/* Left Millimeter Ruler */}
        {showRulers && (
          <div
            className="absolute top-0 -left-7 w-6 bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700 overflow-hidden select-none pointer-events-none"
            style={{ height: labelHeightPx }}
          >
            {vTicks.map((mm) => {
              const isMajor = mm % 10 === 0;
              const isMid = mm % 5 === 0 && !isMajor;
              return (
                <div
                  key={mm}
                  className="absolute right-0 border-t border-slate-400 dark:border-slate-500"
                  style={{
                    top: mm * pxPerMm,
                    width: isMajor ? 14 : isMid ? 9 : 5,
                  }}
                >
                  {isMajor && mm < doc.heightMm && (
                    <span className="absolute top-0.5 right-2.5 text-[9px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {mm}
                    </span>
                  )}
                </div>
              );
            })}
            {cursorMm && cursorMm.y >= 0 && cursorMm.y <= doc.heightMm && (
              <div
                className="absolute left-0 right-0 h-px bg-amber-500"
                style={{ top: cursorMm.y * pxPerMm }}
              />
            )}
          </div>
        )}

        {/* Corner mm label */}
        {showRulers && (
          <div className="absolute -top-7 -left-7 w-6 h-6 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-center text-[8px] font-mono text-slate-500 dark:text-slate-400">
            mm
          </div>
        )}

        {/* Physical Label Stock Sheet */}
        <div
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerLeave={() => setCursorMm(null)}
          onDoubleClick={(e) => {
            if (patchMode || showOriginalPreview || !doc.baseArtworkSrc || !canvasRef.current) return;
            const rect = canvasRef.current.getBoundingClientRect();
            const xMm = Number(Math.max(0, Math.min(doc.widthMm, (e.clientX - rect.left) / pxPerMm)).toFixed(2));
            const yMm = Number(Math.max(0, Math.min(doc.heightMm, (e.clientY - rect.top) / pxPerMm)).toFixed(2));
            onDoubleClickBackground?.(xMm, yMm);
          }}
          className={`relative shadow-[0_18px_50px_-14px_rgba(15,23,42,0.35)] ring-1 ring-slate-300 dark:ring-slate-700 transition-shadow ${
            patchMode ? 'cursor-crosshair' : ''
          }`}
          style={{
            width: labelWidthPx,
            height: labelHeightPx,
            backgroundColor: doc.backgroundColor || '#ffffff',
            borderRadius: doc.cornerRadiusMm * pxPerMm,
          }}
        >
          {/* Exact Uploaded BTW Design Base Layer */}
          {doc.baseArtworkSrc && doc.showBaseArtwork && (
            <img
              src={
                showOriginalPreview && doc.originalBaseArtworkSrc
                  ? doc.originalBaseArtworkSrc
                  : doc.baseArtworkSrc
              }
              alt="التصميم الأصلي من ملف BTW"
              draggable={false}
              className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none z-0"
              style={{
                opacity: doc.baseArtworkOpacity ?? 1,
                borderRadius: doc.cornerRadiusMm * pxPerMm,
              }}
            />
          )}

          {showOriginalPreview && doc.originalBaseArtworkSrc && (
            <div
              dir="rtl"
              className="absolute top-2 right-2 z-50 px-2.5 py-1 rounded-md bg-slate-900/90 text-amber-300 text-[10px] font-bold shadow pointer-events-none"
            >
              معاينة التصميم الأصلي قبل التعديل
            </div>
          )}

          {/* Interactive Click-to-Edit Visual Field Hotspots detected on the BTW Design */}
          {doc.baseArtworkSrc &&
            doc.showBaseArtwork &&
            doc.showDetectedRegions &&
            !patchMode &&
            doc.detectedRegions &&
            doc.detectedRegions
              .filter((r) => !r.converted)
              .map((region) => (
                <button
                  key={region.id}
                  type="button"
                  title={
                    region.kind === 'barcode'
                      ? 'اضغط لفك وتعديل هذا الباركود مباشرة'
                      : region.kind === 'qrcode'
                        ? 'اضغط لفك وتعديل رمز QR مباشرة'
                        : 'اضغط لفك وتعديل هذا الحقل مباشرة'
                  }
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onActivateRegion(region);
                  }}
                  className="absolute z-10 border border-dashed border-amber-500/85 bg-amber-400/5 hover:bg-amber-500/20 hover:border-amber-600 transition-colors cursor-pointer group"
                  style={{
                    left: region.xMm * pxPerMm,
                    top: region.yMm * pxPerMm,
                    width: region.widthMm * pxPerMm,
                    height: region.heightMm * pxPerMm,
                  }}
                >
                  <span
                    dir="rtl"
                    className="hidden group-hover:inline-block absolute -top-5 right-0 px-1.5 py-0.5 rounded bg-slate-900 text-amber-300 text-[9px] font-semibold whitespace-nowrap shadow z-50 pointer-events-none"
                  >
                    {region.kind === 'barcode'
                      ? 'تعديل الباركود مباشرة'
                      : region.kind === 'qrcode'
                        ? 'تعديل QR مباشرة'
                        : 'اضغط للتعديل المباشر'}
                  </span>
                </button>
              ))}

          {/* Active Drag-to-Patch Selection Box */}
          {patchDraft && (
            <div
              className="absolute z-50 border-2 border-amber-500 bg-amber-400/20 pointer-events-none"
              style={{
                left: Math.min(patchDraft.startX, patchDraft.curX) * pxPerMm,
                top: Math.min(patchDraft.startY, patchDraft.curY) * pxPerMm,
                width: Math.abs(patchDraft.curX - patchDraft.startX) * pxPerMm,
                height: Math.abs(patchDraft.curY - patchDraft.startY) * pxPerMm,
              }}
            />
          )}

          {/* Optional 5mm Millimeter Grid Overlay */}
          {showGrid && (
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                borderRadius: doc.cornerRadiusMm * pxPerMm,
                backgroundImage: `linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)`,
                backgroundSize: `${5 * pxPerMm}px ${5 * pxPerMm}px`,
              }}
            />
          )}

          {/* Safe Print Margin Guide */}
          {doc.marginMm > 0 && (
            <div
              className="absolute pointer-events-none border border-dashed border-sky-400/50"
              style={{
                top: doc.marginMm * pxPerMm,
                left: doc.marginMm * pxPerMm,
                right: doc.marginMm * pxPerMm,
                bottom: doc.marginMm * pxPerMm,
                borderRadius: Math.max(0, (doc.cornerRadiusMm - 0.5) * pxPerMm),
              }}
            />
          )}

          {/* Magnetic Center Alignment Guides */}
          {guides.xMm !== undefined && (
            <div
              className="absolute top-0 bottom-0 w-px bg-amber-500 pointer-events-none z-40"
              style={{ left: guides.xMm * pxPerMm }}
            />
          )}
          {guides.yMm !== undefined && (
            <div
              className="absolute left-0 right-0 h-px bg-amber-500 pointer-events-none z-40"
              style={{ top: guides.yMm * pxPerMm }}
            />
          )}

          {/* Render All Label Objects */}
          {!showOriginalPreview &&
            doc.objects.map((obj) => {
            if (!obj.visible) return null;
            const isSelected = obj.id === selectedId;
            const isEditing = editingTextId === obj.id;
            const xPx = obj.xMm * pxPerMm;
            const yPx = obj.yMm * pxPerMm;
            const wPx = obj.widthMm * pxPerMm;
            const hPx = obj.heightMm * pxPerMm;
            const placeToolbarBelow = yPx < 56;
            // Smaller objects automatically sit higher so big fields never swallow clicks on small text/barcodes
            const areaRank = Math.max(0, 18 - Math.min(18, Math.round((obj.widthMm * obj.heightMm) / 140)));
            const objZIndex = isSelected || isEditing ? 40 : 10 + areaRank;
            const isMultiline = (obj.text || '').includes('\n');

            return (
              <div
                key={obj.id}
                onPointerDown={(e) => {
                  setContextMenu(null);
                  startMove(e, obj);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelect(obj.id);
                  setContextMenu({
                    x: Math.min(window.innerWidth - 210, e.clientX),
                    y: Math.min(window.innerHeight - 280, e.clientY),
                    objId: obj.id,
                  });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (
                    (obj.type === 'text' || obj.type === 'barcode' || obj.type === 'qrcode') &&
                    !obj.locked
                  ) {
                    beginEdit(obj.id);
                  }
                }}
                className={`absolute group ${
                  obj.locked
                    ? 'cursor-not-allowed'
                    : 'cursor-move hover:outline hover:outline-1 hover:outline-dashed hover:outline-sky-500/80'
                }`}
                style={{
                  left: xPx,
                  top: yPx,
                  width: wPx,
                  height: hPx,
                  zIndex: objZIndex,
                  transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
                  opacity: obj.opacity ?? 1,
                }}
              >
                {/* Floating Direct-Edit Bar above/below selected object (never covers the object itself!) */}
                {isSelected && (!dragState || !dragMovedRef.current) && !obj.locked && (
                  <div
                    dir="rtl"
                    onPointerDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className={`absolute z-50 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-900/95 text-white shadow-xl border border-slate-700 whitespace-nowrap ${
                      xPx < labelWidthPx * 0.45 ? 'left-0' : 'right-0'
                    } ${placeToolbarBelow ? 'top-[calc(100%+8px)]' : '-top-11'}`}
                  >
                    {obj.type === 'text' && (
                      <>
                        <button
                          type="button"
                          onClick={() => (isEditing ? setEditingTextId(null) : beginEdit(obj.id))}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                            isEditing
                              ? 'bg-amber-500 text-slate-950'
                              : 'hover:bg-slate-800 text-amber-300'
                          }`}
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>{isEditing ? 'إنهاء الكتابة' : 'تحرير النص'}</span>
                        </button>
                        <div className="w-px h-3.5 bg-slate-700" />
                        <button
                          type="button"
                          title="تصغير الخط"
                          onClick={() =>
                            onUpdateObject(
                              obj.id,
                              { fontSizePt: Math.max(5, Number(((obj.fontSizePt || 10) - 0.5).toFixed(1))) },
                              true
                            )
                          }
                          className="p-0.5 rounded hover:bg-slate-800"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-[10px] font-mono tabular-nums px-0.5 text-slate-300">
                          {obj.fontSizePt || 10}pt
                        </span>
                        <button
                          type="button"
                          title="تكبير الخط"
                          onClick={() =>
                            onUpdateObject(
                              obj.id,
                              { fontSizePt: Math.min(72, Number(((obj.fontSizePt || 10) + 0.5).toFixed(1))) },
                              true
                            )
                          }
                          className="p-0.5 rounded hover:bg-slate-800"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <div className="w-px h-3.5 bg-slate-700" />
                        <span
                          dir="ltr"
                          title="الخط المستخدم في الحقل"
                          className="text-[10px] text-slate-400 max-w-[90px] truncate px-0.5"
                        >
                          {obj.fontFamily || 'Arial'}
                        </span>
                      </>
                    )}
                    {obj.type === 'barcode' && (
                      <>
                        <select
                          dir="ltr"
                          value={obj.barcodeFormat || 'CODE128'}
                          onChange={(e) =>
                            onUpdateObject(
                              obj.id,
                              { barcodeFormat: e.target.value as BarcodeFormat },
                              true
                            )
                          }
                          className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-[10px] font-mono text-amber-300 outline-none"
                        >
                          {BARCODE_FORMAT_OPTIONS.map((fmt) => (
                            <option key={fmt} value={fmt}>
                              {fmt}
                            </option>
                          ))}
                        </select>
                        <input
                          ref={barcodeInputRef}
                          type="text"
                          dir="ltr"
                          value={obj.barcodeValue || ''}
                          onFocus={() => onBeginEditObject?.(obj.id)}
                          onChange={(e) =>
                            onUpdateObject(obj.id, { barcodeValue: e.target.value }, false)
                          }
                          onBlur={() => {
                            onUpdateObject(obj.id, {}, true);
                            setEditingTextId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === 'Escape') {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          placeholder="اكتب رقم الباركود"
                          className="w-36 px-2 py-0.5 rounded bg-slate-800 border border-amber-500/70 focus:border-amber-400 outline-none text-[11px] font-mono text-white"
                        />
                        <button
                          type="button"
                          title="إظهار أو إخفاء الأرقام أسفل الباركود"
                          onClick={() =>
                            onUpdateObject(
                              obj.id,
                              { showBarcodeText: !(obj.showBarcodeText ?? true) },
                              true
                            )
                          }
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                            obj.showBarcodeText ?? true
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'text-slate-400 hover:bg-slate-800'
                          }`}
                        >
                          أرقام
                        </button>
                      </>
                    )}
                    {obj.type === 'qrcode' && (
                      <input
                        ref={qrInputRef}
                        type="text"
                        dir="ltr"
                        value={obj.qrValue || ''}
                        onFocus={() => onBeginEditObject?.(obj.id)}
                        onChange={(e) =>
                          onUpdateObject(obj.id, { qrValue: e.target.value }, false)
                        }
                        onBlur={() => {
                          onUpdateObject(obj.id, {}, true);
                          setEditingTextId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') {
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                        placeholder="رابط أو نص QR"
                        className="w-44 px-2 py-0.5 rounded bg-slate-800 border border-amber-500/70 focus:border-amber-400 outline-none text-[11px] font-mono text-white"
                      />
                    )}
                    {onDeleteObject && (
                      <>
                        <div className="w-px h-3.5 bg-slate-700" />
                        <button
                          type="button"
                          title="حذف الحقل"
                          onClick={() => onDeleteObject(obj.id)}
                          className="p-1 rounded hover:bg-red-600/80 text-red-400 hover:text-white transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Object Visual Content */}
                <div className="w-full h-full relative">
                  {obj.isPristineOriginal && obj.erasedFromBase === false && !isEditing ? null : obj.isPristineOriginal &&
                    obj.originalCropSrc &&
                    !isEditing ? (
                    <img
                      src={obj.originalCropSrc}
                      alt={obj.name}
                      draggable={false}
                      className="w-full h-full object-fill pointer-events-none select-none"
                    />
                  ) : (
                    <>
                  {obj.type === 'text' && (
                    isEditing ? (
                      <textarea
                        autoFocus
                        onFocus={(e) => e.currentTarget.select()}
                        value={obj.text || ''}
                        onChange={(e) =>
                          onUpdateObject(obj.id, { text: e.target.value }, false)
                        }
                        onBlur={() => {
                          onUpdateObject(obj.id, {}, true);
                          setEditingTextId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            (e.target as HTMLTextAreaElement).blur();
                          } else if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            (e.target as HTMLTextAreaElement).blur();
                          }
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        dir={obj.direction || 'rtl'}
                        className="absolute top-0 z-50 resize-none outline-none bg-white/95 border-2 border-amber-500 rounded-[3px] shadow-xl"
                        style={{
                          right: (obj.align || 'right') === 'right' ? 0 : undefined,
                          left:
                            (obj.align || 'right') === 'left'
                              ? 0
                              : (obj.align || 'right') === 'center'
                                ? '50%'
                                : undefined,
                          transform:
                            (obj.align || 'right') === 'center' ? 'translateX(-50%)' : undefined,
                          width: Math.max(wPx + 24, 140),
                          height: Math.max(hPx + 6, 26),
                          fontFamily: `"${obj.fontFamily || 'Arial'}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`,
                          fontSize: `${Math.max(8, (obj.fontSizePt || 10) * 0.352778 * pxPerMm)}px`,
                          fontWeight: obj.fontWeight || '400',
                          fontStyle: obj.italic ? 'italic' : 'normal',
                          textDecoration: obj.underline ? 'underline' : 'none',
                          color: obj.color === '#ffffff' ? '#0f172a' : obj.color || '#000000',
                          textAlign: obj.align || 'right',
                          padding: `${Math.max(1, (obj.paddingMm ?? 0) * pxPerMm)}px`,
                          lineHeight: 1.15,
                        }}
                      />
                    ) : (
                      <div
                        dir={obj.direction || 'rtl'}
                        className="w-full h-full overflow-visible flex items-center"
                        style={{
                          backgroundColor: obj.backgroundColor || 'transparent',
                          borderColor: obj.borderColor || 'transparent',
                          borderWidth: `${(obj.borderWidthMm ?? 0) * pxPerMm}px`,
                          borderStyle: (obj.borderWidthMm ?? 0) > 0 ? 'solid' : 'none',
                          padding: `${(obj.paddingMm ?? 0) * pxPerMm}px`,
                        }}
                      >
                        <div
                          className={`w-full ${isMultiline ? 'whitespace-pre-wrap break-words' : 'whitespace-nowrap'}`}
                          style={{
                            fontFamily: `"${obj.fontFamily || 'Arial'}", Tahoma, Arial, "Noto Naskh Arabic", sans-serif`,
                            fontSize: `${(obj.fontSizePt || 10) * 0.352778 * pxPerMm}px`,
                            fontWeight: obj.fontWeight || '400',
                            fontStyle: obj.italic ? 'italic' : 'normal',
                            textDecoration: obj.underline ? 'underline' : 'none',
                            color: obj.color || '#000000',
                            textAlign: obj.align || 'right',
                            lineHeight: 1.15,
                          }}
                        >
                          {resolveDynamicTokens(obj.text, fieldCtx)}
                        </div>
                      </div>
                    )
                  )}

                  {obj.type === 'barcode' && (
                    <LiveBarcode
                      value={resolveDynamicTokens(obj.barcodeValue || '123456789012', fieldCtx)}
                      format={obj.barcodeFormat || 'CODE128'}
                      lineColor={obj.barcodeLineColor || '#000000'}
                      background={obj.barcodeBackground || '#ffffff'}
                      displayValue={obj.showBarcodeText ?? true}
                      fontSizePt={obj.barcodeFontSizePt || 9}
                      fontFamily={obj.fontFamily || doc.detectedFonts?.[0] || 'Arial'}
                      pxPerMm={pxPerMm}
                    />
                  )}

                  {obj.type === 'qrcode' && (
                    <LiveQrCode
                      value={resolveDynamicTokens(obj.qrValue || 'MK-TENDER', fieldCtx)}
                      errorCorrection={obj.qrErrorCorrection || 'M'}
                      foreground={obj.qrForeground || '#000000'}
                      background={obj.qrBackground || '#ffffff'}
                      margin={obj.qrMargin ?? 1}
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

                  {obj.type === 'image' && (
                    <div
                      className="w-full h-full overflow-hidden flex items-center justify-center"
                      style={{
                        borderRadius: `${(obj.borderRadiusMm ?? 0) * pxPerMm}px`,
                      }}
                    >
                      {obj.imageSrc ? (
                        <img
                          src={obj.imageSrc}
                          alt={obj.name}
                          draggable={false}
                          className="w-full h-full pointer-events-none select-none"
                          style={{ objectFit: obj.imageFit || 'contain' }}
                        />
                      ) : (
                        <div className="w-full h-full border border-dashed border-slate-400 bg-slate-50 flex items-center justify-center text-[10px] text-slate-400">
                          صورة
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Selection Bounding Box & Resize/Rotate Handles */}
                {isSelected && !isEditing && (
                  <>
                    <div
                      className={`absolute -inset-px pointer-events-none border ${
                        obj.locked ? 'border-slate-500 border-dashed' : 'border-amber-500'
                      }`}
                    />
                    {!obj.locked && (
                      <>
                        {/* Rotate Handle */}
                        <button
                          type="button"
                          title="تدوير العنصر"
                          onPointerDown={(e) => startRotate(e, obj)}
                          className="absolute -top-7 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-amber-500 text-white shadow flex items-center justify-center cursor-grab active:cursor-grabbing hover:bg-amber-600"
                        >
                          <RotateCw className="w-3 h-3" />
                        </button>
                        <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-px h-2 bg-amber-500 pointer-events-none" />

                        {/* 8 Resize Handles */}
                        {[
                          { h: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                          { h: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                          { h: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                          { h: 'e', cls: 'top-1/2 -translate-y-1/2 -right-1.5 cursor-ew-resize' },
                          { h: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                          { h: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                          { h: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                          { h: 'w', cls: 'top-1/2 -translate-y-1/2 -left-1.5 cursor-ew-resize' },
                        ].map(({ h, cls }) => (
                          <div
                            key={h}
                            onPointerDown={(e) => startResize(e, obj, h)}
                            className={`absolute w-2.5 h-2.5 bg-white border-2 border-amber-500 rounded-[2px] ${cls}`}
                          />
                        ))}
                      </>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Bottom Physical Dimension Caption */}
        <div
          className="mt-3 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400"
          dir="rtl"
        >
          <span>
            {doc.widthMm} × {doc.heightMm} مم · {doc.dpi} DPI
          </span>
          {cursorMm && (
            <span dir="ltr">
              X: {cursorMm.x}mm · Y: {cursorMm.y}mm
            </span>
          )}
        </div>
      </div>

      {/* Authentic BarTender Right-Click Context Menu */}
      {contextMenu &&
        (() => {
          const ctxObj = doc.objects.find((o) => o.id === contextMenu.objId);
          if (!ctxObj) return null;
          return (
            <div
              dir="rtl"
              onMouseDown={(e) => e.stopPropagation()}
              className="fixed z-50 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl py-1.5 text-xs"
              style={{ left: contextMenu.x, top: contextMenu.y }}
            >
              {(ctxObj.type === 'text' || ctxObj.type === 'barcode' || ctxObj.type === 'qrcode') &&
                !ctxObj.locked && (
                  <button
                    type="button"
                    onClick={() => {
                      beginEdit(ctxObj.id);
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-amber-50 dark:hover:bg-amber-500/10 flex items-center gap-2 text-slate-900 dark:text-slate-100 font-semibold"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-amber-600" />
                    <span>تحرير المحتوى (Enter)</span>
                  </button>
                )}
              {ctxObj.originalCropSrc && !ctxObj.isPristineOriginal && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateObject(ctxObj.id, { isPristineOriginal: true }, true);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-2 text-right hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-amber-700 dark:text-amber-400"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>استعادة الشكل الأصلي للحقل</span>
                </button>
              )}
              {onDuplicateObject && (
                <button
                  type="button"
                  onClick={() => {
                    onDuplicateObject(ctxObj.id);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-2 text-right hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                >
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>تكرار العنصر (Ctrl+D)</span>
                </button>
              )}
              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              <button
                type="button"
                onClick={() => {
                  onUpdateObject(
                    ctxObj.id,
                    { xMm: Number(((doc.widthMm - ctxObj.widthMm) / 2).toFixed(1)) },
                    true
                  );
                  setContextMenu(null);
                }}
                className="w-full px-3 py-2 text-right hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
              >
                <AlignHorizontalJustifyCenter className="w-3.5 h-3.5 text-slate-500" />
                <span>توسيط أفقي بالتسمية</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateObject(
                    ctxObj.id,
                    { yMm: Number(((doc.heightMm - ctxObj.heightMm) / 2).toFixed(1)) },
                    true
                  );
                  setContextMenu(null);
                }}
                className="w-full px-3 py-2 text-right hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
              >
                <AlignVerticalJustifyCenter className="w-3.5 h-3.5 text-slate-500" />
                <span>توسيط عمودي بالتسمية</span>
              </button>
              {onMoveLayer && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onMoveLayer(ctxObj.id, 'up');
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                  >
                    <ArrowUp className="w-3.5 h-3.5 text-slate-500" />
                    <span>إحضار للأمام</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onMoveLayer(ctxObj.id, 'down');
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
                  >
                    <ArrowDown className="w-3.5 h-3.5 text-slate-500" />
                    <span>إرسال للخلف</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  onUpdateObject(ctxObj.id, { locked: !ctxObj.locked }, true);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-2 text-right hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
              >
                {ctxObj.locked ? (
                  <Unlock className="w-3.5 h-3.5 text-amber-600" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>{ctxObj.locked ? 'فك قفل العنصر' : 'قفل العنصر'}</span>
              </button>
              {onDeleteObject && (
                <>
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteObject(ctxObj.id);
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-red-50 dark:hover:bg-red-900/30 flex items-center gap-2 text-red-600 font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف العنصر (Delete)</span>
                  </button>
                </>
              )}
            </div>
          );
        })()}
    </div>
  );
};
