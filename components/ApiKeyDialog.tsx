import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle, ClipboardPaste, Copy, ExternalLink, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import {
  getApiKey,
  getKeyPersistence,
  setApiKey,
  clearApiKey,
  maskApiKey,
  KeyPersistence,
} from '../services/apiKeyStore';
import { verifyApiKey } from '../services/apiKeyCheck';

interface ApiKeyDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Nach dem erfolgreichen Speichern, statt onClose. */
  onSaved: () => void;
  /** Wird angezeigt, wenn der Dialog automatisch durch eine Funktion ohne Key geöffnet wurde. */
  reason?: string;
}

const btn = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 border-2 border-zinc-900 text-sm font-bold hover:bg-zinc-100 disabled:opacity-40';
const btnPrimary = 'inline-flex items-center justify-center gap-2 px-5 py-3 border-2 border-zinc-900 bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 disabled:opacity-40';

/** Als App installiert heißt fast immer: eigenes Gerät. Im Browser bleibt „vergessen“ vorausgewählt. */
const isInstalledApp = () => {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
};

const defaultPersistence = (): KeyPersistence =>
  getKeyPersistence() ?? (isInstalledApp() ? 'device' : 'session');

const Step: React.FC<{ n: number; title: string; children: React.ReactNode }> = ({ n, title, children }) => (
  <li className="flex gap-4">
    <span aria-hidden="true" className="shrink-0 w-8 h-8 rounded-full bg-zinc-900 text-white text-sm font-bold flex items-center justify-center">{n}</span>
    <div className="flex-1 min-w-0 space-y-3">
      <h3 className="font-bold leading-8">{title}</h3>
      {children}
    </div>
  </li>
);

