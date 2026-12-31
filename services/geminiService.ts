import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import { Expert, ForecastStatement, ExpertLink, ExpertLinkType, ExpertMilestone, Report, ReportItem, LinkStatus, FastScanResult } from '../types';

import { requireApiKey } from './apiKeyStore';
import {
  BatchResult, ExpertBatch, GroundingInfo, EMPTY_REPORT_TEXT, SEARCH_SYSTEM_PROMPT, SYNTHESIS_SYSTEM_PROMPT,
  buildBatches, buildQuality, buildSearchPrompt, buildSynthesisPrompt, mergeItems, processBatchResponse, selectTopItems,
} from './reportPipeline';
import { WATCH_SYSTEM_PROMPT, WatchBatchResult, buildWatchPrompt, processWatchResponse } from './forecastWatch';

// Initialize Gemini mit dem Key der nutzenden Person (Bring Your Own Key)
const getClient = () => new GoogleGenAI({ apiKey: requireApiKey() });

// WAV Header Helper
function createWavHeader(sampleRate: number, numChannels: number, bitsPerSample: number, dataLength: number): Uint8Array {
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);

  // RIFF chunk descriptor
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true); // ChunkSize
  writeString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
  view.setUint16(20, 1, true); // AudioFormat (1 for PCM)
  view.setUint16(22, numChannels, true); // NumChannels
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true); // ByteRate
  view.setUint16(32, numChannels * (bitsPerSample / 8), true); // BlockAlign
  view.setUint16(34, bitsPerSample, true); // BitsPerSample

  // data sub-chunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataLength, true); // Subchunk2Size

  return new Uint8Array(buffer);
}

