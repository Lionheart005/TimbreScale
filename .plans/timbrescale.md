# TimbreScale — Plan & Handover

## 1. Ziel & Kontext
Vollständig autonome Entwicklung von **TimbreScale** anhand von `timbrescale_spezifikation_architektur.md`: eine lokal über `npm` ausführbare TypeScript/React/Tailwind Dark-Mode Web-App mit nativer Web Audio API, die aus den Obertonspektren von 2–3 Instrumenten in Echtzeit die Plomp-Levelt/Sethares-Dissonanzkurve berechnet, spielbare mikrotonale Skalen und Dreiklänge ableitet und als Scala `.scl` exportiert.

- **Workspace**: `C:\Users\Leonardo\Documents\CodeProjects\TimbreScale` (WSL: `/mnt/c/Users/Leonardo/Documents/CodeProjects/TimbreScale`)
- **Runtime**: Node.js `v26.15.1` / npm `11.21.3` in WSL (`Ubuntu-24.04` via nvm)
- **Git**: Branch `master`

## 2. Architektur & Entscheidungen (inkl. Reviewer-Konsens)
Pre-Decision Review durch `reviewer` (`gemini-4-neon-high`): **`APPROVE`** (Board `#2`) mit folgenden verbindlich aufgenommenen Verfeinerungen:
1. **Repo-Root-Setup**: Vite 8.4 + React 19.3 + TypeScript 7.1 (strict) + Tailwind CSS 4.3 (`@tailwindcss/vite`) + Vitest 5.1 direkt im Projekt-Root.
2. **Rechenkern (`src/math/`)**:
   - `dissonance.ts`: Plomp-Levelt/Sethares über alle ungeordneten Paare (`i < j`), 600 Punkte gleichmäßig in Cents (`1.0`–`2.25`).
   - **Cusp-Suche**: Exakte Teilton-Quotienten + Goldener-Schnitt-Verfeinerung (16 Iterationen) für Sub-Cent-Genauigkeit (`< 0.01 ct` für `4/3`, `3/2`, `2/1`).
   - **Relative topologische Prominenz**: Relativ zu `(maxD - minD)`, Default `0.025`, skalierungsinvariant.
   - **Asymmetrischer Akkord-Finder (`chordFinder.ts`)**: Bei `C !== B` separate A–C-Kandidaten + `rC < rB` erlaubt, Schutz gegen Oktav-Verdopplungen (inkl. Pseudo-Oktaven).
   - **`.scl`-Periodengrenze (`scalaExport.ts`)**: Automatische Perioden-Erkennung (`1050`–`1404 ct`) + Truncation darüberliegender Stufen, ohne `1/1`.
3. **Audio-Engine (`src/audio/`)**: Native Web Audio API, additive Sinus-Synthese, Amplituden-Normierung (`0.35 / sumAmp`), `DynamicsCompressorNode` als Limiter (`-6 / 6 / 12 / 0.003 / 0.15`), ADSR mit frequenzabhängigem Oberton-Decay bei perkussiven Presets, Nyquist-Filterung/Muting beim Gleiten, Drone für Instrument A, stufenloses Drag-Auditioning via `setTargetAtTime`.
4. **UI/UX (`src/components/`)**: 100vh Studio-Dark-Mode (`#0D0F12`), Musiker-Sprache auf Deutsch, interaktives `<svg>`, Tastatur-Pads (`A-K`) mit `e.repeat`- & Focus-Guard, linke Sidebar scrollbar, aufklappbarer Oberton-Editor (bis 8 Teiltöne), optionales 3. Instrument C, klickbare Akkord-Chips mit Chart-Highlighting.

## 3. Arbeitsstand
- [x] Pre-Decision Review & Architektur-Blueprint (`.plans/timbrescale.md`) — Reviewer: `gemini-4-neon-high` (`APPROVE`, Board `#2`)
- [x] **M1**: Projekt-Setup, Typen (`src/types/music.ts`), Presets (`src/data/presets.ts`), Rechenkern (`src/math/*`) + 58/58 grüne Unit-Tests, Build OK (`813a5e9`) — Worker: `Claude CLI (session_id=5713a20c-0ff3-41ae-aa51-26ad8e0150cd)`
- [x] **M2**: Web Audio Synthese-Engine (`src/audio/voice.ts`, `src/audio/synthEngine.ts`) + 32 neue Unit-Tests (90/90 grün), Build OK (`7574c2f`) — Worker: `Claude CLI (session_id=699ceb18-0855-4da5-96fe-1d207fc2f493)`
- [x] **M3**: Dark-Mode-UI (`src/App.tsx`, `Header.tsx`, `InstrumentPanel.tsx`, `DissonanceChart.tsx`, `ScaleKeyboard.tsx`) inkl. Drag-Auditioning, Referenzlinien, Tastatur-Steuerung & `.scl`-Export, 90/90 Tests & Build OK (`6b57f92`) — Worker: `Claude CLI (session_id=9a175592-2e7d-4bae-99d4-0ecdff58bd96)`
- [x] **M4**: `ChordSuggestions.tsx`, optionales 3. Instrument (C), aufklappbarer Oberton-Editor (bis 8 Teiltöne, Hüllkurven-Toggle, Reset), Akkord-Chart-Highlighting, 90/90 Tests & Build OK — Worker: `Claude CLI (session_id=fbecaae4-03d7-4717-acb6-0a5ef391cfa7)`
- [ ] **M5**: End-to-End Browser-Verifikation (Live-Dev-Server im echten Chrome), Post-Implementation Review (`reviewer`) & Abschluss

## 4. Fehler, Risiken & Erkenntnisse
- Node.js/npm laufen in WSL (`Ubuntu-24.04`, `/home/leonardo/.nvm/versions/node/v26.15.1/bin`).
- **M2-Fund**: Strikter Web-Audio-Mock fing einen echten Browser-Bug ab (perkussive Stimmen planten `stop()` vor `start()`); direkt behoben.
- **M3/M4-UX**: Nach Mausklick auf Checkbox/Slider wird Fokus entfernt; `Escape`/`Enter` in Editor-Feldern gibt Fokus frei, damit Tastatur-Pads sofort spielbar bleiben.

## 5. Nächste Schritte (Handover)
1. M4 committen, Vite-Dev-Server starten, E2E-Browser-Verifikation (visuelles Layout, Konsole, Interaktionen) + Post-Implementation Review durch `reviewer` parallel durchführen.
2. Etwaige Findings beheben, finalen Commit erstellen, `.plans/timbrescale.md` abschließen und `reviewer` sauber beenden.
