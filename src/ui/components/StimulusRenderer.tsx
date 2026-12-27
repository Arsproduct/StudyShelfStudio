// Unified 4-Type Stimulus Renderer (xy_plot / bar / table / svg) + Tap-to-Expand Lightbox
// Responsive viewBox-based rendering that never overflows at 390px, 412px, or 1280px.

import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  BarStimulus,
  StimulusV3,
  SvgStimulus,
  TableStimulus,
  XYPlotStimulus,
} from '../../domain/schema';
import { sanitizeSvg } from '../../domain/sanitize';
import { MathText } from './MathText';

const SERIES_PALETTE = [
  '#1D4ED8',
  '#059669',
  '#E11D48',
  '#D97706',
  '#7C3AED',
  '#0891B2',
];

function stripSimpleMathDelimiters(text: string): string {
  return text
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\circ/g, '°')
    .replace(/\\ln/g, 'ln')
    .replace(/[\\{}]/g, '')
    .trim();
}

function computeNiceScale(minVal: number, maxVal: number, tickCount: number = 5): {
  min: number;
  max: number;
  ticks: number[];
} {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] };
  }
  if (minVal === maxVal) {
    const pad = Math.abs(minVal) > 0 ? Math.abs(minVal) * 0.2 : 1;
    return computeNiceScale(minVal - pad, maxVal + pad, tickCount);
  }

  const range = maxVal - minVal;
  const roughStep = range / Math.max(2, tickCount - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let niceNorm: number;
  if (norm <= 1) niceNorm = 1;
  else if (norm <= 2) niceNorm = 2;
  else if (norm <= 2.5) niceNorm = 2.5;
  else if (norm <= 5) niceNorm = 5;
  else niceNorm = 10;

  const step = niceNorm * mag;
  const niceMin = Math.floor(minVal / step) * step;
  const niceMax = Math.ceil(maxVal / step) * step;

  const ticks: number[] = [];
  const maxSteps = 12;
  for (let i = 0; i <= maxSteps; i += 1) {
    const val = Number((niceMin + i * step).toFixed(6));
    if (val > niceMax + step * 0.001) break;
    ticks.push(val);
  }
  return { min: niceMin, max: niceMax, ticks };
}

function formatAxisTick(value: number): string {
  if (Math.abs(value) >= 10000 || (Math.abs(value) > 0 && Math.abs(value) < 0.01)) {
    return value.toExponential(1);
  }
  if (Number.isInteger(value)) return String(value);
  return Number(value.toFixed(2)).toString();
}

function getStrokeDasharray(style?: 'solid' | 'dashed' | 'dotted' | 'scatter'): string | undefined {
  if (style === 'dashed') return '7 5';
  if (style === 'dotted') return '2.5 4';
  return undefined;
}

/**
 * Generates a smooth monotone-clamped cubic Bezier path for curves / energy diagrams.
 */
function buildSmoothPath(coords: ReadonlyArray<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0]!.x.toFixed(2)} ${coords[0]!.y.toFixed(2)}`;
  if (coords.length === 2) {
    return `M ${coords[0]!.x.toFixed(2)} ${coords[0]!.y.toFixed(2)} L ${coords[1]!.x.toFixed(2)} ${coords[1]!.y.toFixed(2)}`;
  }

  let d = `M ${coords[0]!.x.toFixed(2)} ${coords[0]!.y.toFixed(2)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)]!;
    const p1 = coords[i]!;
    const p2 = coords[i + 1]!;
    const p3 = coords[Math.min(coords.length - 1, i + 2)]!;

    const tension = 0.22;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function buildPolylinePath(coords: ReadonlyArray<{ x: number; y: number }>): string {
  return coords
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(' ');
}

// ============================================================================
// 1. XY Plot Renderer (line / curve / scatter / energy_diagram)
// ============================================================================