function writeString(view: DataView, offset: number, string: string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

// Helper to convert Base64 to Int16Array (PCM data)
function base64ToInt16Array(base64: string): Int16Array {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

// Known domains that often use paywalls or subscription models
const PAYWALL_DOMAINS = [
  'handelsblatt.com',
  'zeit.de',
  'spiegel.de',
  'faz.net',
  'sueddeutsche.de',
  'welt.de',
  'bild.de',
  'nytimes.com',
  'wsj.com',
  'ft.com',
  'economist.com',
  'bloomberg.com',
  'wired.com',
  'hbr.org',
  'medium.com',
  'insider.com',
  'businessinsider.',
  'techcrunch.com', // Sometimes partial
  'plus.', // Subdomains like plus.tagesspiegel.de
  'abo.'
];

const validateLink = async (url: string, sourceName: string): Promise<LinkStatus | undefined> => {
  if (!url || !url.startsWith('http')) return 'warning';

  const lowerUrl = url.toLowerCase();
  
  // Check for Paywall domains
  const isPaywall = PAYWALL_DOMAINS.some(domain => lowerUrl.includes(domain));
  if (isPaywall) return 'paywall';

  // Heuristic: If specific source name indicates paid content
  if (sourceName.toLowerCase().includes('plus') || sourceName.toLowerCase().includes('abo')) {
    return 'paywall';
  }

  // Erreichbarkeit über einen öffentlichen Abrufdienst prüfen. Antwortet der Dienst
  // nicht, bleibt der Status offen – ein blinder Abruf ohne Antwort-Einsicht würde
  // auch bei „Seite nicht gefunden" Erfolg melden.
  try {
    const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`;
    const res = await fetch(proxyUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return undefined;
    const data = await res.json();
    const code = data?.status?.http_code;
    if (typeof code !== 'number') return undefined;
    // Nur eindeutige Befunde melden: 401/403/429 heißen meist bloß „Abrufdienst geblockt".
    if (code === 404 || code === 410) return 'warning';
    return code < 400 ? 'accessible' : undefined;
  } catch {
    return undefined;
  }
};

export interface ExpertProfileResearch {
  role: string;
  company: string;
  description: string;
  relevance: string;
  bio?: string;
  currentFocus?: string;
  positions?: string;
  milestones: ExpertMilestone[];
  keyWorks: string[];
  primaryChannels: string[];
  suggestedLinks: ExpertLink[];
}

const LINK_TYPES: ExpertLinkType[] = [
  'website', 'x', 'linkedin', 'bluesky', 'mastodon', 'threads', 'github',
  'youtube', 'scholar', 'substack', 'blog', 'podcast', 'wikipedia', 'other',
];

/**
 * KI-Recherche für das Experten-Dossier (Google-Search-Grounding).
 * Bewusst KEINE Bild-URLs: Modelle erfinden diese zuverlässig falsch.
 * Links werden als „ki" (unverifiziert) markiert und in der Oberfläche so angezeigt.
 */
export const analyzeExpertProfile = async (expert: Pick<Expert, 'name' | 'role' | 'company'>): Promise<ExpertProfileResearch> => {
  const ai = getClient();
  const context = [expert.role, expert.company].filter(v => v && v !== 'Unbekannt').join(', ');

  const prompt = `Recherchiere mit der Websuche die Person '${expert.name}'${context ? ` (bekannter Kontext: ${context})` : ''} im Kontext von Künstlicher Intelligenz. Heute ist der ${new Date().toLocaleDateString('de-DE')}. Nutze aktuelle Quellen – Rollen ändern sich schnell.

Liefere ein sachliches Dossier auf Deutsch:
1. role / company: AKTUELLE Rolle und Organisation.
2. description: Wer ist das? (max. 3 Sätze)
3. bio: Ausführliche Biografie (5–8 Sätze): Ausbildung, Werdegang, wichtigste Stationen.
4. relevance: Warum ist die Person aktuell im KI-Sektor wichtig? Warum lohnt es sich, ihr zu folgen? (max. 3 Sätze)
5. currentFocus: Woran arbeitet sie aktuell (letzte 6–12 Monate)? (2–3 Sätze)
6. positions: Welche Haltungen vertritt sie in zentralen KI-Debatten (z. B. Risiken, Open Source, Regulierung, AGI)? (2–4 Sätze)
7. milestones: 4–8 Karrierestationen als { year, text }, chronologisch.
8. keyWorks: 3–6 Schlüsselwerke (Paper, Bücher, Produkte, Projekte).
9. primaryChannels: Über welche Kanäle publiziert die Person tatsächlich regelmäßig (z. B. "X", "Substack", "YouTube", "LinkedIn")?
10. links: Offizielle Profile. Nur URLs, die du in den Suchergebnissen tatsächlich gesehen hast. Erlaubte Typen: ${LINK_TYPES.join(', ')}.

REGELN: Erfinde nichts. Wenn etwas unklar ist, lass das Feld leer. Keine Bild-URLs.`;

  const response = await ai.models.generateContent({
    model: "gemini-3.1-pro-preview",
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          role: { type: Type.STRING },
          company: { type: Type.STRING },
          description: { type: Type.STRING },
          bio: { type: Type.STRING },
          relevance: { type: Type.STRING },
          currentFocus: { type: Type.STRING },
          positions: { type: Type.STRING },
          milestones: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: { year: { type: Type.STRING }, text: { type: Type.STRING } },
              required: ["year", "text"]
            }
          },
          keyWorks: { type: Type.ARRAY, items: { type: Type.STRING } },
          primaryChannels: { type: Type.ARRAY, items: { type: Type.STRING } },
          links: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING, enum: LINK_TYPES },
                url: { type: Type.STRING },
                label: { type: Type.STRING }
              },
              required: ["type", "url"]
            }
          }
        },
        required: ["role", "company", "description", "relevance"]
      }
    }
  });

  try {
    const data = JSON.parse(response.text || "{}");
    const suggestedLinks: ExpertLink[] = (Array.isArray(data.links) ? data.links : [])
      .filter((l: any) => l && typeof l.url === 'string' && /^https?:\/\//.test(l.url) && LINK_TYPES.includes(l.type))
      .map((l: any) => ({ type: l.type, url: l.url, label: l.label || undefined, origin: 'ki' as const }));

    return {
      role: data.role || "Unbekannt",
      company: data.company || "Unbekannt",
      description: data.description || "Keine Beschreibung verfügbar.",
      relevance: data.relevance || "Keine Relevanz verfügbar.",
      bio: data.bio || undefined,
      currentFocus: data.currentFocus || undefined,
      positions: data.positions || undefined,
      milestones: Array.isArray(data.milestones) ? data.milestones.filter((m: any) => m?.year && m?.text) : [],
      keyWorks: Array.isArray(data.keyWorks) ? data.keyWorks.filter(Boolean) : [],
      primaryChannels: Array.isArray(data.primaryChannels) ? data.primaryChannels.filter(Boolean) : [],
      suggestedLinks,
    };
  } catch (e) {
    console.error("Failed to parse expert profile:", e);
    throw new Error("Die KI-Antwort zum Profil konnte nicht gelesen werden.");
  }
};

/** Meldet den Stand einer Recherche; fraction (0–1) fehlt, wenn er sich nicht messen lässt. */
export type ProgressFn = (msg: string, fraction?: number) => void;

export const generateFastScan = async (onProgress: ProgressFn, signal?: AbortSignal): Promise<FastScanResult> => {
  const ai = getClient();
  onProgress("Sucht nach den wichtigsten KI-Nachrichten …");

  const prompt = `Erstelle einen schnellen, prägnanten Überblick über die wichtigsten KI-News und Entwicklungen der letzten 24-48 Stunden. Heute ist der ${new Date().toLocaleDateString("de-DE")}. 
Fokussiere dich auf bahnbrechende Modelle, wichtige Unternehmensentscheidungen (OpenAI, Google, Anthropic, Meta, etc.), neue Tools oder relevante Regulierungen.
Formatiere die Antwort in Markdown mit einer kurzen Einleitung und Bulletpoints für die wichtigsten Meldungen.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        abortSignal: signal,
      }
    });

    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const sources = chunks.map(chunk => ({
      title: chunk.web?.title || 'Quelle',
      uri: chunk.web?.uri || '#'
    })).filter(s => s.uri !== '#');

    // Remove duplicates based on URI
    const uniqueSources = Array.from(new Map(sources.map(item => [item.uri, item])).values());

    return {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      content: response.text || "Keine Ergebnisse gefunden.",
      sources: uniqueSources
    };
  } catch (error) {
    console.error("Fast Scan failed:", error);
    throw error;
  }
};

