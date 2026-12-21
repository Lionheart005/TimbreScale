# TimbreScale – Spezifikation & Entwicklungsleitfaden

## 1. Ziel & Philosophie

### Das Ziel
**TimbreScale** ist eine lokal über `npm` ausführbare Web-Anwendung (TypeScript), die als musikalischer Experimentierraum dient. Sie macht den psychoakustischen Zusammenhang zwischen **Klangfarbe (Obertonspektrum)** und **Harmonik (Skalen & Akkorde)** direkt hör- und spielbar.

Musiker wählen zwei (oder mehr) verschiedene Instrumente bzw. synthetisierte Klangfarben aus. Das Programm berechnet in Echtzeit, welche Tonabstände und Akkorde für genau diese Kombination am reinsten (konsonantesten) klingen, leitet daraus spielbare Skalen ab und erlaubt es, diese neuen Klangwelten sofort auszuprobieren.

### Die Philosophie
1. **Ohr vor Mathematik:** Die Psychoakustik arbeitet im Hintergrund. Die Oberfläche spricht die Sprache der Musiktheorie (Intervalle, Cents, Grundton, Reibung, Akkorde) – nicht die der Signalverarbeitung.
2. **Radikale Einfachheit:** Keine überladenen DAW-Menüs, keine verschachtelten Unterseiten. Alle wesentlichen Bedienelemente sind auf einer einzigen, ruhigen Arbeitsfläche vereint.
3. **Sofortiges Feedback:** Jede Änderung an einem Instrument oder Oberton aktualisiert die Konsonanzkurve und die spielbare Skala unmittelbar. Jeder gefundene Ton kann mit einem Klick oder per Computertastatur sofort gehört werden.
4. **Instrumenten-Charakter statt Einheitsbrei:** Das Programm feiert gerade die *Asymmetrie* zwischen unterschiedlichen Klangfarben (z. B. menschliche Stimme + Metallophon) und ermutigt zum Verlassen der 12-stufigen Gleichstimmung.

---

## 2. Funktionsumfang (MVP)

* **Klang-Auswahl (2–3 Instrumente):**
  * Instrument A fungiert als *Referenz / Grundton* (z. B. Bass oder Bordun).
  * Instrument B (und optional C) liefert die *Melodie- oder Akkordstimme*.
  * Vordefinierte Presets (z. B. *Stimme/Saite*, *Metallophon/Stab*, *Glocke*, *Holz-Marimba*, *Gestreckter Synth*).
  * Ein reduzierter **Oberton-Baukasten** (6–8 Teiltöne), um eigene Fantasie-Instrumente zu formen.
* **Konsonanz-Analyse:**
  * Echtzeit-Berechnung der Kreuz-Dissonanzkurve zwischen den gewählten Instrumenten.
  * Automatische Erkennung der tiefsten „Ruhetäler“ (lokale Minima) als optimale Skalenstufen.
  * Anzeige optimaler 2- und 3-Ton-Akkorde für die gewählte Instrumenten-Kombination.
* **Direktes Spielen:**
  * Interaktive Skalen-Pads (auch über Computertastatur `A S D F G H J K` spielbar).
  * Optionaler **Grundton-Bordun (Drone)** für Instrument A, um Intervalle im Kontext zu hören.
  * Optionale Referenzlinien für bekannte westliche Intervalle (Quarte, Quinte, Oktave) zur Orientierung.
* **Export:**
  * Ein-Klick-Export der berechneten Skala im Standard-Mikroton-Format **Scala (`.scl`)**, damit Musiker die Skala direkt in ihren gewohnten Synthesizern oder DAWs weiternutzen können.

---

## 3. Technische Umsetzung & Architektur

### Tech-Stack
Das Projekt wird als leichtgewichtige, lokal ausführbare Web-App aufgesetzt, die ohne Backend auskommt:

* **Laufzeit & Paketmanager:** Node.js + `npm`
* **Build-Tool:** Vite (`npm create vite@latest timbrescale -- --template react-ts`)
* **Sprache:** TypeScript (strict mode)
* **UI-Framework:** React 18+
* **Styling:** Tailwind CSS (konfiguriert für reinen Dark Mode)
* **Audio-Engine:** Native **Web Audio API** (keine schweren externen Audio-Libraries nötig, volle Kontrolle über additive Synthese)
* **Visualisierung:** Natives HTML5 `<svg>` oder `<canvas>` für eine gestochen scharfe, reaktionsschnelle Dissonanzkurve bei 60 fps.