function XYPlotView({ stimulus }: { stimulus: XYPlotStimulus }) {
  const width = 520;
  const height = 300;
  const pad = { top: 26, right: 24, bottom: 52, left: 62 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const allPoints = stimulus.series.flatMap((s) => s.points);
  const rawXMin = Math.min(
    ...allPoints.map((p) => p.x),
    ...(stimulus.refLines?.filter((r) => r.axis === 'x').map((r) => r.value) ?? []),
  );
  const rawXMax = Math.max(
    ...allPoints.map((p) => p.x),
    ...(stimulus.refLines?.filter((r) => r.axis === 'x').map((r) => r.value) ?? []),
  );
  const rawYMin = Math.min(
    ...allPoints.map((p) => p.y),
    ...(stimulus.refLines?.filter((r) => r.axis === 'y').map((r) => r.value) ?? []),
  );
  const rawYMax = Math.max(
    ...allPoints.map((p) => p.y),
    ...(stimulus.refLines?.filter((r) => r.axis === 'y').map((r) => r.value) ?? []),
  );

  const xScale = useMemo(() => {
    const min = stimulus.xAxis.min ?? rawXMin;
    const max = stimulus.xAxis.max ?? rawXMax;
    const computed = computeNiceScale(min, max, 5);
    return {
      min: stimulus.xAxis.min ?? computed.min,
      max: stimulus.xAxis.max ?? computed.max,
      ticks: computed.ticks.filter(
        (t) => t >= (stimulus.xAxis.min ?? computed.min) - 1e-6 && t <= (stimulus.xAxis.max ?? computed.max) + 1e-6,
      ),
    };
  }, [stimulus.xAxis.min, stimulus.xAxis.max, rawXMin, rawXMax]);

  const yScale = useMemo(() => {
    const min = stimulus.yAxis.min ?? rawYMin;
    const max = stimulus.yAxis.max ?? rawYMax;
    const computed = computeNiceScale(min, max, 5);
    return {
      min: stimulus.yAxis.min ?? computed.min,
      max: stimulus.yAxis.max ?? computed.max,
      ticks: computed.ticks.filter(
        (t) => t >= (stimulus.yAxis.min ?? computed.min) - 1e-6 && t <= (stimulus.yAxis.max ?? computed.max) + 1e-6,
      ),
    };
  }, [stimulus.yAxis.min, stimulus.yAxis.max, rawYMin, rawYMax]);

  const mapX = (x: number) => {
    const span = xScale.max - xScale.min || 1;
    return pad.left + ((x - xScale.min) / span) * plotW;
  };

  const mapY = (y: number) => {
    const span = yScale.max - yScale.min || 1;
    return pad.top + plotH - ((y - yScale.min) / span) * plotH;
  };

  const isSmooth =
    stimulus.variant === 'curve' || stimulus.variant === 'energy_diagram';

  const xLabelFull = stimulus.xAxis.unit
    ? `${stripSimpleMathDelimiters(stimulus.xAxis.label)} (${stimulus.xAxis.unit})`
    : stripSimpleMathDelimiters(stimulus.xAxis.label);

  const yLabelFull = stimulus.yAxis.unit
    ? `${stripSimpleMathDelimiters(stimulus.yAxis.label)} (${stimulus.yAxis.unit})`
    : stripSimpleMathDelimiters(stimulus.yAxis.label);

  return (
    <div className="space-y-2.5">
      {stimulus.title && (
        <div className="text-center text-sm font-semibold text-ink">
          <MathText html={stimulus.title} inline />
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
        {stimulus.series.map((s, idx) => {
          const color = s.color ?? SERIES_PALETTE[idx % SERIES_PALETTE.length]!;
          const isScatter = s.style === 'scatter' || stimulus.variant === 'scatter';
          return (
            <span key={s.id ?? `${s.label}-${idx}`} className="inline-flex items-center gap-1.5">
              {isScatter ? (
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
              ) : (
                <svg width="20" height="8" viewBox="0 0 20 8" aria-hidden="true" className="shrink-0">
                  <line
                    x1="1"
                    y1="4"
                    x2="19"
                    y2="4"
                    stroke={color}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray={getStrokeDasharray(s.style)}
                  />
                </svg>
              )}
              <MathText html={s.label} inline />
            </span>
          );
        })}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block select-none"
        role="img"
        aria-label={stimulus.title ? stripSimpleMathDelimiters(stimulus.title) : 'グラフ'}
      >
        {/* Plot Area Background */}
        <rect
          x={pad.left}
          y={pad.top}
          width={plotW}
          height={plotH}
          rx={6}
          fill="var(--color-elevated)"
          fillOpacity={0.55}
        />

        {/* Horizontal Gridlines & Y Ticks */}
        {yScale.ticks.map((tick) => {
          const y = mapY(tick);
          return (
            <g key={`yt-${tick}`}>
              <line
                x1={pad.left}
                y1={y}
                x2={pad.left + plotW}
                y2={y}
                stroke="var(--color-border)"
                strokeWidth={1}
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                fontSize={11}
                fill="var(--color-ink-muted)"
                className="tabular-nums"
              >
                {formatAxisTick(tick)}
              </text>
            </g>
          );
        })}

        {/* Vertical Gridlines & X Ticks */}
        {xScale.ticks.map((tick) => {
          const x = mapX(tick);
          return (
            <g key={`xt-${tick}`}>
              <line
                x1={x}
                y1={pad.top}
                x2={x}
                y2={pad.top + plotH}
                stroke="var(--color-border)"
                strokeWidth={1}
                strokeOpacity={0.65}
              />
              <text
                x={x}
                y={pad.top + plotH + 18}
                textAnchor="middle"
                fontSize={11}
                fill="var(--color-ink-muted)"
                className="tabular-nums"
              >
                {formatAxisTick(tick)}
              </text>
            </g>
          );
        })}

        {/* Axes Borders */}
        <line
          x1={pad.left}
          y1={pad.top}
          x2={pad.left}
          y2={pad.top + plotH}
          stroke="var(--color-ink-muted)"
          strokeWidth={1.5}
        />
        <line
          x1={pad.left}
          y1={pad.top + plotH}
          x2={pad.left + plotW}
          y2={pad.top + plotH}
          stroke="var(--color-ink-muted)"
          strokeWidth={1.5}
        />

        {/* Reference Lines */}
        {stimulus.refLines?.map((ref, idx) => {
          const stroke = ref.color ?? '#94A3B8';
          const dash = getStrokeDasharray(ref.style ?? 'dashed');
          if (ref.axis === 'y') {
            const y = mapY(ref.value);
            const cleanLabel = ref.label ? stripSimpleMathDelimiters(ref.label) : '';
            const pillW = Math.min(165, cleanLabel.length * 8.5 + 16);
            // If a labeled point sits near the right edge on this y level, place refLine label on the left edge instead
            const rightEdgeCrowded = allPoints.some(
              (pt) =>
                Boolean(pt.label) &&
                mapX(pt.x) > pad.left + plotW - pillW - 18 &&
                Math.abs(mapY(pt.y) - y) < 26,
            );
            const pillX = rightEdgeCrowded ? pad.left + 6 : pad.left + plotW - pillW - 4;
            const textX = rightEdgeCrowded ? pad.left + 12 : pad.left + plotW - 10;
            const textAnchor = rightEdgeCrowded ? 'start' : 'end';
            const labelAbove = y > pad.top + 22;
            const rectY = labelAbove ? y - 19 : y + 4;
            const textY = labelAbove ? y - 7 : y + 16;

            return (
              <g key={`ref-y-${idx}`}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={pad.left + plotW}
                  y2={y}
                  stroke={stroke}
                  strokeWidth={1.4}
                  strokeDasharray={dash}
                />
                {cleanLabel && (
                  <g>
                    <rect
                      x={pillX}
                      y={rectY}
                      width={pillW}
                      height={16}
                      rx={4}
                      fill="var(--color-surface)"
                      fillOpacity={0.92}
                    />
                    <text
                      x={textX}
                      y={textY}
                      textAnchor={textAnchor}
                      fontSize={10}
                      fontWeight={600}
                      fill={stroke}
                    >
                      {cleanLabel}
                    </text>
                  </g>
                )}
              </g>
            );
          }
          const x = mapX(ref.value);
          return (
            <g key={`ref-x-${idx}`}>
              <line
                x1={x}
                y1={pad.top}
                x2={x}
                y2={pad.top + plotH}
                stroke={stroke}
                strokeWidth={1.4}
                strokeDasharray={dash}
              />
              {ref.label && (
                <text
                  x={Math.min(pad.left + plotW - 6, x + 6)}
                  y={pad.top + 14}
                  textAnchor={x > pad.left + plotW - 70 ? 'end' : 'start'}
                  fontSize={10}
                  fontWeight={600}
                  fill={stroke}
                >
                  {stripSimpleMathDelimiters(ref.label)}
                </text>
              )}
            </g>
          );
        })}

        {/* Data Series */}
        {stimulus.series.map((s, sIdx) => {
          const color = s.color ?? SERIES_PALETTE[sIdx % SERIES_PALETTE.length]!;
          const coords = s.points.map((pt) => ({
            x: mapX(pt.x),
            y: mapY(pt.y),
            label: pt.label,
          }));
          const isScatter = s.style === 'scatter' || stimulus.variant === 'scatter';
          const pathD = isSmooth ? buildSmoothPath(coords) : buildPolylinePath(coords);

          return (
            <g key={s.id ?? `series-${sIdx}`}>
              {!isScatter && coords.length > 1 && (
                <path
                  d={pathD}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={getStrokeDasharray(s.style)}
                />
              )}
              {coords.map((pt, pIdx) => {
                const cleanPtLabel = pt.label ? stripSimpleMathDelimiters(pt.label) : '';
                // If an annotation sits just above this point, place point label neatly below the point
                const hasAnnotationAbove = Boolean(
                  cleanPtLabel &&
                    stimulus.annotations?.some((ann) => {
                      const ax = mapX(ann.x);
                      const ay = mapY(ann.y);
                      return Math.abs(ax - pt.x) < 75 && ay <= pt.y && pt.y - ay < 36;
                    }),
                );
                const labelY = hasAnnotationAbove ? pt.y + 16 : pt.y - 10;
                const clampedX = Math.max(
                  pad.left + 26,
                  Math.min(pad.left + plotW - 26, pt.x),
                );
                const estPtW = Math.min(130, Math.max(36, cleanPtLabel.length * 10 + 10));

                return (
                  <g key={`pt-${sIdx}-${pIdx}`}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isScatter ? 4.5 : 3.6}
                      fill={color}
                      stroke="var(--color-surface)"
                      strokeWidth={1.6}
                    />
                    {cleanPtLabel && (
                      <g>
                        <rect
                          x={clampedX - estPtW / 2}
                          y={labelY - 11}
                          width={estPtW}
                          height={15}
                          rx={4}
                          fill="var(--color-surface)"
                          fillOpacity={0.85}
                        />
                        <text
                          x={clampedX}
                          y={labelY}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontWeight={600}
                          fill="var(--color-ink)"
                        >
                          {cleanPtLabel}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Annotations */}
        {stimulus.annotations?.map((ann, idx) => {
          const x = mapX(ann.x);
          const y = mapY(ann.y);
          const text = stripSimpleMathDelimiters(ann.text);
          const anchor =
            ann.align === 'left' ? 'start' : ann.align === 'right' ? 'end' : 'middle';
          const estW = Math.min(200, Math.max(48, text.length * 7.8 + 14));
          const rectX =
            anchor === 'start' ? x - 4 : anchor === 'end' ? x - estW + 4 : x - estW / 2;
          return (
            <g key={`ann-${idx}`}>
              <rect
                x={Math.max(pad.left + 2, Math.min(pad.left + plotW - estW - 2, rectX))}
                y={Math.max(pad.top + 2, y - 13)}
                width={estW}
                height={18}
                rx={5}
                fill="var(--color-surface)"
                fillOpacity={0.92}
                stroke="var(--color-border-strong)"
                strokeWidth={0.8}
              />
              <text
                x={Math.max(pad.left + 8, Math.min(pad.left + plotW - 8, x))}
                y={Math.max(pad.top + 14, y)}
                textAnchor={anchor}
                fontSize={10.5}
                fontWeight={600}
                fill="var(--color-ink)"
              >
                {text}
              </text>
            </g>
          );
        })}

        {/* Axis Titles */}
        <text
          x={pad.left + plotW / 2}
          y={height - 10}
          textAnchor="middle"
          fontSize={12}
          fontWeight={600}
          fill="var(--color-ink-muted)"
        >
          {xLabelFull}
        </text>
        <text
          x={16}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          fontSize={12}
          fontWeight={600}
          fill="var(--color-ink-muted)"
          transform={`rotate(-90 16 ${pad.top + plotH / 2})`}
        >
          {yLabelFull}
        </text>
      </svg>
    </div>
  );
}

// ============================================================================
// 2. Bar Chart Renderer
// ============================================================================

function BarChartView({ stimulus }: { stimulus: BarStimulus }) {
  const width = 520;
  const height = 290;
  const pad = { top: 28, right: 20, bottom: 54, left: 60 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const allValues = stimulus.series.flatMap((s) => s.values);
  const rawMin = Math.min(0, ...allValues);
  const rawMax = Math.max(1, ...allValues);

  const yScale = useMemo(() => {
    const min = stimulus.yMin ?? rawMin;
    const max = stimulus.yMax ?? rawMax * 1.12;
    const computed = computeNiceScale(min, max, 5);
    return {
      min: stimulus.yMin ?? computed.min,
      max: stimulus.yMax ?? computed.max,
      ticks: computed.ticks.filter(
        (t) => t >= (stimulus.yMin ?? computed.min) - 1e-6 && t <= (stimulus.yMax ?? computed.max) + 1e-6,
      ),
    };
  }, [stimulus.yMin, stimulus.yMax, rawMin, rawMax]);

  const mapY = (v: number) => {
    const span = yScale.max - yScale.min || 1;
    return pad.top + plotH - ((v - yScale.min) / span) * plotH;
  };

  const baselineY = mapY(Math.max(yScale.min, 0));
  const categoryCount = Math.max(1, stimulus.categories.length);
  const groupW = plotW / categoryCount;
  const seriesCount = Math.max(1, stimulus.series.length);
  const innerGroupW = groupW * 0.68;
  const barGap = seriesCount > 1 ? 4 : 0;
  const barW = Math.min(54, Math.max(12, (innerGroupW - barGap * (seriesCount - 1)) / seriesCount));

  const yLabelFull = stimulus.yLabel
    ? stimulus.yUnit
      ? `${stripSimpleMathDelimiters(stimulus.yLabel)} (${stimulus.yUnit})`
      : stripSimpleMathDelimiters(stimulus.yLabel)
    : stimulus.yUnit ?? '';

  return (
    <div className="space-y-2.5">
      {stimulus.title && (
        <div className="text-center text-sm font-semibold text-ink">
          <MathText html={stimulus.title} inline />
        </div>
      )}

      {stimulus.series.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-ink-muted">
          {stimulus.series.map((s, idx) => {
            const color = s.color ?? SERIES_PALETTE[idx % SERIES_PALETTE.length]!;
            return (
              <span key={s.id ?? `${s.label}-${idx}`} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: color }}
                />
                <MathText html={s.label} inline />
              </span>
            );
          })}
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block select-none"
        role="img"
        aria-label={stimulus.title ? stripSimpleMathDelimiters(stimulus.title) : '棒グラフ'}
      >
        <rect
          x={pad.left}
          y={pad.top}
          width={plotW}
          height={plotH}
          rx={6}
          fill="var(--color-elevated)"
          fillOpacity={0.55}
        />

        {/* Y Gridlines & Ticks */}
        {yScale.ticks.map((tick) => {
          const y = mapY(tick);
          return (
            <g key={`bar-yt-${tick}`}>
              <line
                x1={pad.left}
                y1={y}
                x2={pad.left + plotW}
                y2={y}
                stroke="var(--color-border)"
                strokeWidth={1}
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                fontSize={11}
                fill="var(--color-ink-muted)"
                className="tabular-nums"
              >
                {formatAxisTick(tick)}
              </text>
            </g>
          );
        })}

        {/* Axes */}
        <line
          x1={pad.left}
          y1={pad.top}
          x2={pad.left}
          y2={pad.top + plotH}
          stroke="var(--color-ink-muted)"
          strokeWidth={1.5}
        />
        <line
          x1={pad.left}
          y1={baselineY}
          x2={pad.left + plotW}
          y2={baselineY}
          stroke="var(--color-ink-muted)"
          strokeWidth={1.5}
        />

        {/* Bars & Category Labels */}
        {stimulus.categories.map((cat, cIdx) => {
          const groupCenterX = pad.left + groupW * (cIdx + 0.5);
          const totalBarsW = barW * seriesCount + barGap * (seriesCount - 1);
          const startX = groupCenterX - totalBarsW / 2;

          return (
            <g key={`cat-${cIdx}`}>
              {stimulus.series.map((s, sIdx) => {
                const value = s.values[cIdx] ?? 0;
                const color = s.color ?? SERIES_PALETTE[sIdx % SERIES_PALETTE.length]!;
                const x = startX + sIdx * (barW + barGap);
                const valY = mapY(value);
                const y = Math.min(valY, baselineY);
                const h = Math.max(2, Math.abs(baselineY - valY));

                return (
                  <g key={`b-${cIdx}-${sIdx}`}>
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={4}
                      fill={color}
                      fillOpacity={0.92}
                    />
                    {stimulus.showValues !== false && (
                      <text
                        x={x + barW / 2}
                        y={value >= 0 ? y - 6 : y + h + 13}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={700}
                        fill="var(--color-ink)"
                        className="tabular-nums"
                      >
                        {formatAxisTick(value)}
                      </text>
                    )}
                  </g>
                );
              })}

              <text
                x={groupCenterX}
                y={pad.top + plotH + 20}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={600}
                fill="var(--color-ink)"
              >
                {stripSimpleMathDelimiters(cat)}
              </text>
            </g>
          );
        })}

        {stimulus.xLabel && (
          <text
            x={pad.left + plotW / 2}
            y={height - 10}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill="var(--color-ink-muted)"
          >
            {stripSimpleMathDelimiters(stimulus.xLabel)}
          </text>
        )}

        {yLabelFull && (
          <text
            x={16}
            y={pad.top + plotH / 2}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill="var(--color-ink-muted)"
            transform={`rotate(-90 16 ${pad.top + plotH / 2})`}
          >
            {yLabelFull}
          </text>
        )}
      </svg>
    </div>
  );
}

// ============================================================================
// 3. Table Stimulus Renderer (KaTeX-enabled, mobile horizontal scroll safe)
// ============================================================================

function TableView({ stimulus }: { stimulus: TableStimulus }) {
  return (
    <div className="overflow-x-auto max-w-full scroll-thin rounded-xl border border-border">
      <table className="w-full min-w-[320px] border-collapse text-left text-xs sm:text-sm">
        <thead>
          <tr className="bg-elevated border-b border-border">
            {stimulus.headers.map((header, idx) => (
              <th
                key={`th-${idx}`}
                className="px-3 py-2.5 font-semibold text-ink whitespace-nowrap"
              >
                <MathText html={header} inline />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-surface">
          {stimulus.rows.map((row, rIdx) => (
            <tr
              key={`tr-${rIdx}`}
              className={rIdx % 2 === 1 ? 'bg-elevated/40' : 'bg-surface'}
            >
              {row.map((cell, cIdx) => (
                <td
                  key={`td-${rIdx}-${cIdx}`}
                  className={`px-3 py-2.5 align-top text-ink ${cIdx === 0 ? 'font-medium' : ''}`}
                >
                  <MathText html={cell} inline />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ============================================================================
// 4. Sanitized SVG Stimulus Renderer (v2.0.0 & v3.0.0 compatible)
// ============================================================================

function SvgView({ stimulus }: { stimulus: SvgStimulus }) {
  const safeSvg = useMemo(() => sanitizeSvg(stimulus.svg_html), [stimulus.svg_html]);
  return (
    <div
      className="w-full overflow-hidden rounded-xl bg-white dark:bg-slate-100 border border-border p-2.5 [&_svg]:w-full [&_svg]:h-auto [&_svg]:max-w-full [&_svg]:block"
      dangerouslySetInnerHTML={{ __html: safeSvg }}
    />
  );
}

// ============================================================================
// Main StimulusRenderer + Shared Lightbox Modal
// ============================================================================

export interface StimulusRendererProps {
  stimulus: StimulusV3;
  className?: string;
}

const ZOOM_STEPS = [1, 1.5, 2] as const;

export function StimulusRenderer({ stimulus, className = '' }: StimulusRendererProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);

  const zoomScale = ZOOM_STEPS[zoomIndex] ?? 1;

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  const openLightbox = () => {
    setZoomIndex(0);
    setLightboxOpen(true);
  };

  const cycleZoom = () => {
    setZoomIndex((prev) => (prev + 1) % ZOOM_STEPS.length);
  };

  const renderContent = () => {
    switch (stimulus.type) {
      case 'xy_plot':
        return <XYPlotView stimulus={stimulus} />;
      case 'bar':
        return <BarChartView stimulus={stimulus} />;
      case 'table':
        return <TableView stimulus={stimulus} />;
      case 'svg':
        return <SvgView stimulus={stimulus} />;
    }
  };

  return (
    <>
      <figure
        className={`relative rounded-2xl border border-border bg-surface p-3 sm:p-4 max-w-full ${className}`}
      >
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="min-w-0 flex-1">
            {stimulus.caption && (
              <figcaption className="text-xs font-medium text-ink-muted leading-snug">
                <MathText html={stimulus.caption} inline />
              </figcaption>
            )}
          </div>
          <button
            type="button"
            onClick={openLightbox}
            aria-label="図表を拡大表示"
            className="shrink-0 min-w-[44px] min-h-[44px] -mt-2 -mr-2 rounded-xl flex items-center justify-center text-ink-muted hover:text-brand hover:bg-brand-soft transition-colors"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={openLightbox}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openLightbox();
            }
          }}
          aria-label="タップして図表を拡大"
          className="cursor-zoom-in rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {renderContent()}
        </div>
      </figure>

      {/* Common Tap-to-Expand Lightbox */}
      <AnimatePresence>
        {lightboxOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setLightboxOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="図表の拡大表示"
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-4xl max-h-[90dvh] flex flex-col rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden"
            >
              {/* Lightbox Header */}
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-border bg-elevated/60">
                <div className="min-w-0 flex-1 text-sm font-semibold text-ink truncate">
                  {stimulus.caption ? (
                    <MathText html={stimulus.caption} inline />
                  ) : (
                    '図表プレビュー'
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={cycleZoom}
                    aria-label={`ズーム倍率切替（現在 ${Math.round(zoomScale * 100)}%）`}
                    className="min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold text-ink hover:bg-border/50 transition-colors tabular-nums"
                  >
                    {zoomScale > 1 ? (
                      <ZoomOut className="h-4 w-4 text-brand" />
                    ) : (
                      <ZoomIn className="h-4 w-4 text-brand" />
                    )}
                    <span>{Math.round(zoomScale * 100)}%</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(false)}
                    aria-label="閉じる"
                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-border/50 transition-colors"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Zoomable Viewport */}
              <div className="flex-1 overflow-auto p-4 sm:p-6 scroll-thin">
                <div
                  style={{
                    width: `${Math.round(zoomScale * 100)}%`,
                    minWidth: '100%',
                  }}
                  className="transition-[width] duration-200"
                >
                  {renderContent()}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
