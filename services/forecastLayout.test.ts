import { describe, expect, it } from 'vitest';
import { CURATED_FORECASTS } from '../forecasts';
import { INITIAL_EXPERTS } from '../constants';
import { MAP, deriveForecasts, placeForecasts, shortName } from './forecastLayout';

const FORECASTS = deriveForecasts(CURATED_FORECASTS, new Date(2026, 11, 6));

describe('Prognose-Landkarte', () => {
  it('verweist nur auf vorhandene Personen und belegt jede Jahreszahl', () => {
    const ids = new Set(INITIAL_EXPERTS.map(e => e.id));
    for (const s of CURATED_FORECASTS) {
      expect(ids.has(s.expertId)).toBe(true);
      if (s.year !== undefined) expect(s.source).toBeDefined();
      if (!s.riskIsJudgement) expect(s.source?.url).toMatch(/^https:\/\//);
    }
    expect(new Set(CURATED_FORECASTS.map(s => s.id)).size).toBe(CURATED_FORECASTS.length);
  });

  it('zeigt entfernte Personen nicht und hält alle Punkte im Zeichenbereich', () => {
    const experts = INITIAL_EXPERTS.filter(e => e.id !== '3');
    const placed = placeForecasts(FORECASTS, experts);
    expect(placed.some(p => p.expert.id === '3')).toBe(false);
    for (const p of placed) {
      expect(p.x).toBeGreaterThanOrEqual(MAP.plotLeft);
      expect(p.x).toBeLessThanOrEqual(MAP.bandRight);
      expect(p.y).toBeGreaterThanOrEqual(MAP.top - 1);
      expect(p.y).toBeLessThanOrEqual(MAP.height);
    }
  });

  it('legt Punkte ohne Jahreszahl nicht aufeinander', () => {
    const placed = placeForecasts(FORECASTS, INITIAL_EXPERTS);
    const keys = placed.map(p => `${Math.round(p.x)}:${Math.round(p.y)}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('kürzt Namen auf den Nachnamen', () => {
    expect(shortName('Cedric Mössner (The Morpheus)')).toBe('Mössner');
    expect(shortName('Daniel Kokotajlo')).toBe('Kokotajlo');
  });
});

describe('Beschriftungen bei voller Karte', () => {
  // Nachbau der Karte nach dem ersten echten Wächter-Lauf (25 Personen).
  const Y: [string, number | undefined, 1 | 2 | 3 | 4 | 5][] = [
    ['29', 2028, 5], ['14', 2026, 4], ['15', 2027, 4], ['10', 2027, 4], ['5', 2028, 4],
    ['22', 2026, 3], ['11', 2028, 3], ['23', 2032, 3], ['13', 2026, 2], ['12', 2026, 2],
    ['3', 2032, 1], ['6', 2036, 2], ['2', undefined, 4], ['17', undefined, 4], ['7', undefined, 4],
    ['19', undefined, 3], ['25', undefined, 2], ['9', undefined, 2], ['4', undefined, 2], ['28', undefined, 2],
    ['27', undefined, 2], ['18', undefined, 2], ['1', undefined, 1], ['26', undefined, 1],
  ];
  const forecasts = Y.map(([expertId, year, risk]) => ({
    expertId, year, risk, timeline: 't', riskText: 'r', riskIsJudgement: false, asOf: '2026-12', stale: false, trail: [],
  }));

  it('überlappt keine Beschriftung mit einer anderen', () => {
    const placed = placeForecasts(forecasts, INITIAL_EXPERTS);
    expect(placed).toHaveLength(Y.length);
    const boxes = placed.map(p => {
      const w = p.label.length * 7.3;
      const x1 = p.labelAnchor === 'start' ? p.labelX : p.labelX - w;
      return { name: p.label, x1, x2: x1 + w, y1: p.labelY - 11, y2: p.labelY + 3 };
    });
    const clashes: string[] = [];
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
      if (a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2) clashes.push(`${a.name}/${b.name}`);
    }));
    expect(clashes).toEqual([]);
  });
});
