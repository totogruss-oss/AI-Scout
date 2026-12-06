import { describe, expect, it } from 'vitest';
import { Expert, ForecastStatement } from '../types';
import { CURATED_FORECASTS, mergeCuratedForecasts } from '../forecasts';
import { deriveForecasts } from './forecastLayout';
import { buildWatchPrompt, hasCatastropheReference, hasTimeReference, normalizeUrl, processWatchResponse, reopenForecasts, reviewWarnings, setForecastStatus, sinceFor } from './forecastWatch';
import { GroundingInfo } from './reportPipeline';

const today = new Date(2026, 11, 6);
const hassabis: Expert = { id: '5', name: 'Demis Hassabis', role: 'CEO Google DeepMind', topics: [], active: true };
const marcus: Expert = { id: '19', name: 'Gary Marcus', role: 'Kognitionswissenschaftler', topics: [], active: true };
const batch = { label: 'Test', experts: [hassabis, marcus] };

const answer = `=== FUND ===
EXPERTE: Demis Hassabis
DATUM: 2026-11-20
BEZUG: auftritt
QUELLE: Wall Street Journal
URL: https://www.wsj.com/tech/ai/hassabis-agi
ZEITPUNKT: Erwartet AGI innerhalb von zwei bis drei Jahren.
JAHR: 2028
RISIKO: keine Angabe
RISIKOSTUFE: keine
ZITAT: "two to three years"
=== KEINE FUNDE: Gary Marcus ===`;

const grounding = (text: string): GroundingInfo => ({
  groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/x', title: 'wsj.com' } }],
  groundingSupports: [{ groundingChunkIndices: [0], segment: { text: 'Erwartet AGI innerhalb von zwei bis drei Jahren.', startIndex: new TextEncoder().encode(text.slice(0, text.indexOf('Erwartet'))).length } }],
});

describe('Prognose-Wächter', () => {
  it('macht aus einem belegten Fund einen Vorschlag mit Jahr und Quelle', () => {
    const { proposals } = processWatchResponse(answer, grounding(answer), batch, CURATED_FORECASTS, today);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ expertId: '5', year: 2028, status: 'vorschlag', origin: 'waechter', verification: 'belegt', risk: undefined });
    expect(proposals[0].source?.url).toBe('https://www.wsj.com/tech/ai/hassabis-agi');
  });

  it('stuft einen Fund ohne Suchbeleg als unbelegt ein', () => {
    const { proposals } = processWatchResponse(answer, undefined, batch, CURATED_FORECASTS, today);
    expect(proposals[0].verification).toBe('unbelegt');
  });

  it('verwirft Aussagen vor der neuesten bekannten Aussage und bereits bekannte Quellen', () => {
    const old = answer.replace('2026-11-20', '2026-01-10');
    expect(processWatchResponse(old, undefined, batch, CURATED_FORECASTS, today).dropped.ausserhalbZeitraum).toBe(1);
    const known = answer.replace('https://www.wsj.com/tech/ai/hassabis-agi', 'https://www.computerworld.com/article/4178398/deepmind-ceo-agi-could-be-here-in-three-years.html?utm_source=x')
      .replace('2026-11-20', '2026-11-21');
    expect(processWatchResponse(known, undefined, batch, CURATED_FORECASTS, today).dropped.bekannt).toBe(1);
  });

  it('übernimmt kein Jahr, das vor der Aussage liegt, und verlangt Zeit- oder Risikoangabe', () => {
    const past = processWatchResponse(answer.replace('JAHR: 2028', 'JAHR: 2020'), undefined, batch, CURATED_FORECASTS, today);
    expect(past.proposals[0].year).toBeUndefined();
    const empty = answer.replace('Erwartet AGI innerhalb von zwei bis drei Jahren.', 'keine Angabe');
    expect(processWatchResponse(empty, undefined, batch, CURATED_FORECASTS, today).dropped.ohneAngabe).toBe(1);
  });

  it('sucht ab der neuesten belegten Aussage, höchstens ein Jahr zurück', () => {
    expect(sinceFor('5', CURATED_FORECASTS, today).getMonth()).toBe(4); // Mai 2026
    expect(sinceFor('99', CURATED_FORECASTS, today).getFullYear()).toBe(2025);
    expect(buildWatchPrompt(batch, CURATED_FORECASTS, today)).toContain('computerworld.com');
  });

  it('verlangt ein Originalzitat und übernimmt ein Jahr nur, wenn das Zitat einen Zeitpunkt nennt', () => {
    const noQuote = answer.replace('ZITAT: "two to three years"', 'ZITAT: keine');
    expect(processWatchResponse(noQuote, undefined, batch, CURATED_FORECASTS, today).dropped.ohneZitat).toBe(1);
    const vague = answer.replace('ZITAT: "two to three years"', 'ZITAT: "AI is transforming how we do science"');
    const { proposals } = processWatchResponse(vague, undefined, batch, CURATED_FORECASTS, today);
    expect(proposals[0].year).toBeUndefined();
  });

  it('erkennt Zeitpunkte und Katastrophenbezug in Zitaten', () => {
    for (const t of ['by 2028', 'in the next five to ten years', 'in zwei bis drei Jahren', 'in einem Jahr', 'within this decade', 'AGI is already here', '3-5 years', 'AGI is still a decade away', 'within 18 months']) {
      expect(hasTimeReference(t), t).toBe(true);
    }
    for (const t of ['AI is changing work right now', 'KI verändert die Schule', 'we need better models', 'KI ist schon heute überall im Alltag', 'a new model is here']) {
      expect(hasTimeReference(t), t).toBe(false);
    }
    expect(hasCatastropheReference('a 25% chance things go really badly')).toBe(true);
    expect(hasCatastropheReference('risk of human extinction')).toBe(true);
    expect(hasCatastropheReference('KI gefährdet viele Arbeitsplätze')).toBe(false);
  });

  it('warnt bei Deutungen des Modells und holt übernommene Aussagen zurück in den Eingang', () => {
    const accepted: ForecastStatement = {
      id: 'w2', expertId: '14', date: '2026-11-01', status: 'bestaetigt', origin: 'waechter', year: 2026, risk: 4,
      timeline: 'KI verändert die Arbeitswelt jetzt', riskText: 'Viele Jobs fallen weg', quote: 'AI will reshape every job',
      source: { title: 'X', url: 'https://example.org/a', date: '2026-11-01' }, verification: 'belegt',
    };
    expect(reviewWarnings(accepted)).toHaveLength(2);
    expect(reviewWarnings(CURATED_FORECASTS[0])).toEqual([]);
    const reopened = reopenForecasts([...CURATED_FORECASTS, accepted], ['w2', CURATED_FORECASTS[0].id]);
    expect(reopened.find(s => s.id === 'w2')!.status).toBe('vorschlag');
    expect(reopened.find(s => s.id === CURATED_FORECASTS[0].id)!.status).toBe('bestaetigt');
  });

  it('erkennt Dubletten trotz Tracking-Parametern', () => {
    expect(normalizeUrl('https://www.example.com/a/?utm_source=x')).toBe(normalizeUrl('http://example.com/a'));
  });
});

