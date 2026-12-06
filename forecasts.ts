import { ForecastStatement, RiskLevel } from './types';

/**
 * Kuratierte Ausgangsaussagen für die Prognose-Landkarte. Neue Aussagen findet
 * der Prognose-Wächter (services/forecastWatch.ts); sie landen als Vorschlag im
 * Eingang und werden erst nach Bestätigung Teil der Karte.
 *
 * Regeln:
 * - Eine Jahreszahl steht nur, wenn die Person einen Zeitpunkt selbst genannt hat.
 *   Bei Spannen gilt die Mitte, relative Angaben zählen ab dem Datum der Aussage.
 * - Risikostufen ohne Quelle sind eigene Einordnungen (riskIsJudgement) und
 *   erscheinen als hohler Punkt.
 * - Die Personen definieren „transformative KI" unterschiedlich (AGI, „powerful AI",
 *   vollautomatisierte KI-Forschung). Die Landkarte zeigt Tendenzen, keinen exakten Vergleich.
 */
export const FORECASTS_AS_OF = '2026-12-06';

/** Ab diesem Alter (in Tagen) gilt die neueste Aussage einer Person als veraltet. */
export const STALE_AFTER_DAYS = 183;

export const RISK_LABELS: Record<RiskLevel, string> = {
  1: 'sehr gering',
  2: 'gering',
  3: 'mittel',
  4: 'hoch',
  5: 'sehr hoch',
};

export const RISK_DESCRIPTIONS: Record<RiskLevel, string> = {
  1: 'hält Katastrophenszenarien für abwegig',
  2: 'sieht vor allem Missbrauch, Machtkonzentration und Fehler im Alltag',
  3: 'nimmt schwere Risiken ernst, nennt keine Wahrscheinlichkeit',
  4: 'hält einen katastrophalen Ausgang für deutlich möglich (≥ 10 %)',
  5: 'hält einen katastrophalen Ausgang für wahrscheinlicher als nicht',
};

const curated = (s: Omit<ForecastStatement, 'status' | 'origin'>): ForecastStatement =>
  ({ ...s, status: 'bestaetigt', origin: 'kuratiert' });

const NORMAL_TECH = { title: 'AI as Normal Technology', url: 'https://knightcolumbia.org/research/ai-as-normal-technology', date: '2025-04-15' };

