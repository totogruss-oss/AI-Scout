import { describe, expect, it } from 'vitest';
import { FORECASTS } from '../forecasts';
import { INITIAL_EXPERTS } from '../constants';
import { MAP, placeForecasts, shortName } from './forecastLayout';

describe('Prognose-Landkarte', () => {
  it('verweist nur auf vorhandene Personen und belegt jede Jahreszahl', () => {
    const ids = new Set(INITIAL_EXPERTS.map(e => e.id));
    for (const f of FORECASTS) {
      expect(ids.has(f.expertId)).toBe(true);
      if (f.year !== undefined) expect(f.timelineSource).toBeDefined();
      for (const s of [f.timelineSource, f.riskSource]) {
        if (s) expect(s.url).toMatch(/^https:\/\//);
      }
    }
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
