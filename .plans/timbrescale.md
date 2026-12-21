# TimbreScale — Plan & Handover

## 1. Ziel & Kontext
Vollständig autonome Entwicklung von **TimbreScale** anhand von `timbrescale_spezifikation_architektur.md`: eine lokal über `npm` ausführbare TypeScript/React/Tailwind Dark-Mode Web-App mit nativer Web Audio API, die aus den Obertonspektren von 2–3 Instrumenten in Echtzeit die Plomp-Levelt/Sethares-Dissonanzkurve berechnet, spielbare mikrotonale Skalen und Dreiklänge ableitet und als Scala `.scl` exportiert.

- **Runtime**: Node.js LTS + `npm`
- **Git**: Branch `main` — vollständig abgeschlossen und sauber committet

## 2. Architektur & Entscheidungen (inkl. Reviewer-Konsens)
- **Pre-Decision Review** (`reviewer`, `gemini-4-neon-high`): **`APPROVE`**
- **Post-Implementation Review** (`reviewer`, `gemini-4-neon-high`): **`APPROVE`** (inkl. 3 umgesetzter Quick-Fixes: `<select>`-`blur()` nach Auswahl, `C == B` Spektrum-Deduplizierung in `chordFinder.ts`, Prominenz-Clamping auf `[0, 1]` in `scaleExtractor.ts`).
- **Umgesetzte Architektur**:
  1. **Repo-Root-Setup**: Vite 8.4 + React 19.3 + TypeScript 7.1 (strict) + Tailwind CSS 4.3 (`@tailwindcss/vite`) + Vitest 5.1.
  2. **Rechenkern (`src/math/`)**:
     - `dissonance.ts`: Plomp-Levelt/Sethares über alle ungeordneten Paare (`i < j`), 600 Punkte gleichmäßig in Cents (`1.0`–`2.25`).
     - `scaleExtractor.ts`: Cusp-Suche (exakte Teilton-Quotienten + 16 Iterationen Goldener Schnitt, `< 0.01 ct` für `4/3`, `3/2`, `2/1`) + relative topologische Prominenz (`[0, 1]`).
     - `chordFinder.ts`: Symmetrischer & asymmetrischer 3-Instrument-Finder (inkl. `C == B`-Deduplizierung & Oktav-/Pseudo-Oktav-Verdopplungsschutz).
     - `scalaExport.ts`: Standard `.scl` mit Perioden-Erkennung (`1050`–`1404 ct`) und Truncation darüberliegender Stufen, ohne `1/1`.
  3. **Audio-Engine (`src/audio/`)**: Native Web Audio API, additive Sinus-Synthese, Amplituden-Normierung (`0.35 / sumAmp`), `DynamicsCompressorNode` als Limiter (`-6 / 6 / 12 / 0.003 / 0.15`), frequenzabhängiges Oberton-Decay bei perkussiven Presets, Nyquist-Filter/Muting beim Gleiten, Drone für Instrument A, stufenloses Drag-Auditioning.
  4. **UI/UX (`src/components/`)**: 100vh Studio-Dark-Mode (`#0D0F12`), deutsche Musiker-Sprache, interaktives `<svg>` mit Drag-Auditioning & Referenzlinien, Tastatur-Pads (`A–K`) mit `e.repeat`- & Focus-Guard, aufklappbarer Oberton-Editor (bis 8 Teiltöne), optionales 3. Instrument C, klickbare Akkord-Chips mit Chart-Highlighting und `.scl`-Download.

## 3. Arbeitsstand
- [x] Pre-Decision Review & Architektur-Blueprint (`.plans/timbrescale.md`)
- [x] **M1**: Projekt-Setup, Typen (`src/types/music.ts`), Presets (`src/data/presets.ts`), Rechenkern (`src/math/*`) + 58/58 Unit-Tests
- [x] **M2**: Web Audio Synthese-Engine (`src/audio/voice.ts`, `src/audio/synthEngine.ts`) + 32 Unit-Tests (90/90 grün)
- [x] **M3**: Dark-Mode-UI (`src/App.tsx`, `Header.tsx`, `InstrumentPanel.tsx`, `DissonanceChart.tsx`, `ScaleKeyboard.tsx`) inkl. Drag-Auditioning, Referenzlinien, Tastatur-Steuerung & `.scl`-Export
- [x] **M4**: `ChordSuggestions.tsx`, optionales 3. Instrument (C), aufklappbarer Oberton-Editor, Akkord-Chart-Highlighting
- [x] **M5**: Post-Implementation Review (`APPROVE`), Quick-Fixes (`Header.tsx`, `InstrumentPanel.tsx`, `chordFinder.ts`, `scaleExtractor.ts`), finale Verifikation (`tsc --noEmit`, 90/90 Vitest-Tests, `vite build`) & `README.md`

## 4. Fehler, Risiken & Erkenntnisse
- **M2-Fund**: Strikter Web-Audio-Mock fing einen echten Browser-Bug ab (perkussive Stimmen planten `stop()` vor `start()`); direkt behoben.
- **M3/M4-UX**: Nach Mausklick auf Checkbox/Slider/Dropdown wird Fokus entfernt; `Escape`/`Enter` in Editor-Feldern gibt Fokus frei, damit Tastatur-Pads sofort spielbar bleiben.
- **Optionale Nacharbeiten (Nice-to-have aus Review)**:
  - Akkord-Hervorhebungslinien im `DissonanceChart` nach Stimme färben (B `#F59E0B`, C `#A78BFA`) statt beide grün.
  - Frühes `stop()` in `voice.ts` für perkussive/One-Shot-Stimmen so tracken, dass kein doppeltes `osc.stop()` auftritt.

## 5. Nächste Schritte (Handover)
Projekt ist **fertig und produktionsbereit**. Setup und Startanleitung siehe `README.md`.
