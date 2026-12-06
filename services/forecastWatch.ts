/**
 * Prognose-Wächter: sucht neue Aussagen der Expert:innen zum Zeitpunkt
 * transformativer KI und zum Risiko. Reine Logik ohne Netzwerk (getestet in
 * forecastWatch.test.ts); der Suchaufruf selbst steht in geminiService.ts.
 *
 * Wie bei Deep Research gilt: Das Modell schlägt vor, ob eine Aussage belegt ist,
 * entscheidet der Abgleich mit den Treffern der Google-Suche. Funde werden nie
 * automatisch übernommen, sondern landen als Vorschlag im Eingang der Landkarte.
 */
import { Expert, ForecastStatement, RiskLevel } from '../types';
import {
  ExpertBatch, GroundingInfo, ageInDays, classify, cleanUrl, matchExpert, parseBlocks, parseItemDate,
  sourcesPerBlock, stripMarkup, toIsoDate,
} from './reportPipeline';
import { RISK_DESCRIPTIONS, RISK_LABELS } from '../forecasts';
import { dateValue } from './forecastLayout';

/** Ohne bekannte Aussage wird so weit zurück gesucht. */
export const WATCH_LOOKBACK_DAYS = 365;

/** Ab welchem Datum für eine Person gesucht wird: nach ihrer neuesten bekannten Aussage. */
export const sinceFor = (expertId: string, statements: ForecastStatement[], today: Date): Date => {
  const floor = new Date(today.getFullYear(), today.getMonth(), today.getDate() - WATCH_LOOKBACK_DAYS);
  const dates = statements
    .filter(s => s.expertId === expertId && s.status !== 'verworfen' && s.source)
    .map(s => dateValue(s.date));
  if (!dates.length) return floor;
  const newest = new Date(Math.max(...dates));
  return newest > floor ? newest : floor;
};

