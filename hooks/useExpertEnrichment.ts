import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Expert } from '../types';
import { LookupUnavailableError, applyOpenDataProfile, fetchOpenDataProfile, needsEnrichment } from '../services/profileService';

export type EnrichOutcome = 'found' | 'not-found' | 'unavailable';

/**
 * Lädt Bild, Links und Kurzbiografie aus Wikidata/Wikipedia (kostenlos, ohne KI).
 * Sobald `auto` gilt, werden alle noch nie abgeglichenen Profile einmal im Hintergrund ergänzt.
 */
export function useExpertEnrichment(experts: Expert[], setExperts: React.Dispatch<React.SetStateAction<Expert[]>>, auto: boolean) {
  const [enrichingIds, setEnrichingIds] = useState<Set<string>>(new Set());
  const autoStarted = useRef(false);
  const setRef = useRef(setExperts);
  setRef.current = setExperts;

  const setEnriching = (id: string, on: boolean) =>
    setEnrichingIds(prev => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });

  const enrich = useCallback(async (expert: Expert): Promise<EnrichOutcome> => {
    setEnriching(expert.id, true);
    try {
      const data = await fetchOpenDataProfile(expert);
      // Funktionales Update, damit parallele Änderungen nicht verloren gehen.
      setRef.current(prev => prev.map(e => (e.id === expert.id ? applyOpenDataProfile(e, data) : e)));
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
  }, []);

  useEffect(() => {
    if (!auto || autoStarted.current) return;
    autoStarted.current = true;
    const pending = experts.filter(e => needsEnrichment(e));
    (async () => {
      for (const expert of pending) {
        await enrich(expert).catch(error => console.error('Abgleich fehlgeschlagen:', expert.name, error));
        await new Promise(r => setTimeout(r, 600)); // Wikimedia-APIs schonen
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  return { enrichingIds, enrich };
}
