import { DynamicFieldContext, LabelDocument } from '../types/label';
import { resolveDynamicTokens } from './dynamicFields';
import { renderLabelToCanvas } from './labelRenderer';

export interface BarTenderFieldChange {
  id: string;
  name: string;
  type: 'text' | 'barcode' | 'qrcode';
  oldValue: string;
  newValue: string;
  fontChanged: boolean;
  newFontName?: string;
  sizeChanged: boolean;
  newFontSizePt?: number;
}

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

/**
 * Encodes any Unicode string (Arabic, English, symbols) into 4-hex-digit UTF-16 code units
 * so Windows VBScript decodes it with 100% fidelity regardless of system locale/codepage.
 */
function encodeUtf16Hex(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    out += str.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return out;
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

// --- IEEE 802.3 CRC32 for standard PNG pHYs DPI metadata injection ---

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Injects an exact PNG pHYs chunk (pixels per meter) right after IHDR so desktop apps
 * like Seagull BarTender 2016 R8 place the 300-DPI PNG at exact 1:1 millimeter dimensions!
 */
function injectPngDpi(pngBytes: Uint8Array, dpi: number): Uint8Array {
  if (
    pngBytes.length < 33 ||
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47
  ) {
    return pngBytes;
  }

  const pxPerMeter = Math.round(Math.max(72, dpi || 300) / 0.0254);

  // Build 21-byte pHYs chunk: [len(4) | "pHYs"(4) | ppmX(4) | ppmY(4) | unit=1(1) | crc(4)]
  const physChunk = new Uint8Array(21);
  const pv = new DataView(physChunk.buffer);
  pv.setUint32(0, 9, false);
  physChunk[4] = 0x70; // p
  physChunk[5] = 0x48; // H
  physChunk[6] = 0x59; // Y
  physChunk[7] = 0x73; // s
  pv.setUint32(8, pxPerMeter, false);
  pv.setUint32(12, pxPerMeter, false);
  physChunk[16] = 1; // meter unit
  pv.setUint32(17, crc32(physChunk.subarray(4, 17)), false);

  // Rebuild chunks: keep IHDR, insert pHYs right after IHDR, skip any pre-existing pHYs
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  const parts: Uint8Array[] = [pngBytes.subarray(0, 8)];
  let pos = 8;
  let inserted = false;

  while (pos + 12 <= pngBytes.length) {
    const chunkLen = view.getUint32(pos, false);
    const totalChunkLen = 12 + chunkLen;
    if (pos + totalChunkLen > pngBytes.length) {
      parts.push(pngBytes.subarray(pos));
      break;
    }
    const type = String.fromCharCode(
      pngBytes[pos + 4],
      pngBytes[pos + 5],
      pngBytes[pos + 6],
      pngBytes[pos + 7]
    );
    if (type !== 'pHYs') {
      parts.push(pngBytes.subarray(pos, pos + totalChunkLen));
      if (type === 'IHDR' && !inserted) {
        parts.push(physChunk);
        inserted = true;
      }
    }
    pos += totalChunkLen;
  }

  const outLen = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(outLen);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

async function canvasToPngBytes(canvas: HTMLCanvasElement, dpi = 300): Promise<Uint8Array> {
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to generate PNG image'));
    }, 'image/png');
  });
  const buf = await blob.arrayBuffer();
  return injectPngDpi(new Uint8Array(buf), dpi);
}

/**
 * Computes the exact list of edited fields compared to the original imported .btw file.
 */
