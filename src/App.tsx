import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignHorizontalJustifyCenter,
  AlignVerticalJustifyCenter,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Copy,
  Crosshair,
  Download,
  Eye,
  FileCode2,
  FileImage,
  FilePlus2,
  FileUp,
  Grid,
  Layers,
  Loader2,
  Magnet,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Phone,
  Printer,
  Redo2,
  Ruler,
  Save,
  Scan,
  Sparkles,
  Sun,
  Trash2,
  Undo2,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BtwInspectionResult,
  DetectedVisualRegion,
  DynamicFieldContext,
  ExtractedTextObject,
  LabelDocument,
  LabelObject,
  LabelObjectType,
  WorkspaceTab,
} from './types/label';
import { BUILT_IN_TEMPLATES } from './data/templates';
import { createDefaultFieldContext } from './lib/dynamicFields';
import { buildEditableDocumentFromInspection, parseBtwFile } from './lib/btwParser';
import {
  captureFieldCropsAndMetrics,
  detectRegionAroundPoint,
  eraseRegionsFromArtwork,
  estimateFittedFontSizePt,
  inspectAreaForBarcodeOrQr,
  measureTextWidthMm,
} from './lib/labelVision';
import { guessBarcodeFormatFromValue, recognizeSingleFieldCrop } from './lib/labelOcr';
import {
  exportBarTender2016UpdaterVbs,
  exportToBtxmlFile,
  exportToMkProjectFile,
  exportToPngFile,
  exportToSvgFile,
} from './lib/btwExporter';
import { MkBrandMark } from './components/MkBrandMark';
import { LabelCanvas } from './components/LabelCanvas';
import { ToolboxSidebar } from './components/ToolboxSidebar';
import { PropertiesPanel } from './components/PropertiesPanel';
import { BtwInspector } from './components/BtwInspector';
import { TemplatesGallery } from './components/TemplatesGallery';
import { PrintStudio } from './components/PrintStudio';
import { ExportModal } from './components/ExportModal';

const STORAGE_DESIGNS_KEY = 'mk_bartender_saved_designs_v1';
const STORAGE_THEME_KEY = 'mk_bartender_theme_v1';

function cloneDoc(doc: LabelDocument): LabelDocument {
  return JSON.parse(JSON.stringify(doc));
}

function createBlankDocument(): LabelDocument {
  return {
    id: `doc-${Date.now()}`,
    name: 'MK_Tender_Label',
    widthMm: 100,
    heightMm: 60,
    cornerRadiusMm: 2,
    marginMm: 2,
    backgroundColor: '#ffffff',
    dpi: 300,
    metadata: {
      title: 'تسمية جديدة',
      author: 'MK Tender',
      company: 'MK Industrial Systems',
      lastModifiedBy: 'MK Tender',
      printer: 'Zebra ZT411 (300 dpi)',
      version: '2024.1',
      description: 'تصميم جديد من برنامج MK Tender',
    },
    objects: [],
    updatedAt: new Date().toISOString(),
  };
}