### Projektstruktur

```text
timbrescale/
├── package.json
├── tsconfig.json
├── index.html
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── types/
    │   └── music.ts              # Typen für Spektren, Intervalle, Skalen, Akkorde
    ├── data/
    │   └── presets.ts            # Vordefinierte Instrumenten-Spektren
    ├── math/
    │   ├── dissonance.ts         # Plomp-Levelt / Sethares Rechenkern
    │   ├── scaleExtractor.ts     # Lokale Minima & Prominenz-Filterung
    │   ├── chordFinder.ts        # Suche nach optimalen 3-Ton-Akkorden
    │   └── scalaExport.ts        # Generator für .scl-Dateien
    ├── audio/
    │   ├── synthEngine.ts        # Web Audio API Additive Synthese + Limiter
    │   └── voice.ts              # Einzelstimme mit ADSR-Hüllkurve
    └── components/
        ├── Header.tsx            # Titel, Grundton-Wahl, Drone-Toggle, Export
        ├── InstrumentPanel.tsx   # Auswahl & einfacher Oberton-Editor
        ├── DissonanceChart.tsx   # Interaktive Kurve mit klickbaren Tälern
        ├── ScaleKeyboard.tsx     # Spielbare Pads für die gefundene Skala
        └── ChordSuggestions.tsx  # Klickbare 3-Klang-Vorschläge
```

### Mathematischer Rechenkern (`src/math/`)

#### 1. Datenmodell eines Instruments
Ein Instrument wird über seine dominanten Teiltöne (Verhältnis zum Grundton + relative Lautstärke) beschrieben:

```typescript
export interface Partial {
  ratio: number;     // z. B. 1.0 (Grundton), 2.0 (Oktave), 2.756 (Metallstab)
  amplitude: number; // 0.0 bis 1.0
}

export interface InstrumentProfile {
  id: string;
  name: string;
  description: string;
  partials: Partial[];
}
```

#### 2. Plomp-Levelt / Sethares Dissonanz-Formel (`dissonance.ts`)
Für zwei Töne mit den Grundfrequenzen $f_A$ (Instrument A) und $f_B = \alpha \cdot f_A$ (Instrument B beim Intervallfaktor $\alpha$) werden alle Teiltöne beider Instrumente zu einer Liste aus Frequenz-Amplituden-Paaren $(f_i, a_i)$ zusammengeführt.

Für jedes Paar $(f_1, a_1)$ und $(f_2, a_2)$ mit $f_{\min} = \min(f_1, f_2)$ und $\Delta f = |f_2 - f_1|$ berechnet sich die paarweise Rauigkeit $d$ über:

$$s = \frac{0{,}24}{0{,}0207 \cdot f_{\min} + 18{,}96}$$

$$d(f_1, f_2, a_1, a_2) = \min(a_1, a_2) \cdot 5 \cdot \left(e^{-3{,}51 \cdot s \cdot \Delta f} - e^{-5{,}75 \cdot s \cdot \Delta f}\right)$$

Die Gesamtdissonanz $D(\alpha)$ ist die Summe über alle Paare. Für die Kurve wird $\alpha$ typischerweise in $400$ bis $600$ Schritten von $\alpha = 1{,}00$ bis $\alpha = 2{,}25$ (etwas über die Oktave hinaus, um auch gestreckte „Pseudo-Oktaven“ zu erfassen) berechnet. Die Umrechnung in musikalische Cents erfolgt über:

$$\text{Cents} = 1200 \cdot \log_2(\alpha)$$

#### 3. Skalen-Extraktion (`scaleExtractor.ts`)
* Finde alle Punkte $\alpha_k$, bei denen $D(\alpha_k) < D(\alpha_{k-1})$ und $D(\alpha_k) < D(\alpha_{k+1})$.
* **Prominenz-Filter:** Verwerfe winzige, unhörbare Dellen, indem nur Minima behalten werden, die eine konfigurierbare Mindesttiefe gegenüber ihren benachbarten Gipfeln aufweisen (so entstehen in der Regel musikalisch sinnvolle 5 bis 12 Skalentöne).

