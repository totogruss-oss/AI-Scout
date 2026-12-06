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

// ---------------------------------------------------------------------------
// Mechanische Prüfungen: Die Suche belegt nur, DASS etwas gesagt wurde. Ob das
// Modell daraus das richtige Jahr und die richtige Stufe gemacht hat, prüft sie
// nicht. Diese Regeln fangen die häufigsten Fehldeutungen ab.
// ---------------------------------------------------------------------------

const NUMBER_WORD = '(?:\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|a few|few|a couple of|couple of|ein(?:em|en|er)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|wenigen|paar)';
const TIME_UNIT = '(?:years?|yrs?|jahr(?:e|en)?|decades?|jahrzehnten?|jahrzehnt|months?|monaten?)';
const TIME_PATTERNS = [
  /\b(?:19|20)\d{2}\b/,
  new RegExp(`\\b${NUMBER_WORD}(?:\\s*(?:-|–|to|bis|or|oder)\\s*${NUMBER_WORD})?\\s+${TIME_UNIT}\\b`, 'i'),
  /\b(?:this|next|the coming) (?:decade|year)\b|\b(?:dieses|nächstes|kommendes|im nächsten) (?:jahrzehnt|jahr)\b|end of the decade|ende des jahrzehnts/i,
  /\b(?:agi|superintelligence|it) (?:is|has) already (?:here|arrived|been achieved)\b|\balready (?:here|achieved)\b|\b(?:agi|superintelligenz|sie|es) (?:ist )?(?:bereits|schon) (?:da|erreicht)\b/i,
];

/** Nennt der Text einen Zeitpunkt (Jahr, Zeitspanne, „dieses Jahrzehnt", „schon da")? */
export const hasTimeReference = (text = ''): boolean => TIME_PATTERNS.some(r => r.test(text));

const CATASTROPHE = /katastroph|catastroph|existen[tz]|extinct|aussterben|auslösch|doom|wipe (?:us |humanity )?out|kontrollverlust|loss of control|lose control|takeover|übernehmen die kontrolle|superintelligen|\d+\s*(?:%|percent|prozent)/i;

/** Spricht der Text von Katastrophe, Kontrollverlust oder einer Wahrscheinlichkeit? */
export const hasCatastropheReference = (text = ''): boolean => CATASTROPHE.test(text);

/**
 * Warnhinweise zu einer Aussage des Wächters. Leere Liste = unauffällig.
 * Gilt für offene Vorschläge und für bereits übernommene Aussagen.
 */
export const reviewWarnings = (s: ForecastStatement): string[] => {
  if (s.origin !== 'waechter') return [];
  const warnings: string[] = [];
  const quote = s.quote || '';
  if (!quote) warnings.push('Kein Originalzitat – Angabe nicht nachprüfbar');
  if (s.year !== undefined && quote && !hasTimeReference(quote)) warnings.push('Das Zitat nennt keinen Zeitpunkt – Jahreszahl ist eine Deutung des Modells');
  if (s.risk !== undefined && s.risk >= 4 && !hasCatastropheReference(`${quote} ${s.riskText || ''}`)) {
    warnings.push('Hohe Risikostufe, aber kein Bezug auf Katastrophe oder Kontrollverlust');
  }
  if (s.verification && s.verification !== 'belegt') warnings.push('Quelle nicht vollständig durch die Suche belegt');
  return warnings;
};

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
(a) dazu, WANN sie AGI, „powerful AI", Superintelligenz oder vollständig automatisierte KI-Forschung erwartet, und/oder
(b) dazu, wie hoch sie das Risiko KATASTROPHALER Folgen durch KI einschätzt (Kontrollverlust, existenzielle Gefahr) – oder dass sie solche Szenarien ausdrücklich für abwegig hält.

Das zählt NICHT: allgemeine Aussagen, dass KI Arbeit, Bildung oder Gesellschaft schon heute verändert; Sorgen um Arbeitsplätze, Datenschutz oder Prüfungen; Produktankündigungen. Äußert sich eine Person nicht ausdrücklich zu (a) oder (b), melde für sie KEINE FUNDE.

${lines.join('\n')}

Regeln:
- Höchstens 1 Fund pro Person: die neueste Aussage im genannten Zeitraum.
- DATUM ist das Datum der Aussage (Interview, Beitrag), das du in der Quelle gesehen hast. Ohne sicheres Datum: weglassen.
- JAHR: nur, wenn das ZITAT selbst einen Zeitpunkt nennt (Jahreszahl, „in fünf Jahren", „this decade"). Dann das Kalenderjahr, das sich daraus ergibt. Bei Spannen die Mitte (abgerundet). Relative Angaben („in fünf Jahren") rechnest du ab dem DATUM der Aussage um. Ergibt sich kein Jahr: keine.
- RISIKOSTUFE nach dieser Skala, nur wenn die Person sich zum Risiko geäußert hat, sonst keine:
${riskScale}
- ZITAT: Pflicht. Ein kurzes wörtliches Originalzitat aus der Quelle, das Zeitpunkt bzw. Risiko ausdrücklich enthält. Ohne Zitat: keinen Fund melden.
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
  ohneZitat: number;
  bekannt: number;
  nichtZuordenbar: number;
}

export interface WatchBatchResult {
  proposals: ForecastStatement[];
  dropped: WatchDrops;
}

export const emptyWatchDrops = (): WatchDrops =>
  ({ ohneDatum: 0, ausserhalbZeitraum: 0, ohneAngabe: 0, ohneQuelle: 0, ohneZitat: 0, bekannt: 0, nichtZuordenbar: 0 });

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

    const quote = isEmpty(f.zitat || '') ? '' : stripMarkup(f.zitat);
    if (!quote) { dropped.ohneZitat++; return; }

    const timeline = stripMarkup(f.zeitpunkt);
    const riskText = stripMarkup(f.risiko);
    const hasTimeline = !isEmpty(timeline);
    const yearRaw = Number((f.jahr || '').match(/\d{4}/)?.[0]);
    // Eine Jahreszahl nur, wenn das Zitat selbst einen Zeitpunkt nennt – sonst ist sie eine Deutung des Modells.
    const year = hasTimeline && hasTimeReference(quote) && yearRaw >= date.getFullYear() && yearRaw <= 2100 ? yearRaw : undefined;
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
      quote,
      source: { title: stripMarkup(f.quelle) || 'Quelle', url, date: dateIso },
      verification: classify(url, sources[index], grounding),
      foundAt: today.toISOString(),
    });
  });

  return { proposals, dropped };
};

/** Holt bereits entschiedene Aussagen des Wächters zurück in den Eingang (kuratierte bleiben unberührt). */
export const reopenForecasts = (statements: ForecastStatement[], ids: string[]): ForecastStatement[] => {
  const wanted = new Set(ids);
  return statements.map(s => (wanted.has(s.id) && s.origin === 'waechter' ? { ...s, status: 'vorschlag' as const } : s));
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