export function getBarTenderFieldChanges(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): BarTenderFieldChange[] {
  const changes: BarTenderFieldChange[] = [];

  for (const o of doc.objects) {
    if (!o.visible) continue;
    if (o.type !== 'text' && o.type !== 'barcode' && o.type !== 'qrcode') continue;

    const newVal =
      o.type === 'text'
        ? resolveDynamicTokens(o.text || '', fieldCtx)
        : o.type === 'barcode'
          ? resolveDynamicTokens(o.barcodeValue || '', fieldCtx)
          : resolveDynamicTokens(o.qrValue || '', fieldCtx);

    const oldVal = o.originalValue ?? '';
    const valueChanged = Boolean(oldVal.trim()) && newVal.trim() !== oldVal.trim();
    const fontChanged =
      o.type === 'text' &&
      Boolean(o.originalFontFamily) &&
      Boolean(o.fontFamily) &&
      o.fontFamily !== o.originalFontFamily;
    const sizeChanged =
      o.type === 'text' &&
      typeof o.originalFontSizePt === 'number' &&
      typeof o.fontSizePt === 'number' &&
      Math.abs(o.fontSizePt - o.originalFontSizePt) >= 0.4;

    if (valueChanged || fontChanged || sizeChanged) {
      changes.push({
        id: o.id,
        name: o.name,
        type: o.type,
        oldValue: oldVal,
        newValue: newVal,
        fontChanged,
        newFontName: fontChanged ? o.fontFamily : undefined,
        sizeChanged,
        newFontSizePt: sizeChanged ? o.fontSizePt : undefined,
      });
    }
  }

  return changes;
}

/**
 * Exports a Windows VBScript (.vbs) Automation Bridge for Seagull BarTender 2016 R8 (and newer).
 * Double-clicking the script on Windows opens the original .btw inside BarTender 2016 R8,
 * applies all modified Arabic/English text, barcode, QR, and font changes natively via
 * BarTender.Application COM, and saves a 100% genuine BarTender .btw file via Format.SaveAs!
 */
