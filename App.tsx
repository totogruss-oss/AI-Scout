import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
import { Archive, Bookmark, Calendar, ExternalLink, Map as MapIcon, Menu, Newspaper, Settings, Sparkles, Users, Zap } from 'lucide-react';
import { RelativeTimeBadge } from './components/RelativeTimeBadge';
import { Sidebar } from './components/Sidebar';
import { ApiKeyDialog } from './components/ApiKeyDialog';
import { DataSyncDialog } from './components/DataSyncDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { ResearchProgress } from './components/ResearchProgress';
import { ExampleReport } from './components/ExampleReport';
import { NotificationHost, askConfirm, notify } from './components/Notifications';
import { RESEARCH_WINDOW_DAYS } from './services/reportPipeline';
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
    parsed.progressFraction = undefined;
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

type Tab = 'dashboard' | 'experts' | 'map' | 'archive';
type ResearchType = 'quick' | 'deep';

const TABS: { id: Tab; label: string; Icon: typeof Newspaper }[] = [
  { id: 'dashboard', label: 'Start', Icon: Newspaper },
  { id: 'experts', label: 'Expert:innen', Icon: Users },
  { id: 'map', label: 'Landkarte', Icon: MapIcon },
  { id: 'archive', label: 'Archiv', Icon: Archive },
];

