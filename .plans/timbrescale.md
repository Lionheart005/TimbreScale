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
3. **Audio-Engine (`src/audio/`)**: Native Web Audio API, additive Sinus-Synthese, Amplituden-Normierung, `DynamicsCompressorNode` als Limiter (`threshold: -6 dB`, `knee: 6`, `ratio: 12`, `attack: 0.003`, `release: 0.15`), ADSR mit schnellerem Oberton-Decay für perkussive Presets, Drone für Instrument A, stufenloses Drag-Auditioning via `setTargetAtTime`.
4. **UI/UX (`src/components/`)**: 100vh Studio-Dark-Mode (`#0D0F12`), Musiker-Sprache auf Deutsch, interaktives `<svg>`, Tastatur-Pads (`A-K`) mit `e.repeat`- & Focus-Guard, linke Sidebar scrollbar.

## 3. Arbeitsstand
- [x] Pre-Decision Review & Architektur-Blueprint (`.plans/timbrescale.md`) — Reviewer: `gemini-4-neon-high` (`APPROVE`, Board `#2`)
- [x] **M1**: Projekt-Setup, Typen (`src/types/music.ts`), Presets (`src/data/presets.ts`), Rechenkern (`src/math/*`) + 58/58 grüne Unit-Tests, Build OK — Worker: `Claude CLI (session_id=5713a20c-0ff3-41ae-aa51-26ad8e0150cd)`
- [ ] **M2**: Web Audio Synthese-Engine (`src/audio/voice.ts`, `src/audio/synthEngine.ts`) + Unit-Tests (WebAudio-Mock)
- [ ] **M3**: Dark-Mode-UI Layout, `Header.tsx`, `InstrumentPanel.tsx` (Basis), `DissonanceChart.tsx` (SVG + Drag-Auditioning + Referenzlinien), `ScaleKeyboard.tsx` (Tastatur-Steuerung)
- [ ] **M4**: `ChordSuggestions.tsx`, optionales 3. Instrument (C), aufklappbarer Oberton-Editor (6–8 Teiltöne), `.scl`-Export-Integration & Feinschliff
- [ ] **M5**: End-to-End Browser-Verifikation (Live-Dev-Server im echten Chrome), Post-Implementation Review (`reviewer`) & Abschluss

## 4. Fehler, Risiken & Erkenntnisse
- Node.js/npm laufen in WSL (`Ubuntu-24.04`, `/home/leonardo/.nvm/versions/node/v26.15.1/bin`). PowerShell-Quoting bei `wsl -- bash -c` ist fehleranfällig für `$PATH`; Hilfsskripte im Scratch-Verzeichnis lösen das sauber.
- **Physik-Hinweis `chordFinder.ts`**: Bei rein harmonischem Spektrum auf C4 liegen Umkehrungen (3:4:5 Quartsext, 12:15:20 Sextakkord, 4:6:7) physikalisch vor Grundstellungs-Dur/Moll (Plätze 8 und 10), weil 5/4 und 3/2 dichter im kritischen Band liegen. Bewusst unverfälscht beibehalten.

## 5. Nächste Schritte (Handover)
1. M1 committen, dann **M2** (`src/audio/voice.ts`, `src/audio/synthEngine.ts` + Unit-Tests) an Claude-Opus-Worker (`high`) delegieren.
2. Nach Supervisor-Verifikation M2 committen und M3 (Dark-Mode-UI, Dissonanzkurve, Skalen-Pads) starten.