#### 4. Akkord-Suche (`chordFinder.ts`)
Um optimale Dreiklänge für Instrument A (Grundton $1{,}0$), Instrument B ($\alpha$) und Instrument C ($\beta$) zu finden:
* Nimm die extrahierten Skalen-Minima als Kandidatenmenge.
* Berechne für alle sinnvollen Paare $(\alpha, \beta)$ mit $\alpha < \beta$ die Gesamtdissonanz aller drei gleichzeitig erklingenden Spektren.
* Sortiere nach niedrigster Gesamtdissonanz und gib die Top 5 Dreiklänge zurück.

### Audio-Engine (`src/audio/synthEngine.ts`)
* **Additive Synthese:** Jeder gespielte Ton erzeugt pro Teilton im `InstrumentProfile` einen `OscillatorNode` (Typ `sine`) bei Frequenz $f_0 \cdot \text{ratio}$ und einen zugehörigen `GainNode` mit der relativen Amplitude.
* **Hüllkurve (ADSR):** Sanfter Attack ($15\text{ ms}$) und musikalischer Release ($400\text{–}800\text{ ms}$), um Klickgeräusche zu vermeiden. Bei perkussiven Presets (Glocke, Metallophon) verkürzt sich die Decay-Zeit höherer Obertöne schneller als die des Grundtons – das klingt sofort deutlich realistischer.
* **Master-Bus:** Alle Stimmen laufen über einen `DynamicsCompressorNode` (Limiter) in den `AudioContext.destination`, damit mehrstimmige Akkorde niemals übersteuern.

### Lokale Ausführung via `npm`
Die `package.json` stellt einfache Standard-Skripte bereit:
* `npm install` – Installiert Abhängigkeiten.
* `npm run dev` – Startet den lokalen Entwicklungsserver (z. B. `http://localhost:5173`).
* `npm run build` – Erstellt eine statische Produktionsversion.

---

## 4. UI/UX-Konzept (Dark Mode)

### Zielgruppen-Übersetzung (Musiker-Sprache)
Technische Begriffe werden konsequent in musikalische Begriffe übersetzt:

| Technischer Begriff | UI-Beschriftung für Musiker |
| :--- | :--- |
| Partialspektrum | **Klangfarbe / Obertöne** |
| Sensorische Dissonanz | **Reibung / Spannung** |
| Lokale Minima | **Ruhetöne / Skalenstufen** |
| Frequenzverhältnis $\alpha$ | **Intervall (Cents & Faktor)** |
| Fundamental Frequency $f_0$ | **Grundton** (z. B. `C4`, `D4`, `A3`) |

### Dark-Mode-Farbpalette
Das Design orientiert sich an moderner Studio-Hardware und hochwertigen Synthesizern – augenschonend für lange Sessions, mit klaren visuellen Akzenten für die Klang-Zuordnung:

* **Hintergrund (Canvas):** `#0D0F12` (tiefes Anthrazit, kein hartes Rein-Schwarz)
* **Karten / Panels:** `#161A20` mit subtiler Kontur `#262C36`
* **Primärer Text:** `#F1F5F9` (Helles Eisengrau)
* **Sekundärer Text / Labels:** `#94A3B8` (Gedämpftes Schiefergrau)
* **Akzent Instrument A (Grundton):** `#38BDF8` (Kühles Cyan)
* **Akzent Instrument B (Intervall):** `#F59E0B` (Warmes Bernstein/Gold)
* **Akzent Konsonanz-Täler (Skalentöne):** `#34D399` (Smaragdgrün – signalisiert „klingt rein“)
* **Westliche Referenzlinien:** `#475569` (gestrichelt, dezent im Hintergrund)

### Typografie
* **UI & Überschriften:** `Inter` oder System-Sans-Serif (klar, neutral).
* **Zahlenwerte (Cents, Verhältnisse, Frequenzen):** `JetBrains Mono` oder `tabular-nums`, damit Werte beim Live-Verändern nicht springen.

### Layout-Aufbau (Ein-Bildschirm-Prinzip)
Die Anwendung füllt den Viewport (`100vh`) ohne unnötiges Scrollen und gliedert sich in drei logische Zonen:

```text
+-------------------------------------------------------------------------+
| HEADER: TimbreScale | Grundton: [C4 v] | [o] Bordun an | [Export .scl]  |
+----------------------+--------------------------------------------------+
|                      |                                                  |
|  INSTRUMENTE         |  KONSONANZ-LANDSCHAFT (Dissonanzkurve)           |
|                      |                                                  |
|  [Instrument A]      |   Reibung ^                                      |
|  Dropdown: Stimme    |           |   /\      /\                         |
|  [v] Obertöne zeigen |           |  /  \    /  \    /\                  |
|                      |           | /    v  /    v  /  v                 |
|  [Instrument B]      |           +------o-------o-----o-------> Tonhöhe |
|  Dropdown: Metall    |                 1.33    1.50  2.00               |
|  [v] Obertöne zeigen |   [x] Westliche Intervalle (Quarte/Quinte/Okt.)  |
|                      |                                                  |
|  (+) 3. Instrument   +--------------------------------------------------+
|                      |  SPIELBEREICH & AKKORDE                          |
|                      |  Skalen-Pads: [1.00] [1.18] [1.41] [1.67] [2.14] |
|                      |  Beste Akkorde: [Akkord 1] [Akkord 2] [Akkord 3] |
+----------------------+--------------------------------------------------+
```

1. **Header (oben, kompakt):**
   * Auswahl des Grundtons (musikalische Notennamen wie `C3` bis `C5`).
   * **Bordun-Schalter (Drone):** Lässt Instrument A leise auf dem Grundton durchklingen, damit der Musiker die Skalentöne von Instrument B direkt im harmonischen Kontext testen kann.
   * **`.scl`-Export-Button.**
2. **Linke Seitenleiste (Instrumenten-Setup):**
   * Zwei übersichtliche Karten für Instrument A und B (mit optionalem `+`-Button für Instrument C).
   * Jede Karte hat ein Preset-Dropdown und einen aufklappbaren **Oberton-Editor** (6 vertikale Balken für die Lautstärke und einfache Zahlenfelder/Regler für das Verhältnis der Teiltöne).
3. **Rechter Hauptbereich (Sehen & Spielen):**
   * **Oben (ca. 60 % Höhe):** Die interaktive Konsonanz-Landschaft.
     * Niedrige Kurve = wenig Reibung (konsonant), hohe Kurve = viel Reibung (dissonant).
     * Die gefundenen Ruhetöne sind als leuchtende grüne Punkte in den Tälern markiert.
     * **Direkte Interaktion:** Klickt oder zieht der Musiker mit der Maus durch die Kurve, erklingt das Intervall sofort stufenlos – man *hört* buchstäblich, wie die Reibung beim Hineingleiten in ein Tal verschwindet.
   * **Unten (ca. 40 % Höhe):**
     * **Skalen-Pads:** Eine Reihe großer, klickbarer Tasten für alle gefundenen Ruhetöne (beschriftet mit Cents, z. B. `+386 ct`, und dem nächstgelegenen westlichen Intervall als Orientierung, z. B. `~ gr. Terz`). Belegt mit der Computertastatur.
     * **Akkord-Vorschläge:** 3 bis 5 klickbare Chips mit den konsonantesten Dreiklängen, die beim Anklicken gemeinsam erklingen.

---

## 5. Empfohlene Umsetzungs-Roadmap

1. **Meilenstein 1 – Rechenkern & Tests:**
   * Projekt mit Vite + React + TypeScript aufsetzen.
   * `dissonance.ts` und `scaleExtractor.ts` implementieren und mit einem harmonischen Spektrum prüfen, ob die Minima sauber auf `4/3`, `3/2` und `2/1` fallen.
2. **Meilenstein 2 – Audio-Engine:**
   * `synthEngine.ts` mit Web Audio API bauen (additive Synthese + Limiter + Drone-Funktion).
   * Sicherstellen, dass der `AudioContext` sauber beim ersten Benutzerklick entsperrt wird.
3. **Meilenstein 3 – Dark-Mode-UI & Interaktion:**
   * Layout mit Tailwind CSS im Dark Mode umsetzen.
   * SVG-Dissonanzkurve mit Klick- und Drag-Auditioning sowie die Skalen-Pads (inkl. Tastatur-Steuerung) anbinden.
4. **Meilenstein 4 – Akkord-Finder & Export:**
   * `chordFinder.ts` für 3-Ton-Kombinationen und den `.scl`-Export ergänzen.
   * Optionales 3. Instrument und den aufklappbaren Oberton-Editor feinschleifen.