/** Modell für Suche und Zusammenfassung des Berichts. */
const REPORT_MODEL = "gemini-3-flash-preview";
/** Gleichzeitige Suchläufe – niedrig halten, sonst greifen die Mengenbegrenzungen der API. */
const SEARCH_CONCURRENCY = 2;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const statusOf = (error: unknown): number | undefined => {
  const status = (error as { status?: unknown })?.status;
  return typeof status === 'number' ? status : undefined;
};

/** Kontingent des API-Keys erschöpft (HTTP 429). */
export const isQuotaError = (error: unknown): boolean => statusOf(error) === 429;

/** Wiederholt bei vorübergehenden Fehlern (Überlastung, Mengenbegrenzung). */
const withRetry = async <T,>(task: () => Promise<T>, signal?: AbortSignal, delays = [4000, 12000]): Promise<T> => {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await task();
    } catch (error) {
      const status = statusOf(error);
      const retryable = status === 429 || status === 500 || status === 503;
      if (!retryable || attempt >= delays.length) throw error;
      await sleep(delays[attempt]);
    }
  }
};

/** Ein Suchlauf für eine kleine Gruppe von Personen. Antwort als Text, damit die Suchbelege je Textstelle mitkommen. */
const searchBatch = async (ai: GoogleGenAI, batch: ExpertBatch, today: Date, signal?: AbortSignal): Promise<BatchResult> => {
  const response = await withRetry(() => ai.models.generateContent({
    model: REPORT_MODEL,
    contents: buildSearchPrompt(batch, today),
    config: {
      systemInstruction: SEARCH_SYSTEM_PROMPT,
      tools: [{ googleSearch: {} }],
      abortSignal: signal,
    },
  }), signal);
  const grounding = response.candidates?.[0]?.groundingMetadata as GroundingInfo | undefined;
  const result = processBatchResponse(response.text || '', grounding, batch, today);
  // Hilft beim Nachvollziehen in der Browser-Konsole, falls Einstufungen überraschen.
  console.info(`[AI Scout] ${batch.label}: ${result.items.length} Einträge, ` +
    `${grounding?.groundingChunks?.length ?? 0} Suchtreffer, ${grounding?.groundingSupports?.length ?? 0} belegte Textstellen`,
    { treffer: grounding?.groundingChunks?.map(c => c.web?.title), einstufung: result.items.map(i => i.verification), aussortiert: result.dropped });
  return result;
};

