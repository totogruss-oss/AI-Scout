import React, { useEffect, useRef } from 'react';
import { ChevronRight, DatabaseBackup, KeyRound, Settings, X } from 'lucide-react';
import { SyncState } from '../hooks/useDataSync';

interface SettingsDialogProps {
  onClose: () => void;
  hasKey: boolean;
  syncState: SyncState;
  onOpenKey: () => void;
  onOpenSync: () => void;
}

const SYNC_TEXT: Record<SyncState, string> = {
  off: 'Nur in diesem Browser gespeichert',
  saving: 'Wird gerade gesichert',
  saved: 'Automatische Sicherung läuft',
  'needs-action': 'Bitte prüfen: Sicherung ist unterbrochen',
  error: 'Bitte prüfen: Sicherung ist unterbrochen',
};

const Row: React.FC<{ icon: React.ReactNode; title: string; status: string; ok: boolean; onClick: () => void }> = ({ icon, title, status, ok, onClick }) => (
  <li>
    <button onClick={onClick} className="w-full flex items-center gap-4 px-6 py-5 text-left hover:bg-zinc-50">
      {icon}
      <span className="flex-1 min-w-0">
        <span className="block font-bold">{title}</span>
        <span className={`block text-sm ${ok ? 'text-emerald-700' : 'text-amber-800'}`}>{status}</span>
      </span>
      <ChevronRight className="w-5 h-5 shrink-0 text-zinc-500" />
    </button>
  </li>
);

export const SettingsDialog: React.FC<SettingsDialogProps> = ({ onClose, hasKey, syncState, onOpenKey, onOpenSync }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="settings-title"
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => e.target === ref.current && onClose()}
      className="m-auto w-[calc(100%-2rem)] max-w-md border-2 border-zinc-900 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-zinc-900/60"
    >
      <div className="flex items-center justify-between border-b-2 border-zinc-900 px-6 py-4">
        <h2 id="settings-title" className="flex items-center gap-3 text-xl font-black">
          <Settings className="w-5 h-5" /> Einstellungen
        </h2>
        <button onClick={onClose} aria-label="Schließen" className="-m-2 p-2 text-zinc-500 hover:text-zinc-900"><X className="w-5 h-5" /></button>
      </div>
      <ul className="divide-y divide-zinc-200">
        <Row
          icon={<KeyRound className="w-6 h-6 shrink-0" />}
          title="Google-Schlüssel"
          status={hasKey ? 'Eingerichtet' : 'Noch nicht eingerichtet'}
          ok={hasKey}
          onClick={onOpenKey}
        />
        <Row
          icon={<DatabaseBackup className="w-6 h-6 shrink-0" />}
          title="Daten & Sicherung"
          status={SYNC_TEXT[syncState]}
          ok={syncState === 'saved' || syncState === 'saving'}
          onClick={onOpenSync}
        />
      </ul>
    </dialog>
  );
};
