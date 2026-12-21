# TimbreScale

**TimbreScale** ist eine lokal ausführbare Web-Anwendung (React, TypeScript, Tailwind CSS & native Web Audio API), die den psychoakustischen Zusammenhang zwischen **Klangfarbe (Obertonspektrum)** und **Harmonik (Skalen & Akkorde)** direkt hör- und spielbar macht.

Basierend auf dem Plomp-Levelt-/Sethares-Modell berechnet TimbreScale in Echtzeit die Reibungs- bzw. Dissonanzkurve zwischen 2 bis 3 wählbaren oder selbst geformten Instrumenten, extrahiert die konsonantesten Ruhetöne als spielbare Skala, schlägt passende Dreiklänge vor und exportiert das Ergebnis als mikrotonale **Scala-Datei (`.scl`)** für Synthesizer und DAWs.

---

## Features

- **Klangfarben & Oberton-Editor**: 6 vordefinierte Presets (*Stimme / Saite*, *Metallophon / Stab*, *Glocke*, *Holz-Marimba*, *Gestreckter Synth*, *Klarinette / Rohrblatt*), optionales **3. Instrument** für asymmetrische Dreiklänge und ein aufklappbarer **Oberton-Editor** (bis zu 8 Teiltöne inkl. Lautstärke-Balken, Frequenzverhältnis & Hüllkurve *Gehalten* / *Perkussiv*).
- **Interaktive Konsonanz-Landschaft (SVG)**: Echtzeit-Dissonanzkurve (`1.00×` bis `2.25×` / `0` bis `1404 ct`), klickbare Ruhetöne, einblendbare westliche Referenzintervalle, Detailgrad-Regler und **stufenloses Drag-Auditioning** (Klicken & Ziehen direkt in der Kurve).
- **Direktes Spielen**: Klickbare Skalen-Pads inkl. Computertastatur (`A S D F G H J K L Ö Ä` bzw. `; '`) und optionaler **Grundton-Bordun (Drone)** für Instrument A.
- **Akkord-Vorschläge**: Berechnet die Top-5-Dreiklänge für die aktive Instrumenten-Kombination (`A + B + B` oder `A + B + C`) und spielt sie per Klick gemeinsam ab.
- **Scala-Export (`.scl`)**: Ein-Klick-Export mit automatischer Perioden-Erkennung (Oktave / Pseudo-Oktave) für den Einsatz in DAWs und Synthesizern.
- **Kein Backend erforderlich**: Läuft komplett lokal im Browser über die native Web Audio API.

---

## Voraussetzungen

- **Node.js** (LTS empfohlen, z. B. v20+ oder v26+) inkl. `npm`
  - Download: [https://nodejs.org/](https://nodejs.org/)
  - Alternativ unter Windows per `winget`:
    ```powershell
    winget install OpenJS.NodeJS.LTS
    ```
- Ein moderner Browser mit Web Audio API (Chrome, Edge, Firefox, Safari)

---

## Installation & Start

### 1. Repository klonen
```bash
git clone https://github.com/Lionheart005/TimbreScale.git
cd TimbreScale
```

### 2. Abhängigkeiten installieren
```bash
npm install
```

### 3. Entwicklungsserver starten
```bash
npm run dev
```
Öffne danach die im Terminal angezeigte lokale Adresse im Browser (standardmäßig `http://localhost:5173`).

> **Hinweis für Windows PowerShell:**
> Falls PowerShell beim Aufruf von `npm` meldet, dass die Ausführung von Skripts deaktiviert ist (`npm.ps1`), verwende entweder `npm.cmd`:
> ```powershell
> npm.cmd install
> npm.cmd run dev
> ```
> oder erlaube lokal signierte Skripte einmalig für deinen Benutzer:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```

---

## Verfügbare Skripte

| Befehl | Beschreibung |
| :--- | :--- |
| `npm run dev` | Startet den lokalen Vite-Entwicklungsserver (`http://localhost:5173`) |
| `npm run build` | Führt TypeScript-Check (`tsc --noEmit`) und Produktions-Build (`dist/`) aus |
| `npm run preview` | Startet eine lokale Vorschau des gebauten `dist/`-Bundles |
| `npm test` | Führt alle Unit-Tests (Vitest) für Rechenkern & Audio-Engine aus |
| `npm run typecheck` | Prüft TypeScript-Typen im Strict Mode ohne Build-Ausgabe |

---

## Kurz-Anleitung

1. **Instrumente wählen**: Wähle links **Instrument A** (Grundton/Bordun) und **Instrument B** (Melodie/Intervall) — oder füge über **+ 3. Instrument** eine zusätzliche Akkord-Stimme hinzu.
2. **Klangfarbe formen**: Öffne **Obertöne bearbeiten**, um Lautstärke und Verhältnisse einzelner Teiltöne live zu verändern.
3. **Kurve erkunden**: Klicke und ziehe mit der Maus durch die **Konsonanz-Landschaft**, um stufenlos zu hören, wie die Reibung in den grünen Tälern verschwindet.
4. **Spielen**: Aktiviere optional den **Bordun** im Header und spiele die gefundenen Ruhetöne per Mausklick oder Computertastatur (`A` = Grundton, `S D F G H J K ...` = Skalenstufen).
5. **Exportieren**: Klicke oben rechts auf **Export .scl**, um die berechnete Skala im Scala-Format herunterzuladen.

---

## Projektstruktur

```text
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── timbrescale_spezifikation_architektur.md
└── src/
    ├── App.tsx
    ├── main.tsx
    ├── index.css
    ├── types/music.ts            # Datenmodelle für Spektren, Skalen & Akkorde
    ├── data/presets.ts           # Instrumenten-Presets, Grundtöne & Referenzintervalle
    ├── math/
    │   ├── dissonance.ts         # Plomp-Levelt / Sethares Rechenkern
    │   ├── scaleExtractor.ts     # Cusp-Verfeinerung & topologische Prominenz
    │   ├── chordFinder.ts        # Symmetrische & asymmetrische Dreiklang-Suche
    │   └── scalaExport.ts        # Scala (.scl) Generator mit Perioden-Erkennung
    ├── audio/
    │   ├── voice.ts              # Additive Stimme mit ADSR & Oberton-Decay
    │   └── synthEngine.ts        # Web Audio Engine, Limiter, Drone & Drag-Auditioning
    └── components/
        ├── Header.tsx            # Grundton-Auswahl, Bordun-Toggle & .scl-Export
        ├── InstrumentPanel.tsx   # Instrumenten-Karten, 3. Instrument & Oberton-Editor
        ├── DissonanceChart.tsx   # Interaktive SVG-Konsonanzkurve
        ├── ScaleKeyboard.tsx     # Klick- & Tastatur-Pads
        └── ChordSuggestions.tsx  # Klickbare Dreiklang-Vorschläge
```
