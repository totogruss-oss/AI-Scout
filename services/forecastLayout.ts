import { Expert, ExpertForecast } from '../types';

/** Geometrie der Landkarte (SVG-Koordinaten, skaliert per viewBox). */
export const MAP = {
  width: 800,
  height: 440,
  plotLeft: 120,
  yearRight: 480,
  bandLeft: 505,
  bandRight: 790,
  top: 40,
  bottom: 380,
  firstYear: 2026,
  lastYear: 2036,
} as const;

export interface PlacedForecast {
  forecast: ExpertForecast;
  expert: Expert;
  x: number;
  y: number;
  label: string;
  /** Risikostufe belegt (gefüllter Punkt) oder eigene Einordnung (hohler Punkt). */
  riskBacked: boolean;
}

export const yearToX = (year: number): number => {
  const clamped = Math.min(Math.max(year, MAP.firstYear), MAP.lastYear);
  return MAP.plotLeft + ((clamped - MAP.firstYear) / (MAP.lastYear - MAP.firstYear)) * (MAP.yearRight - MAP.plotLeft);
};

export const riskToY = (risk: number): number =>
  MAP.bottom - ((risk - 1) / 4) * (MAP.bottom - MAP.top);

/** Nachname als Beschriftung; Zusätze in Klammern entfallen. */
export const shortName = (name: string): string => {
  const clean = name.replace(/\s*\(.*\)\s*/g, '').trim();
  const parts = clean.split(/\s+/);
  return parts[parts.length - 1] || clean;
};

/**
 * Ordnet jeder Prognose eine Position zu. Nur Personen, die noch in der Liste stehen,
 * erscheinen. Punkte ohne Jahreszahl liegen im rechten Feld „ohne Jahreszahl",
 * nebeneinander nach Risikostufe; gleiche Positionen im Jahresbereich werden versetzt.
 */
export const placeForecasts = (forecasts: ExpertForecast[], experts: Expert[]): PlacedForecast[] => {
  const byId = new Map(experts.map(e => [e.id, e]));
  const present = forecasts
    .map(f => ({ forecast: f, expert: byId.get(f.expertId) }))
    .filter((p): p is { forecast: ExpertForecast; expert: Expert } => !!p.expert);

  const bandSlots = new Map<number, number>();
  const yearSlots = new Map<string, number>();
  const bandStep = (MAP.bandRight - MAP.bandLeft - 20) / 3;

  return present
    .sort((a, b) => a.expert.name.localeCompare(b.expert.name, 'de'))
    .map(({ forecast, expert }) => {
      const baseY = riskToY(forecast.risk);
      let x: number;
      let y = baseY;
      if (forecast.year === undefined) {
        const slot = bandSlots.get(forecast.risk) ?? 0;
        bandSlots.set(forecast.risk, slot + 1);
        x = MAP.bandLeft + 14 + (slot % 3) * bandStep;
        y = baseY + Math.floor(slot / 3) * 18;
      } else {
        const key = `${forecast.year}-${forecast.risk}`;
        const slot = yearSlots.get(key) ?? 0;
        yearSlots.set(key, slot + 1);
        x = yearToX(forecast.year);
        y = baseY + slot * 18;
      }
      return { forecast, expert, x, y, label: shortName(expert.name), riskBacked: !!forecast.riskSource };
    });
};

/** Monat/Jahr für Quellenangaben: „2024-06-04" → „06/2024". */
export const formatSourceDate = (date: string): string => {
  const [y, m] = date.split('-');
  return m ? `${m}/${y}` : y;
};