export function exportBarTender2016UpdaterVbs(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): { filename: string; changeCount: number } {
  const changes = getBarTenderFieldChanges(doc, fieldCtx);
  const origFileName = doc.sourceFileName || `${sanitizeFileName(doc.name)}.btw`;
  const outBaseName = sanitizeFileName(origFileName.replace(/\.btw$/i, '')) + '_MK_Updated.btw';

  const changeLines = changes.map((c, i) => {
    const oldHex = encodeUtf16Hex(c.oldValue);
    const newHex = encodeUtf16Hex(c.newValue);
    const fontHex = c.fontChanged && c.newFontName ? encodeUtf16Hex(c.newFontName) : '';
    const sizeVal = c.sizeChanged && c.newFontSizePt ? c.newFontSizePt.toFixed(1) : '0';
    return `  changes(${i}) = Array("${oldHex}", "${newHex}", ${c.fontChanged ? 'True' : 'False'}, "${fontHex}", ${c.sizeChanged ? 'True' : 'False'}, ${sizeVal}, False)`;
  });

  const vbsLines: string[] = [
    `' ============================================================================`,
    `' MK Tender -> Seagull BarTender 2016 R8 Native .BTW Updater`,
    `' Developer: Eng. Mina Khairat | Tel: 01200224513`,
    `' ============================================================================`,
    `' How it works:`,
    `' 1. Double-click this file on a Windows PC with BarTender 2016 R8 installed.`,
    `' 2. It locates your original .btw file (or asks you to select it).`,
    `' 3. BarTender 2016 R8 opens the real .btw, applies your edits, and saves a`,
    `'    100% authentic native BarTender .btw file via btFormat.SaveAs.`,
    `' ============================================================================`,
    `Option Explicit`,
    ``,
    `Function DecodeU16(hexStr)`,
    `  Dim i, res`,
    `  res = ""`,
    `  For i = 1 To Len(hexStr) Step 4`,
    `    res = res & ChrW(CLng("&H" & Mid(hexStr, i, 4)))`,
    `  Next`,
    `  DecodeU16 = res`,
    `End Function`,
    ``,
    `Function NormText(s)`,
    `  Dim t, i, ch, code`,
    `  t = Trim(CStr(s))`,
    `  t = Replace(t, vbCrLf, " ")`,
    `  t = Replace(t, vbCr, " ")`,
    `  t = Replace(t, vbLf, " ")`,
    `  t = Replace(t, vbTab, " ")`,
    `  Do While InStr(t, "  ") > 0`,
    `    t = Replace(t, "  ", " ")`,
    `  Loop`,
    `  Dim out`,
    `  out = ""`,
    `  For i = 1 To Len(t)`,
    `    ch = Mid(t, i, 1)`,
    `    code = AscW(ch) And &HFFFF&`,
    `    If (code >= &H064B And code <= &H065F) Or code = &H0640 Or code = &H200E Or code = &H200F Or code = &HFEFF Then`,
    `      ' skip Arabic diacritics, tatweel & bidi marks`,
    `    ElseIf code = &H0622 Or code = &H0623 Or code = &H0625 Then`,
    `      out = out & ChrW(&H0627)`,
    `    ElseIf code = &H0629 Then`,
    `      out = out & ChrW(&H0647)`,
    `    ElseIf code = &H0649 Then`,
    `      out = out & ChrW(&H064A)`,
    `    Else`,
    `      out = out & LCase(ch)`,
    `    End If`,
    `  Next`,
    `  NormText = Trim(out)`,
    `End Function`,
    ``,
    `Function SafeGetValue(obj)`,
    `  On Error Resume Next`,
    `  Dim v`,
    `  v = ""`,
    `  v = CStr(obj.Value)`,
    `  If Err.Number <> 0 Then`,
    `    Err.Clear`,
    `    v = ""`,
    `  End If`,
    `  SafeGetValue = v`,
    `  On Error GoTo 0`,
    `End Function`,
    ``,
    `Function SafeSetObject(obj, newVal, chFont, fontName, chSize, fontSize)`,
    `  On Error Resume Next`,
    `  Err.Clear`,
    `  obj.Value = newVal`,
    `  If Err.Number <> 0 Then`,
    `    Err.Clear`,
    `    SafeSetObject = False`,
    `    Exit Function`,
    `  End If`,
    `  If chFont And Len(fontName) > 0 Then`,
    `    obj.FontName = fontName`,
    `    Err.Clear`,
    `  End If`,
    `  If chSize And fontSize > 0 Then`,
    `    obj.FontSize = fontSize`,
    `    Err.Clear`,
    `  End If`,
    `  SafeSetObject = True`,
    `  On Error GoTo 0`,
    `End Function`,
    ``,
    `Function PickBtwFile(initialDir)`,
    `  On Error Resume Next`,
    `  Dim sh, psCmd, execObj, pickedHex`,
    `  Set sh = CreateObject("WScript.Shell")`,
    `  psCmd = "powershell -NoProfile -ExecutionPolicy Bypass -STA -Command ""Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Select Original BarTender (.btw) File'; $d.Filter = 'BarTender Document (*.btw)|*.btw'; if ($d.ShowDialog() -eq 'OK') { $h = ($d.FileName.ToCharArray() | ForEach-Object { '{0:X4}' -f [int]$_ }) -join ''; [Console]::Out.Write($h) }"""`,
    `  Set execObj = sh.Exec(psCmd)`,
    `  pickedHex = Trim(execObj.StdOut.ReadAll())`,
    `  If Len(pickedHex) >= 4 Then`,
    `    PickBtwFile = DecodeU16(pickedHex)`,
    `  Else`,
    `    PickBtwFile = ""`,
    `  End If`,
    `  On Error GoTo 0`,
    `End Function`,
    ``,
    `Sub Main()`,
    `  Dim fso, sh, scriptDir, userProf, origName, outName, origPath, outPath`,
    `  Set fso = CreateObject("Scripting.FileSystemObject")`,
    `  Set sh = CreateObject("WScript.Shell")`,
    `  scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)`,
    `  userProf = sh.ExpandEnvironmentStrings("%USERPROFILE%")`,
    `  origName = DecodeU16("${encodeUtf16Hex(origFileName)}")`,
    `  outName = DecodeU16("${encodeUtf16Hex(outBaseName)}")`,
    ``,
    `  If fso.FileExists(scriptDir & "\\" & origName) Then`,
    `    origPath = scriptDir & "\\" & origName`,
    `  ElseIf fso.FileExists(userProf & "\\Downloads\\" & origName) Then`,
    `    origPath = userProf & "\\Downloads\\" & origName`,
    `  ElseIf fso.FileExists(userProf & "\\Desktop\\" & origName) Then`,
    `    origPath = userProf & "\\Desktop\\" & origName`,
    `  Else`,
    `    origPath = PickBtwFile(scriptDir)`,
    `  End If`,
    ``,
    `  If Len(origPath) = 0 Or Not fso.FileExists(origPath) Then`,
    `    MsgBox "Original .btw file was not selected. Operation cancelled.", vbExclamation, "MK Tender -> BarTender 2016 R8"`,
    `    Exit Sub`,
    `  End If`,
    ``,
    `  outPath = fso.GetParentFolderName(origPath) & "\\" & outName`,
    ``,
    `  Dim btApp, btFormat`,
    `  On Error Resume Next`,
    `  Set btApp = CreateObject("BarTender.Application")`,
    `  If Err.Number <> 0 Or btApp Is Nothing Then`,
    `    Dim errMsg`,
    `    errMsg = Err.Description`,
    `    Err.Clear`,
    `    MsgBox "Could not connect to BarTender ActiveX Automation." & vbCrLf & vbCrLf & _`,
    `      "Error: " & errMsg & vbCrLf & vbCrLf & _`,
    `      "Note: BarTender 2016 Automation or Enterprise edition is required for COM scripting." & vbCrLf & _`,
    `      "If you use BarTender Basic/Pro, export the 300-DPI PNG from MK Tender and insert it into BarTender at exact 1:1 mm size.", _`,
    `      vbCritical, "MK Tender -> BarTender 2016 R8"`,
    `    Exit Sub`,
    `  End If`,
    `  On Error GoTo 0`,
    ``,
    `  btApp.Visible = True`,
    `  On Error Resume Next`,
    `  Set btFormat = btApp.Formats.Open(origPath, False, "")`,
    `  If Err.Number <> 0 Or btFormat Is Nothing Then`,
    `    MsgBox "BarTender failed to open: " & origPath & vbCrLf & Err.Description, vbCritical, "MK Tender -> BarTender 2016 R8"`,
    `    Exit Sub`,
    `  End If`,
    `  btFormat.EnablePrompting = False`,
    `  Err.Clear`,
    `  On Error GoTo 0`,
    ``,
    `  Dim changes()`,
    changes.length > 0 ? `  ReDim changes(${changes.length - 1})` : `  ReDim changes(-1)`,
    ...changeLines,
    ``,
    `  Dim updatedCount, idx, i, btObj, subItem, curVal, oldVal, newVal, fontName, chFont, chSize, fontSize`,
    `  updatedCount = 0`,
    ``,
    `  ' Pass 1: Exact match against BarTender Design Objects`,
    `  For idx = 0 To UBound(changes)`,
    `    If Not changes(idx)(6) Then`,
    `      oldVal = DecodeU16(changes(idx)(0))`,
    `      newVal = DecodeU16(changes(idx)(1))`,
    `      chFont = changes(idx)(2)`,
    `      fontName = DecodeU16(changes(idx)(3))`,
    `      chSize = changes(idx)(4)`,
    `      fontSize = changes(idx)(5)`,
    `      For i = 1 To btFormat.Objects.Count`,
    `        Set btObj = btFormat.Objects.Item(i)`,
    `        curVal = SafeGetValue(btObj)`,
    `        If Len(curVal) > 0 And Trim(curVal) = Trim(oldVal) Then`,
    `          If SafeSetObject(btObj, newVal, chFont, fontName, chSize, fontSize) Then`,
    `            changes(idx)(6) = True`,
    `            updatedCount = updatedCount + 1`,
    `            Exit For`,
    `          End If`,
    `        End If`,
    `      Next`,
    `    End If`,
    `  Next`,
    ``,
    `  ' Pass 2: Normalized Arabic/whitespace match against Design Objects`,
    `  For idx = 0 To UBound(changes)`,
    `    If Not changes(idx)(6) Then`,
    `      oldVal = DecodeU16(changes(idx)(0))`,
    `      newVal = DecodeU16(changes(idx)(1))`,
    `      chFont = changes(idx)(2)`,
    `      fontName = DecodeU16(changes(idx)(3))`,
    `      chSize = changes(idx)(4)`,
    `      fontSize = changes(idx)(5)`,
    `      For i = 1 To btFormat.Objects.Count`,
    `        Set btObj = btFormat.Objects.Item(i)`,
    `        curVal = SafeGetValue(btObj)`,
    `        If Len(curVal) > 0 And NormText(curVal) = NormText(oldVal) And Len(NormText(oldVal)) > 0 Then`,
    `          If SafeSetObject(btObj, newVal, chFont, fontName, chSize, fontSize) Then`,
    `            changes(idx)(6) = True`,
    `            updatedCount = updatedCount + 1`,
    `            Exit For`,
    `          End If`,
    `        End If`,
    `      Next`,
    `    End If`,
    `  Next`,
    ``,
    `  ' Pass 3: Multi-line substring replacement & NamedSubStrings sync`,
    `  For idx = 0 To UBound(changes)`,
    `    If Not changes(idx)(6) Then`,
    `      oldVal = DecodeU16(changes(idx)(0))`,
    `      newVal = DecodeU16(changes(idx)(1))`,
    `      chFont = changes(idx)(2)`,
    `      fontName = DecodeU16(changes(idx)(3))`,
    `      chSize = changes(idx)(4)`,
    `      fontSize = changes(idx)(5)`,
    `      If Len(Trim(oldVal)) >= 3 Then`,
    `        For i = 1 To btFormat.Objects.Count`,
    `          Set btObj = btFormat.Objects.Item(i)`,
    `          curVal = SafeGetValue(btObj)`,
    `          If Len(curVal) > 0 And InStr(1, curVal, Trim(oldVal), vbTextCompare) > 0 Then`,
    `            If SafeSetObject(btObj, Replace(curVal, Trim(oldVal), newVal, 1, -1, vbTextCompare), chFont, fontName, chSize, fontSize) Then`,
    `              changes(idx)(6) = True`,
    `              updatedCount = updatedCount + 1`,
    `              Exit For`,
    `            End If`,
    `          End If`,
    `        Next`,
    `      End If`,
    `    End If`,
    `    ' Also sync NamedSubStrings if present`,
    `    On Error Resume Next`,
    `    For i = 1 To btFormat.NamedSubStrings.Count`,
    `      Set subItem = btFormat.NamedSubStrings.Item(i)`,
    `      If NormText(subItem.Value) = NormText(DecodeU16(changes(idx)(0))) And Len(NormText(DecodeU16(changes(idx)(0)))) > 0 Then`,
    `        subItem.Value = DecodeU16(changes(idx)(1))`,
    `        If Not changes(idx)(6) Then`,
    `          changes(idx)(6) = True`,
    `          updatedCount = updatedCount + 1`,
    `        End If`,
    `      End If`,
    `    Next`,
    `    Err.Clear`,
    `    On Error GoTo 0`,
    `  Next`,
    ``,
    `  On Error Resume Next`,
    `  btFormat.SaveAs outPath, True`,
    `  If Err.Number <> 0 Then`,
    `    MsgBox "Updated " & updatedCount & " field(s) inside BarTender 2016, but SaveAs reported: " & Err.Description & vbCrLf & "Please press Ctrl+S inside BarTender.", vbExclamation, "MK Tender -> BarTender 2016 R8"`,
    `  Else`,
    `    MsgBox "Done! Native BarTender 2016 R8 file saved successfully." & vbCrLf & vbCrLf & _`,
    `      "Updated fields: " & updatedCount & " / " & (UBound(changes) + 1) & vbCrLf & _`,
    `      "Saved file: " & outPath, vbInformation, "MK Tender -> BarTender 2016 R8"`,
    `  End If`,
    `  On Error GoTo 0`,
    `End Sub`,
    ``,
    `Main()`,
    ``,
  ];

  const vbsContent = vbsLines.join('\r\n');
  const filename = `${sanitizeFileName(doc.name)}_BarTender2016_Update.vbs`;
  triggerBlobDownload(new Blob([vbsContent], { type: 'text/plain;charset=ascii' }), filename);

  return { filename, changeCount: changes.length };
}