/** Zweiter Schritt: Einordnung nur auf Basis der geprüften Funde – ohne Suche, damit nichts Neues dazukommt. */
const synthesize = async (ai: GoogleGenAI, items: ReportItem[], today: Date, signal?: AbortSignal): Promise<{ title: string; intro: string; actionSteps: string[]; topItems: unknown }> => {
  const response = await withRetry(() => ai.models.generateContent({
    model: REPORT_MODEL,
    contents: buildSynthesisPrompt(items, today),
    config: {
      systemInstruction: SYNTHESIS_SYSTEM_PROMPT,
      abortSignal: signal,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          intro: { type: Type.STRING },
          actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
          topItems: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        },
        required: ["title", "intro", "actionSteps", "topItems"],
      },
    },
  }), signal);
  const data = JSON.parse(response.text || "{}");
  return {
    title: typeof data.title === 'string' ? data.title : '',
    intro: typeof data.intro === 'string' ? data.intro : '',
    actionSteps: Array.isArray(data.actionSteps) ? data.actionSteps.filter((s: unknown) => typeof s === 'string' && s.trim()) : [],
    topItems: data.topItems,
  };
};

/**
 * Deep Research in drei Schritten:
 *  1. Suche in kleinen Gruppen (je Kategorie), damit keine Person untergeht.
 *  2. Prüfung jedes Fundes: Datum im Zeitraum? Durch Suchquellen gestützt?
 *  3. Einordnung nur auf Basis der geprüften Funde.
 *
 * Bricht der Aufrufer über `signal` ab, starten keine weiteren Anfragen mehr.
 * Bereits laufende kann Google trotzdem noch berechnen.
 */
