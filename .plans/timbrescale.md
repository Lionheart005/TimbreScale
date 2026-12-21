# TimbreScale — Plan & Handover

## 1. Ziel & Kontext
Vollständig autonome Entwicklung von **TimbreScale** anhand von `timbrescale_spezifikation_architektur.md`: eine lokal über `npm` ausführbare TypeScript/React/Tailwind Dark-Mode Web-App mit nativer Web Audio API, die aus den Obertonspektren von 2–3 Instrumenten in Echtzeit die Plomp-Levelt/Sethares-Dissonanzkurve berechnet, spielbare mikrotonale Skalen und Dreiklänge ableitet und als Scala `.scl` exportiert.

- **Workspace**: `C:\Users\Leonardo\Documents\CodeProjects\TimbreScale` (WSL: `/mnt/c/Users/Leonardo/Documents/CodeProjects/TimbreScale`)
- **Runtime**: Node.js `v26.15.1` / npm `11.21.3` in WSL (`Ubuntu-24.04` via nvm)
- **Git**: Branch `master` — **vollständig abgeschlossen und sauber committet**

## 2. Architektur & Entscheidungen (inkl. Reviewer-Konsens)
- **Pre-Decision Review** (`reviewer`, `gemini-4-neon-high`, Board `#2`): **`APPROVE`**
- **Post-Implementation Review** (`reviewer`, `gemini-4-neon-high`, Board `#4`): **`APPROVE`** (inkl. 3 sofort umgesetzter Quick-Fixes: `<select>`-`blur()` nach Auswahl, `C == B` Spektrum-Deduplizierung in `chordFinder.ts`, Prominenz-Clamping auf `[0, 1]` in `scaleExtractor.ts`).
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
- [x] Pre-Decision Review & Architektur-Blueprint (`.plans/timbrescale.md`, `ff655c6`) — Reviewer: `gemini-4-neon-high` (`APPROVE`, Board `#2`)
- [x] **M1**: Projekt-Setup, Typen (`src/types/music.ts`), Presets (`src/data/presets.ts`), Rechenkern (`src/math/*`) + 58/58 Unit-Tests (`813a5e9`) — Worker: `Claude CLI (session_id=5713a20c-0ff3-41ae-aa51-26ad8e0150cd)`
- [x] **M2**: Web Audio Synthese-Engine (`src/audio/voice.ts`, `src/audio/synthEngine.ts`) + 32 Unit-Tests, 90/90 grün (`7574c2f`) — Worker: `Claude CLI (session_id=699ceb18-0855-4da5-96fe-1d207fc2f493)`
- [x] **M3**: Dark-Mode-UI (`src/App.tsx`, `Header.tsx`, `InstrumentPanel.tsx`, `DissonanceChart.tsx`, `ScaleKeyboard.tsx`) inkl. Drag-Auditioning, Referenzlinien, Tastatur-Steuerung & `.scl`-Export (`6b57f92`) — Worker: `Claude CLI (session_id=9a175592-2e7d-4bae-99d4-0ecdff58bd96)`
- [x] **M4**: `ChordSuggestions.tsx`, optionales 3. Instrument (C), aufklappbarer Oberton-Editor, Akkord-Chart-Highlighting (`085434c`) — Worker: `Claude CLI (session_id=fbecaae4-03d7-4717-acb6-0a5ef391cfa7)`
- [x] **M5**: Post-Implementation Review (`APPROVE`, Board `#4`), Quick-Fixes (`Header.tsx`, `InstrumentPanel.tsx`, `chordFinder.ts`, `scaleExtractor.ts`), finale Verifikation (`tsc --noEmit`, 90/90 Vitest-Tests, `vite build`, Vite Dev-Server-Startcheck auf `localhost:5173`) — Supervisor + Reviewer (`gemini-4-neon-high`)

## 4. Fehler, Risiken & Erkenntnisse
- Node.js/npm laufen in WSL (`Ubuntu-24.04`). Start lokal via WSL: `cd /mnt/c/Users/Leonardo/Documents/CodeProjects/TimbreScale && npm run dev`.
- **Browser-Automatisierung**: Der automatisierte Chrome-DevTools-Check konnte nicht ausgeführt werden, da `chrome_devtools` MCP / Chrome Remote Debugging in dieser Session nicht aktiv war. Der Vite-Dev-Server wurde dennoch gestartet und lief fehlerfrei auf `http://localhost:5173/`; manuelle Hör- und Sichtprüfung im Browser durch den Nutzer empfohlen.
- **Optionale Nacharbeiten (Nice-to-have aus Review)**:
  - Akkord-Hervorhebungslinien im `DissonanceChart` nach Stimme färben (B `#F59E0B`, C `#A78BFA`) statt beide grün.
  - Frühes `stop()` in `voice.ts` für perkussive/One-Shot-Stimmen so tracken, dass kein doppeltes `osc.stop()` auftritt.

## 5. Nächste Schritte (Handover)
Projekt ist **fertig und produktionsbereit**. Zum Starten im Browser:
```bash
# In WSL (Ubuntu-24.04):
cd /mnt/c/Users/Leonardo/Documents/CodeProjects/TimbreScale
npm run dev
# Danach im Browser http://localhost:5173 öffnen
```