describe('Verlauf auf der Landkarte', () => {
  it('zeigt die neueste bestätigte Zeitangabe und die vorherige als Spur', () => {
    const hassabisView = deriveForecasts(CURATED_FORECASTS, today).find(f => f.expertId === '5')!;
    expect(hassabisView.year).toBe(2030);
    expect(hassabisView.trail).toEqual([{ year: 2032, risk: 3, date: '2025-04' }]);
  });

  it('übernimmt einen bestätigten Vorschlag, ignoriert offene und verworfene', () => {
    const proposal: ForecastStatement = {
      id: 'w1', expertId: '5', date: '2026-11-20', status: 'vorschlag', origin: 'waechter', year: 2028,
      timeline: 'zwei bis drei Jahre', source: { title: 'WSJ', url: 'https://wsj.com/x', date: '2026-11-20' },
    };
    const list = [...CURATED_FORECASTS, proposal];
    expect(deriveForecasts(list, today).find(f => f.expertId === '5')!.year).toBe(2030);
    const accepted = setForecastStatus(list, ['w1'], 'bestaetigt');
    const view = deriveForecasts(accepted, today).find(f => f.expertId === '5')!;
    expect(view.year).toBe(2028);
    expect(view.trail.map(t => t.year)).toEqual([2032, 2030]);
    expect(setForecastStatus(accepted, ['w1'], 'verworfen').find(s => s.id === 'w1')!.status).toBe('bestaetigt');
  });

  it('markiert Personen ohne aktuelle belegte Aussage als veraltet', () => {
    const views = deriveForecasts(CURATED_FORECASTS, today);
    expect(views.find(f => f.expertId === '29')!.stale).toBe(false); // Podcast Dez. 2026
    expect(views.find(f => f.expertId === '19')!.stale).toBe(true);  // Wette Dez. 2024
  });

  it('ergänzt kuratierte Aussagen, ohne eigene Entscheidungen zu überschreiben', () => {
    const stored = [{ ...CURATED_FORECASTS[0], status: 'verworfen' as const }];
    const merged = mergeCuratedForecasts(stored);
    expect(merged).toHaveLength(CURATED_FORECASTS.length);
    expect(merged.find(s => s.id === CURATED_FORECASTS[0].id)!.status).toBe('verworfen');
  });
});
