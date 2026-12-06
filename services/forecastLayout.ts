import { Expert, ExpertForecast, ForecastStatement, RiskLevel } from '../types';
import { STALE_AFTER_DAYS } from '../forecasts';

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
      return { forecast, expert, x, y, label: shortName(expert.name), riskBacked: !forecast.riskIsJudgement };
    });
};

/** Sortierbarer Zeitstempel für JJJJ-MM-TT oder JJJJ-MM (Monatsangaben zählen ab dem Monatsersten). */
export const dateValue = (date: string): number => {
  const [y, m = '1', d = '1'] = date.split('-');
  return new Date(Number(y), Number(m) - 1, Number(d)).getTime();
};

/**
 * Leitet aus den bestätigten Aussagen je Person die aktuelle Position ab:
 * neueste Zeitangabe für die x-Achse, neueste Risikoangabe für die y-Achse.
 * Eine belegte Risikoangabe hat Vorrang vor einer eigenen Einordnung, wenn sie
 * neuer ist als die letzte belegte Angabe. Personen ohne Risikoangabe fehlen.
 */
export const deriveForecasts = (statements: ForecastStatement[], today: Date = new Date()): ExpertForecast[] => {
  const byExpert = new Map<string, ForecastStatement[]>();
  for (const s of statements) {
    if (s.status !== 'bestaetigt') continue;
    byExpert.set(s.expertId, [...(byExpert.get(s.expertId) || []), s]);
  }

  const result: ExpertForecast[] = [];
  for (const [expertId, list] of byExpert) {
    const sorted = [...list].sort((a, b) => dateValue(a.date) - dateValue(b.date));
    const timelines = sorted.filter(s => s.timeline);
    // Belegte Risikoangaben schlagen Einordnungen; Einordnungen nur, wenn nichts Belegtes vorliegt.
    const sourcedRisks = sorted.filter(s => s.risk && !s.riskIsJudgement);
    const risks = sourcedRisks.length ? sourcedRisks : sorted.filter(s => s.risk);
    const t = timelines[timelines.length - 1];
    const r = risks[risks.length - 1];
    if (!r?.risk) continue;

    // Aktualität nur aus belegten Aussagen – eine Einordnung macht nichts „frisch".
    const sourced = sorted.filter(s => !s.riskIsJudgement || s.timeline);
    const newest = sourced[sourced.length - 1] ?? r;
    const ageDays = (today.getTime() - dateValue(newest.date)) / 86_400_000;

    // Spur: Position nach jeder Aussage. Fehlt zu einem Zeitpunkt noch eine Angabe,
    // gilt rückwirkend die erste bekannte (sonst ginge die Spur verloren).
    const atOrFirst = <T,>(items: ForecastStatement[], date: number, pick: (s: ForecastStatement) => T): T | undefined => {
      const before = items.filter(s => dateValue(s.date) <= date);
      const chosen = before.length ? before[before.length - 1] : items[0];
      return chosen ? pick(chosen) : undefined;
    };
    const trail: ExpertForecast['trail'] = [];
    for (const s of sorted) {
      const when = dateValue(s.date);
      const year = atOrFirst(timelines, when, x => x.year);
      const risk = atOrFirst(risks, when, x => x.risk);
      if (year === undefined || risk === undefined) continue;
      const last = trail[trail.length - 1];
      if (last && last.year === year && last.risk === risk) continue;
      trail.push({ year, risk, date: s.date });
    }
    trail.pop(); // der letzte Eintrag ist die aktuelle Position

    result.push({
      expertId,
      year: t?.year,
      timeline: t?.timeline ?? 'Keine belegte Zeitangabe erfasst',
      timelineSource: t?.source,
      timelineDate: t?.date,
      risk: r.risk,
      riskText: r.riskText ?? '',
      riskSource: r.source,
      riskDate: r.date,
      riskIsJudgement: !!r.riskIsJudgement,
      asOf: newest.date,
      stale: ageDays > STALE_AFTER_DAYS,
      trail: trail.filter(p => p.year !== t?.year || p.risk !== r.risk),
    });
  }
  return result;
};

/** Monat/Jahr für Quellenangaben: „2024-06-04" → „06/2024". */
export const formatSourceDate = (date: string): string => {
  const [y, m] = date.split('-');
  return m ? `${m}/${y}` : y;
};