export const generateResearchReport = async (
  experts: Expert[],
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<Report> => {
  const ai = getClient();
  const today = new Date();
  const batches = buildBatches(experts);
  if (batches.length === 0) {
    throw new Error("Keine aktiven Personen ausgewählt.");
  }

  const results: BatchResult[] = [];
  const searched: Expert[] = [];
  const failed: Expert[] = [];
  let lastError: unknown;
  let done = 0;

  onProgress(`Sucht nach neuen Beiträgen: 0 von ${batches.length} Gruppen fertig`, 0);
  const queue = [...batches];
  const worker = async () => {
    for (let batch = queue.shift(); batch; batch = queue.shift()) {
      signal?.throwIfAborted();
      // Ist das Kontingent erschöpft, bringen weitere Versuche nur Wartezeit.
      if (isQuotaError(lastError)) { failed.push(...batch.experts); done++; continue; }
      try {
        results.push(await searchBatch(ai, batch, today, signal));
        searched.push(...batch.experts);
      } catch (error) {
        if (signal?.aborted) throw error;
        console.error(`Suchlauf „${batch.label}" fehlgeschlagen:`, error);
        lastError = error;
        failed.push(...batch.experts);
      }
      done++;
      onProgress(`Sucht nach neuen Beiträgen: ${done} von ${batches.length} Gruppen fertig`, (done / batches.length) * 0.8);
    }
  };
  await Promise.all(Array.from({ length: Math.min(SEARCH_CONCURRENCY, batches.length) }, worker));

  // Wenn gar kein Suchlauf geklappt hat, ist das ein Fehler und kein leerer Bericht.
  if (searched.length === 0) throw lastError ?? new Error("Die Suche ist fehlgeschlagen.");

  signal?.throwIfAborted();
  onProgress("Prüft Quellen und Daten …", 0.85);
  const merged = mergeItems(results.flatMap(r => r.items));
  const items: ReportItem[] = await Promise.all(merged.map(async item => ({
    ...item,
    linkStatus: await validateLink(item.sourceUrl, item.sourceName),
  })));

  signal?.throwIfAborted();

  const quality = buildQuality({
    items,
    searchedExperts: searched,
    failedExperts: failed,
    dropped: results.map(r => r.dropped),
  });

  // Einordnung und Auswahl stützen sich auf die Funde, die die Suche stützt.
  // Gibt es keine, wird mit allen gearbeitet – dann aber ohne Empfehlungen.
  const supported = items.filter(i => i.verification !== 'unbelegt');
  const basis = supported.length > 0 ? supported : items;

  let text = { title: EMPTY_REPORT_TEXT.title, intro: EMPTY_REPORT_TEXT.intro, actionSteps: [] as string[] };
  let picks: unknown;
  if (items.length > 0) {
    onProgress("Schreibt die Zusammenfassung …", 0.92);
    try {
      const synthesis = await synthesize(ai, basis, today, signal);
      picks = synthesis.topItems;
      text = {
        title: synthesis.title || "KI-Update",
        intro: synthesis.intro || "Die Einordnung konnte nicht erstellt werden. Die geprüften Funde stehen unten.",
        // Empfehlungen nur, wenn mindestens ein Fund durch die Suche gestützt ist.
        actionSteps: supported.length > 0 ? synthesis.actionSteps : [],
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      // Die geprüften Funde sind das Wertvolle – daran soll der Bericht nicht scheitern.
      console.error("Einordnung fehlgeschlagen:", error);
      text = { title: "KI-Update", intro: "Die Einordnung konnte nicht erstellt werden. Die geprüften Funde stehen unten.", actionSteps: [] };
    }
  }

  // „Das Wichtigste": Auswahl des Modells, geprüft und notfalls aufgefüllt.
  const highlighted = selectTopItems(picks, basis);
  const finalItems = [...highlighted, ...items.filter(i => !basis.includes(i)).map(i => ({ ...i, highlight: false }))];

  onProgress("Fertig!", 1);
  return {
    id: crypto.randomUUID(),
    createdAt: today.toISOString(),
    title: text.title,
    intro: text.intro,
    items: finalItems,
    actionSteps: text.actionSteps,
    rawMarkdown: "N/A",
    quality,
  };
};

export interface ForecastWatchResult {
  proposals: ForecastStatement[];
  searched: number;
  failed: string[];
}

/**
 * Prognose-Wächter: sucht je Gruppe von Personen nach neuen Aussagen zu
 * Zeitpunkt und Risiko. Ergebnis sind ungeprüfte Vorschläge – übernommen wird
 * erst nach Bestätigung auf der Landkarte.
 */
export const runForecastWatch = async (
  experts: Expert[],
  statements: ForecastStatement[],
  onProgress: (msg: string) => void = () => {},
): Promise<ForecastWatchResult> => {
  const ai = getClient();
  const today = new Date();
  const batches = buildBatches(experts);
  if (batches.length === 0) return { proposals: [], searched: 0, failed: [] };

  const results: WatchBatchResult[] = [];
  const failed: string[] = [];
  let searched = 0;
  let lastError: unknown;
  let done = 0;
  const queue = [...batches];
  const worker = async () => {
    for (let batch = queue.shift(); batch; batch = queue.shift()) {
      if (isQuotaError(lastError)) { failed.push(...batch.experts.map(e => e.name)); continue; }
      try {
        const response = await withRetry(() => ai.models.generateContent({
          model: REPORT_MODEL,
          contents: buildWatchPrompt(batch, statements, today),
          config: { systemInstruction: WATCH_SYSTEM_PROMPT, tools: [{ googleSearch: {} }] },
        }));
        const grounding = response.candidates?.[0]?.groundingMetadata as GroundingInfo | undefined;
        const result = processWatchResponse(response.text || '', grounding, batch, statements, today);
        console.info(`[AI Scout] Prognose-Wächter ${batch.label}: ${result.proposals.length} Vorschläge`, { aussortiert: result.dropped });
        results.push(result);
        searched += batch.experts.length;
      } catch (error) {
        console.error(`Prognose-Wächter „${batch.label}" fehlgeschlagen:`, error);
        lastError = error;
        failed.push(...batch.experts.map(e => e.name));
      }
      done++;
      onProgress(`Prognosen prüfen: ${done} von ${batches.length} Gruppen …`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(SEARCH_CONCURRENCY, batches.length) }, worker));
  if (searched === 0) throw lastError ?? new Error('Der Prognose-Wächter ist fehlgeschlagen.');

  // Gleiche Quelle aus zwei Gruppen nur einmal.
  const seen = new Set<string>();
  const proposals = results.flatMap(r => r.proposals).filter(p => {
    const key = `${p.expertId}|${p.source?.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { proposals, searched, failed };
};

/**
 * Fetches the audio data and returns a Blob URL representing a WAV file.
 * This allows using the native <audio> element for full control.
 * NOW READS FULL CONTENT.
 */
export const getReportAudioUrl = async (report: Report, voiceName: string = 'Fenrir'): Promise<string> => {
  const ai = getClient();
  
  // Construct a full script for the TTS
  
  // 1. Intro
  let script = `Hier ist dein vollständiges AI Scout Update: ${report.title}. \n\n`;
  script += `Zuerst die Analyse der Woche: ${report.intro} \n\n`;
  
  // 2. Items Loop
  // Vorgelesen wird die Auswahl „Das Wichtigste"; ältere Berichte ohne Auswahl komplett.
  const spoken = report.items.some(i => i.highlight) ? report.items.filter(i => i.highlight) : report.items;
  script += `Kommen wir nun zu den Details. Hier sind die ${spoken.length} wichtigsten Meldungen. \n\n`;
  
  spoken.forEach((item, index) => {
    script += `Meldung ${index + 1}: ${item.headline}. \n`;
    script += `Experte: ${item.expertName}. \n`;
    script += `${item.summary} \n\n`;
  });

  // 3. Action Steps
  if (report.actionSteps && report.actionSteps.length > 0) {
    script += `Zum Abschluss die strategischen Handlungsempfehlungen für diese Woche: \n`;
    report.actionSteps.forEach((step, index) => {
      script += `${index + 1}: ${step}. \n`;
    });
  }

  script += `\nDas war der Report. Vielen Dank fürs Zuhören.`;

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: {
      parts: [{ text: script }]
    },
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voiceName }
        }
      }
    }
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) throw new Error("Kein Audio generiert");

  // Create WAV container
  const pcmData = base64ToInt16Array(base64Audio);
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  
  const header = createWavHeader(sampleRate, numChannels, bitsPerSample, pcmData.byteLength);
  
  // Combine header and data
  const wavBytes = new Uint8Array(header.length + pcmData.byteLength);
  wavBytes.set(header);
  wavBytes.set(new Uint8Array(pcmData.buffer), header.length);

  // Create Blob
  const blob = new Blob([wavBytes], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
};

export interface AssistantResponse {
  text: string;
  sources: { title: string; uri: string }[];
}

export interface ChatMessage {
  role: 'user' | 'model';
  parts: { text: string }[];
}

/**
 * Answers questions about the reports using Gemini Pro with Thinking Mode
 */
export const askAssistant = async (query: string, reports: Report[], history: ChatMessage[] = []): Promise<AssistantResponse> => {
  const ai = getClient();
  
  // Create a richer context from reports
  const context = reports.slice(0, 10).map(r => 
    `Report vom ${r.createdAt}: ${r.title}\n` +
    `Intro: ${r.intro}\n` +
    `Themen:\n${r.items.map(i => `- ${i.headline}: ${i.summary}`).join('\n')}\n` +
    `Strategien: ${r.actionSteps.join(', ')}`
  ).join('\n\n---\n\n');

  const systemInstruction = `
    Du bist ein hilfreicher KI-Assistent für einen Schulleiter.
    Du beantwortest Fragen basierend auf dem folgenden Kontext aus archivierten Reports.
    Wenn die Antwort nicht im Kontext steht, weise darauf hin.
    Denke tiefgründig über die Zusammenhänge nach. Antworte prägnant auf Deutsch.
    
    Kontext aus archivierten Reports:
    ${context}
  `;

  const contents = [
    ...history.map(msg => ({ role: msg.role, parts: msg.parts })),
    { role: 'user', parts: [{ text: query }] }
  ];

  const response = await ai.models.generateContent({
    model: "gemini-3.1-pro-preview",
    contents: contents as any,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH }
    }
  });

  return {
    text: response.text || "Ich konnte dazu leider keine Informationen finden.",
    sources: []
  };
};