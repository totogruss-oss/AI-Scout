/** Herkunft einer Information – wichtig für Quellen-Transparenz im Profil. */
export type DataOrigin = 'kuratiert' | 'wikidata' | 'wikipedia' | 'ki' | 'manuell';

export type ExpertLinkType =
  | 'website' | 'x' | 'linkedin' | 'bluesky' | 'mastodon' | 'threads'
  | 'github' | 'youtube' | 'scholar' | 'substack' | 'blog' | 'podcast' | 'wikipedia' | 'other';

export interface ExpertLink {
  type: ExpertLinkType;
  url: string;
  label?: string;
  origin: DataOrigin;
}

export type ExpertCategory =
  | 'Frontier-Labs & Industrie'
  | 'Grundlagenforschung'
  | 'Sicherheit & Governance'
  | 'Kritik & Ethik'
  | 'Praxis & Engineering'
  | 'Bildung & DACH';

export interface ExpertMilestone {
  year: string;
  text: string;
}

export interface Expert {
  id: string;
  name: string;
  role: string;
  company?: string;
  topics: string[];
  twitterHandle?: string;
  active: boolean;
  description?: string;
  relevance?: string;
  lastUpdated?: string;
  imageUrl?: string;

  // --- Erweiterte Profildaten (Profilseite) ---
  category?: ExpertCategory;
  /** Wikidata-ID (z. B. "Q92894"). Schlüssel für verifizierte Links & Bilder. */
  wikidataId?: string;
  /** Wikipedia-Seitentitel (de oder en), für Kurzbiografie & Bild. */
  wikipediaTitle?: string;
  wikipediaLang?: 'de' | 'en';
  /** Kuratierte Kernaussage: Warum folge ich dieser Person? */
  whyFollow?: string;
  links?: ExpertLink[];
  /** Längere Biografie (Wikipedia-Auszug oder KI-Recherche). */
  bio?: string;
  bioOrigin?: DataOrigin;
  imageOrigin?: DataOrigin;
  imageCredit?: string;
  milestones?: ExpertMilestone[];
  keyWorks?: string[];
  currentFocus?: string;
  positions?: string;
  /** Primärer Kanal, über den die Person tatsächlich publiziert. */
  primaryChannels?: string[];
  /** Vom Nutzer gesperrte Felder werden bei Aktualisierungen nicht überschrieben. */
  manualOverrides?: { imageUrl?: boolean; links?: boolean };
  enrichedAt?: string;
}

export type LinkStatus = 'accessible' | 'paywall' | 'warning';

/**
 * Wie gut ein Berichtseintrag durch die Websuche gestützt ist.
 * Die Einstufung trifft nicht das Modell, sondern der Abgleich mit den Quellen,
 * die die Suche tatsächlich geliefert hat (siehe services/reportPipeline.ts).
 */
export type Verification = 'belegt' | 'teilweise' | 'unbelegt';

/** Verhältnis der Person zur Quelle: selbst verfasst, Auftritt/Interview oder Bericht Dritter. */
export type Attribution = 'eigen' | 'auftritt' | 'bericht';

/** Eine Quelle, die die Suche geliefert hat (Adresse nicht vom Modell geschrieben). */
export interface SourceRef {
  title: string;
  uri: string;
}

/** Kennzahlen zur Entstehung eines Berichts – macht sichtbar, was geprüft und was aussortiert wurde. */
export interface ReportQuality {
  windowDays: number;
  /** Anzahl der Personen, zu denen gesucht wurde. */
  searched: number;
  /** Personen ohne Fund im Zeitraum. */
  withoutFindings: string[];
  /** Personen, deren Suchlauf fehlgeschlagen ist – „kein Fund" heißt hier NICHT „nichts veröffentlicht". */
  notChecked: string[];
  belegt: number;
  teilweise: number;
  unbelegt: number;
  droppedTooOld: number;
  droppedNoDate: number;
  droppedOther: number;
}

export interface ReportItem {
  headline: string;
  summary: string;
  sourceUrl: string;
  sourceName: string; // e.g. "Heise", "New York Times", "YouTube - Lex Fridman"
  sourceType: 'Twitter/X' | 'Paper' | 'Video/YouTube' | 'Podcast' | 'News' | 'LinkedIn' | 'Andere';
  expertName: string;
  date: string;
  tags: string[]; // New field for categorization
  linkStatus?: LinkStatus; // Indicates if link is likely behind paywall or verified
  /** Fehlt bei Berichten, die vor der Quellenprüfung entstanden sind. */
  verification?: Verification;
  /** Suchquellen, die genau diesen Eintrag stützen. */
  groundedSources?: SourceRef[];
  attribution?: Attribution;
  /** Gehört zur Auswahl „Das Wichtigste" – der Rest ist im Bericht eingeklappt. */
  highlight?: boolean;
}

export interface Report {
  id: string;
  createdAt: string;
  title: string;
  intro: string;
  items: ReportItem[];
  actionSteps: string[];
  rawMarkdown: string; 
  /** Fehlt bei Berichten, die vor der Quellenprüfung entstanden sind. */
  quality?: ReportQuality;
}

export interface Highlight {
  id: string;
  text: string;
  expertName: string;
  sourceUrl: string;
  sourceName: string;
  sourceDate: string;
  highlightDate: string;
}

export interface FastScanResult {
  id: string;
  createdAt: string;
  content: string;
  sources: { title: string; uri: string }[];
}

export interface AppState {
  experts: Expert[];
  /** Stand der kuratierten Expertenliste, auf den die gespeicherten Daten migriert wurden. */
  curationVersion?: number;
  reports: Report[];
  highlights: Highlight[];
  fastScans: FastScanResult[];
  isGenerating: boolean;
  generatingType?: 'quick' | 'deep';
  progressMessage: string;
}
/** Quelle einer Prognose-Angabe auf der Landkarte. */
export interface ForecastSource {
  title: string;
  url: string;
  /** ISO-Datum (JJJJ-MM-TT oder JJJJ-MM) der Aussage. */
  date: string;
}

/** Stufen der Risiko-Achse: 1 = hält Katastrophenszenarien für abwegig … 5 = hält sie für wahrscheinlich. */
export type RiskLevel = 1 | 2 | 3 | 4 | 5;

/**
 * Position einer Person auf der Prognose-Landkarte.
 * Jede Angabe trägt ihre Quelle. Fehlt riskSource, ist die Risikostufe eine
 * eigene Einordnung und wird in der Grafik als hohler Punkt gezeigt.
 */
export interface ExpertForecast {
  expertId: string;
  /** Jahr, ab dem die Person transformative KI erwartet. Fehlt, wenn keine belegte Jahreszahl vorliegt. */
  year?: number;
  timeline: string;
  timelineSource?: ForecastSource;
  risk: RiskLevel;
  riskText: string;
  riskSource?: ForecastSource;
}