export function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('designer');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [doc, setDoc] = useState<LabelDocument>(() =>
    cloneDoc(BUILT_IN_TEMPLATES[0].document)
  );
  const [history, setHistory] = useState<LabelDocument[]>([]);
  const [future, setFuture] = useState<LabelDocument[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1.15);
  const [showGrid, setShowGrid] = useState(true);
  const [showRulers, setShowRulers] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [patchMode, setPatchMode] = useState(false);
  const [showOriginalPreview, setShowOriginalPreview] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [autoEditId, setAutoEditId] = useState<string | null>(null);

  const [fieldCtx, setFieldCtx] = useState<DynamicFieldContext>(() =>
    createDefaultFieldContext('MK Industrial Systems')
  );

  const [savedDesigns, setSavedDesigns] = useState<LabelDocument[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_DESIGNS_KEY);
      return raw ? (JSON.parse(raw) as LabelDocument[]) : [];
    } catch {
      return [];
    }
  });

  const [inspectionResult, setInspectionResult] = useState<BtwInspectionResult | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [toast, setToast] = useState<{ msg: string; kind: 'success' | 'error' | 'info' } | null>(
    null
  );

  const quickOpenBtwRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const docRef = useRef<LabelDocument>(doc);
  docRef.current = doc;
  const erasingIdsRef = useRef<Set<string>>(new Set());
  const eraseQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestArtworkRef = useRef<{ docId: string; src: string } | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [exportMenuOpen]);

  const notify = useCallback((msg: string, kind: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, kind });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const commitChange = useCallback(
    (updater: (prev: LabelDocument) => LabelDocument) => {
      setDoc((prev) => {
        setHistory((h) => [...h.slice(-29), cloneDoc(prev)]);
        setFuture([]);
        return updater(prev);
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    latestArtworkRef.current = null;
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [cloneDoc(doc), ...f.slice(0, 29)]);
      setDoc(previous);
      return h.slice(0, -1);
    });
  }, [doc]);

  const handleRedo = useCallback(() => {
    latestArtworkRef.current = null;
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-29), cloneDoc(doc)]);
      setDoc(next);
      return f.slice(1);
    });
  }, [doc]);

  // Lazily erase ONLY the specific untouched field(s) that the user moves, edits, or deletes
  // out of baseArtworkSrc, keeping everything else 100% untouched (0.00% initial diff!)
  const lazilyEraseObjectsFromBase = useCallback((targets: LabelObject[]) => {
    const eligible = targets.filter(
      (t) => t.erasedFromBase === false && t.origRectMm && !erasingIdsRef.current.has(t.id)
    );
    if (eligible.length === 0) return;

    eligible.forEach((t) => erasingIdsRef.current.add(t.id));
    const targetDocId = docRef.current.id;
    const idSet = new Set(eligible.map((t) => t.id));

    eraseQueueRef.current = eraseQueueRef.current
      .then(async () => {
        const current = docRef.current;
        if (current.id !== targetDocId) return;
        const baseSrc =
          latestArtworkRef.current && latestArtworkRef.current.docId === current.id
            ? latestArtworkRef.current.src
            : current.baseArtworkSrc;
        if (!baseSrc) return;

        const erased = await eraseRegionsFromArtwork(
          baseSrc,
          current.widthMm,
          current.heightMm,
          eligible.map((t) => ({
            xMm: t.origRectMm!.xMm,
            yMm: t.origRectMm!.yMm,
            widthMm: t.origRectMm!.widthMm,
            heightMm: t.origRectMm!.heightMm,
          }))
        );
        if (!erased) return;

        latestArtworkRef.current = { docId: current.id, src: erased.cleanedDataUrl };
        setDoc((prev) => {
          if (prev.id !== targetDocId) return prev;
          return {
            ...prev,
            baseArtworkSrc: erased.cleanedDataUrl,
            objects: prev.objects.map((o) =>
              idSet.has(o.id) ? { ...o, erasedFromBase: true } : o
            ),
          };
        });
      })
      .finally(() => {
        eligible.forEach((t) => erasingIdsRef.current.delete(t.id));
      });
  }, []);

  const handleBeginEditObject = useCallback(
    (id: string) => {
      const target = docRef.current.objects.find((o) => o.id === id);
      if (target && target.erasedFromBase === false && target.origRectMm) {
        lazilyEraseObjectsFromBase([target]);
      }
    },
    [lazilyEraseObjectsFromBase]
  );

  const handleUpdateObject = useCallback(
    (id: string, patch: Partial<LabelObject>, commitHistory = true) => {
      // Content or visual-style edits automatically switch a pristine BTW field to live vector mode,
      // while geometry-only changes (move/resize/rotate/lock/visible) preserve 100% pixel-exact original look!
      const contentOrStyleKeys: (keyof LabelObject)[] = [
        'text',
        'fontFamily',
        'fontSizePt',
        'fontWeight',
        'italic',
        'underline',
        'color',
        'backgroundColor',
        'borderColor',
        'borderWidthMm',
        'align',
        'direction',
        'barcodeValue',
        'barcodeFormat',
        'barcodeLineColor',
        'barcodeBackground',
        'showBarcodeText',
        'barcodeFontSizePt',
        'qrValue',
        'qrErrorCorrection',
        'qrForeground',
        'qrBackground',
        'qrMargin',
      ];
      const geometryOrVisKeys: (keyof LabelObject)[] = [
        'xMm',
        'yMm',
        'widthMm',
        'heightMm',
        'rotation',
        'opacity',
        'visible',
      ];
      const touchesContentOrStyle = contentOrStyleKeys.some((k) => k in patch);
      const touchesGeometryOrVis = geometryOrVisKeys.some((k) => k in patch);

      const currentDoc = docRef.current;
      const currentTarget = currentDoc.objects.find((o) => o.id === id);

      // Lazily erase this field from the base artwork the very first time it is edited, moved, resized, hidden, or rotated
      if ((touchesContentOrStyle || touchesGeometryOrVis) && currentTarget) {
        if (currentTarget.erasedFromBase === false && currentTarget.origRectMm) {
          lazilyEraseObjectsFromBase([currentTarget]);
        }
      }

      // Auto-expand single-line text box width when typing longer text so characters NEVER clip!
      // Anchors right edge for RTL/right, left edge for LTR/left, or center for centered text,
      // without touching origRectMm.
      let computedPatch: Partial<LabelObject> = patch;
      if (
        currentTarget &&
        currentTarget.type === 'text' &&
        typeof patch.text === 'string' &&
        !patch.text.includes('\n') &&
        patch.widthMm === undefined
      ) {
        const nextFont = patch.fontFamily ?? currentTarget.fontFamily ?? 'Arial';
        const nextWeight = patch.fontWeight ?? currentTarget.fontWeight ?? '400';
        const nextSizePt = patch.fontSizePt ?? currentTarget.fontSizePt ?? 10;
        const nextItalic = patch.italic ?? currentTarget.italic ?? false;
        const neededW = measureTextWidthMm(
          patch.text,
          nextFont,
          nextWeight,
          nextSizePt,
          nextItalic
        );
        if (neededW > currentTarget.widthMm) {
          const maxLabelW = Math.max(4, currentDoc.widthMm - 1);
          const nextW = Number(Math.min(maxLabelW, neededW).toFixed(2));
          const align = patch.align ?? currentTarget.align ?? 'right';
          let nextX = currentTarget.xMm;
          if (align === 'right') {
            const rightEdge = currentTarget.xMm + currentTarget.widthMm;
            nextX = rightEdge - nextW;
          } else if (align === 'center') {
            const centerX = currentTarget.xMm + currentTarget.widthMm / 2;
            nextX = centerX - nextW / 2;
          }
          nextX = Number(Math.max(0.5, Math.min(currentDoc.widthMm - 0.5 - nextW, nextX)).toFixed(2));
          computedPatch = {
            ...patch,
            widthMm: nextW,
            xMm: nextX,
          };
        }
      }

      const effectivePatch: Partial<LabelObject> =
        touchesContentOrStyle && computedPatch.isPristineOriginal === undefined
          ? { ...computedPatch, isPristineOriginal: false }
          : computedPatch;

      if (commitHistory) {
        commitChange((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          objects: prev.objects.map((o) => (o.id === id ? { ...o, ...effectivePatch } : o)),
        }));
      } else {
        setDoc((prev) => ({
          ...prev,
          objects: prev.objects.map((o) => (o.id === id ? { ...o, ...effectivePatch } : o)),
        }));
      }
    },
    [commitChange, lazilyEraseObjectsFromBase]
  );

  const handleApplyFontToAll = useCallback(
    (fontFamily: string) => {
      const textTargets = docRef.current.objects.filter((o) => o.type === 'text');
      if (textTargets.length === 0) return;
      const untouched = textTargets.filter((o) => o.erasedFromBase === false && o.origRectMm);
      if (untouched.length > 0) {
        lazilyEraseObjectsFromBase(untouched);
      }
      commitChange((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        objects: prev.objects.map((o) =>
          o.type === 'text' ? { ...o, fontFamily, isPristineOriginal: false } : o
        ),
      }));
      notify(`تم تطبيق خط «${fontFamily}» على جميع النصوص (${textTargets.length})`, 'success');
    },
    [commitChange, lazilyEraseObjectsFromBase, notify]
  );

  const handleAddObject = useCallback(
    (type: LabelObjectType, preset?: Partial<LabelObject>) => {
      const id = `obj-${type}-${Date.now()}`;
      const cx = Math.max(4, Math.round(doc.widthMm / 2 - 20));
      const cy = Math.max(4, Math.round(doc.heightMm / 2 - 8));

      const defaults: Record<LabelObjectType, LabelObject> = {
        text: {
          id,
          name: 'نص جديد',
          type: 'text',
          xMm: cx,
          yMm: cy,
          widthMm: 45,
          heightMm: 9,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          text: 'نص الملصق — MK Tender',
          fontFamily: doc.baseArtworkSrc ? doc.detectedFonts?.[0] || 'Arial' : 'Cairo',
          fontSizePt: 10,
          fontWeight: '700',
          italic: false,
          underline: false,
          color: '#0f172a',
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          borderWidthMm: 0,
          paddingMm: 0.5,
          align: 'right',
          direction: 'rtl',
        },
        barcode: {
          id,
          name: 'باركود 1D',
          type: 'barcode',
          xMm: Math.max(4, Math.round(doc.widthMm / 2 - 28)),
          yMm: Math.max(4, Math.round(doc.heightMm / 2 - 9)),
          widthMm: 56,
          heightMm: 18,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          barcodeFormat: 'CODE128',
          barcodeValue: '{{SERIAL}}',
          showBarcodeText: true,
          barcodeLineColor: '#000000',
          barcodeBackground: '#ffffff',
          barcodeFontSizePt: 9,
        },
        qrcode: {
          id,
          name: 'رمز QR',
          type: 'qrcode',
          xMm: Math.max(4, Math.round(doc.widthMm / 2 - 10)),
          yMm: Math.max(4, Math.round(doc.heightMm / 2 - 10)),
          widthMm: 20,
          heightMm: 20,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          qrValue: 'MK-LABEL|{{SERIAL}}|{{DATE}}',
          qrErrorCorrection: 'M',
          qrForeground: '#000000',
          qrBackground: '#ffffff',
          qrMargin: 1,
        },
        rect: {
          id,
          name: 'مستطيل',
          type: 'rect',
          xMm: cx,
          yMm: cy,
          widthMm: 35,
          heightMm: 18,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          fillColor: 'transparent',
          strokeColor: '#0f172a',
          strokeWidthMm: 0.5,
          strokeStyle: 'solid',
          borderRadiusMm: 1.5,
        },
        ellipse: {
          id,
          name: 'دائرة',
          type: 'ellipse',
          xMm: cx,
          yMm: cy,
          widthMm: 18,
          heightMm: 18,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          fillColor: 'transparent',
          strokeColor: '#0f172a',
          strokeWidthMm: 0.5,
          strokeStyle: 'solid',
        },
        line: {
          id,
          name: 'خط فاصل',
          type: 'line',
          xMm: 5,
          yMm: Math.round(doc.heightMm / 2),
          widthMm: Math.max(20, doc.widthMm - 10),
          heightMm: 2,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          strokeColor: '#0f172a',
          strokeWidthMm: 0.5,
          strokeStyle: 'solid',
        },
        image: {
          id,
          name: 'صورة مضمنة',
          type: 'image',
          xMm: cx,
          yMm: cy,
          widthMm: 24,
          heightMm: 24,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          imageSrc: '',
          imageFit: 'contain',
          borderRadiusMm: 0,
        },
      };

      const nextObj: LabelObject = { ...defaults[type], ...preset, id };
      commitChange((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        objects: [...prev.objects, nextObj],
      }));
      setSelectedId(id);
    },
    [commitChange, doc.widthMm, doc.heightMm, doc.baseArtworkSrc, doc.detectedFonts]
  );

  const handleDuplicate = useCallback(
    (id: string) => {
      const target = doc.objects.find((o) => o.id === id);
      if (!target) return;
      const copy: LabelObject = {
        ...cloneDoc({ ...doc, objects: [target] }).objects[0],
        id: `obj-${target.type}-${Date.now()}`,
        name: `${target.name} (نسخة)`,
        xMm: Number((target.xMm + 3).toFixed(1)),
        yMm: Number((target.yMm + 3).toFixed(1)),
        locked: false,
        erasedFromBase: true,
        origRectMm: undefined,
      };
      commitChange((prev) => ({
        ...prev,
        objects: [...prev.objects, copy],
      }));
      setSelectedId(copy.id);
    },
    [commitChange, doc]
  );

  const handleDelete = useCallback(
    (id: string) => {
      const target = docRef.current.objects.find((o) => o.id === id);
      if (target && target.erasedFromBase === false && target.origRectMm) {
        lazilyEraseObjectsFromBase([target]);
      }
      commitChange((prev) => ({
        ...prev,
        objects: prev.objects.filter((o) => o.id !== id),
      }));
      if (selectedId === id) setSelectedId(null);
    },
    [commitChange, lazilyEraseObjectsFromBase, selectedId]
  );

  const handleMoveLayer = useCallback(
    (id: string, dir: 'up' | 'down') => {
      commitChange((prev) => {
        const idx = prev.objects.findIndex((o) => o.id === id);
        if (idx === -1) return prev;
        const swapWith = dir === 'up' ? idx + 1 : idx - 1;
        if (swapWith < 0 || swapWith >= prev.objects.length) return prev;
        const next = [...prev.objects];
        [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
        return { ...prev, objects: next };
      });
    },
    [commitChange]
  );

  // Keyboard shortcuts for Designer
  useEffect(() => {
    if (activeTab !== 'designer') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedId) {
        e.preventDefault();
        handleDuplicate(selectedId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        handleDelete(selectedId);
      } else if ((e.key === 'Enter' || e.key === 'F2') && selectedId) {
        const obj = doc.objects.find((o) => o.id === selectedId);
        if (obj && !obj.locked && (obj.type === 'text' || obj.type === 'barcode' || obj.type === 'qrcode')) {
          e.preventDefault();
          setAutoEditId(selectedId);
        }
      } else if (
        selectedId &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      ) {
        const obj = doc.objects.find((o) => o.id === selectedId);
        if (!obj || obj.locked) return;
        e.preventDefault();
        const delta = e.shiftKey ? 2 : 0.5;
        const patch: Partial<LabelObject> = {};
        if (e.key === 'ArrowUp') patch.yMm = Number((obj.yMm - delta).toFixed(1));
        if (e.key === 'ArrowDown') patch.yMm = Number((obj.yMm + delta).toFixed(1));
        if (e.key === 'ArrowLeft') patch.xMm = Number((obj.xMm - delta).toFixed(1));
        if (e.key === 'ArrowRight') patch.xMm = Number((obj.xMm + delta).toFixed(1));
        handleUpdateObject(selectedId, patch, true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    selectedId,
    doc.objects,
    handleUndo,
    handleRedo,
    handleDuplicate,
    handleDelete,
    handleUpdateObject,
  ]);

  const handleSaveToLocal = () => {
    const updated: LabelDocument = {
      ...cloneDoc(doc),
      updatedAt: new Date().toISOString(),
    };
    const nextList = [updated, ...savedDesigns.filter((d) => d.id !== updated.id)].slice(0, 24);
    setSavedDesigns(nextList);
    try {
      localStorage.setItem(STORAGE_DESIGNS_KEY, JSON.stringify(nextList));
      notify(`تم حفظ التصميم «${updated.name}» بنجاح`, 'success');
    } catch {
      notify('تعذر الحفظ المحلي بسبب حجم الصور الكبير', 'error');
    }
  };

  const openInspectionDirectlyInDesigner = useCallback(
    async (res: BtwInspectionResult) => {
      latestArtworkRef.current = null;
      erasingIdsRef.current.clear();
      const editableDoc = await buildEditableDocumentFromInspection(res);
      setDoc(editableDoc);
      setHistory([]);
      setFuture([]);
      setPatchMode(false);
      setShowOriginalPreview(false);
      const firstEditable = editableDoc.objects.find(
        (o) => o.type === 'text' || o.type === 'barcode' || o.type === 'qrcode'
      );
      setSelectedId(firstEditable ? firstEditable.id : null);
      setActiveTab('designer');
      notify(
        res.embeddedProject
          ? `تم فتح مشروع MK Tender «${editableDoc.name}» بكامل عناصره`
          : editableDoc.objects.length > 0
            ? `تم فتح التصميم مطابقاً للأصل بنسبة 100% مع ${editableDoc.objects.length} حقل حي — انقر لتحريك أي حقل أو انقر مرتين لتعديله مباشرة`
            : `تم فتح «${res.fileName}» — استخدم «فصل حقل بالسحب» لتعديل أي منطقة`,
        'success'
      );
    },
    [notify]
  );

  const handleInspectBtwFile = async (file: File, openDirectlyInDesigner = false) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.btw') && !lower.endsWith('.mkbtw')) {
      notify('الرجاء اختيار ملف بامتداد .btw أو .mkbtw فقط', 'error');
      return;
    }
    setInspectLoading(true);
    try {
      const parsed = await parseBtwFile(file);
      setInspectionResult(parsed);
      if (openDirectlyInDesigner) {
        await openInspectionDirectlyInDesigner(parsed);
      } else {
        setActiveTab('inspector');
        notify(
          `تم تحليل ${file.name} — ${parsed.visualRegions.length} حقل قابل للتعديل المباشر`,
          'success'
        );
      }
    } catch (err) {
      notify(
        `فشل تحليل الملف: ${err instanceof Error ? err.message : 'خطأ غير متوقع'}`,
        'error'
      );
    } finally {
      setInspectLoading(false);
    }
  };

  const handleExportBarTenderVbs = () => {
    setExportMenuOpen(false);
    try {
      const res = exportBarTender2016UpdaterVbs(doc, fieldCtx);
      setExportModalOpen(false);
      notify(
        `تم تحميل ${res.filename} (${res.changeCount} تعديل) — انقر عليه مرتين على Windows لحفظ .btw أصلي عبر BarTender 2016 R8`,
        'success'
      );
    } catch (err) {
      notify(
        `فشل إنشاء أداة تحديث BarTender: ${err instanceof Error ? err.message : 'خطأ'}`,
        'error'
      );
    }
  };

  const handleExportMkProject = async () => {
    setExporting(true);
    setExportMenuOpen(false);
    try {
      const res = await exportToMkProjectFile(doc, fieldCtx);
      setExportModalOpen(false);
      notify(
        `تم حفظ مشروع MK Tender (${res.filename} · ${(res.sizeBytes / 1024).toFixed(1)} KB) للفتح والتعديل لاحقاً`,
        'success'
      );
    } catch (err) {
      notify(
        `فشل حفظ ملف المشروع: ${err instanceof Error ? err.message : 'خطأ'}`,
        'error'
      );
    } finally {
      setExporting(false);
    }
  };

  const handleExportPng = async () => {
    setExportMenuOpen(false);
    try {
      const filename = await exportToPngFile(doc, fieldCtx);
      notify(`تم تحميل الصورة بدقة ${doc.dpi} DPI (${filename})`, 'success');
    } catch {
      notify('تعذر تصدير الصورة', 'error');
    }
  };

  const handleExportSvg = async () => {
    setExportMenuOpen(false);
    try {
      const filename = await exportToSvgFile(doc, fieldCtx);
      notify(`تم تصدير ملف المتجهات ${filename}`, 'success');
    } catch {
      notify('تعذر تصدير SVG', 'error');
    }
  };

  const handleExportBtxml = () => {
    setExportMenuOpen(false);
    const filename = exportToBtxmlFile(doc, fieldCtx);
    notify(`تم تصدير سكريبت أتمتة BarTender (${filename})`, 'success');
  };

  // Extract a clicked detected visual region directly out of the BTW artwork (erasing the old pixels cleanly!)
  // and replace it with a real transparent editable field that immediately enters inline editing mode.
  const handleActivateRegion = useCallback(
    async (region: DetectedVisualRegion) => {
      const id = `edit-${region.kind}-${Date.now()}`;
      let cleanedArtwork = doc.baseArtworkSrc;
      let cropSrc: string | undefined;
      let sampledBg = region.sampledBgColor || '#ffffff';
      let sampledInk = region.sampledInkColor || '#0f172a';

      if (doc.baseArtworkSrc) {
        const erased = await eraseRegionsFromArtwork(
          doc.baseArtworkSrc,
          doc.widthMm,
          doc.heightMm,
          [
            {
              xMm: region.xMm,
              yMm: region.yMm,
              widthMm: region.widthMm,
              heightMm: region.heightMm,
              fallbackBg: sampledBg,
            },
          ]
        );
        if (erased && erased.items[0]) {
          cleanedArtwork = erased.cleanedDataUrl;
          cropSrc = erased.items[0].cropDataUrl;
          sampledBg = erased.items[0].bgColor;
          sampledInk = erased.items[0].inkColor;
        }
      }

      let newObj: LabelObject;
      if (region.kind === 'barcode') {
        newObj = {
          id,
          name: 'باركود معدّل',
          type: 'barcode',
          xMm: region.xMm,
          yMm: region.yMm,
          widthMm: region.widthMm,
          heightMm: region.heightMm,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          barcodeFormat: region.suggestedBarcodeFormat || 'CODE128',
          barcodeValue: region.suggestedText || '{{SERIAL}}',
          showBarcodeText: true,
          barcodeLineColor: '#000000',
          barcodeBackground: sampledBg,
          barcodeFontSizePt: 9,
          originalCropSrc: cropSrc,
        };
      } else if (region.kind === 'qrcode') {
        newObj = {
          id,
          name: 'رمز QR معدّل',
          type: 'qrcode',
          xMm: region.xMm,
          yMm: region.yMm,
          widthMm: region.widthMm,
          heightMm: region.heightMm,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          qrValue: region.suggestedText || 'MK-STUDIO',
          qrErrorCorrection: 'M',
          qrForeground: '#000000',
          qrBackground: sampledBg,
          qrMargin: 1,
          originalCropSrc: cropSrc,
        };
      } else {
        const defaultTxt = region.suggestedText || 'اكتب النص الجديد هنا';
        const isAr = /[\u0600-\u06FF]/.test(defaultTxt);
        newObj = {
          id,
          name: 'حقل نص',
          type: 'text',
          xMm: region.xMm,
          yMm: region.yMm,
          widthMm: region.widthMm,
          heightMm: region.heightMm,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          text: defaultTxt,
          fontFamily: doc.detectedFonts?.[0] || 'Arial',
          fontSizePt: region.estimatedFontSizePt || 10,
          fontWeight: '700',
          italic: false,
          underline: false,
          color: sampledInk,
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          borderWidthMm: 0,
          paddingMm: 0.25,
          align: isAr ? 'right' : 'left',
          direction: isAr ? 'rtl' : 'ltr',
          originalCropSrc: cropSrc,
        };
      }

      commitChange((prev) => ({
        ...prev,
        baseArtworkSrc: cleanedArtwork,
        updatedAt: new Date().toISOString(),
        objects: [...prev.objects, newObj],
        detectedRegions: prev.detectedRegions?.map((r) =>
          r.id === region.id ? { ...r, converted: true } : r
        ),
      }));
      setSelectedId(id);
      setAutoEditId(id);
      notify('تم فك الحقل الأصلي بنجاح — اكتب التعديل مباشرة أو حرّكه بحرية', 'success');
    },
    [commitChange, doc.baseArtworkSrc, doc.detectedFonts, doc.widthMm, doc.heightMm, notify]
  );

  // Extract ALL remaining detected regions from the BTW artwork into real independent editable objects in 1 click
  const handleExtractAllRegions = useCallback(async () => {
    const remaining = (doc.detectedRegions || []).filter((r) => !r.converted);
    if (remaining.length === 0) return;

    let cleanedArtwork = doc.baseArtworkSrc;
    let erasedItems: { cropDataUrl: string; bgColor: string; inkColor: string }[] = [];

    if (doc.baseArtworkSrc) {
      const erased = await eraseRegionsFromArtwork(
        doc.baseArtworkSrc,
        doc.widthMm,
        doc.heightMm,
        remaining.map((r) => ({
          xMm: r.xMm,
          yMm: r.yMm,
          widthMm: r.widthMm,
          heightMm: r.heightMm,
          fallbackBg: r.sampledBgColor,
        }))
      );
      if (erased) {
        cleanedArtwork = erased.cleanedDataUrl;
        erasedItems = erased.items;
      }
    }

    const baseTs = Date.now();
    const newObjects: LabelObject[] = remaining.map((region, idx) => {
      const id = `edit-${region.kind}-${baseTs}-${idx}`;
      const info = erasedItems[idx];
      const bg = info?.bgColor || region.sampledBgColor || '#ffffff';
      const ink = info?.inkColor || region.sampledInkColor || '#0f172a';
      const crop = info?.cropDataUrl;

      if (region.kind === 'barcode') {
        return {
          id,
          name: `باركود ${idx + 1}`,
          type: 'barcode',
          xMm: region.xMm,
          yMm: region.yMm,
          widthMm: region.widthMm,
          heightMm: region.heightMm,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          barcodeFormat: region.suggestedBarcodeFormat || 'CODE128',
          barcodeValue: region.suggestedText || '{{SERIAL}}',
          showBarcodeText: true,
          barcodeLineColor: '#000000',
          barcodeBackground: bg,
          barcodeFontSizePt: 9,
          originalCropSrc: crop,
        };
      }
      if (region.kind === 'qrcode') {
        return {
          id,
          name: `رمز QR ${idx + 1}`,
          type: 'qrcode',
          xMm: region.xMm,
          yMm: region.yMm,
          widthMm: region.widthMm,
          heightMm: region.heightMm,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          qrValue: region.suggestedText || 'MK-STUDIO',
          qrErrorCorrection: 'M',
          qrForeground: '#000000',
          qrBackground: bg,
          qrMargin: 1,
          originalCropSrc: crop,
        };
      }
      const txt = region.suggestedText || `حقل ${idx + 1}`;
      const isAr = /[\u0600-\u06FF]/.test(txt);
      return {
        id,
        name: `حقل ${idx + 1}`,
        type: 'text',
        xMm: region.xMm,
        yMm: region.yMm,
        widthMm: region.widthMm,
        heightMm: region.heightMm,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        text: txt,
        fontFamily: doc.detectedFonts?.[0] || 'Arial',
        fontSizePt: region.estimatedFontSizePt || 10,
        fontWeight: '700',
        italic: false,
        underline: false,
        color: ink,
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        borderWidthMm: 0,
        paddingMm: 0.25,
        align: isAr ? 'right' : 'left',
        direction: isAr ? 'rtl' : 'ltr',
        originalCropSrc: crop,
      };
    });

    commitChange((prev) => ({
      ...prev,
      baseArtworkSrc: cleanedArtwork,
      updatedAt: new Date().toISOString(),
      objects: [...prev.objects, ...newObjects],
      detectedRegions: prev.detectedRegions?.map((r) => ({ ...r, converted: true })),
    }));
    if (newObjects[0]) {
      setSelectedId(newObjects[0].id);
    }
    notify(`تم فصل ${newObjects.length} حقل إلى عناصر مستقلة قابلة للتعديل والتحريك والحذف`, 'success');
  }, [commitChange, doc.baseArtworkSrc, doc.detectedFonts, doc.detectedRegions, doc.widthMm, doc.heightMm, notify]);

  // Drag-select any custom area on the BTW design to cleanly erase it from background & convert into a live editable field
  const handleCreatePatchArea = useCallback(
    async (area: { xMm: number; yMm: number; widthMm: number; heightMm: number }) => {
      const id = `patch-${Date.now()}`;
      const docFonts = doc.detectedFonts || [];
      const docFont =
        docFonts[0] || doc.objects.find((o) => o.type === 'text' && o.fontFamily)?.fontFamily || 'Arial';
      const activeBase =
        latestArtworkRef.current && latestArtworkRef.current.docId === doc.id
          ? latestArtworkRef.current.src
          : doc.baseArtworkSrc;
      let cleanedArtwork = activeBase;
      let cropSrc: string | undefined;
      let sampledBg = '#ffffff';
      let sampledInk = '#000000';
      let detectedFont = docFont;
      let detectedWeight: '400' | '700' = '400';
      let detectedAlign: 'right' | 'center' | 'left' | undefined;

      // Detect if the dragged area is a QR code or 1D Barcode before erasing!
      const areaKind = activeBase
        ? await inspectAreaForBarcodeOrQr(activeBase, doc.widthMm, doc.heightMm, area)
        : { kind: 'text' as const };

      if (activeBase) {
        const erased = await eraseRegionsFromArtwork(
          activeBase,
          doc.widthMm,
          doc.heightMm,
          [area]
        );
        if (erased && erased.items[0]) {
          cleanedArtwork = erased.cleanedDataUrl;
          latestArtworkRef.current = { docId: doc.id, src: cleanedArtwork };
          cropSrc = erased.items[0].cropDataUrl;
          sampledBg = erased.items[0].bgColor;
          sampledInk = erased.items[0].inkColor;
          detectedFont = erased.items[0].fontFamily || docFont;
          detectedWeight = erased.items[0].fontWeight;
          detectedAlign = erased.items[0].align;
        }
      }

      if (areaKind.kind === 'qrcode') {
        const newQr: LabelObject = {
          id,
          name: 'رمز QR',
          type: 'qrcode',
          xMm: area.xMm,
          yMm: area.yMm,
          widthMm: area.widthMm,
          heightMm: area.heightMm,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          qrValue: areaKind.value,
          qrErrorCorrection: 'M',
          qrForeground: '#000000',
          qrBackground: sampledBg,
          qrMargin: 1,
          originalCropSrc: cropSrc,
          isPristineOriginal: true,
          erasedFromBase: true,
          originalValue: areaKind.value,
        };
        commitChange((prev) => ({
          ...prev,
          baseArtworkSrc: cleanedArtwork,
          updatedAt: new Date().toISOString(),
          objects: [...prev.objects, newQr],
        }));
        setSelectedId(id);
        setAutoEditId(id);
        setPatchMode(false);
        notify('تم فك رمز QR وقراءته بنجاح — يمكنك تعديل قيمته مباشرة', 'success');
        return;
      }

      if (areaKind.kind === 'barcode') {
        let cleanVal = areaKind.value?.trim() || '';
        if (!cleanVal && cropSrc) {
          const rawRead = await recognizeSingleFieldCrop(cropSrc, doc.importedFields || []);
          cleanVal = rawRead?.replace(/[^A-Za-z0-9\-]/g, '').trim() || '';
        }
        if (!cleanVal) cleanVal = '123456789012';
        const rot = areaKind.rotation || 0;
        let bx = area.xMm;
        let by = area.yMm;
        let bw = area.widthMm;
        let bh = area.heightMm;
        if (rot === 90 && area.heightMm > area.widthMm) {
          const cx = area.xMm + area.widthMm / 2;
          const cy = area.yMm + area.heightMm / 2;
          bw = area.heightMm;
          bh = area.widthMm;
          bx = Number((cx - bw / 2).toFixed(2));
          by = Number((cy - bh / 2).toFixed(2));
        }
        const newBc: LabelObject = {
          id,
          name: 'باركود 1D',
          type: 'barcode',
          xMm: bx,
          yMm: by,
          widthMm: bw,
          heightMm: bh,
          rotation: rot,
          opacity: 1,
          locked: false,
          visible: true,
          barcodeFormat: areaKind.format || guessBarcodeFormatFromValue(cleanVal),
          barcodeValue: cleanVal,
          showBarcodeText: rot === 0,
          barcodeLineColor: '#000000',
          barcodeBackground: sampledBg,
          barcodeFontSizePt: 9,
          originalCropSrc: cropSrc,
          origRectMm: { ...area },
          isPristineOriginal: false,
          erasedFromBase: true,
          originalValue: cleanVal,
        };
        commitChange((prev) => ({
          ...prev,
          baseArtworkSrc: cleanedArtwork,
          updatedAt: new Date().toISOString(),
          objects: [...prev.objects, newBc],
        }));
        setSelectedId(id);
        setAutoEditId(id);
        setPatchMode(false);
        notify(
          areaKind.value
            ? `تم قراءة الباركود «${cleanVal}» وفصله للتعديل المباشر`
            : 'تم اكتشاف الباركود وفصله بنجاح — اكتب الرقم الجديد مباشرة',
          'success'
        );
        return;
      }

      let recognizedText: string | null = null;
      if (cropSrc) {
        recognizedText = await recognizeSingleFieldCrop(cropSrc, doc.importedFields || []);
      }

      const finalText = recognizedText || 'اكتب النص هنا';
      const isAr = /[\u0600-\u06FF]/.test(finalText);
      let fittedPt = estimateFittedFontSizePt(
        finalText,
        area.widthMm,
        area.heightMm,
        detectedFont,
        detectedWeight
      );

      if (activeBase && recognizedText) {
        const [m] = await captureFieldCropsAndMetrics(
          activeBase,
          doc.widthMm,
          doc.heightMm,
          [{ ...area, text: finalText, fontFamily: docFont }],
          docFonts
        );
        if (m) {
          detectedFont = m.fontFamily;
          fittedPt = m.fontSizePt;
          detectedWeight = m.fontWeight;
          sampledInk = m.inkColor;
          detectedAlign = m.align;
        }
      }

      const newObj: LabelObject = {
        id,
        name: finalText.slice(0, 22),
        type: 'text',
        xMm: area.xMm,
        yMm: area.yMm,
        widthMm: area.widthMm,
        heightMm: area.heightMm,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        text: finalText,
        fontFamily: detectedFont,
        fontSizePt: fittedPt,
        fontWeight: detectedWeight,
        italic: false,
        underline: false,
        color: sampledInk,
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        borderWidthMm: 0,
        paddingMm: 0,
        align: detectedAlign || (isAr ? 'right' : 'left'),
        direction: isAr ? 'rtl' : 'ltr',
        originalCropSrc: cropSrc,
        isPristineOriginal: false,
        erasedFromBase: true,
        originalValue: recognizedText || undefined,
        originalFontFamily: detectedFont,
        originalFontSizePt: fittedPt,
      };
      commitChange((prev) => ({
        ...prev,
        baseArtworkSrc: cleanedArtwork,
        updatedAt: new Date().toISOString(),
        objects: [...prev.objects, newObj],
      }));
      setSelectedId(id);
      setAutoEditId(id);
      setPatchMode(false);
      notify(
        recognizedText
          ? `تم قراءة النص «${recognizedText.slice(0, 32)}» وفصله للتعديل المباشر بنفس الخط الأصلي`
          : 'تم مسح الحقل الأصلي وتحويله لحقل قابل للكتابة والتحريك مباشرة',
        'success'
      );
    },
    [
      commitChange,
      doc.baseArtworkSrc,
      doc.detectedFonts,
      doc.id,
      doc.importedFields,
      doc.objects,
      doc.widthMm,
      doc.heightMm,
      notify,
    ]
  );

  // Double-click anywhere on an unextracted area of an uploaded BTW background to snap & edit directly
  const handleDoubleClickBackground = useCallback(
    async (xMm: number, yMm: number) => {
      const currentDoc = docRef.current;
      const activeBase =
        latestArtworkRef.current && latestArtworkRef.current.docId === currentDoc.id
          ? latestArtworkRef.current.src
          : currentDoc.baseArtworkSrc;
      if (!activeBase) return;
      const snapped = await detectRegionAroundPoint(
        activeBase,
        currentDoc.widthMm,
        currentDoc.heightMm,
        xMm,
        yMm
      );
      if (snapped) {
        await handleCreatePatchArea(snapped);
      }
    },
    [handleCreatePatchArea]
  );

  // Apply an extracted BTW field from the sidebar to the selected object (or insert new)
  const handleApplyImportedField = useCallback(
    (field: ExtractedTextObject) => {
      const current = doc.objects.find((o) => o.id === selectedId);
      if (current) {
        if (current.type === 'text') {
          handleUpdateObject(current.id, {
            text: field.content,
            direction: field.hasArabic ? 'rtl' : 'ltr',
            align: field.hasArabic ? 'right' : 'left',
          });
          notify('تم تطبيق النص المستخرج على الحقل المحدد', 'success');
          return;
        }
        if (current.type === 'barcode') {
          handleUpdateObject(current.id, {
            barcodeValue: field.content,
            barcodeFormat: field.barcodeFormat || current.barcodeFormat || 'CODE128',
          });
          notify('تم تطبيق القيمة على الباركود المحدد', 'success');
          return;
        }
        if (current.type === 'qrcode') {
          handleUpdateObject(current.id, { qrValue: field.content });
          notify('تم تطبيق القيمة على رمز QR المحدد', 'success');
          return;
        }
      }

      if (field.kind === 'barcode') {
        handleAddObject('barcode', {
          name: `باركود (${field.barcodeFormat || 'CODE128'})`,
          barcodeFormat: field.barcodeFormat || 'CODE128',
          barcodeValue: field.content,
        });
      } else if (field.kind === 'qrcode') {
        handleAddObject('qrcode', {
          name: 'رمز QR مستخرج',
          qrValue: field.content,
        });
      } else {
        handleAddObject('text', {
          name: 'حقل مستخرج',
          text: field.content,
          backgroundColor: doc.baseArtworkSrc && doc.showBaseArtwork ? '#ffffff' : 'transparent',
          direction: field.hasArabic ? 'rtl' : 'ltr',
          align: field.hasArabic ? 'right' : 'left',
        });
      }
      notify('تم إدراج الحقل المستخرج داخل التصميم', 'success');
    },
    [doc.objects, doc.baseArtworkSrc, doc.showBaseArtwork, selectedId, handleUpdateObject, handleAddObject, notify]
  );

  const selectedObject = doc.objects.find((o) => o.id === selectedId) || null;

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#F3F4F6] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* TOP BAR CONTRACT: 3 clean zones separated by gap-8 */}
      <header className="no-print h-14 shrink-0 bg-white dark:bg-[#0F1520] border-b border-slate-200 dark:border-slate-800 px-5 flex items-center justify-between gap-8 z-40">
        {/* Zone 1: MK Brand Mark + Wordmark (single line, no descriptor tags) */}
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <MkBrandMark size={30} />
          <span
            className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            MK Tender
          </span>
        </div>

        {/* Zone 2: 4 concise single-line navigation links */}
        <nav className="flex items-center gap-6 overflow-x-auto">
          {(
            [
              { id: 'designer', label: 'المصمم' },
              { id: 'inspector', label: 'فاحص BTW' },
              { id: 'templates', label: 'القوالب' },
              { id: 'print', label: 'الطباعة والتسلسل' },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative h-14 px-1 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-600 dark:bg-amber-400 rounded-t" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary CTA Action */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={exporting}
            onClick={() => setExportModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'جاري التصدير...' : 'تصدير لـ BarTender'}</span>
          </button>
        </div>
      </header>

      {/* DESIGNER RIBBON TOOLBAR (Shown in Designer Workspace) */}
      {activeTab === 'designer' && (
        <div className="no-print min-h-11 py-1 shrink-0 bg-slate-50 dark:bg-[#121824] border-b border-slate-200 dark:border-slate-800 px-3 flex flex-wrap items-center justify-between gap-2 z-30 relative">
          {/* File & Edit Actions (no overflow clipping so dropdown floats freely) */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              title={rightPanelOpen ? 'إغلاق قائمة العناصر والطبقات' : 'فتح قائمة العناصر والطبقات'}
              onClick={() => setRightPanelOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                rightPanelOpen
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {rightPanelOpen ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
              <span>العناصر</span>
            </button>
            <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-0.5" />
            <button
              type="button"
              onClick={() => {
                setDoc(createBlankDocument());
                setSelectedId(null);
                notify('تم إنشاء مساحة تصميم جديدة', 'info');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>جديد</span>
            </button>

            <button
              type="button"
              onClick={() => quickOpenBtwRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>فتح .btw</span>
            </button>
            <input
              ref={quickOpenBtwRef}
              type="file"
              accept=".btw,.mkbtw"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleInspectBtwFile(file, true);
                e.target.value = '';
              }}
              className="hidden"
            />

            <button
              type="button"
              onClick={handleSaveToLocal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>حفظ</span>
            </button>

            {/* Export Formats Dropdown */}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                aria-expanded={exportMenuOpen}
                onClick={() => setExportMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  exportMenuOpen
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                    : 'hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>صيغ التصدير</span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform ${exportMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {exportMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl py-1.5 z-50">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      setExportModalOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 text-right text-xs hover:bg-amber-50 dark:hover:bg-amber-500/10 flex items-center gap-2.5 text-slate-900 dark:text-slate-100 font-semibold"
                  >
                    <Download className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>تصدير وحفظ .btw لـ BarTender 2016 R8</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPng}
                    className="w-full px-3.5 py-2.5 text-right text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 text-slate-700 dark:text-slate-200"
                  >
                    <FileImage className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>صورة 1:1 مم لـ BarTender (PNG {doc.dpi} DPI)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportBtxml}
                    className="w-full px-3.5 py-2.5 text-right text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 text-slate-700 dark:text-slate-200"
                  >
                    <FileCode2 className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>سكريبت BarTender (.btxml)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportMkProject}
                    className="w-full px-3.5 py-2.5 text-right text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 text-slate-700 dark:text-slate-200"
                  >
                    <Save className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>مشروع MK Tender (.mkbtw)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportSvg}
                    className="w-full px-3.5 py-2.5 text-right text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 text-slate-700 dark:text-slate-200"
                  >
                    <FileCode2 className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>ملف متجهي (SVG)</span>
                  </button>
                </div>
              )}
            </div>

            <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />

            <button
              type="button"
              title="تراجع (Ctrl+Z)"
              disabled={history.length === 0}
              onClick={handleUndo}
              className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 text-slate-700 dark:text-slate-200"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="إعادة (Ctrl+Y)"
              disabled={future.length === 0}
              onClick={handleRedo}
              className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 text-slate-700 dark:text-slate-200"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            {selectedObject && (
              <>
                <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />
                <button
                  type="button"
                  title="توسيط أفقي"
                  onClick={() =>
                    handleUpdateObject(selectedObject.id, {
                      xMm: Number(((doc.widthMm - selectedObject.widthMm) / 2).toFixed(1)),
                    })
                  }
                  className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <AlignHorizontalJustifyCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="توسيط عمودي"
                  onClick={() =>
                    handleUpdateObject(selectedObject.id, {
                      yMm: Number(((doc.heightMm - selectedObject.heightMm) / 2).toFixed(1)),
                    })
                  }
                  className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <AlignVerticalJustifyCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="إحضار للأمام"
                  onClick={() => handleMoveLayer(selectedObject.id, 'up')}
                  className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="إرسال للخلف"
                  onClick={() => handleMoveLayer(selectedObject.id, 'down')}
                  className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="تكرار العنصر (Ctrl+D)"
                  onClick={() => handleDuplicate(selectedObject.id)}
                  className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="حذف العنصر (Delete)"
                  onClick={() => handleDelete(selectedObject.id)}
                  className="p-1.5 rounded-md hover:bg-red-100 dark:hover:bg-red-900/40 text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          {/* View Controls, Zoom & Theme */}
          <div className="flex items-center gap-1.5 shrink-0">
            {doc.baseArtworkSrc && (
              <>
                {doc.detectedRegions && doc.detectedRegions.some((r) => !r.converted) && (
                  <button
                    type="button"
                    title="فصل كل الحقول المكتشفة من الخلفية وتحويلها لعناصر حقيقية مستقلة قابلة للتعديل والتحريك"
                    onClick={handleExtractAllRegions}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      فصل كل الحقول ({doc.detectedRegions.filter((r) => !r.converted).length})
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  title="اسحب بالماوس فوق أي حقل لمسحه من التصميم الأصلي وتحويله لحقل قابل للتعديل المباشر"
                  onClick={() => {
                    setPatchMode((v) => !v);
                    if (!patchMode) {
                      notify('اسحب بالماوس حول أي حقل لفصله وتعديله مباشرة', 'info');
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    patchMode
                      ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 shadow-xs'
                      : 'border border-amber-500/50 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>{patchMode ? 'اسحب حول الحقل...' : 'فصل حقل بالسحب'}</span>
                </button>
                {doc.detectedRegions && doc.detectedRegions.some((r) => !r.converted) && (
                  <button
                    type="button"
                    title="إظهار/إخفاء إطارات الحقول المكتشفة على التصميم"
                    onClick={() =>
                      setDoc((prev) => ({
                        ...prev,
                        showDetectedRegions: !prev.showDetectedRegions,
                      }))
                    }
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      doc.showDetectedRegions
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                        : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Scan className="w-3.5 h-3.5" />
                    <span>الحقول</span>
                  </button>
                )}
                {doc.originalBaseArtworkSrc && (
                  <button
                    type="button"
                    title="معاينة صورة التصميم الأصلي للمقارنة مع النسخة المعدّلة"
                    onClick={() => setShowOriginalPreview((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      showOriginalPreview
                        ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{showOriginalPreview ? 'العودة للتعديل' : 'عرض الأصل'}</span>
                  </button>
                )}
                <button
                  type="button"
                  title="إظهار/إخفاء خلفية التصميم الأصلي من ملف BTW"
                  onClick={() =>
                    setDoc((prev) => ({
                      ...prev,
                      showBaseArtwork: !prev.showBaseArtwork,
                    }))
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    doc.showBaseArtwork
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                      : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>الخلفية</span>
                </button>
                <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-0.5" />
              </>
            )}
            <button
              type="button"
              title="إظهار/إخفاء المسطرة"
              onClick={() => setShowRulers((v) => !v)}
              className={`p-1.5 rounded-md transition-colors ${
                showRulers
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                  : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Ruler className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="إظهار/إخفاء الشبكة"
              onClick={() => setShowGrid((v) => !v)}
              className={`p-1.5 rounded-md transition-colors ${
                showGrid
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                  : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="تفعيل الالتقاط للشبكة (Snap)"
              onClick={() => setSnapToGrid((v) => !v)}
              className={`p-1.5 rounded-md transition-colors ${
                snapToGrid
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                  : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
            </button>

            <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />

            <button
              type="button"
              title="تصغير"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 min-w-[42px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              title="تكبير"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
              className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />

            <button
              type="button"
              title={darkMode ? 'الوضع النهاري' : 'الوضع الليلي'}
              onClick={() => setDarkMode((d) => !d)}
              className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>

            <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-0.5" />

            <button
              type="button"
              title={leftPanelOpen ? 'إغلاق قائمة الخصائص' : 'فتح قائمة الخصائص'}
              onClick={() => setLeftPanelOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                leftPanelOpen
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <span>الخصائص</span>
              {leftPanelOpen ? (
                <PanelLeftClose className="w-3.5 h-3.5" />
              ) : (
                <PanelLeftOpen className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* MAIN WORKSPACE VIEWPORTS */}
      <main className="flex-1 flex overflow-hidden relative">
        {activeTab === 'designer' && (
          <>
            {rightPanelOpen && (
              <ToolboxSidebar
                objects={doc.objects}
                selectedId={selectedId}
                importedFields={doc.importedFields}
                onAddObject={handleAddObject}
                onApplyImportedField={handleApplyImportedField}
                onSelect={setSelectedId}
                onToggleLock={(id) => {
                  const target = doc.objects.find((o) => o.id === id);
                  if (target) handleUpdateObject(id, { locked: !target.locked });
                }}
                onToggleVisible={(id) => {
                  const target = doc.objects.find((o) => o.id === id);
                  if (target) handleUpdateObject(id, { visible: !target.visible });
                }}
                onMoveLayer={handleMoveLayer}
                onDuplicate={handleDuplicate}
                onDelete={handleDelete}
                onClosePanel={() => setRightPanelOpen(false)}
              />
            )}

            <LabelCanvas
              doc={doc}
              fieldCtx={fieldCtx}
              selectedId={selectedId}
              autoEditId={autoEditId}
              zoom={zoom}
              showGrid={showGrid}
              showRulers={showRulers}
              snapToGrid={snapToGrid}
              patchMode={patchMode}
              showOriginalPreview={showOriginalPreview}
              rightPanelOpen={rightPanelOpen}
              leftPanelOpen={leftPanelOpen}
              onOpenRightPanel={() => setRightPanelOpen(true)}
              onOpenLeftPanel={() => setLeftPanelOpen(true)}
              onSelect={setSelectedId}
              onClearAutoEdit={() => setAutoEditId(null)}
              onBeginEditObject={handleBeginEditObject}
              onDoubleClickBackground={handleDoubleClickBackground}
              onUpdateObject={handleUpdateObject}
              onDeleteObject={handleDelete}
              onDuplicateObject={handleDuplicate}
              onMoveLayer={handleMoveLayer}
              onActivateRegion={handleActivateRegion}
              onCreatePatchArea={handleCreatePatchArea}
            />

            {leftPanelOpen && (
              <PropertiesPanel
                doc={doc}
                selectedObject={selectedObject}
                onUpdateDoc={(patch) =>
                  commitChange((prev) => ({
                    ...prev,
                    ...patch,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                onUpdateMetadata={(metaPatch) =>
                  commitChange((prev) => ({
                    ...prev,
                    metadata: { ...prev.metadata, ...metaPatch },
                    updatedAt: new Date().toISOString(),
                  }))
                }
                onUpdateObject={handleUpdateObject}
                onApplyFontToAll={handleApplyFontToAll}
                onDeleteObject={handleDelete}
                onClosePanel={() => setLeftPanelOpen(false)}
              />
            )}
          </>
        )}

        {activeTab === 'inspector' && (
          <BtwInspector
            result={inspectionResult}
            loading={inspectLoading}
            onUploadFile={(f) => handleInspectBtwFile(f, false)}
            onOpenInDesigner={(res) => {
              void openInspectionDirectlyInDesigner(res);
            }}
            onSendImageToDesigner={(dataUrl, name) => {
              handleAddObject('image', {
                name,
                imageSrc: dataUrl,
                widthMm: 30,
                heightMm: 30,
              });
              setActiveTab('designer');
              notify('تم إدراج الصورة المستخرجة داخل المصمم', 'success');
            }}
            onSendTextToDesigner={(text) => {
              handleAddObject('text', {
                name: 'نص مستخرج',
                text,
                widthMm: 55,
                heightMm: 8,
              });
              setActiveTab('designer');
              notify('تم إدراج النص المستخرج داخل المصمم', 'success');
            }}
            onSendBarcodeToDesigner={(value, format) => {
              handleAddObject('barcode', {
                name: `باركود (${format || 'CODE128'})`,
                barcodeFormat: format || 'CODE128',
                barcodeValue: value,
              });
              setActiveTab('designer');
              notify('تم إدراج الباركود كعنصر قابل للتعديل داخل المصمم', 'success');
            }}
          />
        )}

        {activeTab === 'templates' && (
          <TemplatesGallery
            savedDesigns={savedDesigns}
            fieldCtx={fieldCtx}
            onSelectDocument={(selectedDoc) => {
              setDoc(cloneDoc(selectedDoc));
              setHistory([]);
              setFuture([]);
              setSelectedId(null);
              setActiveTab('designer');
              notify(`تم فتح القالب «${selectedDoc.name}» في المصمم`, 'success');
            }}
            onCreateBlank={() => {
              setDoc(createBlankDocument());
              setHistory([]);
              setFuture([]);
              setSelectedId(null);
              setActiveTab('designer');
            }}
            onDeleteSaved={(id) => {
              const next = savedDesigns.filter((d) => d.id !== id);
              setSavedDesigns(next);
              try {
                localStorage.setItem(STORAGE_DESIGNS_KEY, JSON.stringify(next));
              } catch {
                // ignore
              }
              notify('تم حذف التصميم المحفوظ', 'info');
            }}
            onDuplicateSaved={(d) => {
              const dup: LabelDocument = {
                ...cloneDoc(d),
                id: `doc-${Date.now()}`,
                name: `${d.name}_copy`,
                updatedAt: new Date().toISOString(),
              };
              const next = [dup, ...savedDesigns];
              setSavedDesigns(next);
              try {
                localStorage.setItem(STORAGE_DESIGNS_KEY, JSON.stringify(next));
              } catch {
                // ignore
              }
              notify('تم نسخ التصميم المحفوظ', 'success');
            }}
          />
        )}

        {activeTab === 'print' && (
          <PrintStudio
            doc={doc}
            fieldCtx={fieldCtx}
            onUpdateFieldCtx={(patch) => setFieldCtx((prev) => ({ ...prev, ...patch }))}
            onExportBtw={() => setExportModalOpen(true)}
          />
        )}

        <ExportModal
          open={exportModalOpen}
          doc={doc}
          fieldCtx={fieldCtx}
          exporting={exporting}
          onClose={() => setExportModalOpen(false)}
          onExportBarTenderVbs={handleExportBarTenderVbs}
          onExportPng={handleExportPng}
          onExportSvg={handleExportSvg}
          onExportBtxml={handleExportBtxml}
          onExportMkProject={handleExportMkProject}
          onGoToPrint={() => setActiveTab('print')}
        />

        {/* Global BTW Analysis / OCR Progress Overlay */}
        {inspectLoading && (
          <div className="no-print fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl px-6 py-5 max-w-sm w-full text-center space-y-3">
              <Loader2 className="w-8 h-8 text-amber-600 animate-spin mx-auto" />
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                جاري تحليل ملف .btw وقراءة الحقول تلقائياً
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                يتم استخراج النصوص العربية والإنجليزية والباركود وفصلها كعناصر مستقلة قابلة للتعديل المباشر على التصميم...
              </p>
            </div>
          </div>
        )}

        {/* Toast Notification */}
        {toast && (
          <div className="no-print fixed bottom-11 left-5 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-lg shadow-lg border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white">
            {toast.kind === 'error' ? (
              <XCircle className="w-4 h-4 text-red-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{toast.msg}</span>
          </div>
        )}
      </main>

      {/* BARTENDER STATUS & COPYRIGHT FOOTER BAR */}
      <footer className="no-print h-8 shrink-0 bg-white dark:bg-[#0F1520] border-t border-slate-200 dark:border-slate-800 px-5 flex items-center justify-between gap-4 text-[11px] text-slate-600 dark:text-slate-400 z-30">
        <div className="flex items-center gap-2 min-w-0 truncate">
          <MkBrandMark size={18} />
          <span className="font-bold text-slate-900 dark:text-white shrink-0">MK Tender</span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
            جميع الحقوق محفوظة © {new Date().getFullYear()} — المهندس مينا خيرت
          </span>
        </div>

        <div className="hidden lg:flex items-center gap-3 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
          <span>{doc.widthMm}×{doc.heightMm}mm</span>
          <span>·</span>
          <span>{doc.dpi} DPI</span>
          <span>·</span>
          <span>{doc.objects.length} عنصر</span>
          <span>·</span>
          <span className="inline-flex items-center gap-1 font-sans">
            <Printer className="w-3 h-3" />
            {doc.metadata.printer}
          </span>
        </div>

        <a
          href="tel:01200224513"
          className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 transition-colors shrink-0"
          dir="ltr"
        >
          <Phone className="w-3 h-3 shrink-0" />
          <span>01200224513</span>
        </a>
      </footer>
    </div>
  );
}

export default App;
