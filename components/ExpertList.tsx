import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Expert, ExpertCategory, Report } from '../types';
import { Trash2, Plus, User, CheckCircle, Circle, RefreshCw } from 'lucide-react';
import { analyzeExpertProfile, ExpertProfileResearch, isQuotaError } from '../services/geminiService';
import { EXPERT_CATEGORIES } from '../constants';
import { LookupUnavailableError, applyOpenDataProfile, fetchOpenDataProfile, initialsAvatar, matchesExpertName, mergeLinks, needsEnrichment } from '../services/profileService';
import { ExpertProfile } from './ExpertProfile';
import { askConfirm, notify } from './Notifications';
import { MissingApiKeyError, getApiKey } from '../services/apiKeyStore';

interface ExpertListProps {
  experts: Expert[];
  setExperts: React.Dispatch<React.SetStateAction<Expert[]>>;
  reports: Report[];
  onReset: () => void;
}

/** Übernimmt ein KI-Dossier, ohne verifizierte oder manuelle Daten zu überschreiben. */
const applyResearch = (expert: Expert, profile: ExpertProfileResearch): Expert => {
  const keepBio = expert.bio && (expert.bioOrigin === 'wikipedia' || expert.bioOrigin === 'manuell');
  return {
    ...expert,
    role: profile.role,
    company: profile.company,
    description: profile.description,
    relevance: profile.relevance,
    bio: keepBio ? expert.bio : (profile.bio || expert.bio),
    bioOrigin: keepBio ? expert.bioOrigin : (profile.bio ? 'ki' : expert.bioOrigin),
    currentFocus: profile.currentFocus || expert.currentFocus,
    positions: profile.positions || expert.positions,
    milestones: profile.milestones.length ? profile.milestones : expert.milestones,
    keyWorks: profile.keyWorks.length ? profile.keyWorks : expert.keyWorks,
    primaryChannels: profile.primaryChannels.length ? profile.primaryChannels : expert.primaryChannels,
    links: expert.manualOverrides?.links ? expert.links : mergeLinks(expert.links, profile.suggestedLinks),
    lastUpdated: new Date().toISOString(),
  };
};

