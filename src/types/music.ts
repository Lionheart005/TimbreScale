/**
 * Zentrale Typen für Spektren, Intervalle, Skalen und Akkorde.
 *
 * Hinweis: `Partial` überschattet innerhalb importierender Module bewusst den
 * globalen TypeScript-Utility-Typ `Partial<T>` (Spezifikations-Name).
 */

/** Ein Teilton (Oberton) relativ zum Grundton des Instruments. */
export interface Partial {
  /** Frequenzverhältnis zum Grundton, z. B. 1.0 (Grundton), 2.0 (Oktave), 2.756 (Metallstab). */
  ratio: number;
  /** Relative Lautstärke in [0, 1]. */
  amplitude: number;
}

/** Hüllkurven-Charakter eines Instruments (steuert später ADSR / Oberton-Decay). */
export type EnvelopeType = 'sustained' | 'percussive';

/** Vollständige Klangfarben-Beschreibung eines Instruments. */
export interface InstrumentProfile {
  id: string;
  name: string;
  description: string;
  envelopeType: EnvelopeType;
  partials: Partial[];
}

/** Ein Punkt der Dissonanzkurve D(α). */
export interface DissonancePoint {
  /** Intervallfaktor α. */
  ratio: number;
  /** Intervall in Cents (1200 · log2 α). */
  cents: number;
  /** Gesamtdissonanz (Reibung) bei diesem Intervall. */
  dissonance: number;
}

/** Eine extrahierte Skalenstufe (lokales Minimum / „Ruheton“). */
export interface ScaleDegree {
  ratio: number;
  cents: number;
  dissonance: number;
  /** Relative topologische Prominenz in [0, 1] bezogen auf (maxD − minD). */
  prominence: number;
  /** Name des nächstgelegenen westlichen Intervalls (z. B. „Quinte“). */
  nearestInterval: string;
  /** Abweichung zum nächstgelegenen westlichen Intervall in Cents (vorzeichenbehaftet). */
  deviationCents: number;
}

/** Ein vorgeschlagener Dreiklang (Grundton A + Stimmen B und B/C). */
export interface ChordSuggestion {
  id: string;
  ratios: [number, number, number];
  cents: [number, number, number];
  dissonance: number;
  /** Normierte Konsonanz 0..100 (100 = geringste Dissonanz aller Kandidaten). */
  consonanceScore: number;
  label: string;
  instruments: ['A', 'B', 'B' | 'C'];
}

/** Wählbarer Grundton. */
export interface RootNote {
  name: string;
  frequency: number;
  midi: number;
}

/** Westliches Referenzintervall (reine Stimmung). */
export interface WesternReference {
  name: string;
  shortName: string;
  ratio: number;
  cents: number;
}
