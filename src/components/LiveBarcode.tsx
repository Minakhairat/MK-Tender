import React, { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { BarcodeFormat } from '../types/label';

interface LiveBarcodeProps {
  value: string;
  format: BarcodeFormat;
  lineColor?: string;
  background?: string;
  displayValue?: boolean;
  fontSizePt?: number;
  fontFamily?: string;
  pxPerMm?: number;
}

export const LiveBarcode: React.FC<LiveBarcodeProps> = ({
  value,
  format,
  lineColor = '#000000',
  background = '#ffffff',
  displayValue = true,
  fontSizePt = 9,
  fontFamily = 'Arial',
  pxPerMm = 4,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const cleanVal = (value || '').trim();

  useEffect(() => {
    if (!svgRef.current) return;
    if (!cleanVal) {
      setErrorMsg('أدخل قيمة الباركود');
      return;
    }

    // Render ONLY the crisp barcode bars in SVG with preserveAspectRatio="none".
    // Human-readable digits are rendered separately in crisp UNSTRETCHED HTML so
    // the barcode font NEVER gets warped, squished, or changed!
    const renderBarsWithFormat = (fmt: BarcodeFormat) => {
      if (!svgRef.current) return;
      JsBarcode(svgRef.current, cleanVal, {
        format: fmt,
        lineColor,
        background: 'transparent',
        displayValue: false,
        margin: 0,
        width: 2,
        height: 100,
      });
      svgRef.current.setAttribute('preserveAspectRatio', 'none');
      svgRef.current.setAttribute('shape-rendering', 'crispEdges');
      svgRef.current.style.width = '100%';
      svgRef.current.style.height = '100%';
    };

    try {
      renderBarsWithFormat(format);
      setErrorMsg(null);
    } catch {
      try {
        renderBarsWithFormat('CODE128');
        setErrorMsg(null);
      } catch {
        setErrorMsg('تعذر ترميز قيمة الباركود');
      }
    }
  }, [cleanVal, format, lineColor]);

  if (errorMsg) {
    return (
      <div
        className="w-full h-full flex flex-col items-center justify-center border border-dashed border-red-400 bg-red-50/90 text-red-700 px-1 text-center overflow-hidden"
        style={{ backgroundColor: background }}
      >
        <span className="text-[10px] font-semibold leading-tight">{errorMsg}</span>
      </div>
    );
  }

  const digitFontPx = Math.max(8, fontSizePt * 0.352778 * pxPerMm);

  return (
    <div
      className="w-full h-full overflow-hidden flex flex-col justify-between px-[1.5%] py-[1%]"
      style={{ backgroundColor: background }}
    >
      <div className="flex-1 min-h-0 w-full">
        <svg ref={svgRef} className="w-full h-full block" />
      </div>
      {displayValue && cleanVal && (
        <div
          dir="ltr"
          className="w-full text-center leading-none whitespace-nowrap overflow-hidden select-none pointer-events-none pt-[2px]"
          style={{
            color: lineColor,
            fontFamily: `"${fontFamily || 'Arial'}", Arial, "Courier New", sans-serif`,
            fontSize: `${digitFontPx}px`,
            fontWeight: 500,
            letterSpacing: '0.08em',
          }}
        >
          {cleanVal}
        </div>
      )}
    </div>
  );
};