export const ApiKeyDialog: React.FC<ApiKeyDialogProps> = ({ isOpen, onClose, onSaved, reason }) => {
  const [input, setInput] = useState('');
  const [persistence, setPersistence] = useState<KeyPersistence>('session');
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState('');
  const [canSkipCheck, setCanSkipCheck] = useState(false);
  const [checking, setChecking] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  /** Wird der Dialog während der Prüfung geschlossen, darf sie nichts mehr speichern. */
  const session = useRef(0);

  const storedKey = getApiKey();

  useEffect(() => {
    session.current++;
    if (!isOpen) return;
    setInput('');
    setError('');
    setCanSkipCheck(false);
    setChecking(false);
    setShowKey(false);
    setReplacing(false);
    setPersistence(defaultPersistence());
    panelRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const changeInput = (value: string) => {
    setInput(value);
    setError('');
    setCanSkipCheck(false);
  };

  const handlePaste = async () => {
    try {
      changeInput((await navigator.clipboard.readText()).trim());
    } catch {
      setError('Der Browser erlaubt das Einfügen per Knopf nicht. Tippe lange ins Feld (am Computer: Rechtsklick) und wähle „Einfügen“.');
    }
  };

  const save = (key: string) => {
    setApiKey(key, persistence);
    onSaved();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = input.trim();
    if (key.length < 20 || /\s/.test(key)) {
      setError('Das ist noch kein vollständiger Schlüssel. Kopiere ihn bei Google über das Kopier-Symbol und füge ihn hier ein.');
      return;
    }
    const current = session.current;
    setChecking(true);
    setError('');
    const result = await verifyApiKey(key);
    if (current !== session.current) return;
    setChecking(false);
    if (result === 'ok') {
      save(key);
    } else if (result === 'invalid') {
      setError('Google erkennt diesen Schlüssel nicht an. Kopiere ihn noch einmal vollständig oder erstelle einen neuen.');
    } else {
      setError('Google ist gerade nicht erreichbar, deshalb konnte der Schlüssel nicht geprüft werden.');
      setCanSkipCheck(true);
    }
  };

  const showSetup = !storedKey || replacing;

  return (
    <div
      className="fixed inset-0 z-[200] bg-zinc-900/60 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-key-title"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="bg-white text-zinc-900 border-2 border-zinc-900 w-full max-w-xl max-h-[90dvh] overflow-y-auto shadow-2xl outline-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white flex items-center justify-between border-b-2 border-zinc-900 px-5 sm:px-6 py-4">
          <h2 id="api-key-title" className="flex items-center gap-3 text-xl font-black">
            <KeyRound className="w-5 h-5" />
            {showSetup ? 'Google-Schlüssel einrichten' : 'Google-Schlüssel'}
          </h2>
          <button onClick={onClose} className="-m-2 p-2 text-zinc-500 hover:text-zinc-900" aria-label="Schließen">
            <X className="w-5 h-5" />
          </button>
        </div>

        {!showSetup ? (
          <div className="px-5 sm:px-6 py-6 space-y-6">
            <div className="flex items-start gap-3">
              <CheckCircle className="w-6 h-6 shrink-0 text-emerald-700" />
              <div className="text-sm leading-relaxed">
                <p className="font-bold text-base">Dein Schlüssel ist eingerichtet.</p>
                <p className="font-mono text-zinc-700">{maskApiKey(storedKey!)}</p>
                <p className="text-zinc-700">
                  {getKeyPersistence() === 'device'
                    ? 'Er bleibt auf diesem Gerät gespeichert.'
                    : 'Er wird gelöscht, sobald du diesen Tab schließt.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <button onClick={() => setReplacing(true)} className={btn}>Schlüssel ersetzen</button>
              <button onClick={() => { clearApiKey(); setReplacing(false); }} className={`${btn} border-red-700 text-red-700 hover:bg-red-50`}>
                <Trash2 className="w-4 h-4" /> Schlüssel löschen
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSave} className="px-5 sm:px-6 py-6 space-y-7">
            <p className="text-sm leading-relaxed text-zinc-700">
              {reason ?? 'AI Scout sucht über Google. Der Schlüssel (bei Google „API-Schlüssel“) verbindet die App mit deinem Google-Konto.'}
            </p>

            <ol className="space-y-7">
              <Step n={1} title="Bei Google anmelden">
                <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer" className={btn}>
                  Google AI Studio öffnen <ExternalLink className="w-4 h-4" />
                </a>
                <p className="text-sm text-zinc-700">Die Seite öffnet sich in einem neuen Fenster. Melde dich dort mit deinem Google-Konto an.</p>
              </Step>

              <Step n={2} title="Schlüssel erstellen und kopieren">
                <p className="text-sm leading-relaxed text-zinc-700">
                  Klicke dort auf „API-Schlüssel erstellen“ (englisch „Create API key“), danach auf das Kopier-Symbol.
                </p>
                {/* Schematische Darstellung, kein Abbild der Google-Seite */}
                <div aria-hidden="true" className="flex flex-wrap items-center gap-3 bg-zinc-100 p-4 text-sm select-none">
                  <span className="rounded-full bg-white border border-zinc-300 px-4 py-1.5 font-medium">API-Schlüssel erstellen</span>
                  <span className="text-zinc-600">dann</span>
                  <span className="inline-flex items-center gap-3 rounded bg-white border border-zinc-300 pl-3 pr-1.5 py-1.5 font-mono">
                    AIza••••••
                    <span className="rounded bg-zinc-900 text-white p-1"><Copy className="w-4 h-4" /></span>
                  </span>
                </div>
              </Step>

              <Step n={3} title="Hier einfügen">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="flex-1 min-w-0 flex border-2 border-zinc-900 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-zinc-900">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={input}
                      onChange={e => changeInput(e.target.value)}
                      aria-label="Google-Schlüssel"
                      aria-invalid={!!error}
                      aria-describedby={error ? 'api-key-error' : undefined}
                      placeholder="Schlüssel einfügen"
                      autoComplete="off"
                      spellCheck={false}
                      className="flex-1 min-w-0 px-3 py-2.5 text-base outline-hidden bg-white placeholder-zinc-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey(v => !v)}
                      className="px-3 text-zinc-600 hover:text-zinc-900"
                      aria-label={showKey ? 'Schlüssel verbergen' : 'Schlüssel anzeigen'}
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <button type="button" onClick={handlePaste} className={btn}>
                    <ClipboardPaste className="w-4 h-4" /> Einfügen
                  </button>
                </div>
                {error && (
                  <div id="api-key-error" role="alert" className="text-sm leading-relaxed text-red-700">
                    {error}
                    {canSkipCheck && (
                      <button type="button" onClick={() => save(input.trim())} className="block mt-1 py-1 font-bold underline underline-offset-4">
                        Ohne Prüfung speichern
                      </button>
                    )}
                  </div>
                )}
              </Step>
            </ol>

            <fieldset className="border-t border-zinc-200 pt-6">
              <legend className="float-left w-full font-bold mb-3">Wem gehört dieses Gerät?</legend>
              <div className="clear-both space-y-3">
                {([
                  ['device', 'Mir allein', 'Der Schlüssel bleibt gespeichert, du richtest ihn nur einmal ein.'],
                  ['session', 'Es wird geteilt oder ist ein Schulgerät', 'Der Schlüssel wird gelöscht, sobald du den Tab schließt.'],
                ] as const).map(([value, title, text]) => (
                  <label key={value} className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="radio"
                      name="persistence"
                      checked={persistence === value}
                      onChange={() => setPersistence(value)}
                      className="mt-1 w-4 h-4 accent-zinc-900"
                    />
                    <span className="text-sm leading-relaxed">
                      <strong className="block">{title}</strong>
                      <span className="text-zinc-700">{text}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="flex gap-3 border-t border-zinc-200 pt-5 text-sm text-zinc-700 leading-relaxed">
              <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-zinc-900" />
              <p>
                Der Schlüssel bleibt in deinem Browser und geht nur an Google. Ihn zu erstellen ist kostenlos. Für die
                Suche verlangt Google in der Regel eine hinterlegte Zahlungsart; mögliche Kosten laufen über dein
                Google-Konto. Setze dort am besten ein Ausgabenlimit.
              </p>
            </div>

            <div className="sticky bottom-0 bg-white border-t border-zinc-200 -mx-5 sm:-mx-6 -mb-6 px-5 sm:px-6 py-4">
              <button type="submit" disabled={!input.trim() || checking} className={`${btnPrimary} w-full`}>
                {checking && <Loader2 className="w-4 h-4 animate-spin" />}
                {checking ? 'Wird bei Google geprüft …' : 'Prüfen und speichern'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
