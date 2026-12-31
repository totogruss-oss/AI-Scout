import React from 'react';

interface ResearchProgressProps {
  type: 'quick' | 'deep';
  message: string;
  /** 0 bis 1; fehlt, wenn sich der Fortschritt nicht messen lässt. */
  fraction?: number;
  onCancel: () => void;
}

/** Fortschritt am unteren Rand: Die App bleibt währenddessen bedienbar. */
export const ResearchProgress: React.FC<ResearchProgressProps> = ({ type, message, fraction, onCancel }) => {
  const title = type === 'quick' ? 'Kurzüberblick wird erstellt' : 'Ausführlicher Bericht wird erstellt';
  const percent = fraction === undefined ? undefined : Math.round(fraction * 100);
  return (
    <section
      aria-label={title}
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] sm:bottom-0 z-[60] bg-zinc-900 text-white"
    >
      <div
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 bg-zinc-700 overflow-hidden"
      >
        <div
          className={`h-full bg-white ${percent === undefined ? 'progress-unknown w-1/3' : 'w-full origin-left transition-transform duration-700 ease-out'}`}
          style={percent === undefined ? undefined : { transform: `scaleX(${Math.max(percent, 3) / 100})` }}
        />
      </div>
      <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-bold text-sm">{title}</p>
          <p className="text-sm text-zinc-300" aria-live="polite">{message}</p>
          {type === 'deep' && (
            <p className="hidden sm:block text-sm text-zinc-300">Du kannst solange weiterlesen. Lass die App dabei geöffnet.</p>
          )}
        </div>
        <button onClick={onCancel} className="shrink-0 px-4 py-2.5 border-2 border-white text-sm font-bold hover:bg-white hover:text-zinc-900 transition-colors">
          Abbrechen
        </button>
      </div>
    </section>
  );
};
