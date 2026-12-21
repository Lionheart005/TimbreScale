import { useCallback, useEffect, useMemo, useState } from 'react';
import type { InstrumentProfile, RootNote } from './types/music';
import { DEFAULT_ROOT_NOTE, INSTRUMENT_PRESETS } from './data/presets';
import { computeDissonanceCurve } from './math/dissonance';
import { DEFAULT_MIN_PROMINENCE, extractScale } from './math/scaleExtractor';
import { generateScalaFile } from './math/scalaExport';
import { findBestChords } from './math/chordFinder';
import { synthEngine } from './audio/synthEngine';
import Header from './components/Header';
import InstrumentPanel, { cloneInstrument } from './components/InstrumentPanel';
import DissonanceChart from './components/DissonanceChart';
import ScaleKeyboard from './components/ScaleKeyboard';
import ChordSuggestions from './components/ChordSuggestions';

/** Löst einen Datei-Download im Browser aus. */
function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [rootNote, setRootNote] = useState<RootNote>(DEFAULT_ROOT_NOTE);
  const [instrumentA, setInstrumentA] = useState<InstrumentProfile>(() =>
    cloneInstrument(INSTRUMENT_PRESETS[0]),
  );
  const [instrumentB, setInstrumentB] = useState<InstrumentProfile>(() =>
    cloneInstrument(INSTRUMENT_PRESETS[1]),
  );
  /** Optionales 3. Instrument (Akkord-Stimme C); `null` = Akkorde als A + B + B. */
  const [instrumentC, setInstrumentC] = useState<InstrumentProfile | null>(null);
  const [droneEnabled, setDroneEnabled] = useState(false);
  const [showWesternRefs, setShowWesternRefs] = useState(true);
  const [prominenceThreshold, setProminenceThreshold] = useState(DEFAULT_MIN_PROMINENCE);
  const [activeRatio, setActiveRatio] = useState<number | null>(null);
  /** Intervalle des gerade klingenden Akkords (für das Chart-Highlighting). */
  const [activeChordRatios, setActiveChordRatios] = useState<number[] | null>(null);

  const baseFreq = rootNote.frequency;

  const curve = useMemo(
    () => computeDissonanceCurve(instrumentA.partials, instrumentB.partials, baseFreq),
    [instrumentA.partials, instrumentB.partials, baseFreq],
  );
  const degrees = useMemo(
    () =>
      extractScale(curve, instrumentA.partials, instrumentB.partials, baseFreq, {
        minProminence: prominenceThreshold,
      }),
    [curve, instrumentA.partials, instrumentB.partials, baseFreq, prominenceThreshold],
  );

  // Ruhetöne zwischen A und C – nur mit aktivem 3. Instrument (gleicher Detailgrad wie A–B).
  const partialsC = instrumentC?.partials ?? null;
  const degreesAC = useMemo(() => {
    if (!partialsC) return undefined;
    const curveAC = computeDissonanceCurve(instrumentA.partials, partialsC, baseFreq);
    return extractScale(curveAC, instrumentA.partials, partialsC, baseFreq, {
      minProminence: prominenceThreshold,
    });
  }, [instrumentA.partials, partialsC, baseFreq, prominenceThreshold]);

  const chords = useMemo(
    () =>
      findBestChords(instrumentA.partials, instrumentB.partials, partialsC, baseFreq, degrees, degreesAC),
    [instrumentA.partials, instrumentB.partials, partialsC, baseFreq, degrees, degreesAC],
  );

  const scalaFile = useMemo(
    () =>
      generateScalaFile(degrees, {
        name: `${instrumentA.name} x ${instrumentB.name}`,
        instrumentA: instrumentA.name,
        instrumentB: instrumentB.name,
        instrumentC: instrumentC?.name ?? null,
        baseNote: `${rootNote.name} (${baseFreq.toFixed(2)} Hz)`,
      }),
    [degrees, instrumentA.name, instrumentB.name, instrumentC?.name, rootNote.name, baseFreq],
  );

  // Bordun (Instrument A auf dem Grundton) live mit Grundton/Klangfarbe synchron halten.
  useEffect(() => {
    synthEngine.setDrone(droneEnabled, instrumentA, baseFreq);
  }, [droneEnabled, instrumentA, baseFreq]);

  // Beim Verlassen: alle Klänge sauber ausblenden.
  useEffect(() => () => synthEngine.stopAll(), []);

  const handleDroneToggle = useCallback(() => {
    // AudioContext direkt in der User-Geste entsperren (Autoplay-Policy).
    synthEngine.ensureContext();
    setDroneEnabled((on) => !on);
  }, []);

  const handleExportScala = useCallback(() => {
    downloadTextFile(scalaFile.filename, scalaFile.content);
  }, [scalaFile]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0D0F12] text-[#F1F5F9]">
      <Header
        rootNote={rootNote}
        onRootNoteChange={setRootNote}
        droneEnabled={droneEnabled}
        onDroneToggle={handleDroneToggle}
        droneInstrumentName={instrumentA.name}
        scaleNoteCount={scalaFile.noteCount}
        onExportScala={handleExportScala}
      />

      <main className="flex min-h-0 flex-1">
        <aside className="ts-scroll w-80 shrink-0 overflow-y-auto border-r border-[#262C36] xl:w-88">
          <InstrumentPanel
            instrumentA={instrumentA}
            instrumentB={instrumentB}
            instrumentC={instrumentC}
            onInstrumentAChange={setInstrumentA}
            onInstrumentBChange={setInstrumentB}
            onInstrumentCChange={setInstrumentC}
            baseFreq={baseFreq}
          />
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 p-4">
          <section className="min-h-0 flex-[3] overflow-hidden rounded-xl border border-[#262C36] bg-[#161A20]">
            <DissonanceChart
              curve={curve}
              degrees={degrees}
              instrumentA={instrumentA}
              instrumentB={instrumentB}
              baseFreq={baseFreq}
              droneEnabled={droneEnabled}
              showWesternRefs={showWesternRefs}
              onShowWesternRefsChange={setShowWesternRefs}
              prominenceThreshold={prominenceThreshold}
              onProminenceThresholdChange={setProminenceThreshold}
              activeRatio={activeRatio}
              onActiveRatioChange={setActiveRatio}
              highlightedRatios={activeChordRatios ?? undefined}
            />
          </section>

          <div className="flex min-h-0 flex-[2] flex-col gap-3">
            <ScaleKeyboard
              degrees={degrees}
              instrumentA={instrumentA}
              instrumentB={instrumentB}
              baseFreq={baseFreq}
              rootName={rootNote.name}
              activeRatio={activeRatio}
              onActiveRatioChange={setActiveRatio}
            />
            <ChordSuggestions
              chords={chords}
              instrumentA={instrumentA}
              instrumentB={instrumentB}
              instrumentC={instrumentC}
              baseFreq={baseFreq}
              degreeCount={degrees.length}
              onHighlightChange={setActiveChordRatios}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
