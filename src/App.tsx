import { INSTRUMENT_PRESETS } from './data/presets';

/** Minimaler Platzhalter bis zur UI-Umsetzung (Meilenstein 3). */
export default function App() {
  return (
    <main className="flex h-screen flex-col items-center justify-center gap-3 bg-canvas text-text">
      <h1 className="text-3xl font-semibold tracking-tight">TimbreScale</h1>
      <p className="text-muted">Klangfarbe trifft Harmonik – Rechenkern bereit.</p>
      <p className="num text-sm text-muted">{INSTRUMENT_PRESETS.length} Klangfarben-Presets geladen</p>
    </main>
  );
}
