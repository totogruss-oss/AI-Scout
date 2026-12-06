import { ExpertForecast, RiskLevel } from './types';

/**
 * Kuratierte Positionen für die Prognose-Landkarte.
 *
 * Regeln:
 * - Eine Jahreszahl steht nur, wenn die Person sie selbst genannt hat (mit Quelle).
 * - Die Risikostufe ist belegt, wenn riskSource gesetzt ist; sonst ist sie eine
 *   eigene Einordnung und erscheint als hohler Punkt.
 * - Die Personen definieren „transformative KI" unterschiedlich (AGI, „powerful AI",
 *   vollautomatisierte KI-Forschung). Die Landkarte zeigt Tendenzen, keinen exakten Vergleich.
 */
export const FORECASTS_AS_OF = '2026-12-06';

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

export const FORECASTS: ExpertForecast[] = [
  {
    expertId: '29', // Daniel Kokotajlo
    year: 2028,
    timeline: 'Median Dezember 2028 für vollständig automatisierte KI-Forschung (ca. 50 % bis Ende 2028)',
    timelineSource: { title: 'Lex Fridman Podcast (Clip)', url: 'https://www.youtube.com/watch?v=fVYfz92BHh4', date: '2026-12-02' },
    risk: 5,
    riskText: 'Schätzte die Wahrscheinlichkeit eines katastrophalen Ausgangs auf rund 70 %.',
    riskSource: { title: 'New York Times: OpenAI Insiders Warn of a ‘Reckless’ Race', url: 'https://www.nytimes.com/2024/06/04/technology/openai-culture-whistleblowers.html', date: '2024-06-04' },
  },
  {
    expertId: '15', // Dario Amodei
    year: 2026,
    timeline: '„Powerful AI" frühestens 2026, kann aber auch deutlich länger dauern',
    timelineSource: { title: 'Essay „Machines of Loving Grace"', url: 'https://darioamodei.com/essay/machines-of-loving-grace', date: '2024-10' },
    risk: 4,
    riskText: '„25 % Wahrscheinlichkeit, dass es wirklich, wirklich schlecht ausgeht."',
    riskSource: { title: 'Axios-Interview', url: 'https://www.axios.com/2025/09/17/anthropic-dario-amodei-p-doom-25-percent', date: '2025-09-17' },
  },
  {
    expertId: '5', // Demis Hassabis
    year: 2030,
    timeline: 'AGI um 2030, möglicherweise 2029 oder früher (spätere Berichte: zwei bis drei Jahre, noch nicht geprüft)',
    timelineSource: { title: 'Computerworld (nach Axios)', url: 'https://www.computerworld.com/article/4178398/deepmind-ceo-agi-could-be-here-in-three-years.html', date: '2026-05' },
    risk: 3,
    riskText: 'Eigene Einordnung: mahnt zu Vorsicht und internationaler Abstimmung, eine belegte Wahrscheinlichkeit ist nicht erfasst.',
  },
  {
    expertId: '2', // Geoffrey Hinton
    timeline: 'Keine belegte Jahreszahl erfasst',
    risk: 4,
    riskText: '10–20 % Wahrscheinlichkeit, dass KI innerhalb von 30 Jahren zum Aussterben der Menschheit führt.',
    riskSource: { title: 'The Guardian (BBC Radio 4 „Today")', url: 'https://www.theguardian.com/technology/2024/dec/27/godfather-of-ai-raises-odds-of-the-technology-wiping-out-humanity-over-next-30-years', date: '2024-12-27' },
  },
  {
    expertId: '3', // Yann LeCun
    timeline: 'Hält menschenähnliche KI mit heutigen Sprachmodellen für nicht erreichbar, setzt auf Weltmodelle',
    timelineSource: { title: 'Fortune', url: 'https://fortune.com/2023/06/14/metas-chief-a-i-scientist-calls-a-i-doomers-preposterous-and-predicts-llms-are-just-a-passing-fad/', date: '2023-06-14' },
    risk: 1,
    riskText: 'Nennt die Vorstellung, KI könne die Menschheit existenziell bedrohen, „absurd" (preposterous).',
    riskSource: { title: 'TIME-Interview', url: 'https://time.com/6694432/yann-lecun-meta-ai-interview/', date: '2024-02' },
  },
  {
    expertId: '19', // Gary Marcus
    timeline: 'Wettet dagegen, dass KI bis Ende 2027 seine AGI-Kriterien erfüllt',
    timelineSource: { title: 'Marcus on AI: Wette mit Miles Brundage', url: 'https://garymarcus.substack.com/p/where-will-ai-be-at-the-end-of-2027', date: '2024-12-30' },
    risk: 2,
    riskText: 'Eigene Einordnung: warnt vor allem vor unzuverlässigen Systemen, Missbrauch und fehlender Regulierung.',
  },
  {
    expertId: '25', // Arvind Narayanan
    timeline: 'Lehnt den Rahmen „Superintelligenz" ab: KI als normale, langsam wirkende Technologie',
    timelineSource: { title: 'AI as Normal Technology', url: 'https://knightcolumbia.org/research/ai-as-normal-technology', date: '2025-04-15' },
    risk: 2,
    riskText: 'Eigene Einordnung: Risiken entstehen beim Einsatz, nicht bei der Entwicklung, und lassen sich wie bei anderen Technologien steuern.',
  },
  {
    expertId: '26', // Sayash Kapoor
    timeline: 'Lehnt den Rahmen „Superintelligenz" ab: KI als normale, langsam wirkende Technologie',
    timelineSource: { title: 'AI as Normal Technology', url: 'https://knightcolumbia.org/research/ai-as-normal-technology', date: '2025-04-15' },
    risk: 2,
    riskText: 'Eigene Einordnung: Risiken entstehen beim Einsatz, nicht bei der Entwicklung, und lassen sich wie bei anderen Technologien steuern.',
  },
];