export default function App() {
  const [state, setState] = useState<AppState>(loadState());
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [hasKey, setHasKey] = useState<boolean>(() => !!getApiKey());
  const [keyDialog, setKeyDialog] = useState<{ open: boolean; reason?: string }>({ open: false });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const runAbort = useRef<AbortController | null>(null);
  /** Recherche, die ohne Schlüssel angeklickt wurde: startet nach dem Einrichten von selbst. */
  const pendingRun = useRef<ResearchType | null>(null);

  const openKeyDialog = (reason?: string) => setKeyDialog({ open: true, reason });

  // Key-Status beobachten; Dialog öffnen, sobald eine Funktion ohne Key aufgerufen wird
  useEffect(() => {
    const onChanged = () => setHasKey(!!getApiKey());
    const onRequired = () => setKeyDialog({
      open: true,
      reason: 'Für diese Funktion fragt AI Scout bei Google nach. Dafür brauchst du einmalig einen eigenen Schlüssel.'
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

  const handleResetExperts = async () => {
    const ok = await askConfirm({
      title: 'Standardliste wiederherstellen?',
      text: `Deine Liste wird durch die ${INITIAL_EXPERTS.length} vorgegebenen Expert:innen ersetzt. Selbst hinzugefügte Personen und eigene Änderungen gehen verloren.`,
      confirmLabel: 'Liste zurücksetzen',
    });
    if (!ok) return;
    setState(prev => ({ ...prev, experts: INITIAL_EXPERTS }));
    notify({ text: 'Die Standardliste ist wiederhergestellt.' });
  };

  const handleSaveHighlight = (highlight: Highlight) => {
    setState(prev => ({
      ...prev,
      highlights: [highlight, ...prev.highlights]
    }));
    notify({
      text: 'Markierung gespeichert. Du findest sie im Archiv.',
      action: {
        label: 'Rückgängig',
        onClick: () => setState(prev => ({ ...prev, highlights: prev.highlights.filter(h => h.id !== highlight.id) })),
      },
    });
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
        ? 'Kein Google-Schlüssel eingerichtet.'
        : isQuotaError(e)
          ? 'Das Google-Kontingent deines Schlüssels ist erschöpft. Später erneut versuchen.'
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

  const openTab = (tab: Tab) => {
    setActiveTab(tab);
    window.scrollTo(0, 0);
  };

  const showResult = (type: ResearchType) => {
    setActiveTab('dashboard');
    requestAnimationFrame(() => requestAnimationFrame(() =>
      document.getElementById(type === 'quick' ? 'kurzueberblick' : 'bericht')?.scrollIntoView()
    ));
  };

  const endRun = () => {
    runAbort.current = null;
    setState(prev => ({ ...prev, isGenerating: false, generatingType: undefined, progressMessage: '', progressFraction: undefined }));
  };

  const startResearch = async (type: ResearchType) => {
    if (runAbort.current) return;
    if (!getApiKey()) {
      pendingRun.current = type;
      openKeyDialog(`Fast geschafft: AI Scout sucht über Google. Dafür brauchst du einmalig einen eigenen Schlüssel. Danach startet dein ${type === 'quick' ? 'Kurzüberblick' : 'Bericht'} von selbst.`);
      return;
    }
    if (type === 'deep' && !state.experts.some(e => e.active)) {
      notify({
        tone: 'error',
        text: 'Du beobachtest gerade niemanden. Wähle zuerst mindestens eine Person aus.',
        action: { label: 'Zu den Expert:innen', onClick: () => openTab('experts') },
      });
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    runAbort.current = controller;
    setState(prev => ({ ...prev, isGenerating: true, generatingType: type, progressMessage: 'Wird gestartet …', progressFraction: type === 'deep' ? 0 : undefined }));
    // Nach einem Abbruch darf ein Nachzügler den Stand der nächsten Recherche nicht überschreiben.
    const onProgress = (msg: string, fraction?: number) => {
      if (!signal.aborted) setState(prev => ({ ...prev, progressMessage: msg, progressFraction: fraction }));
    };

    try {
      if (type === 'quick') {
        const scan = await generateFastScan(onProgress, signal);
        if (signal.aborted) return;
        setState(prev => ({ ...prev, fastScans: [scan, ...prev.fastScans] }));
      } else {
        const report = await generateResearchReport(state.experts, onProgress, signal);
        if (signal.aborted) return;
        setState(prev => ({ ...prev, reports: [report, ...prev.reports] }));
        // Läuft im Hintergrund weiter; ein Fehler hier betrifft den Bericht nicht.
        void handleForecastWatch();
      }
      endRun();
      notify({
        text: type === 'quick' ? 'Dein Kurzüberblick ist fertig.' : 'Dein ausführlicher Bericht ist fertig.',
        action: { label: 'Jetzt lesen', onClick: () => showResult(type) },
        sticky: true,
      });
    } catch (e) {
      if (signal.aborted) return;
      endRun();
      if (e instanceof MissingApiKeyError) return;
      notify(isQuotaError(e)
        ? {
            tone: 'error',
            text: 'Google hat die Suche abgelehnt: Das Kontingent deines Schlüssels ist erschöpft oder umfasst die Google-Suche nicht. Dafür ist in der Regel eine Zahlungsart im Google-Konto nötig.',
            action: { label: 'Kontingent bei Google ansehen', onClick: () => window.open('https://ai.dev/rate-limit', '_blank', 'noopener') },
          }
        : {
            tone: 'error',
            text: 'Die Recherche hat nicht geklappt. Prüfe deine Internetverbindung und versuche es noch einmal. Bleibt der Fehler, prüfe deinen Google-Schlüssel.',
            action: { label: 'Schlüssel prüfen', onClick: () => openKeyDialog() },
          });
    }
  };

  const cancelResearch = () => {
    runAbort.current?.abort();
    endRun();
    notify({ text: 'Recherche abgebrochen. Es werden keine weiteren Anfragen gestartet.' });
  };

  const closeKeyDialog = () => {
    pendingRun.current = null;
    setKeyDialog({ open: false });
  };

  const handleKeySaved = () => {
    const next = pendingRun.current;
    closeKeyDialog();
    if (next) void startResearch(next);
    else notify({ text: 'Dein Google-Schlüssel ist eingerichtet.' });
  };

  const latestReport = state.reports[0];
  const latestFastScan = state.fastScans[0];
  
  const isFirstVisit = !latestReport && !latestFastScan;
  const archiveIsEmpty = state.reports.length === 0 && state.highlights.length === 0;
  const activeExperts = state.experts.filter(e => e.active).length;
  const needsAttention = !hasKey || sync.overall === 'needs-action';

  return (
    <div className={`min-h-screen bg-white text-zinc-900 font-sans selection:bg-zinc-200 ${state.isGenerating ? 'pb-48 sm:pb-28' : 'pb-20 sm:pb-0'}`}>
      <Sidebar isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} state={state} />
      <DataSyncDialog isOpen={syncOpen} onClose={() => setSyncOpen(false)} sync={sync} />
      <ApiKeyDialog
        isOpen={keyDialog.open}
        reason={keyDialog.reason}
        onClose={closeKeyDialog}
        onSaved={handleKeySaved}
      />
      {settingsOpen && (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          hasKey={hasKey}
          syncState={sync.overall}
          onOpenKey={() => { setSettingsOpen(false); openKeyDialog(); }}
          onOpenSync={() => { setSettingsOpen(false); setSyncOpen(true); }}
        />
      )}
      <NotificationHost raised={state.isGenerating} />
      {state.isGenerating && (
        <ResearchProgress
          type={state.generatingType ?? 'deep'}
          message={state.progressMessage}
          fraction={state.progressFraction}
          onCancel={cancelResearch}
        />
      )}
      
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
          <div className="flex items-center justify-between h-16 sm:h-20">
            <button 
              onClick={() => setIsMenuOpen(true)}
              className="-ml-2.5 p-2.5 text-zinc-900 hover:text-zinc-600"
              title="Quellen und Meilensteine"
              aria-label="Quellen und Meilensteine öffnen"
            >
              <Menu className="w-6 h-6" />
            </button>
            <div className="text-3xl sm:text-4xl md:text-5xl font-black editorial-headline tracking-tighter uppercase">
              AI Scout
            </div>
            <button
              onClick={() => setSettingsOpen(true)}
              className="relative -mr-2.5 p-2.5 flex items-center gap-2 text-sm font-bold text-zinc-900 hover:text-zinc-600"
              aria-label={needsAttention ? 'Einstellungen, bitte prüfen' : 'Einstellungen'}
            >
              <span className="relative">
                <Settings className="w-6 h-6" />
                {needsAttention && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white bg-amber-500" />}
              </span>
              <span className="hidden md:inline">Einstellungen</span>
            </button>
          </div>
        </div>
        <div className="border-t border-zinc-200 hidden sm:block">
          <nav aria-label="Hauptbereiche" className="max-w-7xl mx-auto px-4 flex justify-center gap-8 py-3">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => openTab(id)}
                aria-current={activeTab === id ? 'page' : undefined}
                className={`text-sm font-bold whitespace-nowrap border-b-2 pb-1 transition-colors ${activeTab === id ? 'text-zinc-900 border-zinc-900' : 'text-zinc-600 border-transparent hover:text-zinc-900'}`}
              >
                {label}
                {id === 'map' && openProposals > 0 && (
                  <span className="ml-1.5 inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-[#2F6B4F] text-white text-xs align-middle">{openProposals}</span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Handy: feste Leiste unten, alle Bereiche ohne Wischen erreichbar */}
      <nav aria-label="Hauptbereiche" className="sm:hidden fixed inset-x-0 bottom-0 z-50 grid grid-cols-4 bg-white border-t-2 border-zinc-900 pb-[env(safe-area-inset-bottom)]">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => openTab(id)}
            aria-current={activeTab === id ? 'page' : undefined}
            className={`h-16 flex flex-col items-center justify-center gap-1 text-xs font-bold ${activeTab === id ? 'bg-zinc-900 text-white' : 'text-zinc-600'}`}
          >
            <span className="relative">
              <Icon className="w-5 h-5" />
              {id === 'map' && openProposals > 0 && (
                <span className="absolute -top-1.5 left-3.5 min-w-4 h-4 px-1 rounded-full bg-[#2F6B4F] text-white text-[11px] leading-4 text-center">{openProposals}</span>
              )}
            </span>
            {label}
          </button>
        ))}
      </nav>

      {/* Main Content */}
      <main className={`${activeTab === 'map' ? 'max-w-6xl' : 'max-w-4xl'} mx-auto px-4 py-8 sm:py-12`}>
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
              className="shrink-0 self-start sm:self-auto font-bold text-sm underline underline-offset-4 hover:text-zinc-900"
            >
              Sicherung einrichten
            </button>
          </div>
        )}
        
        {/* Startseite */}
        {activeTab === 'dashboard' && (
          <div className="space-y-12">
            <section>
              {isFirstVisit && (
                <div className="mb-8 sm:mb-10">
                  <h1 className="editorial-headline font-black text-4xl sm:text-5xl leading-[1.1] text-balance">
                    Bleib bei KI auf dem Laufenden, ohne alles selbst zu lesen.
                  </h1>
                  <p className="editorial-text text-lg sm:text-xl leading-relaxed text-zinc-700 mt-5 max-w-[60ch]">
                    AI Scout sucht im Netz, was ausgewählte KI-Expert:innen veröffentlichen, prüft die Quellen und fasst das
                    Wichtigste für dich zusammen.
                  </p>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-4">
                <button
                  onClick={() => startResearch('deep')}
                  disabled={state.isGenerating}
                  className="flex items-start gap-4 border-2 border-zinc-900 bg-zinc-900 text-white p-5 text-left hover:bg-zinc-800 transition-colors disabled:opacity-50"
                >
                  <Sparkles className="w-6 h-6 shrink-0 mt-0.5" />
                  <span>
                    <span className="block text-lg font-black">Ausführlicher Bericht</span>
                    <span className="block text-sm leading-relaxed text-zinc-200 mt-1">
                      Was deine {activeExperts} Expert:innen in den letzten {RESEARCH_WINDOW_DAYS} Tagen veröffentlicht haben, mit geprüften Quellen.
                    </span>
                    <span className="block text-sm font-bold mt-2">Dauert 2 bis 3 Minuten</span>
                  </span>
                </button>
                <button
                  onClick={() => startResearch('quick')}
                  disabled={state.isGenerating}
                  className="flex items-start gap-4 border-2 border-zinc-900 bg-white p-5 text-left hover:bg-zinc-100 transition-colors disabled:opacity-50"
                >
                  <Zap className="w-6 h-6 shrink-0 mt-0.5" />
                  <span>
                    <span className="block text-lg font-black">Kurzüberblick</span>
                    <span className="block text-sm leading-relaxed text-zinc-700 mt-1">
                      Die wichtigsten KI-Nachrichten der letzten ein bis zwei Tage, unabhängig von deiner Personenliste.
                    </span>
                    <span className="block text-sm font-bold mt-2">Dauert etwa 10 Sekunden</span>
                  </span>
                </button>
              </div>

              {!hasKey && (
                <p className="mt-4 text-sm leading-relaxed text-zinc-700">
                  Vor der ersten Recherche richtest du einmalig einen Google-Schlüssel ein.{' '}
                  <button onClick={() => openKeyDialog()} className="font-bold text-zinc-900 underline underline-offset-4 hover:text-zinc-600">
                    In drei Schritten einrichten
                  </button>
                </p>
              )}
            </section>

            {isFirstVisit && <ExampleReport />}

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
                      onClick={() => openTab('archive')}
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
              <div id="kurzueberblick" className="mb-12 scroll-mt-44">
                 <h2 className="text-3xl font-black uppercase tracking-tight mb-8 border-b-2 border-zinc-900 pb-4">Dein Kurzüberblick</h2>
                 <FastScanView scan={latestFastScan} />
              </div>
            )}

            {/* Latest Report */}
            {latestReport && (
              <div id="bericht" className="scroll-mt-44">
                 <h2 className="text-3xl font-black uppercase tracking-tight mb-8 border-b-2 border-zinc-900 pb-4">Dein ausführlicher Bericht</h2>
                 <Newsletter key={latestReport.id} report={latestReport} highlights={state.highlights} onSaveHighlight={handleSaveHighlight} />
              </div>
            )}
          </div>
        )}

        {/* Experts Tab */}
        {activeTab === 'experts' && (
          <div className="max-w-3xl mx-auto">
            <ExpertList experts={state.experts} setExperts={handleUpdateExperts} reports={state.reports} onReset={handleResetExperts} />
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
            {archiveIsEmpty ? (
              <div className="py-8 sm:py-16 max-w-xl">
                <h1 className="editorial-headline font-black text-4xl sm:text-5xl">Dein Archiv ist noch leer</h1>
                <p className="editorial-text text-lg leading-relaxed text-zinc-700 mt-4">
                  Hier sammeln sich deine Berichte und Markierungen. Du kannst sie später durchsuchen und dem Assistenten Fragen dazu stellen.
                </p>
                <button
                  onClick={() => openTab('dashboard')}
                  className="mt-6 px-5 py-3 bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800"
                >
                  Zum ersten Bericht
                </button>
              </div>
            ) : (
             <KnowledgeBase reports={state.reports} experts={state.experts} highlights={state.highlights} onSaveHighlight={handleSaveHighlight} />
            )}
          </div>
        )}

      </main>
    </div>
  );
}