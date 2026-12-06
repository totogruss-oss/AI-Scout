import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ExpertList } from './components/ExpertList';
import { Newsletter } from './components/Newsletter';
import { KnowledgeBase } from './components/KnowledgeBase';
import { FastScanView } from './components/FastScanView';
import { ForecastMap } from './components/ForecastMap';
import { generateResearchReport, generateFastScan, isQuotaError, runForecastWatch } from './services/geminiService';
import { CURATED_FORECASTS, mergeCuratedForecasts } from './forecasts';
import { reopenForecasts, setForecastStatus } from './services/forecastWatch';
import { Expert, Report, AppState, Highlight, ForecastStatement } from './types';
import { ADDED_EXPERT_IDS, CURATION_VERSION, INITIAL_EXPERTS, REMOVED_EXPERT_IDS } from './constants';
import { LEGACY_HANDLE_FIXES, LEGACY_IMAGE_URLS, LEGACY_WRONG_WIKIDATA_IDS, LEGACY_WRONG_WIKIPEDIA_TITLES } from './legacyData';
import { mergeLinks } from './services/profileService';
import { Sparkles, CalendarClock, Play, Menu, User, Zap, Bookmark, ExternalLink, Calendar } from 'lucide-react';
import { RelativeTimeBadge } from './components/RelativeTimeBadge';
import { Sidebar } from './components/Sidebar';
import { ApiKeyDialog } from './components/ApiKeyDialog';
import { KeyRound, DatabaseBackup } from 'lucide-react';
import { DataSyncDialog } from './components/DataSyncDialog';
import { useDataSync } from './hooks/useDataSync';
import { BackupData, pickBackupData } from './services/backupService';
import { getApiKey, MissingApiKeyError, KEY_CHANGED_EVENT, KEY_REQUIRED_EVENT } from './services/apiKeyStore';

/**
 * Bringt gespeicherte Profile auf den aktuellen Datenstand, ohne eigene
 * Änderungen zu verlieren: kaputte Alt-Bilder und falsche Handles werden
 * bereinigt, neue kuratierte Felder (Links, Kategorie, …) ergänzt.
 */
export const migrateExpert = (stored: Expert): Expert => {
  let expert: Expert = { ...stored };

  if (expert.imageUrl && LEGACY_IMAGE_URLS.has(expert.imageUrl)) {
    expert.imageUrl = undefined;
    expert.imageOrigin = undefined;
    expert.imageCredit = undefined;
  }
  if (expert.twitterHandle && expert.twitterHandle in LEGACY_HANDLE_FIXES) {
    expert.twitterHandle = LEGACY_HANDLE_FIXES[expert.twitterHandle];
  }

  // Falsch zugeordnete Wikipedia-/Wikidata-Einträge samt daraus übernommenem Text und Bild entfernen.
  const wrongSource = (expert.wikidataId && LEGACY_WRONG_WIKIDATA_IDS.has(expert.wikidataId))
    || (expert.wikipediaTitle && LEGACY_WRONG_WIKIPEDIA_TITLES.has(expert.wikipediaTitle.replace(/ /g, '_')));
  if (wrongSource) {
    expert.wikidataId = undefined;
    expert.wikipediaTitle = undefined;
    expert.wikipediaLang = undefined;
    expert.enrichedAt = undefined;
    expert.links = expert.links?.filter(l => l.origin !== 'wikidata');
    if (expert.bioOrigin === 'wikipedia') { expert.bio = undefined; expert.bioOrigin = undefined; }
    if (expert.imageOrigin === 'wikidata' || expert.imageOrigin === 'wikipedia') {
      expert.imageUrl = undefined; expert.imageOrigin = undefined; expert.imageCredit = undefined;
    }
  }

  const curated = INITIAL_EXPERTS.find(e => e.id === expert.id || e.name === expert.name);
  if (!curated) return expert;

  // Noch nie recherchiert → Rolle/Organisation aus der kuratierten Liste übernehmen.
  if (!expert.lastUpdated) {
    expert.role = curated.role;
    expert.company = curated.company;
  }
  expert = {
    ...expert,
    category: expert.category ?? curated.category,
    whyFollow: expert.whyFollow ?? curated.whyFollow,
    wikipediaTitle: expert.wikipediaTitle ?? curated.wikipediaTitle,
    wikipediaLang: expert.wikipediaLang ?? curated.wikipediaLang,
    wikidataId: expert.wikidataId ?? curated.wikidataId,
    primaryChannels: expert.primaryChannels?.length ? expert.primaryChannels : curated.primaryChannels,
    twitterHandle: expert.twitterHandle ?? curated.twitterHandle,
    topics: expert.topics?.length ? expert.topics : curated.topics,
    links: mergeLinks(expert.links, curated.links),
  };
  return expert;
};