export const ExpertList: React.FC<ExpertListProps> = ({ experts, setExperts, reports, onReset }) => {
  const [newExpertName, setNewExpertName] = useState('');
  const [newExpertRole, setNewExpertRole] = useState('');
  const [selectedExpertId, setSelectedExpertId] = useState<string | null>(null);
  const [updatingExpertId, setUpdatingExpertId] = useState<string | null>(null);
  const [isUpdatingAll, setIsUpdatingAll] = useState(false);
  const [updateProgress, setUpdateProgress] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [enrichingIds, setEnrichingIds] = useState<Set<string>>(new Set());
  const [categoryFilter, setCategoryFilter] = useState<ExpertCategory | 'alle'>('alle');
  const autoEnrichStarted = useRef(false);

  const setEnriching = (id: string, on: boolean) =>
    setEnrichingIds(prev => {
      const next = new Set(prev);
      on ? next.add(id) : next.delete(id);
      return next;
    });

  const replaceExpert = (updated: Expert) => {
    setExperts(prev => prev.map(e => (e.id === updated.id ? updated : e)));
  };

  /** Wikidata/Wikipedia-Abgleich (kostenlos, ohne KI). */
  const enrichOpenData = async (expert: Expert) => {
    setEnriching(expert.id, true);
    try {
      const data = await fetchOpenDataProfile(expert);
      // Funktionales Update, damit parallele Änderungen nicht verloren gehen.
      setExperts(prev => prev.map(e => (e.id === expert.id ? applyOpenDataProfile(e, data) : e)));
      return data.found ? 'found' : 'not-found';
    } catch (error) {
      // Quelle nicht erreichbar oder gedrosselt: Profil NICHT als abgeglichen markieren,
      // damit es beim nächsten Öffnen erneut versucht wird.
      if (error instanceof LookupUnavailableError) {
        console.warn(error.message);
        return 'unavailable';
      }
      throw error;
    } finally {
      setEnriching(expert.id, false);
    }
  };

  // Beim ersten Öffnen: alle noch nie abgeglichenen Profile im Hintergrund anreichern.
  useEffect(() => {
    if (autoEnrichStarted.current) return;
    autoEnrichStarted.current = true;
    const pending = experts.filter(e => needsEnrichment(e));
    (async () => {
      for (const expert of pending) {
        await enrichOpenData(expert);
        await new Promise(r => setTimeout(r, 600)); // Wikimedia-APIs schonen
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runResearch = async (expert: Expert) => {
    const profile = await analyzeExpertProfile(expert);
    setExperts(prev => prev.map(e => (e.id === expert.id ? applyResearch(e, profile) : e)));
  };

  const handleUpdateList = async (listToUpdate: Expert[]) => {
    setIsUpdatingAll(true);

    for (let i = 0; i < listToUpdate.length; i++) {
      const expertToUpdate = listToUpdate[i];
      setUpdateProgress(`${i + 1} von ${listToUpdate.length}: ${expertToUpdate.name}`);

      try {
        await enrichOpenData(expertToUpdate);
        await runResearch(expertToUpdate);
      } catch (error: any) {
        console.error("Fehler beim Aktualisieren von", expertToUpdate.name, error);
        if (error instanceof MissingApiKeyError) break;
        if (isQuotaError(error) || error?.message?.includes('429') || error?.message?.toLowerCase().includes('quota')) {
          notify({
            tone: 'error',
            text: `Das Google-Kontingent ist erschöpft. ${i} von ${listToUpdate.length} Profilen sind aktualisiert. Versuche es später noch einmal.`,
          });
          break;
        }
      }

      // Add a delay between requests to avoid rate limits
      if (i < listToUpdate.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }

    setIsUpdatingAll(false);
    setUpdateProgress('');
  };

  const handleForceUpdateAll = async () => {
    if (isUpdatingAll) return;
    const ok = await askConfirm({
      title: 'Alle Profile aktualisieren?',
      text: `Zu allen ${experts.length} Personen wird neu recherchiert. Das dauert einige Minuten und kann über deinen Google-Schlüssel Kosten verursachen.`,
      confirmLabel: 'Alle aktualisieren',
    });
    if (ok) handleUpdateList(experts);
  };

  const toggleActive = (id: string) => {
    setExperts(prev => prev.map(exp => exp.id === id ? { ...exp, active: !exp.active } : exp));
  };

  const removeExpert = async (expert: Expert) => {
    const ok = await askConfirm({
      title: `${expert.name} entfernen?`,
      text: 'Die Person verschwindet aus deiner Liste, ihr Profil wird gelöscht. Vorhandene Berichte bleiben erhalten. Zum bloßen Pausieren genügt ein Klick auf „Beobachtet“.',
      confirmLabel: 'Entfernen',
    });
    if (!ok) return;
    setExperts(prev => prev.filter(exp => exp.id !== expert.id));
    if (selectedExpertId === expert.id) setSelectedExpertId(null);
  };

  const addExpert = () => {
    if (!newExpertName.trim()) return;
    const newExpert: Expert = {
      id: crypto.randomUUID(),
      name: newExpertName.trim(),
      role: newExpertRole || 'Unbekannt',
      company: 'Unbekannt',
      topics: [],
      active: true
    };
    setExperts(prev => [newExpert, ...prev]);
    setNewExpertName('');
    setNewExpertRole('');
    setIsAdding(false);
    notify({ text: `${newExpert.name} steht jetzt auf deiner Liste.` });
    enrichOpenData(newExpert);
  };

  /** Ein Knopf für beides: erst freie Daten (Bild, Links), dann die KI-Recherche. */
  const handleUpdateProfile = async (expert: Expert) => {
    setUpdatingExpertId(expert.id);
    try {
      const openData = await enrichOpenData(expert);
      if (!getApiKey()) {
        notify({
          tone: 'error',
          text: `${openData === 'found' ? 'Bild und Links sind auf dem neuesten Stand.' : 'Zu dieser Person gibt es keine neuen freien Daten.'} Für die ausführliche Recherche fehlt noch der Google-Schlüssel (oben rechts unter „Einstellungen“).`,
        });
        return;
      }
      await runResearch(expert);
      notify({ text: `Das Profil von ${expert.name} ist aktualisiert.` });
    } catch (error) {
      if (error instanceof MissingApiKeyError) return;
      console.error('Profil-Aktualisierung fehlgeschlagen:', error);
      notify({
        tone: 'error',
        text: isQuotaError(error)
          ? 'Das Google-Kontingent deines Schlüssels ist erschöpft. Versuche es später noch einmal.'
          : `Das Profil von ${expert.name} konnte nicht vollständig aktualisiert werden. Versuche es später noch einmal.`,
      });
    } finally {
      setUpdatingExpertId(null);
    }
  };

  const mentionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    experts.forEach(ex => {
      counts[ex.id] = reports.reduce((sum, r) => sum + r.items.filter(i => matchesExpertName(ex.name, i.expertName)).length, 0);
    });
    return counts;
  }, [experts, reports]);

  const selectedExpert = experts.find(e => e.id === selectedExpertId) || null;

  const filteredExperts = experts.filter(expert => {
    const q = searchQuery.toLowerCase();
    const matchesSearch = expert.name.toLowerCase().includes(q) ||
      expert.role.toLowerCase().includes(q) ||
      (expert.company && expert.company.toLowerCase().includes(q)) ||
      expert.topics.some(t => t.toLowerCase().includes(q));
    const matchesCategory = categoryFilter === 'alle' || expert.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="bg-white">
      <div className="border-b-2 border-zinc-900 pb-6 mb-8">
        <h1 className="text-4xl md:text-5xl editorial-headline font-black text-zinc-900 tracking-tight">
          Expert:innen
        </h1>
        <p className="editorial-text text-zinc-700 mt-3 text-lg leading-relaxed">
          Du beobachtest {experts.filter(e => e.active).length} von {experts.length} Personen. Nur sie kommen in deinen ausführlichen Berichten vor.
        </p>
        <div className="flex flex-wrap items-center gap-3 mt-5">
          <button
            onClick={() => setIsAdding(v => !v)}
            aria-expanded={isAdding}
            className="inline-flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 border-2 border-zinc-900 text-white px-4 py-2.5 text-sm font-bold"
          >
            <Plus className="w-4 h-4" /> Person hinzufügen
          </button>
          <button
            onClick={handleForceUpdateAll}
            disabled={isUpdatingAll}
            className="inline-flex items-center gap-2 border-2 border-zinc-900 px-4 py-2.5 text-sm font-bold hover:bg-zinc-100 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${isUpdatingAll ? 'animate-spin' : ''}`} />
            {isUpdatingAll ? updateProgress : 'Alle Profile aktualisieren'}
          </button>
        </div>

        {isAdding && (
          <form
            onSubmit={e => { e.preventDefault(); addExpert(); }}
            className="mt-6 bg-zinc-100 p-5 grid sm:grid-cols-[1fr_1fr_auto] gap-4 items-end"
          >
            <label className="text-sm font-bold">
              Name
              <input
                autoFocus
                required
                value={newExpertName}
                onChange={(e) => setNewExpertName(e.target.value)}
                className="mt-1.5 w-full px-3 py-2.5 bg-white border border-zinc-500 text-base font-normal"
              />
            </label>
            <label className="text-sm font-bold">
              Rolle (freiwillig)
              <input
                value={newExpertRole}
                onChange={(e) => setNewExpertRole(e.target.value)}
                className="mt-1.5 w-full px-3 py-2.5 bg-white border border-zinc-500 text-base font-normal"
              />
            </label>
            <button type="submit" className="bg-zinc-900 hover:bg-zinc-800 text-white px-5 py-3 text-sm font-bold">Hinzufügen</button>
          </form>
        )}
      </div>

      <div className="mb-6">
        <input
          type="text"
          placeholder="Name, Rolle oder Thema suchen"
          aria-label="Expert:innen durchsuchen"
          className="w-full px-4 py-3 bg-white border-2 border-zinc-200 rounded-none text-zinc-900 placeholder-zinc-500 focus:outline-hidden focus:border-zinc-900 transition-all font-sans text-lg"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <div className="flex flex-wrap gap-2 mt-3">
          {(['alle', ...EXPERT_CATEGORIES] as const).map(cat => {
            const count = cat === 'alle' ? experts.length : experts.filter(e => e.category === cat).length;
            if (cat !== 'alle' && count === 0) return null;
            return (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                aria-pressed={categoryFilter === cat}
                className={`text-sm font-medium px-3 py-1.5 border transition-colors ${categoryFilter === cat ? 'bg-zinc-900 text-white border-zinc-900' : 'bg-white text-zinc-600 border-zinc-300 hover:border-zinc-900'}`}
              >
                {cat === 'alle' ? 'Alle' : cat} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filteredExperts.length === 0 ? (
        <p className="py-12 text-zinc-700">
          Keine Person gefunden.{' '}
          <button onClick={() => { setSearchQuery(''); setCategoryFilter('alle'); }} className="font-bold underline underline-offset-4">Suche zurücksetzen</button>
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 border-y border-zinc-200">
          {filteredExperts.map(expert => {
            const mentions = mentionCounts[expert.id] || 0;
            return (
              <li key={expert.id} className="flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-3 py-4">
                <button onClick={() => setSelectedExpertId(expert.id)} className="group flex-1 min-w-0 flex items-start sm:items-center gap-4 text-left">
                  <span className={`w-14 h-14 rounded-full overflow-hidden border-2 border-zinc-200 shrink-0 bg-zinc-100 flex items-center justify-center ${expert.active ? '' : 'grayscale opacity-60'}`}>
                    {expert.imageUrl ? (
                      <img
                        src={expert.imageUrl}
                        alt=""
                        className="w-full h-full object-cover object-top"
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={(e) => { (e.target as HTMLImageElement).src = initialsAvatar(expert.name, 96); }}
                      />
                    ) : enrichingIds.has(expert.id) ? (
                      <RefreshCw className="w-5 h-5 text-zinc-500 animate-spin" />
                    ) : (
                      <User className="w-6 h-6 text-zinc-500" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-bold text-lg leading-snug group-hover:underline underline-offset-4">{expert.name}</span>
                    <span className="block text-sm leading-relaxed text-zinc-700">
                      {expert.role}{expert.company && expert.company !== 'Unbekannt' && !expert.role.includes(expert.company) ? `, ${expert.company}` : ''}
                    </span>
                    {mentions > 0 && (
                      <span className="block text-sm text-zinc-600">{mentions === 1 ? 'In 1 Meldung erwähnt' : `In ${mentions} Meldungen erwähnt`}</span>
                    )}
                  </span>
                </button>
                <div className="flex items-center gap-2 pl-[4.5rem] sm:pl-0 shrink-0">
                  <button
                    onClick={() => toggleActive(expert.id)}
                    aria-pressed={expert.active}
                    aria-label={`${expert.name} beobachten`}
                    title={expert.active ? 'Klicken, um die Person zu pausieren' : 'Klicken, um die Person zu beobachten'}
                    className={`inline-flex items-center gap-2 w-34 px-3 py-2.5 border text-sm font-medium ${expert.active ? 'border-zinc-900 text-zinc-900 hover:bg-zinc-100' : 'border-zinc-300 text-zinc-600 hover:border-zinc-900'}`}
                  >
                    {expert.active ? <CheckCircle className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                    {expert.active ? 'Beobachtet' : 'Pausiert'}
                  </button>
                  <button
                    onClick={() => removeExpert(expert)}
                    aria-label={`${expert.name} entfernen`}
                    className="inline-flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-zinc-600 hover:text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" /> Entfernen
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <button onClick={onReset} className="mt-8 py-2 text-sm text-zinc-600 underline underline-offset-4 hover:text-red-700">
        Standardliste wiederherstellen
      </button>

      {/* Expert Profile Page */}
      {selectedExpert && (
        <ExpertProfile
          expert={selectedExpert}
          reports={reports}
          isUpdating={updatingExpertId === selectedExpert.id || enrichingIds.has(selectedExpert.id)}
          onClose={() => setSelectedExpertId(null)}
          onSave={replaceExpert}
          onUpdate={handleUpdateProfile}
          onToggleActive={(ex) => replaceExpert({ ...ex, active: !ex.active })}
        />
      )}
    </div>
  );
};
