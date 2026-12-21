# TimbreScale — Plan & Handover

## 1. Ziel & Kontext
Vollständig autonome Entwicklung von **TimbreScale** anhand von `timbrescale_spezifikation_architektur.md`: eine lokal über `npm` ausführbare TypeScript/React/Tailwind Dark-Mode Web-App mit nativer Web Audio API, die aus den Obertonspektren von 2–3 Instrumenten in Echtzeit die Plomp-Levelt/Sethares-Dissonanzkurve berechnet, spielbare mikrotonale Skalen und Dreiklänge ableitet und als Scala `.scl` exportiert.

- **Workspace**: `C:\Users\Leonardo\Documents\CodeProjects\TimbreScale` (WSL: `/mnt/c/Users/Leonardo/Documents/CodeProjects/TimbreScale`)
- **Runtime**: Node.js `v26.15.1` / npm `11.21.3` in WSL (`Ubuntu-24.04` via nvm)
- **Git**: Initialisiert auf `master` (`8bd5bf9` = Initial Spec Commit)

## 2. Architektur & Entscheidungen (inkl. Reviewer-Konsens)
Pre-Decision Review durch `reviewer` (`gemini-4-neon-high`): **`APPROVE`** (Board `#2`) mit folgenden verbindlich aufgenommenen Verfeinerungen:
1. **Repo-Root-Setup**: Vite + React + TypeScript (strict) + Tailwind CSS v4 (`@tailwindcss/vite`) + Vitest direkt im Projekt-Root (`package.json`, `index.html`, `src/`).
2. **Rechenkern (`src/math/`)**:
   - `dissonance.ts`: Plomp-Levelt/Sethares über alle ungeordneten Paare (`i < j`) der vereinigten Teiltöne (Eigen- + Kreuzdissonanz, nahtlos für 2 und 3 Stimmen). 600 Schritte logarithmisch (gleichmäßig in Cents, `0` bis `1404 ct`, $\alpha \in [1.0, 2.25]$).
   - **Cusp-Suche (Reviewer-Konsens)**: Statt Parabel-Interpolation nutzt `scaleExtractor.ts` **Goldener-Schnitt-Verfeinerung** in $[\alpha_{k-1}, \alpha_{k+1}]$ sowie Prüfung exakter Teilton-Quotienten $r_{A,i}/r_{B,j} \in [1.0, 2.25]$, um spitze V-Knicke exakt zu treffen.
   - **Relative topologische Prominenz (Reviewer-Konsens)**: Prominenz relativ zu `(maxD - minD)` skaliert + Guards für flache Kurven / `< 2` Minima, sodass Änderungen im Oberton-Editor die Skalen-Extraktion nicht brechen.
   - **Asymmetrischer Akkord-Finder (`chordFinder.ts`, Reviewer-Konsens)**: Bei aktivem 3. Instrument $C \neq B$ separate A–C-Kandidaten berechnen und beide Ordnungen ($\alpha < \beta$ und $\beta < \alpha$) zulassen; Mindestabstand (≥ 150 ct) und Schutz gegen Oktav-Verdopplungen (`1.0 / 1.5 / 2.0`), damit echte Dreiklänge in den Top 5 stehen.
   - **`.scl`-Periodengrenze (`scalaExport.ts`, Reviewer-Konsens)**: In Scala definiert der letzte Eintrag die Wiederholungsperiode; daher Perioden-Erkennung (Oktave/Pseudo-Oktave im Bereich ~1050–1404 ct) und sauberes Abschneiden darüberliegender Stufen.
3. **Audio-Engine (`src/audio/`)**:
   - Native Web Audio API, additive Sinus-Synthese, Amplituden-Normierung, `DynamicsCompressorNode` explizit als Limiter (`threshold: -6 dB`, `knee: 6`, `ratio: 12`, `attack: 0.003`, `release: 0.15`), ADSR mit schnellerem Oberton-Decay für perkussive Presets, Drone für Instrument A, stufenloses Drag-Auditioning via `setTargetAtTime`.
4. **UI/UX (`src/components/`)**:
   - 100vh Studio-Dark-Mode (`#0D0F12` Canvas, `#161A20` Panels, `#262C36` Kontur, `#38BDF8` Inst A, `#F59E0B` Inst B, `#A78BFA` Inst C, `#34D399` Ruhetöne).
   - Konsequent deutsche Musiker-Sprache (`Klangfarbe / Obertöne`, `Reibung / Spannung`, `Ruhetöne / Skalenstufen`, `Grundton`, `Bordun`).
   - Tastatur-Pads mit `e.repeat`- und Focus-Guard (`input`/`select`/`textarea`), linke Sidebar scrollbar (`overflow-y-auto`).

## 3. Arbeitsstand
- [x] Pre-Decision Review & Architektur-Blueprint (`.plans/timbrescale.md`) — Reviewer: `gemini-4-neon-high` (`APPROVE`, Board `#2`)
- [ ] **M1**: Projekt-Setup (Vite/React/TS/Tailwind v4/Vitest), Typen (`src/types/music.ts`), Presets (`src/data/presets.ts`), Rechenkern (`src/math/dissonance.ts`, `src/math/scaleExtractor.ts`, `src/math/chordFinder.ts`, `src/math/scalaExport.ts`) + umfassende Unit-Tests
- [ ] **M2**: Web Audio Synthese-Engine (`src/audio/voice.ts`, `src/audio/synthEngine.ts`) + Unit-Tests (mit WebAudio-Mock)
- [ ] **M3**: Dark-Mode-UI Layout, `Header.tsx`, `InstrumentPanel.tsx` (Grundfunktionen), `DissonanceChart.tsx` (SVG + Drag-Auditioning + Referenzlinien), `ScaleKeyboard.tsx` (Tastatur-Steuerung)
- [ ] **M4**: `ChordSuggestions.tsx`, optionales 3. Instrument (C), aufklappbarer Oberton-Editor (6–8 Teiltöne), `.scl`-Export-Integration & Feinschliff
- [ ] **M5**: End-to-End Browser-Verifikation (Live-Dev-Server im echten Chrome), Post-Implementation Review (`reviewer`) & Abschluss

## 4. Fehler, Risiken & Erkenntnisse
- Node.js/npm sind in WSL (`Ubuntu-24.04`, `/home/leonardo/.nvm/versions/node/v26.15.1/bin`) installiert, nicht auf Windows-PATH. Alle `npm`/`npx`- und `claude-worker.sh`-Aufrufe laufen daher über WSL auf `/mnt/c/Users/Leonardo/Documents/CodeProjects/TimbreScale`.

## 5. Nächste Schritte (Handover)
1. M1 an Claude-Opus-Worker (`high`) delegieren: Vite+React+TS+Tailwind+Vitest Setup, `types/music.ts`, `data/presets.ts`, `math/*` (inkl. Cusp-Suche, relative Prominenz, asymmetrischer `chordFinder`, `.scl`-Periodenlogik) und grüne Unit-Tests.
2. Nach Supervisor-Verifikation (`npm test`, `npm run build`, `git diff`) M1 committen und M2 starten.
