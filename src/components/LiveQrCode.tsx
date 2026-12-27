import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface LiveQrCodeProps {
  value: string;
  errorCorrection?: 'L' | 'M' | 'Q' | 'H';
  foreground?: string;
  background?: string;
  margin?: number;
}

export const LiveQrCode: React.FC<LiveQrCodeProps> = ({
  value,
  errorCorrection = 'M',
  foreground = '#000000',
  background = '#ffffff',
  margin = 1,
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    const text = (value || 'MK').trim();
    QRCode.toDataURL(text || 'MK', {
      errorCorrectionLevel: errorCorrection,
      margin,
      width: 512,
      color: {
        dark: foreground,
        light: background,
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [value, errorCorrection, foreground, background, margin]);

  if (!dataUrl) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-500 text-[10px]">
        QR
      </div>
    );
  }

  return (
    <div
      className="w-full h-full flex items-center justify-center overflow-hidden"
      style={{ backgroundColor: background }}
    >
      <img
        src={dataUrl}
        alt="QR Code"
        draggable={false}
        className="w-full h-full object-contain pointer-events-none select-none"
        style={{ imageRendering: 'pixelated' }}
      />
    </div>
  );
};
