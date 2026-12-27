export type LabelObjectType =
  | 'text'
  | 'barcode'
  | 'qrcode'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'image';

export type BarcodeFormat =
  | 'CODE128'
  | 'EAN13'
  | 'EAN8'
  | 'UPC'
  | 'CODE39'
  | 'ITF14';

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';

export interface LabelObject {
  id: string;
  name: string;
  type: LabelObjectType;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  visible: boolean;

  // Text properties
  text?: string;
  fontFamily?: string;
  fontSizePt?: number;
  fontWeight?: '400' | '500' | '600' | '700' | '800';
  italic?: boolean;
  underline?: boolean;
  color?: string;
  backgroundColor?: string;
  borderColor?: string;
  borderWidthMm?: number;
  paddingMm?: number;
  align?: 'right' | 'center' | 'left';
  direction?: 'rtl' | 'ltr';

  // Barcode properties
  barcodeFormat?: BarcodeFormat;
  barcodeValue?: string;
  showBarcodeText?: boolean;
  barcodeLineColor?: string;
  barcodeBackground?: string;
  barcodeFontSizePt?: number;

  // QR Code properties
  qrValue?: string;
  qrErrorCorrection?: 'L' | 'M' | 'Q' | 'H';
  qrForeground?: string;
  qrBackground?: string;
  qrMargin?: number;

  // Shape properties
  fillColor?: string;
  strokeColor?: string;
  strokeWidthMm?: number;
  strokeStyle?: StrokeStyle;
  borderRadiusMm?: number;

  // Image properties
  imageSrc?: string;
  imageFit?: 'contain' | 'cover' | 'fill';

  // Original cropped snapshot when extracted directly from an imported BTW design
  originalCropSrc?: string;
  // When true, renders pixel-identical original artwork until text/style/value changes
  isPristineOriginal?: boolean;
  // Lazy erasure: false until the user moves, resizes, rotates, deletes, or edits this field
  erasedFromBase?: boolean;
  // Original home coordinates on baseArtworkSrc to cleanly erase on first move/edit/delete
  origRectMm?: { xMm: number; yMm: number; widthMm: number; heightMm: number };
  // Original values captured on .btw import to compute exact diffs for BarTender 2016 R8 updater
  originalValue?: string;
  originalFontFamily?: string;
  originalFontSizePt?: number;
}

export interface LabelMetadata {
  title: string;
  author: string;
  company: string;
  lastModifiedBy: string;
  printer: string;
  version: string;
  description: string;
}

export interface DetectedVisualRegion {
  id: string;
  kind: 'text' | 'barcode' | 'qrcode';
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  sampledBgColor: string;
  sampledInkColor: string;
  estimatedFontSizePt: number;
  detectedWeight?: '400' | '700';
  detectedFontFamily?: string;
  detectedAlign?: 'right' | 'center' | 'left';
  rotation?: number;
  suggestedText?: string;
  suggestedBarcodeFormat?: BarcodeFormat;
  showBarcodeText?: boolean;
  converted?: boolean;
}

export interface LabelDocument {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  cornerRadiusMm: number;
  marginMm: number;
  backgroundColor: string;
  dpi: number;
  metadata: LabelMetadata;
  objects: LabelObject[];
  updatedAt: string;
  // Exact original BTW visual base layer for faithful in-place editing of external .btw files
  baseArtworkSrc?: string;
  originalBaseArtworkSrc?: string;
  showBaseArtwork?: boolean;
  baseArtworkOpacity?: number;
  // Interactive clickable visual hotspots detected on the uploaded BTW design
  detectedRegions?: DetectedVisualRegion[];
  showDetectedRegions?: boolean;
  // Clean extracted fields from the BTW file for 1-click insertion/replacement
  importedFields?: ExtractedTextObject[];
  // Original Windows/BarTender font families extracted from the .btw file
  detectedFonts?: string[];
  // Original imported .btw file metadata for native BarTender 2016 R8 round-trip updates
  sourceFileName?: string;
  isExternalBtw?: boolean;
}

export interface ExtractedImage {
  id: string;
  type: 'png' | 'jpeg' | 'bmp';
  url: string;
  dataUrl: string;
  sizeBytes: number;
  start: number;
  end: number;
  width?: number;
  height?: number;
}

export interface ExtractedTextObject {
  content: string;
  length: number;
  hasArabic: boolean;
  source: 'utf8' | 'utf16' | 'cp1256' | 'xml' | 'zlib';
  kind: 'text' | 'barcode' | 'qrcode' | 'system';
  barcodeFormat?: BarcodeFormat;
}

export interface BtwInspectionResult {
  fileName: string;
  fileSize: number;
  lastModified: number;
  formatLabel: string;
  images: ExtractedImage[];
  metadata: Record<string, string>;
  textObjects: ExtractedTextObject[];
  rawText: string;
  hexPreview: string;
  embeddedProject: LabelDocument | null;
  detectedSizeMm: { width: number; height: number } | null;
  decompressedStreams: number;
  ole2StreamsCount: number;
  visualRegions: DetectedVisualRegion[];
  detectedFonts?: string[];
}

export interface DynamicFieldContext {
  serialNumber: number;
  serialPad: number;
  serialPrefix: string;
  serialSuffix: string;
  lot: string;
  expiryDate: string;
  printDate: string;
  printTime: string;
  company?: string;
}

export type WorkspaceTab = 'designer' | 'inspector' | 'templates' | 'print';
