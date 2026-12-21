import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { DissonancePoint, InstrumentProfile, ScaleDegree } from '../types/music';
import { WESTERN_REFERENCES, findNearestWesternInterval } from '../data/presets';
import { centsToRatio, ratioToCents } from '../math/dissonance';
import { synthEngine } from '../audio/synthEngine';

interface DissonanceChartProps {
  curve: DissonancePoint[];
  degrees: ScaleDegree[];
  instrumentA: InstrumentProfile;
  instrumentB: InstrumentProfile;
  baseFreq: number;
  droneEnabled: boolean;
  showWesternRefs: boolean;
  onShowWesternRefsChange: (show: boolean) => void;
  prominenceThreshold: number;
  onProminenceThresholdChange: (value: number) => void;
  activeRatio: number | null;
  onActiveRatioChange: (ratio: number | null) => void;
  /** Intervalle eines gerade klingenden Akkords (leuchten kurz auf). */
  highlightedRatios?: number[];
}

// ───────────── Konstanten ─────────────

const PAD = { top: 26, right: 18, bottom: 40, left: 46 };
const X_TICKS = [0, 200, 400, 500, 700, 900, 1200, 1400];
/** Besonders wichtige Referenzen werden etwas kräftiger gezeichnet. */
const KEY_REFERENCES = new Set(['m3', 'M3', 'P4', 'P5', 'P8']);
/** Trefferradius (px) für Klicks auf Ruhetöne. */
const DOT_HIT_RADIUS = 13;
/** Ab dieser Bewegung (px) wird ein Klick auf einen Ruheton zum Drag. */
const DRAG_THRESHOLD = 4;
/** Toleranz (ct), innerhalb der `activeRatio` als „auf dieser Stufe“ gilt. */
const ACTIVE_TOLERANCE_CENTS = 10;

/** Detailgrad-Regler: 0 = wenige Ruhetöne (hohe Prominenz), 1 = viele (geringe Prominenz). */
const PROMINENCE_MAX = 0.08;
const PROMINENCE_MIN = 0.008;
const prominenceToSlider = (p: number) => Math.log(PROMINENCE_MAX / p) / Math.log(PROMINENCE_MAX / PROMINENCE_MIN);
const sliderToProminence = (v: number) => PROMINENCE_MAX * Math.pow(PROMINENCE_MIN / PROMINENCE_MAX, v);

// ───────────── Formatierung ─────────────

const fmtCents = (c: number) => `${c >= 0 ? '+' : '−'}${Math.abs(Math.round(c))} ct`;
const fmtRatio = (r: number) => `${r.toFixed(3)}×`;
const fmtHz = (f: number) => `${f.toFixed(1)} Hz`;

function intervalHint(cents: number): string {
  const nearest = findNearestWesternInterval(cents);
  const dev = Math.round(nearest.deviationCents);
  return Math.abs(dev) <= 5 ? `~ ${nearest.name}` : `~ ${nearest.name} ${dev > 0 ? '+' : '−'}${Math.abs(dev)} ct`;
}

// ───────────── Hooks ─────────────

/** Misst die Größe eines Elements per ResizeObserver. */
function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  /** Auf einen Ruheton gedrückt und noch nicht bewegt → beim Loslassen kein Drag. */
  pendingDegree: ScaleDegree | null;
  auditioning: boolean;
}

