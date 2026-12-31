import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle, X } from 'lucide-react';

/** Hinweise und Rückfragen im Stil der App – ersetzt alert() und confirm(). */

export interface Notice {
  text: string;
  tone?: 'success' | 'error';
  action?: { label: string; onClick: () => void };
  /** Bleibt stehen, bis er geschlossen wird. Fehler bleiben immer stehen. */
  sticky?: boolean;
}

export interface ConfirmRequest {
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel?: string;
}

type ActiveNotice = Notice & { id: number };
type ActiveConfirm = ConfirmRequest & { resolve: (ok: boolean) => void };

let nextId = 1;
let showNotice: (notice: ActiveNotice) => void = () => {};
let showConfirm: (request: ActiveConfirm) => void = request => request.resolve(false);

export const notify = (notice: Notice) => showNotice({ ...notice, id: nextId++ });
export const askConfirm = (request: ConfirmRequest) =>
  new Promise<boolean>(resolve => showConfirm({ ...request, resolve }));

const NoticeCard: React.FC<{ notice: ActiveNotice; onClose: () => void }> = ({ notice, onClose }) => {
  const isError = notice.tone === 'error';
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (isError || notice.sticky) return;
    const t = setTimeout(() => closeRef.current(), notice.action ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [isError, notice.sticky, notice.action]);

  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`pointer-events-auto flex items-start gap-3 w-full max-w-md border-2 bg-white px-4 py-3 text-sm text-zinc-900 shadow-lg ${isError ? 'border-red-700' : 'border-zinc-900'}`}
    >
      {isError
        ? <AlertTriangle className="w-5 h-5 shrink-0 text-red-700" />
        : <CheckCircle className="w-5 h-5 shrink-0 text-emerald-700" />}
      <div className="flex-1 min-w-0 leading-relaxed">
        {notice.text}
        {notice.action && (
          <button
            onClick={() => { notice.action!.onClick(); onClose(); }}
            className="block mt-1 py-1 font-bold underline underline-offset-4 hover:text-zinc-600"
          >
            {notice.action.label}
          </button>
        )}
      </div>
      <button onClick={onClose} aria-label="Hinweis schließen" className="-m-1.5 p-1.5 text-zinc-500 hover:text-zinc-900">
        <X className="w-5 h-5" />
      </button>
    </div>
  );
};

const ConfirmDialog: React.FC<{ request: ActiveConfirm; onDone: () => void }> = ({ request, onDone }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  const finish = (ok: boolean) => { request.resolve(ok); onDone(); };

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onCancel={e => { e.preventDefault(); finish(false); }}
      className="m-auto w-[calc(100%-2rem)] max-w-md border-2 border-zinc-900 bg-white p-6 text-zinc-900 shadow-2xl backdrop:bg-zinc-900/60"
    >
      <h2 id="confirm-title" className="text-xl font-black mb-3">{request.title}</h2>
      <p className="text-sm leading-relaxed text-zinc-700 mb-6 whitespace-pre-line">{request.text}</p>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button onClick={() => finish(false)} className="px-5 py-2.5 border-2 border-zinc-900 text-sm font-bold hover:bg-zinc-100">
          {request.cancelLabel ?? 'Abbrechen'}
        </button>
        <button onClick={() => finish(true)} className="px-5 py-2.5 border-2 border-zinc-900 bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800">
          {request.confirmLabel}
        </button>
      </div>
    </dialog>
  );
};

/** Einmal in der App einbinden. */
export const NotificationHost: React.FC<{ raised?: boolean }> = ({ raised }) => {
  const [notices, setNotices] = useState<ActiveNotice[]>([]);
  const [confirms, setConfirms] = useState<ActiveConfirm[]>([]);

  useEffect(() => {
    // Gleicher Text ersetzt den alten Hinweis, statt sich zu stapeln.
    showNotice = n => setNotices(prev => [...prev.filter(p => p.text !== n.text), n].slice(-3));
    showConfirm = c => setConfirms(prev => [...prev, c]);
    return () => {
      showNotice = () => {};
      showConfirm = request => request.resolve(false);
    };
  }, []);

  const current = confirms[0];
  return (
    <>
      <div className={`fixed inset-x-0 z-[400] flex flex-col items-center gap-2 px-4 pointer-events-none ${raised ? 'bottom-44 sm:bottom-28' : 'bottom-24 sm:bottom-6'}`}>
        {notices.map(n => (
          <NoticeCard key={n.id} notice={n} onClose={() => setNotices(prev => prev.filter(p => p.id !== n.id))} />
        ))}
      </div>
      {current && (
        <ConfirmDialog key={current.title + current.text} request={current} onDone={() => setConfirms(prev => prev.slice(1))} />
      )}
    </>
  );
};
