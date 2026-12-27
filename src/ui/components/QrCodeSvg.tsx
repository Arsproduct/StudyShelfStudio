// Offline SVG QR Code Renderer (Zero external API, dark-mode safe white quiet zone)

import { useMemo } from 'react';
import { generateQrMatrix, qrMatrixToSvgPath } from './qrGenerator';

export interface QrCodeSvgProps {
  value: string;
  sizePx?: number;
  label?: string;
  className?: string;
}

export function QrCodeSvg({
  value,
  sizePx = 220,
  label = '同期設定引き継ぎQRコード',
  className = '',
}: QrCodeSvgProps) {
  const encoded = useMemo(() => {
    try {
      const matrix = generateQrMatrix(value);
      const svg = qrMatrixToSvgPath(matrix, 4);
      return { ok: true as const, ...svg, version: matrix.version };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'QRコード生成に失敗しました',
      };
    }
  }, [value]);

  if (!encoded.ok) {
    return (
      <div className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
        {encoded.error}
      </div>
    );
  }

  return (
    <div
      className={`inline-flex flex-col items-center gap-2 rounded-2xl bg-white p-3 border border-slate-200 shadow-xs ${className}`}
    >
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${encoded.viewBoxSize} ${encoded.viewBoxSize}`}
        width={sizePx}
        height={sizePx}
        shapeRendering="crispEdges"
        className="max-w-full h-auto block"
      >
        <rect
          x={0}
          y={0}
          width={encoded.viewBoxSize}
          height={encoded.viewBoxSize}
          fill="#FFFFFF"
        />
        <path d={encoded.pathData} fill="#0F172A" />
      </svg>
      <span className="text-[10px] font-medium text-slate-500 tabular-nums">
        オフライン生成 SVG QR · Version {encoded.version}
      </span>
    </div>
  );
}