export default function DissonanceChart({
  curve,
  degrees,
  instrumentA,
  instrumentB,
  baseFreq,
  droneEnabled,
  showWesternRefs,
  onShowWesternRefsChange,
  prominenceThreshold,
  onProminenceThresholdChange,
  activeRatio,
  onActiveRatioChange,
  highlightedRatios,
}: DissonanceChartProps) {
  const [containerRef, { width, height }] = useElementSize<HTMLDivElement>();
  const dragRef = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<{ x: number; degreeIndex: number | null } | null>(null);
  const [flashIndex, setFlashIndex] = useState<number | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);

  // Aktuelle Werte für Pointer-Handler (ohne Re-Binding während eines Drags).
  const live = useRef({ instrumentA, instrumentB, baseFreq, droneEnabled, onActiveRatioChange });
  live.current = { instrumentA, instrumentB, baseFreq, droneEnabled, onActiveRatioChange };

  // ── Skalen ──
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = Math.max(0, height - PAD.top - PAD.bottom);
  const minCents = curve.length > 0 ? curve[0].cents : 0;
  const maxCents = curve.length > 0 ? curve[curve.length - 1].cents : 1404;
  const [minD, maxD] = useMemo(() => {
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (const p of curve) {
      if (p.dissonance < lo) lo = p.dissonance;
      if (p.dissonance > hi) hi = p.dissonance;
    }
    for (const d of degrees) if (d.dissonance < lo) lo = d.dissonance;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
    return hi - lo < 1e-9 ? [lo - 0.5, hi + 0.5] : [lo, hi];
  }, [curve, degrees]);

  const xOf = useCallback(
    (cents: number) => PAD.left + ((cents - minCents) / (maxCents - minCents || 1)) * plotW,
    [minCents, maxCents, plotW],
  );
  // 6 % Luft unten, 8 % oben, damit Täler und Spitzen nicht am Rand kleben.
  const yOf = useCallback(
    (d: number) => {
      const t = (d - minD) / (maxD - minD);
      return PAD.top + plotH * (1 - (0.06 + t * 0.86));
    },
    [minD, maxD, plotH],
  );
  const centsAtX = useCallback(
    (x: number) => {
      const t = Math.min(1, Math.max(0, (x - PAD.left) / (plotW || 1)));
      return minCents + t * (maxCents - minCents);
    },
    [minCents, maxCents, plotW],
  );

  // ── Pfade ──
  const { linePath, areaPath } = useMemo(() => {
    if (curve.length < 2 || plotW <= 0 || plotH <= 0) return { linePath: '', areaPath: '' };
    let d = '';
    curve.forEach((p, i) => {
      d += `${i === 0 ? 'M' : 'L'}${xOf(p.cents).toFixed(2)},${yOf(p.dissonance).toFixed(2)}`;
    });
    const bottom = (PAD.top + plotH).toFixed(2);
    const area = `${d}L${xOf(maxCents).toFixed(2)},${bottom}L${xOf(minCents).toFixed(2)},${bottom}Z`;
    return { linePath: d, areaPath: area };
  }, [curve, plotW, plotH, xOf, yOf, minCents, maxCents]);

  const degreePoints = useMemo(
    () => degrees.map((d) => ({ degree: d, x: xOf(d.cents), y: yOf(d.dissonance) })),
    [degrees, xOf, yOf],
  );

  const activeCents = activeRatio !== null ? ratioToCents(activeRatio) : null;
  const activeDegreeIndex =
    activeCents === null
      ? -1
      : degrees.findIndex((d) => Math.abs(d.cents - activeCents) <= ACTIVE_TOLERANCE_CENTS);

  // Akkord-Intervalle (sichtbarer Bereich) und die dazu passenden Ruhetöne.
  const chordCents = (highlightedRatios ?? [])
    .filter((r) => r > 0 && Number.isFinite(r))
    .map(ratioToCents)
    .filter((c) => c >= minCents && c <= maxCents);
  const isChordDegree = (d: ScaleDegree) =>
    chordCents.some((c) => Math.abs(d.cents - c) <= ACTIVE_TOLERANCE_CENTS);

  // ── Pointer-Logik ──
  const localPoint = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const hitDegree = (x: number, y: number): number => {
    let best = -1;
    let bestDist = DOT_HIT_RADIUS;
    degreePoints.forEach((p, i) => {
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist <= bestDist) {
        best = i;
        bestDist = dist;
      }
    });
    return best;
  };

  const playDegreeOneShot = (degree: ScaleDegree, index: number) => {
    const { instrumentA: a, instrumentB: b, baseFreq: f0, droneEnabled: drone } = live.current;
    synthEngine.playNote(b, f0 * degree.ratio, { velocity: 0.8 });
    if (!drone) synthEngine.playNote(a, f0, { velocity: 0.45 });
    setFlashIndex(index);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashIndex(null), 650);
  };

  const finishDrag = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.auditioning) synthEngine.stopAudition();
    setDragging(false);
    live.current.onActiveRatioChange(null);
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || dragRef.current) return;
    const { x, y } = localPoint(e);
    // Klicks in die Achsenränder ignorieren (außer auf Ruhetöne).
    const degreeIndex = hitDegree(x, y);
    const insidePlot = x >= PAD.left - 6 && x <= PAD.left + plotW + 6 && y >= PAD.top && y <= PAD.top + plotH;
    if (degreeIndex < 0 && !insidePlot) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    setHover(null);

    if (degreeIndex >= 0) {
      // Ruheton: sofort als Intervall anspielen; Drag startet erst nach Bewegung.
      const degree = degrees[degreeIndex];
      dragRef.current = { pointerId: e.pointerId, startX: x, startY: y, pendingDegree: degree, auditioning: false };
      playDegreeOneShot(degree, degreeIndex);
      onActiveRatioChange(degree.ratio);
      return;
    }

    const ratio = centsToRatio(centsAtX(x));
    dragRef.current = { pointerId: e.pointerId, startX: x, startY: y, pendingDegree: null, auditioning: true };
    synthEngine.startAudition(instrumentA, instrumentB, baseFreq, ratio);
    onActiveRatioChange(ratio);
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const { x, y } = localPoint(e);
    const drag = dragRef.current;
    if (!drag) {
      const inside = x >= PAD.left && x <= PAD.left + plotW && y >= PAD.top - 4 && y <= PAD.top + plotH;
      const degreeIndex = hitDegree(x, y);
      setHover(inside || degreeIndex >= 0 ? { x: Math.min(PAD.left + plotW, Math.max(PAD.left, x)), degreeIndex: degreeIndex >= 0 ? degreeIndex : null } : null);
      return;
    }
    if (e.pointerId !== drag.pointerId) return;
    const ratio = centsToRatio(centsAtX(x));
    if (!drag.auditioning) {
      if (Math.hypot(x - drag.startX, y - drag.startY) < DRAG_THRESHOLD) return;
      const { instrumentA: a, instrumentB: b, baseFreq: f0 } = live.current;
      drag.pendingDegree = null;
      drag.auditioning = true;
      synthEngine.startAudition(a, b, f0, ratio);
    } else {
      synthEngine.updateAudition(ratio, live.current.baseFreq);
    }
    onActiveRatioChange(ratio);
  };

  const handlePointerEnd = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (dragRef.current?.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    finishDrag();
  };

  // Grundton-Wechsel während eines Drags: Audition live nachziehen.
  useEffect(() => {
    const drag = dragRef.current;
    if (drag?.auditioning && activeRatio !== null) synthEngine.updateAudition(activeRatio, baseFreq);
    // Bewusst nur bei Grundton-Wechsel (activeRatio-Änderungen laufen über handlePointerMove).
  }, [baseFreq]);

  // Aufräumen bei Unmount: keine hängende Audition.
  useEffect(
    () => () => {
      window.clearTimeout(flashTimer.current);
      if (dragRef.current?.auditioning) synthEngine.stopAudition();
      dragRef.current = null;
    },
    [],
  );

  // ── Live-Linie & Badge ──
  const markerCents = activeCents ?? (hover && !dragging ? centsAtX(hover.x) : null);
  const markerIsLive = activeCents !== null;
  const markerX = markerCents !== null ? xOf(Math.min(maxCents, Math.max(minCents, markerCents))) : 0;
  const badgeText =
    markerIsLive && activeCents !== null && activeRatio !== null
      ? `${fmtCents(activeCents)} · ${fmtRatio(activeRatio)} · ${fmtHz(baseFreq * activeRatio)} · ${intervalHint(activeCents)}`
      : null;

  const hoveredDegree = hover?.degreeIndex != null ? degrees[hover.degreeIndex] : undefined;
  const tickSpacing = plotW * (100 / (maxCents - minCents || 1));
  const showFactorLabels = tickSpacing >= 46;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Chart-Header */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[#262C36] px-4 py-2.5">
        <div className="flex items-baseline gap-3">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Konsonanz-Landschaft</h2>
          <span className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
            <span className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_6px_#34D399]" aria-hidden="true" />
            <span className="num text-[#F1F5F9]">{degrees.length}</span> Ruhetöne gefunden
          </span>
        </div>
        <p className="hidden text-[11px] text-[#475569] 2xl:block">
          Ziehen = stufenlos anhören · Klick auf grünen Punkt = Intervall spielen
        </p>
        <div className="ml-auto flex items-center gap-5">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[#94A3B8] select-none hover:text-[#F1F5F9]">
            <input
              type="checkbox"
              checked={showWesternRefs}
              onChange={(e) => onShowWesternRefsChange(e.target.checked)}
              onPointerUp={(e) => e.currentTarget.blur()}
              className="ts-checkbox"
            />
            Westliche Intervalle
          </label>
          <label className="flex items-center gap-2 text-xs text-[#94A3B8]" title="Wie fein die Landschaft nach Ruhetönen abgesucht wird">
            <span>Detailgrad</span>
            <span className="text-[10px] text-[#475569]">weniger</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={prominenceToSlider(prominenceThreshold)}
              onChange={(e) => onProminenceThresholdChange(sliderToProminence(Number(e.target.value)))}
              onPointerUp={(e) => e.currentTarget.blur()}
              className="ts-range w-24"
              aria-label="Detailgrad: weniger oder mehr Ruhetöne"
            />
            <span className="text-[10px] text-[#475569]">mehr</span>
          </label>
        </div>
      </div>

      {/* Zeichenfläche */}
      <div ref={containerRef} className="relative min-h-0 flex-1">
        {width > 0 && height > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            className="absolute inset-0 touch-none select-none"
            style={{ cursor: dragging ? 'ew-resize' : hoveredDegree ? 'pointer' : 'crosshair' }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={(e) => {
              if (dragRef.current?.pointerId === e.pointerId) finishDrag();
            }}
            onPointerLeave={() => setHover(null)}
            role="img"
            aria-label={`Konsonanz-Landschaft mit ${degrees.length} Ruhetönen`}
          >
            <defs>
              <linearGradient id="ts-curve-stroke" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#38BDF8" />
                <stop offset="35%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#F59E0B" />
              </linearGradient>
              <linearGradient id="ts-curve-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.01" />
              </linearGradient>
              <filter id="ts-glow" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Raster (dezent) */}
            {[0.25, 0.5, 0.75].map((t) => (
              <line
                key={t}
                x1={PAD.left}
                x2={PAD.left + plotW}
                y1={PAD.top + plotH * t}
                y2={PAD.top + plotH * t}
                stroke="#1E232B"
              />
            ))}

            {/* Y-Achse */}
            <line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={PAD.top + plotH} stroke="#262C36" />
            <text x={PAD.left - 8} y={PAD.top + 10} textAnchor="end" fontSize="10" fill="#94A3B8">
              rau
            </text>
            <text x={PAD.left - 8} y={PAD.top + plotH} textAnchor="end" fontSize="10" fill="#94A3B8">
              rein
            </text>
            <text
              transform={`translate(14 ${PAD.top + plotH / 2}) rotate(-90)`}
              textAnchor="middle"
              fontSize="10"
              fill="#94A3B8"
              letterSpacing="0.06em"
            >
              Reibung ↑
            </text>

            {/* X-Achse */}
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={PAD.top + plotH}
              y2={PAD.top + plotH}
              stroke="#262C36"
            />
            {X_TICKS.filter((c) => c >= minCents && c <= maxCents).map((c) => (
              <g key={c}>
                <line
                  x1={xOf(c)}
                  x2={xOf(c)}
                  y1={PAD.top + plotH}
                  y2={PAD.top + plotH + 4}
                  stroke="#475569"
                />
                <text
                  x={xOf(c)}
                  y={PAD.top + plotH + 15}
                  textAnchor="middle"
                  fontSize="10"
                  className="num"
                  fill="#94A3B8"
                >
                  {c}
                </text>
                {showFactorLabels && (
                  <text
                    x={xOf(c)}
                    y={PAD.top + plotH + 27}
                    textAnchor="middle"
                    fontSize="9"
                    className="num"
                    fill="#475569"
                  >
                    {centsToRatio(c).toFixed(2)}×
                  </text>
                )}
              </g>
            ))}
            <text
              x={PAD.left + plotW}
              y={height - 3}
              textAnchor="end"
              fontSize="9"
              fill="#475569"
            >
              Tonhöhe des Intervalls (ct) →
            </text>

            {/* Westliche Referenzlinien */}
            {showWesternRefs &&
              WESTERN_REFERENCES.filter((r) => r.cents >= minCents && r.cents <= maxCents).map((r) => {
                const x = xOf(r.cents);
                const strong = KEY_REFERENCES.has(r.shortName);
                return (
                  <g key={r.shortName} opacity={strong ? 1 : 0.6}>
                    <title>{`${r.name} (rein ${r.ratio.toFixed(3)}×, ${Math.round(r.cents)} ct)`}</title>
                    <line
                      x1={x}
                      x2={x}
                      y1={PAD.top - 4}
                      y2={PAD.top + plotH}
                      stroke="#475569"
                      strokeDasharray="3 4"
                      strokeWidth={1}
                    />
                    <text x={x} y={PAD.top - 9} textAnchor="middle" fontSize="9.5" fill="#64748B">
                      {r.shortName}
                    </text>
                  </g>
                );
              })}

            {/* Kurve */}
            {areaPath && <path d={areaPath} fill="url(#ts-curve-fill)" />}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke="url(#ts-curve-stroke)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* Hover-Fadenkreuz bzw. Live-Linie */}
            {markerCents !== null && (
              <line
                x1={markerX}
                x2={markerX}
                y1={PAD.top}
                y2={PAD.top + plotH}
                stroke={markerIsLive ? '#F1F5F9' : '#94A3B8'}
                strokeOpacity={markerIsLive ? 0.85 : 0.35}
                strokeWidth={markerIsLive ? 1.5 : 1}
                pointerEvents="none"
              />
            )}

            {/* Akkord-Intervalle (während ein Dreiklang klingt) */}
            {chordCents.map((c, i) => (
              <g key={`chord-${i}-${c.toFixed(1)}`} pointerEvents="none">
                <line
                  x1={xOf(c)}
                  x2={xOf(c)}
                  y1={PAD.top}
                  y2={PAD.top + plotH}
                  stroke="#34D399"
                  strokeOpacity={0.7}
                  strokeWidth={2}
                  filter="url(#ts-glow)"
                />
                <text
                  x={xOf(c)}
                  y={PAD.top + plotH - 6}
                  dx={4}
                  fontSize="9.5"
                  className="num"
                  fill="#34D399"
                >
                  {fmtCents(c)}
                </text>
              </g>
            ))}

            {/* Ruhetöne */}
            {degreePoints.map(({ degree, x, y }, i) => {
              const highlighted =
                i === activeDegreeIndex || i === flashIndex || i === hover?.degreeIndex || isChordDegree(degree);
              return (
                <g key={`${degree.cents.toFixed(2)}-${i}`} pointerEvents="none">
                  <line
                    x1={x}
                    x2={x}
                    y1={y}
                    y2={PAD.top + plotH}
                    stroke="#34D399"
                    strokeOpacity={highlighted ? 0.55 : 0.22}
                    strokeWidth={1}
                  />
                  <circle cx={x} cy={y} r={highlighted ? 13 : 9} fill="#34D399" opacity={highlighted ? 0.25 : 0.13} />
                  <circle
                    cx={x}
                    cy={y}
                    r={highlighted ? 6 : 4.5}
                    fill="#34D399"
                    stroke="#0D0F12"
                    strokeWidth={1.5}
                    filter="url(#ts-glow)"
                  />
                </g>
              );
            })}
          </svg>
        )}

        {/* Schwebendes Info-Badge (live beim Ziehen / Spielen) */}
        {badgeText && plotW > 0 && (
          <div
            className="num pointer-events-none absolute z-10 rounded-md border border-[#262C36] bg-[#0D0F12]/95 px-2.5 py-1 text-[11px] whitespace-nowrap text-[#F1F5F9] shadow-lg"
            style={{
              top: PAD.top + 6,
              left: Math.min(Math.max(markerX, PAD.left + 140), PAD.left + plotW - 140),
              transform: 'translateX(-50%)',
            }}
          >
            {badgeText}
          </div>
        )}

        {/* Tooltip beim Überfahren eines Ruhetons */}
        {!dragging && !badgeText && hoveredDegree && hover?.degreeIndex != null && (
          <div
            className="pointer-events-none absolute z-10 rounded-md border border-[#34D399]/40 bg-[#0D0F12]/95 px-2.5 py-1.5 text-[11px] whitespace-nowrap shadow-lg"
            style={{
              top: Math.max(4, degreePoints[hover.degreeIndex].y - 52),
              left: Math.min(Math.max(degreePoints[hover.degreeIndex].x, PAD.left + 80), PAD.left + plotW - 80),
              transform: 'translateX(-50%)',
            }}
          >
            <div className="font-medium text-[#34D399]">Ruheton · Klick zum Anhören</div>
            <div className="num text-[#F1F5F9]">
              {fmtCents(hoveredDegree.cents)} · {fmtRatio(hoveredDegree.ratio)} ·{' '}
              {fmtHz(baseFreq * hoveredDegree.ratio)}
            </div>
          </div>
        )}

        {/* Dezenter Hover-Wert ohne Drag */}
        {!dragging && !badgeText && !hoveredDegree && hover && (
          <div
            className="num pointer-events-none absolute z-10 rounded bg-[#0D0F12]/80 px-1.5 py-0.5 text-[10px] text-[#94A3B8]"
            style={{
              top: PAD.top + 6,
              left: Math.min(Math.max(hover.x, PAD.left + 40), PAD.left + plotW - 40),
              transform: 'translateX(-50%)',
            }}
          >
            {fmtCents(centsAtX(hover.x))}
          </div>
        )}
      </div>
    </div>
  );
}