/**
 * Spielt Änderungen der kuratierten Liste (entfernte/neue Personen) genau
 * einmal pro Kuratierungs-Version in die gespeicherte Liste ein.
 */
const applyCurationUpdates = (experts: Expert[], fromVersion: number): Expert[] => {
  let result = [...experts];
  for (let v = fromVersion + 1; v <= CURATION_VERSION; v++) {
    const removed = new Set(REMOVED_EXPERT_IDS[v] || []);
    result = result.filter(e => !removed.has(e.id));
    // Nur die in dieser Version neuen Personen ergänzen – selbst gelöschte bleiben gelöscht.
    const known = new Set(result.flatMap(e => [e.id, e.name.toLowerCase()]));
    const additions = INITIAL_EXPERTS.filter(e =>
      (ADDED_EXPERT_IDS[v] || []).includes(e.id) && !known.has(e.id) && !known.has(e.name.toLowerCase()));
    result = [...result, ...additions];
  }
  return result;
};

// Simple persistence helper
const loadState = (): AppState => {
  const saved = localStorage.getItem('ai_scout_state_v1');
  if (saved) {
    const parsed = JSON.parse(saved);
    if (!parsed.experts || parsed.experts.length === 0) {
        parsed.experts = INITIAL_EXPERTS;
    } else {
        parsed.experts = applyCurationUpdates(parsed.experts, parsed.curationVersion || 1).map(migrateExpert);
    }
    parsed.curationVersion = CURATION_VERSION;
    if (!parsed.highlights) {
        parsed.highlights = [];
    }
    if (!parsed.fastScans) {
        parsed.fastScans = [];
    }
    parsed.forecasts = mergeCuratedForecasts(parsed.forecasts);
    // Ein Wächter-Lauf überlebt kein Neuladen.
    parsed.forecastWatch = { ...(parsed.forecastWatch || {}), running: false };
    // Ensure we don't load a stuck generating state
    parsed.isGenerating = false;
    parsed.progressMessage = '';
    return parsed;
  }
  return {
    experts: INITIAL_EXPERTS,
    curationVersion: CURATION_VERSION,
    reports: [],
    highlights: [],
    fastScans: [],
    forecasts: [...CURATED_FORECASTS],
    forecastWatch: {},
    isGenerating: false,
    progressMessage: ''
  };
};