/** Adresse ohne Protokoll, www, Tracking und Schrägstrich am Ende – zum Erkennen von Dubletten. */
export const normalizeUrl = (url: string): string => {
  try {
    const u = new URL(url);
    [...u.searchParams.keys()].filter(k => /^utm_|^ref$|^fbclid$|^si$/.test(k)).forEach(k => u.searchParams.delete(k));
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
};

export const WATCH_SYSTEM_PROMPT = `Du bist ein sorgfältiger Rechercheur für Prognosen zur Künstlichen Intelligenz. Du berichtest ausschließlich, was du in den Suchergebnissen tatsächlich gefunden hast.

Grundsätze:
- Lieber kein Fund als ein unsicherer Fund. Es ist ausdrücklich in Ordnung, zu einer Person nichts zu melden.
- Erfinde niemals Adressen, Daten, Jahreszahlen oder Zitate. Nenne nur Adressen, die in den Suchergebnissen vorkamen.
- Schreibe einer Person nur zu, was sie nachweislich selbst gesagt oder geschrieben hat.
- Antworte auf Deutsch und halte dich exakt an das vorgegebene Format.`;

const riskScale = ([1, 2, 3, 4, 5] as RiskLevel[])
  .map(r => `  ${r} = ${RISK_LABELS[r]}: ${RISK_DESCRIPTIONS[r]}`).join('\n');

export const buildWatchPrompt = (batch: ExpertBatch, statements: ForecastStatement[], today: Date): string => {
  const lines = batch.experts.map(e => {
    const since = toIsoDate(sinceFor(e.id, statements, today));
    const known = statements.filter(s => s.expertId === e.id && s.source).map(s => s.source!.url);
    return `- ${e.name} (${e.role}) – nur Aussagen ab ${since}` +
      (known.length ? `; bereits bekannt, nicht erneut melden: ${known.join(', ')}` : '');
  });
  return `Heute ist der ${toIsoDate(today)}.

Suche mit der Websuche für jede der folgenden Personen einzeln ihre NEUESTE öffentliche Aussage
(a) dazu, wann sie AGI, „powerful AI", Superintelligenz oder vollständig automatisierte KI-Forschung erwartet, und/oder
(b) dazu, wie hoch sie das Risiko katastrophaler Folgen durch KI einschätzt.

${lines.join('\n')}

Regeln:
- Höchstens 1 Fund pro Person: die neueste Aussage im genannten Zeitraum.
- DATUM ist das Datum der Aussage (Interview, Beitrag), das du in der Quelle gesehen hast. Ohne sicheres Datum: weglassen.
- JAHR: das Kalenderjahr, das sich aus der Aussage ergibt. Bei Spannen die Mitte (abgerundet). Relative Angaben („in fünf Jahren") rechnest du ab dem DATUM der Aussage um. Ergibt sich kein Jahr: keine.
- RISIKOSTUFE nach dieser Skala, nur wenn die Person sich zum Risiko geäußert hat, sonst keine:
${riskScale}
- ZITAT: ein kurzes Originalzitat aus der Quelle, das die Angabe stützt.
- Bevorzuge die Originalquelle (Interview, eigener Beitrag) vor Berichten Dritter.

Gib jeden Fund exakt in diesem Format aus, ohne weitere Formatierung:

=== FUND ===
EXPERTE: Name wie in der Liste
DATUM: JJJJ-MM-TT
BEZUG: eigen | auftritt | bericht
QUELLE: Name der Publikation oder Plattform
URL: Adresse aus den Suchergebnissen
ZEITPUNKT: Aussage zum Zeitpunkt in einem Satz, oder: keine Angabe
JAHR: JJJJ oder keine
RISIKO: Aussage zum Risiko in einem Satz, oder: keine Angabe
RISIKOSTUFE: 1 bis 5 oder keine
ZITAT: kurzes Originalzitat

Wenn du zu einer Person nichts Neues findest, schreibe stattdessen eine Zeile:
=== KEINE FUNDE: Name ===

Schreibe keine Einleitung und kein Fazit.`;
};

const WATCH_ALIASES: Record<string, string> = {
  experte: 'experte', expertin: 'experte', person: 'experte',
  datum: 'datum', date: 'datum',
  bezug: 'bezug',
  quelle: 'quelle',
  url: 'url', link: 'url',
  zeitpunkt: 'zeitpunkt',
  jahr: 'jahr',
  risiko: 'risiko',
  risikostufe: 'risikostufe', stufe: 'risikostufe',
  zitat: 'zitat',
};

const isEmpty = (value: string) => !value || /^(keine( angabe)?|k\. ?a\.|–|-|n\/a|none)\.?$/i.test(value.trim());

export interface WatchDrops {
  ohneDatum: number;
  ausserhalbZeitraum: number;
  ohneAngabe: number;
  ohneQuelle: number;
  bekannt: number;
  nichtZuordenbar: number;
}

export interface WatchBatchResult {
  proposals: ForecastStatement[];
  dropped: WatchDrops;
}

export const emptyWatchDrops = (): WatchDrops =>
  ({ ohneDatum: 0, ausserhalbZeitraum: 0, ohneAngabe: 0, ohneQuelle: 0, bekannt: 0, nichtZuordenbar: 0 });

/** Liest die Antwort eines Suchlaufs und macht daraus geprüfte Vorschläge. */
export const processWatchResponse = (
  text: string,
  grounding: GroundingInfo | undefined,
  batch: ExpertBatch,
  statements: ForecastStatement[],
  today: Date,
): WatchBatchResult => {
  const blocks = parseBlocks(text, WATCH_ALIASES);
  const sources = sourcesPerBlock(text, blocks, grounding);
  const dropped = emptyWatchDrops();
  const proposals: ForecastStatement[] = [];
  const known = new Set(statements.filter(s => s.source).map(s => `${s.expertId}|${normalizeUrl(s.source!.url)}`));

  blocks.forEach((block, index) => {
    const f = block.fields;
    const expert: Expert | undefined = matchExpert(f.experte, batch.experts);
    if (!expert) { dropped.nichtZuordenbar++; return; }

    const date = parseItemDate(f.datum);
    if (!date) { dropped.ohneDatum++; return; }
    const since = sinceFor(expert.id, statements, today);
    if (ageInDays(date, today) < -1 || date.getTime() < since.getTime() - 86_400_000) { dropped.ausserhalbZeitraum++; return; }

    const url = cleanUrl(f.url);
    if (!url) { dropped.ohneQuelle++; return; }
    const key = `${expert.id}|${normalizeUrl(url)}`;
    if (known.has(key)) { dropped.bekannt++; return; }

    const timeline = stripMarkup(f.zeitpunkt);
    const riskText = stripMarkup(f.risiko);
    const hasTimeline = !isEmpty(timeline);
    const yearRaw = Number((f.jahr || '').match(/\d{4}/)?.[0]);
    const year = hasTimeline && yearRaw >= date.getFullYear() && yearRaw <= 2100 ? yearRaw : undefined;
    const levelRaw = Number((f.risikostufe || '').match(/[1-5]/)?.[0]);
    const risk = !isEmpty(riskText) && levelRaw >= 1 && levelRaw <= 5 ? (levelRaw as RiskLevel) : undefined;
    if (!hasTimeline && !risk) { dropped.ohneAngabe++; return; }

    const dateIso = toIsoDate(date);
    known.add(key);
    proposals.push({
      id: `w-${expert.id}-${dateIso}-${proposals.length}-${Math.random().toString(36).slice(2, 7)}`,
      expertId: expert.id,
      date: dateIso,
      status: 'vorschlag',
      origin: 'waechter',
      year,
      timeline: hasTimeline ? timeline : undefined,
      risk,
      riskText: risk ? riskText : undefined,
      quote: isEmpty(f.zitat || '') ? undefined : stripMarkup(f.zitat),
      source: { title: stripMarkup(f.quelle) || 'Quelle', url, date: dateIso },
      verification: classify(url, sources[index], grounding),
      foundAt: today.toISOString(),
    });
  });

  return { proposals, dropped };
};

/** Übernimmt Vorschläge: Status wechselt, alles andere bleibt unverändert. */
export const setForecastStatus = (
  statements: ForecastStatement[],
  ids: string[],
  status: 'bestaetigt' | 'verworfen',
): ForecastStatement[] => {
  const wanted = new Set(ids);
  return statements.map(s => (wanted.has(s.id) && s.status === 'vorschlag' ? { ...s, status } : s));
};