/**
 * Exports a lossless MK Tender project file (.mkbtw) for reopening & continuing edits
 * inside MK Tender (contains 100% vector layers, fonts, barcodes, QR codes & 300-DPI PNG).
 * Note: Seagull BarTender 2016 desktop software uses a closed proprietary binary format,
 * so .mkbtw is explicitly separated from native .btw to avoid confusion.
 */
export async function exportToMkProjectFile(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): Promise<{ filename: string; sizeBytes: number }> {
  const canvas = await renderLabelToCanvas(doc, fieldCtx, doc.dpi || 300);
  const pngBytes = await canvasToPngBytes(canvas, doc.dpi || 300);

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
    `MK Tender Editable Label Project`,
    `Application: MK Tender`,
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

  const filename = `${sanitizeFileName(doc.name)}.mkbtw`;
  const blob = new Blob([combined], { type: 'application/octet-stream' });
  triggerBlobDownload(blob, filename);

  return { filename, sizeBytes: combined.length };
}

// Backward-compatible alias
export const exportToBtwFile = exportToMkProjectFile;

/**
 * Exports official Seagull BarTender XML Script (.btxml) for BarTender 2016 Automation / Integration Builder.
 */
export function exportToBtxmlFile(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): string {
  const targetBtw = doc.sourceFileName || `${sanitizeFileName(doc.name)}.btw`;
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
    <FormatSetup>
      <Format>${escapeXml(targetBtw)}</Format>
      <PrintSetup>
        <Printer>${escapeXml(doc.metadata.printer || 'Zebra ZT411 300dpi')}</Printer>
        <IdenticalCopiesOfLabel>1</IdenticalCopiesOfLabel>
        <NumberSerializedLabels>1</NumberSerializedLabels>
      </PrintSetup>
${namedSubStrings}
    </FormatSetup>
    <Print />
  </Command>
</XMLScript>`;

  const filename = `${sanitizeFileName(doc.name)}.btxml`;
  triggerBlobDownload(new Blob([xml], { type: 'application/xml;charset=utf-8' }), filename);
  return filename;
}

/**
 * Exports a 300-DPI PNG with embedded physical DPI metadata (pHYs chunk),
 * so BarTender 2016 R8 (all editions: Basic, Pro, Automation, Enterprise)
 * imports it at exact 1:1 millimeter physical size automatically.
 */
export async function exportToPngFile(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): Promise<string> {
  const dpi = doc.dpi || 300;
  const canvas = await renderLabelToCanvas(doc, fieldCtx, dpi);
  const pngBytes = await canvasToPngBytes(canvas, dpi);
  const filename = `${sanitizeFileName(doc.name)}_${dpi}dpi_${doc.widthMm}x${doc.heightMm}mm.png`;
  triggerBlobDownload(new Blob([pngBytes.buffer as ArrayBuffer], { type: 'image/png' }), filename);
  return filename;
}

export async function exportToSvgFile(
  doc: LabelDocument,
  fieldCtx: DynamicFieldContext
): Promise<string> {
  const canvas = await renderLabelToCanvas(doc, fieldCtx, doc.dpi || 300);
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