export default function App() {
  const [state, setState] = useState<AppState>(loadState());
  const [activeTab, setActiveTab] = useState<'dashboard' | 'experts' | 'map' | 'archive'>('dashboard');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [hasKey, setHasKey] = useState<boolean>(() => !!getApiKey());
  const [keyDialog, setKeyDialog] = useState<{ open: boolean; reason?: string }>({ open: false });

  // Key-Status beobachten; Dialog öffnen, sobald eine Funktion ohne Key aufgerufen wird
  useEffect(() => {
    const onChanged = () => setHasKey(!!getApiKey());
    const onRequired = () => setKeyDialog({
      open: true,
      reason: 'Für diese Funktion brauchst du einen Gemini-API-Key. Bitte hinterlege ihn kurz, danach kannst du direkt weitermachen.'
    });
    window.addEventListener(KEY_CHANGED_EVENT, onChanged);
    window.addEventListener(KEY_REQUIRED_EVENT, onRequired);
    return () => {
      window.removeEventListener(KEY_CHANGED_EVENT, onChanged);
      window.removeEventListener(KEY_REQUIRED_EVENT, onRequired);
    };
  }, []);

  const [syncOpen, setSyncOpen] = useState(false);
  const [storageFull, setStorageFull] = useState(false);

  // Persist state changes
  useEffect(() => {
    try {
      localStorage.setItem('ai_scout_state_v1', JSON.stringify(state));
      setStorageFull(false);
    } catch {
      // Browser-Speicher voll (ca. 5 MB) – Daten nicht verlieren, sondern auf Sicherung hinweisen
      setStorageFull(true);
    }
  }, [state]);

  // Sicherung / Synchronisierung (Datei, Google Drive)
  const backupData = useMemo(
    () => pickBackupData(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.experts, state.curationVersion, state.reports, state.highlights, state.fastScans, state.forecasts]
  );
  const applyBackup = useCallback((d: BackupData) => {
    setState(prev => ({
      ...prev,
      experts: d.experts.length
        ? applyCurationUpdates(d.experts, d.curationVersion || 1).map(migrateExpert)
        : INITIAL_EXPERTS,
      curationVersion: CURATION_VERSION,
      reports: d.reports,
      highlights: d.highlights,
      fastScans: d.fastScans,
      // Ältere Sicherungen kennen noch keine Prognosen – dann bleibt der lokale Stand.
      forecasts: mergeCuratedForecasts(d.forecasts ?? prev.forecasts),
    }));
  }, []);
  const sync = useDataSync(backupData, applyBackup);
  
  const handleUpdateExperts = (action: React.SetStateAction<Expert[]>) => {
    setState(prev => ({
      ...prev,
      experts: typeof action === 'function' ? action(prev.experts) : action
    }));
  };

  const handleResetExperts = () => {
    if(confirm(`Dies setzt deine Expertenliste auf die Standard-Liste (${INITIAL_EXPERTS.length} Expert:innen) zurück. Deine eigenen Änderungen gehen verloren. Fortfahren?`)) {
        setState(prev => ({ ...prev, experts: INITIAL_EXPERTS }));
    }
  }

  const handleSaveHighlight = (highlight: Highlight) => {
    setState(prev => ({
      ...prev,
      highlights: [highlight, ...prev.highlights]
    }));
  };

  /** Prognose-Wächter: sucht neue Aussagen und legt sie als Vorschläge in den Eingang der Landkarte. */
  const handleForecastWatch = useCallback(async () => {
    let alreadyRunning = false;
    setState(prev => {
      alreadyRunning = !!prev.forecastWatch?.running;
      return alreadyRunning ? prev : { ...prev, forecastWatch: { ...prev.forecastWatch, running: true, error: undefined } };
    });
    if (alreadyRunning) return;
    try {
      const result = await runForecastWatch(state.experts, state.forecasts || []);
      setState(prev => {
        const existing = prev.forecasts || [];
        const known = new Set(existing.map(f => `${f.expertId}|${f.source?.url}`));
        const fresh = result.proposals.filter(p => !known.has(`${p.expertId}|${p.source?.url}`));
        return {
          ...prev,
          forecasts: [...existing, ...fresh],
          forecastWatch: {
            checkedAt: new Date().toISOString(),
            running: false,
            lastFound: fresh.length,
            error: result.failed.length ? `Nicht geprüft: ${result.failed.join(', ')}` : undefined,
          },
        };
      });
    } catch (e) {
      const error = e instanceof MissingApiKeyError
        ? 'Kein API-Key hinterlegt.'
        : isQuotaError(e)
          ? 'Kontingent des API-Keys erschöpft (Google-Suche). Später erneut versuchen.'
          : 'Die Suche ist fehlgeschlagen. Später erneut versuchen.';
      setState(prev => ({ ...prev, forecastWatch: { ...prev.forecastWatch, running: false, error } }));
    }
  }, [state.experts, state.forecasts]);

  const handleForecastDecision = (ids: string[], status: 'bestaetigt' | 'verworfen') => {
    setState(prev => ({ ...prev, forecasts: setForecastStatus(prev.forecasts || [], ids, status) }));
  };

  const handleForecastReopen = (ids: string[]) => {
    setState(prev => ({ ...prev, forecasts: reopenForecasts(prev.forecasts || [], ids) }));
  };

  const openProposals = (state.forecasts || []).filter((f: ForecastStatement) => f.status === 'vorschlag').length;

  const handleRunResearch = async () => {
    if (state.isGenerating) return;

    setState(prev => ({ ...prev, isGenerating: true, generatingType: 'deep', progressMessage: 'Initialisiere Deep Research...' }));

    try {
      const report = await generateResearchReport(state.experts, (msg) => {
        setState(prev => ({ ...prev, progressMessage: msg }));
      });

      setState(prev => ({
        ...prev,
        isGenerating: false,
        generatingType: undefined,
        reports: [report, ...prev.reports]
      }));
      setActiveTab('dashboard');
      // Läuft im Hintergrund weiter; ein Fehler hier betrifft den Bericht nicht.
      void handleForecastWatch();
    } catch (e) {
      setState(prev => ({
        ...prev,
        isGenerating: false,
        generatingType: undefined,
        progressMessage: ''
      }));
      if (!(e instanceof MissingApiKeyError)) {
        alert(isQuotaError(e)
          ? "Das Kontingent deines API-Keys ist erschöpft oder umfasst die Google-Suche nicht. Prüfe in Google AI Studio (ai.dev/rate-limit) dein Kontingent – für die Suche ist in der Regel ein Key mit hinterlegter Abrechnung nötig."
          : "Es gab ein Problem bei der Recherche. Bitte überprüfe deinen API-Key (Schlüssel-Symbol oben rechts) oder versuche es später noch einmal.");
      }
    }
  };

  const handleRunFastScan = async () => {
    if (state.isGenerating) return;

    setState(prev => ({ ...prev, isGenerating: true, generatingType: 'quick', progressMessage: 'Starte Fast Scan...' }));

    try {
      const scan = await generateFastScan((msg) => {
        setState(prev => ({ ...prev, progressMessage: msg }));
      });

      setState(prev => ({
        ...prev,
        isGenerating: false,
        generatingType: undefined,
        fastScans: [scan, ...prev.fastScans]
      }));
      setActiveTab('dashboard');
    } catch (e) {
      setState(prev => ({
        ...prev,
        isGenerating: false,
        generatingType: undefined,
        progressMessage: ''
      }));
      if (!(e instanceof MissingApiKeyError)) {
        alert(isQuotaError(e)
          ? "Das Kontingent deines API-Keys ist erschöpft oder umfasst die Google-Suche nicht. Prüfe in Google AI Studio (ai.dev/rate-limit) dein Kontingent – für die Suche ist in der Regel ein Key mit hinterlegter Abrechnung nötig."
          : "Es gab ein Problem beim Fast Scan. Bitte überprüfe deinen API-Key (Schlüssel-Symbol oben rechts) oder versuche es später noch einmal.");
      }
    }
  };

  const latestReport = state.reports[0];
  const latestFastScan = state.fastScans[0];
  
  // Check if report is due (older than 2 days)
  const isUpdateDue = !latestReport || (Date.now() - new Date(latestReport.createdAt).getTime()) > (1000 * 60 * 60 * 24 * 2);

  return (
    <div className="min-h-screen bg-white text-zinc-900 font-sans selection:bg-zinc-200">
      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} state={state} />
      <DataSyncDialog isOpen={syncOpen} onClose={() => setSyncOpen(false)} sync={sync} />
      <ApiKeyDialog
        isOpen={keyDialog.open}
        reason={keyDialog.reason}
        onClose={() => setKeyDialog({ open: false })}
      />
      
      {/* Header */}
      <header className="border-b-2 border-zinc-900 bg-white sticky top-0 z-50">
        {/* Top small bar */}
        <div className="border-b border-zinc-200 py-1.5 hidden sm:block">
           <div className="max-w-7xl mx-auto px-4 flex justify-between items-center text-[10px] uppercase tracking-widest font-bold text-zinc-500">
              <span>{new Date().toLocaleDateString('de-DE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
              <span>Edition 1.0</span>
           </div>
        </div>
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex items-center justify-between h-20">
            <button 
              onClick={() => setIsMenuOpen(true)}
              className="flex items-center gap-2 text-zinc-900 hover:text-zinc-600 font-medium"
            >
              <Menu className="w-6 h-6" />
            </button>
            <div className="text-4xl md:text-5xl font-black editorial-headline tracking-tighter uppercase">
              AI Scout
            </div>
            <div className="flex items-center gap-5">
            <button
              onClick={() => setSyncOpen(true)}
              className="relative text-zinc-900 hover:text-zinc-600"
              title="Daten & Sicherung"
              aria-label="Daten und Sicherung"
            >
              <DatabaseBackup className="w-6 h-6" />
              {sync.overall !== 'off' && (
                <span
                  className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${sync.overall === 'saved' ? 'bg-emerald-500' : 'bg-amber-500'}`}
                />
              )}
            </button>
            <button
              onClick={() => setKeyDialog({ open: true })}
              className="relative text-zinc-900 hover:text-zinc-600"
              title={hasKey ? 'API-Key hinterlegt: verwalten' : 'API-Key hinterlegen'}
              aria-label={hasKey ? 'API-Key verwalten' : 'API-Key hinterlegen'}
            >
              <KeyRound className="w-6 h-6" />
              <span
                className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${hasKey ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
            </button>
            </div>
          </div>
        </div>
        <div className="border-t border-zinc-200">
          <div className="max-w-7xl mx-auto px-4">
            <nav className="flex justify-start sm:justify-center gap-4 sm:gap-8 py-3 overflow-x-auto">
              <button 
                onClick={() => setActiveTab('dashboard')} 
                className={`text-xs uppercase tracking-widest font-bold whitespace-nowrap transition-colors ${activeTab === 'dashboard' ? 'text-zinc-900 border-b-2 border-zinc-900 pb-1' : 'text-zinc-500 hover:text-zinc-900 pb-1'}`}
              >
                Dashboard
              </button>
              <button 
                onClick={() => setActiveTab('experts')} 
                className={`text-xs uppercase tracking-widest font-bold whitespace-nowrap transition-colors ${activeTab === 'experts' ? 'text-zinc-900 border-b-2 border-zinc-900 pb-1' : 'text-zinc-500 hover:text-zinc-900 pb-1'}`}
              >
                Experten ({state.experts.length})
              </button>
              <button 
                onClick={() => setActiveTab('map')} 
                className={`text-xs uppercase tracking-widest font-bold whitespace-nowrap transition-colors ${activeTab === 'map' ? 'text-zinc-900 border-b-2 border-zinc-900 pb-1' : 'text-zinc-500 hover:text-zinc-900 pb-1'}`}
              >
                Landkarte{openProposals > 0 && (
                  <span className="ml-1.5 inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-[#2F6B4F] text-white text-[10px] tracking-normal align-middle">{openProposals}</span>
                )}
              </button>
              <button 
                onClick={() => setActiveTab('archive')} 
                className={`text-xs uppercase tracking-widest font-bold whitespace-nowrap transition-colors ${activeTab === 'archive' ? 'text-zinc-900 border-b-2 border-zinc-900 pb-1' : 'text-zinc-500 hover:text-zinc-900 pb-1'}`}
              >
                Wissensdatenbank
              </button>
            </nav>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className={`${activeTab === 'map' ? 'max-w-6xl' : 'max-w-4xl'} mx-auto px-4 py-12`}>
        {storageFull && (
          <div className="mb-8 border-2 border-red-700 bg-red-50 px-5 py-4 text-sm text-red-900">
            <strong>Der Browser-Speicher ist voll.</strong> Neue Daten bleiben nur bis zum Schließen des Tabs erhalten.{' '}
            <button onClick={() => setSyncOpen(true)} className="font-bold underline underline-offset-4">
              Jetzt sichern
            </button>{' '}
            und anschließend ältere Reports löschen.
          </div>
        )}

        {sync.overall === 'off' && (state.reports.length > 0 || state.fastScans.length > 0 || state.highlights.length > 0) && (
          <div className="mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-2 border-zinc-200 px-5 py-3 text-sm text-zinc-700">
            <span>Deine Recherchen sind bisher nur in diesem Browser gespeichert.</span>
            <button
              onClick={() => setSyncOpen(true)}
              className="shrink-0 font-bold text-xs uppercase tracking-widest underline underline-offset-4 hover:text-zinc-900"
            >
              Sicherung einrichten
            </button>
          </div>
        )}
        
        {/* Progress Overlay */}
        {state.isGenerating && (
          <div className="fixed inset-0 bg-white/95 backdrop-blur-md flex flex-col items-center justify-center z-[100] text-zinc-900">
            <div className="relative w-20 h-20 mb-10">
              <div className="absolute inset-0 border-2 border-zinc-200 rounded-full"></div>
              <div className="absolute inset-0 border-2 border-zinc-900 border-t-transparent rounded-full animate-spin"></div>
            </div>
            <h2 className="text-4xl md:text-5xl editorial-headline font-black mb-4 uppercase tracking-tight">
              {state.generatingType === 'quick' ? 'Quick Research läuft' : 'Deep Research läuft'}
            </h2>
            <p className="text-zinc-600 font-mono text-sm animate-pulse uppercase tracking-widest">{state.progressMessage}</p>
            <div className="mt-12 max-w-md text-center text-lg text-zinc-600 border-y-2 border-zinc-900 bg-white p-6 italic editorial-text">
              {state.generatingType === 'quick' 
                ? `Der Agent scannt die neuesten Updates der ${state.experts.filter(e => e.active).length} Experten. Dies dauert ca. 10 Sekunden.`
                : `Der Agent scannt Papers, Social Media und News der ${state.experts.filter(e => e.active).length} Experten. Das dauert etwa zwei bis drei Minuten.`
              }
            </div>
            <button 
              onClick={() => setState(prev => ({ ...prev, isGenerating: false, generatingType: undefined, progressMessage: '' }))}
              className="mt-8 px-6 py-2 border-2 border-zinc-900 text-zinc-900 font-bold text-xs uppercase tracking-widest hover:bg-zinc-900 hover:text-white transition-colors"
            >
              Abbrechen
            </button>
          </div>
        )}

        {/* Dashboard View */}
        {activeTab === 'dashboard' && (
          <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-700">
            {/* Action Bar / Hero */}
            <div className="flex flex-col sm:flex-row justify-center gap-4 max-w-2xl mx-auto">
              <button 
                onClick={handleRunFastScan}
                disabled={state.isGenerating}
                className="flex-1 bg-white hover:bg-zinc-50 border-2 border-zinc-900 p-4 flex items-center justify-center gap-4 text-left transition-all group"
              >
                <div className="w-10 h-10 bg-zinc-100 rounded-full flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">
                  <Zap className="w-5 h-5 text-zinc-900" />
                </div>
                <div>
                  <h3 className="text-lg font-black uppercase tracking-tight">Quick Research</h3>
                  <p className="text-zinc-600 italic editorial-text text-sm">~10 Sekunden</p>
                </div>
              </button>

              <button 
                onClick={handleRunResearch}
                disabled={state.isGenerating}
                className="flex-1 bg-zinc-900 hover:bg-zinc-800 text-white p-4 flex items-center justify-center gap-4 text-left transition-all group"
              >
                <div className="w-10 h-10 bg-zinc-800 rounded-full flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">
                  <Sparkles className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-lg font-black uppercase tracking-tight">Deep Research</h3>
                  <p className="text-zinc-400 italic editorial-text text-sm">ca. 2–3 Minuten</p>
                </div>
              </button>
            </div>

            {!hasKey && (
              <div className="max-w-2xl mx-auto -mt-6 text-center text-sm text-zinc-600 editorial-text italic">
                Für die Recherchen brauchst du einen eigenen Gemini-API-Key.{' '}
                <button
                  onClick={() => setKeyDialog({ open: true })}
                  className="not-italic font-bold text-zinc-900 underline underline-offset-4 hover:text-zinc-600"
                >
                  Jetzt hinterlegen
                </button>
              </div>
            )}

            {/* Highlights Section */}
            {state.highlights.length > 0 && (
              <div className="mb-12">
                <div className="flex items-center gap-3 mb-8 border-b-2 border-zinc-900 pb-4">
                  <Bookmark className="w-6 h-6" />
                  <h2 className="text-3xl font-black uppercase tracking-tight">Deine letzten Markierungen</h2>
                </div>
                <div className="grid gap-6">
                  {state.highlights.slice(0, 3).map((highlight) => (
                    <div key={highlight.id} className="bg-white p-6 md:p-8 border-2 border-zinc-900 hover:bg-zinc-50 transition-all">
                       <div className="flex flex-col md:flex-row md:justify-between md:items-start mb-6 gap-4">
                          <div className="flex flex-wrap items-center gap-3">
                             <span className="font-bold text-zinc-900 text-xs uppercase tracking-widest border-b-2 border-zinc-900 pb-1">{highlight.expertName}</span>
                             <span className="text-zinc-300 hidden md:inline">•</span>
                             <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-1.5">
                                <Bookmark className="w-3.5 h-3.5" />
                                Markiert am {new Date(highlight.highlightDate).toLocaleDateString('de-DE')}
                             </span>
                             <RelativeTimeBadge dateStr={highlight.highlightDate} />
                          </div>
                          <a 
                            href={highlight.sourceUrl} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-[10px] font-bold uppercase tracking-widest px-3 py-1.5 bg-zinc-100 text-zinc-700 border border-zinc-200 hover:bg-zinc-200 transition-colors flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3 h-3" />
                            {highlight.sourceName}
                          </a>
                       </div>
                       
                       <blockquote className="editorial-text text-xl md:text-2xl text-zinc-900 leading-relaxed border-l-4 border-zinc-900 pl-6 py-2 ml-2 italic">
                         {highlight.text}
                       </blockquote>
                       
                       <div className="mt-8 pt-4 border-t border-zinc-100 text-[10px] font-bold text-zinc-400 uppercase tracking-widest flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                          <span className="flex items-center gap-1.5"><Calendar className="w-3 h-3" /> Ursprüngliches Datum der Quelle: <span className="text-zinc-900">{new Date(highlight.sourceDate).toLocaleDateString('de-DE')}</span></span>
                          <RelativeTimeBadge dateStr={highlight.sourceDate} />
                       </div>
                    </div>
                  ))}
                </div>
                {state.highlights.length > 3 && (
                  <div className="mt-6 text-center">
                    <button 
                      onClick={() => setActiveTab('archive')}
                      className="text-xs font-bold uppercase tracking-widest text-zinc-500 hover:text-zinc-900 transition-colors underline underline-offset-4"
                    >
                      Alle {state.highlights.length} Markierungen im Archiv ansehen
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Latest Fast Scan */}
            {latestFastScan && (
              <div className="mb-12">
                 <h2 className="text-3xl font-black uppercase tracking-tight mb-8 border-b-2 border-zinc-900 pb-4">Letzter Quick Research</h2>
                 <FastScanView scan={latestFastScan} />
              </div>
            )}

            {/* Latest Report */}
            {latestReport && (
              <div>
                 <h2 className="text-3xl font-black uppercase tracking-tight mb-8 border-b-2 border-zinc-900 pb-4">Letzter Deep Research</h2>
                 <Newsletter report={latestReport} onSaveHighlight={handleSaveHighlight} />
              </div>
            )}
          </div>
        )}

        {/* Experts Tab */}
        {activeTab === 'experts' && (
          <div className="max-w-3xl mx-auto space-y-4">
            <div className="flex justify-end">
                <button onClick={handleResetExperts} className="text-xs text-slate-400 hover:text-red-600 underline">
                    Liste auf Standard ({INITIAL_EXPERTS.length}) zurücksetzen
                </button>
            </div>
            <ExpertList experts={state.experts} setExperts={handleUpdateExperts} reports={state.reports} />
          </div>
        )}

        {/* Prognose-Landkarte */}
        {activeTab === 'map' && (
          <ForecastMap
            experts={state.experts}
            statements={state.forecasts || []}
            watch={state.forecastWatch || {}}
            onRunWatch={handleForecastWatch}
            onDecide={handleForecastDecision}
            onReopen={handleForecastReopen}
          />
        )}

        {/* Knowledge Base / Archive Tab */}
        {activeTab === 'archive' && (
          <div className="max-w-5xl mx-auto">
             <KnowledgeBase reports={state.reports} experts={state.experts} highlights={state.highlights} onSaveHighlight={handleSaveHighlight} />
          </div>
        )}

      </main>
    </div>
  );
}