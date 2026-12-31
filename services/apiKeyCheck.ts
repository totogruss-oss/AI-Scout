/**
 * Prüft einen Gemini-Key direkt bei Google, bevor er gespeichert wird.
 * Abgefragt wird nur die Modellliste – das erzeugt keinen Text und löst keine Recherche aus.
 */
export type KeyCheckResult = 'ok' | 'invalid' | 'unreachable';

export const verifyApiKey = async (key: string): Promise<KeyCheckResult> => {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(10000),
    });
    // 429 heißt: Key bekannt, aber Kontingent gerade erschöpft.
    if (res.ok || res.status === 429) return 'ok';
    if (res.status === 400 || res.status === 401 || res.status === 403) return 'invalid';
    return 'unreachable';
  } catch {
    return 'unreachable';
  }
};