export const CURATED_FORECASTS: ForecastStatement[] = [
  // Daniel Kokotajlo
  curated({
    id: 'k-29-zeit', expertId: '29', date: '2026-12-02', year: 2028,
    timeline: 'Median Dezember 2028 für vollständig automatisierte KI-Forschung (ca. 50 % bis Ende 2028)',
    source: { title: 'Lex Fridman Podcast (Clip)', url: 'https://www.youtube.com/watch?v=fVYfz92BHh4', date: '2026-12-02' },
  }),
  curated({
    id: 'k-29-risiko', expertId: '29', date: '2024-06-04', risk: 5,
    riskText: 'Schätzte die Wahrscheinlichkeit eines katastrophalen Ausgangs auf rund 70 %.',
    source: { title: 'New York Times: OpenAI Insiders Warn of a ‘Reckless’ Race', url: 'https://www.nytimes.com/2024/06/04/technology/openai-culture-whistleblowers.html', date: '2024-06-04' },
  }),
  // Dario Amodei
  curated({
    id: 'k-15-zeit', expertId: '15', date: '2024-10', year: 2026,
    timeline: '„Powerful AI" frühestens 2026, kann aber auch deutlich länger dauern',
    source: { title: 'Essay „Machines of Loving Grace"', url: 'https://darioamodei.com/essay/machines-of-loving-grace', date: '2024-10' },
  }),
  curated({
    id: 'k-15-risiko', expertId: '15', date: '2025-09-17', risk: 4,
    riskText: '„25 % Wahrscheinlichkeit, dass es wirklich, wirklich schlecht ausgeht."',
    source: { title: 'Axios-Interview', url: 'https://www.axios.com/2025/09/17/anthropic-dario-amodei-p-doom-25-percent', date: '2025-09-17' },
  }),
  // Demis Hassabis
  curated({
    id: 'k-5-zeit-2025', expertId: '5', date: '2025-04', year: 2032,
    timeline: 'AGI „in den nächsten fünf bis zehn Jahren"',
    source: { title: 'CBS 60 Minutes', url: 'https://www.cbsnews.com/news/artificial-intelligence-google-deepmind-ceo-demis-hassabis-60-minutes-transcript/', date: '2025-04' },
  }),
  curated({
    id: 'k-5-zeit', expertId: '5', date: '2026-05', year: 2030,
    timeline: 'AGI um 2030, möglicherweise 2029 oder früher',
    source: { title: 'Computerworld (nach Axios)', url: 'https://www.computerworld.com/article/4178398/deepmind-ceo-agi-could-be-here-in-three-years.html', date: '2026-05' },
  }),
  curated({
    id: 'k-5-risiko', expertId: '5', date: FORECASTS_AS_OF, risk: 3, riskIsJudgement: true,
    riskText: 'Eigene Einordnung: mahnt zu Vorsicht und internationaler Abstimmung, eine belegte Wahrscheinlichkeit ist nicht erfasst.',
  }),
  // Geoffrey Hinton
  curated({
    id: 'k-2-risiko', expertId: '2', date: '2024-12-27', risk: 4,
    riskText: '10–20 % Wahrscheinlichkeit, dass KI innerhalb von 30 Jahren zum Aussterben der Menschheit führt.',
    source: { title: 'The Guardian (BBC Radio 4 „Today")', url: 'https://www.theguardian.com/technology/2024/dec/27/godfather-of-ai-raises-odds-of-the-technology-wiping-out-humanity-over-next-30-years', date: '2024-12-27' },
  }),
  // Yann LeCun
  curated({
    id: 'k-3-zeit', expertId: '3', date: '2023-06-14',
    timeline: 'Hält menschenähnliche KI mit heutigen Sprachmodellen für nicht erreichbar, setzt auf Weltmodelle',
    source: { title: 'Fortune', url: 'https://fortune.com/2023/06/14/metas-chief-a-i-scientist-calls-a-i-doomers-preposterous-and-predicts-llms-are-just-a-passing-fad/', date: '2023-06-14' },
  }),
  curated({
    id: 'k-3-risiko', expertId: '3', date: '2024-02', risk: 1,
    riskText: 'Nennt die Vorstellung, KI könne die Menschheit existenziell bedrohen, „absurd" (preposterous).',
    source: { title: 'TIME-Interview', url: 'https://time.com/6694432/yann-lecun-meta-ai-interview/', date: '2024-02' },
  }),
  // Gary Marcus
  curated({
    id: 'k-19-zeit', expertId: '19', date: '2024-12-30',
    timeline: 'Wettet dagegen, dass KI bis Ende 2027 seine AGI-Kriterien erfüllt',
    source: { title: 'Marcus on AI: Wette mit Miles Brundage', url: 'https://garymarcus.substack.com/p/where-will-ai-be-at-the-end-of-2027', date: '2024-12-30' },
  }),
  curated({
    id: 'k-19-risiko', expertId: '19', date: FORECASTS_AS_OF, risk: 2, riskIsJudgement: true,
    riskText: 'Eigene Einordnung: warnt vor allem vor unzuverlässigen Systemen, Missbrauch und fehlender Regulierung.',
  }),
  // Arvind Narayanan & Sayash Kapoor
  ...(['25', '26'] as const).flatMap(id => [
    curated({
      id: `k-${id}-zeit`, expertId: id, date: NORMAL_TECH.date,
      timeline: 'Lehnt den Rahmen „Superintelligenz" ab: KI als normale, langsam wirkende Technologie',
      source: NORMAL_TECH,
    }),
    curated({
      id: `k-${id}-risiko`, expertId: id, date: FORECASTS_AS_OF, risk: 2 as RiskLevel, riskIsJudgement: true,
      riskText: 'Eigene Einordnung: Risiken entstehen beim Einsatz, nicht bei der Entwicklung, und lassen sich wie bei anderen Technologien steuern.',
    }),
  ]),
];

/**
 * Ergänzt fehlende kuratierte Aussagen im gespeicherten Stand. Bereits vorhandene
 * (auch verworfene) bleiben unverändert, damit eigene Entscheidungen gelten.
 */
export const mergeCuratedForecasts = (stored: ForecastStatement[] | undefined): ForecastStatement[] => {
  const list = stored ? [...stored] : [];
  const known = new Set(list.map(s => s.id));
  for (const s of CURATED_FORECASTS) if (!known.has(s.id)) list.push(s);
  return list;
};
