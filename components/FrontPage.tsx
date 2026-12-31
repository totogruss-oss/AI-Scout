import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Expert, FastScanResult, Highlight, Report, ReportItem } from '../types';
import { FastScanView } from './FastScanView';
import { Portrait, findExpert } from './Portrait';
import { VerificationBadge, formatItemDate } from './VerificationBadge';

interface FrontPageProps {
  report?: Report;
  scan?: FastScanResult;
  highlights: Highlight[];
  experts: Expert[];
  onOpenReport: () => void;
  onOpenArchive: () => void;
}

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

const Story: React.FC<{ item: ReportItem; expert?: Expert; lead?: boolean }> = ({ item, expert, lead }) => (
  <article className="flex gap-4 sm:gap-6">
    <Portrait name={item.expertName} imageUrl={expert?.imageUrl} className={lead ? 'w-20 sm:w-36' : 'w-16 sm:w-20'} />
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-bold">{item.expertName}</span>
        <span className="text-zinc-600">{formatItemDate(item.date)}</span>
        <VerificationBadge level={item.verification} />
      </p>
      <h3 className={`editorial-headline font-bold leading-tight mt-1.5 text-balance ${lead ? 'text-2xl sm:text-3xl' : 'text-xl'}`}>
        <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:text-accent">{item.headline}</a>
      </h3>
      <p className={`editorial-text leading-relaxed text-zinc-700 mt-2 ${lead ? 'text-base sm:text-lg' : 'text-base line-clamp-3'}`}>{item.summary}</p>
    </div>
  </article>
);

/** Titelseite: der neueste Bericht groß, Kurzüberblick und Markierungen ruhig daneben. */
export const FrontPage: React.FC<FrontPageProps> = ({ report, scan, highlights, experts, onOpenReport, onOpenArchive }) => {
  const [scanOpen, setScanOpen] = useState(false);
  const picks = report ? report.items.filter(i => i.highlight) : [];
  const stories = (picks.length ? picks : report?.items ?? []).slice(0, 3);
  const hasAside = !!scan || highlights.length > 0;
  const scanIsLong = (scan?.content.length ?? 0) > 900;

  return (
    <div className={report && hasAside ? 'grid gap-x-12 gap-y-14 lg:grid-cols-[minmax(0,1fr)_21rem]' : 'max-w-3xl mx-auto'}>
      {report && (
        <section aria-labelledby="lead-title">
          <p className="text-sm text-zinc-600">Dein Bericht vom {longDate(report.createdAt)}</p>
          <h1 id="lead-title" className="editorial-headline font-bold text-4xl sm:text-5xl lg:text-6xl leading-[1.05] mt-3 text-balance hyphens-auto break-words">
            <button onClick={onOpenReport} className="text-left hover:text-accent">{report.title}</button>
          </h1>
          <p className="editorial-text text-lg leading-relaxed text-zinc-700 mt-5 max-w-[65ch] line-clamp-6">{report.intro}</p>
          <button onClick={onOpenReport} className="mt-6 inline-flex items-center gap-2 bg-accent text-white px-5 py-3 text-sm font-bold hover:bg-accent-dark">
            Ganzen Bericht lesen <ArrowRight className="w-4 h-4" />
          </button>
          {stories.length > 0 && (
            <div className="mt-10 border-t border-zinc-300 divide-y divide-zinc-200">
              {stories.map((item, i) => (
                <div key={`${item.sourceUrl}-${i}`} className="py-7">
                  <Story item={item} expert={findExpert(experts, item.expertName)} lead={i === 0} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {hasAside && (
        <div className={`space-y-12 ${report ? 'lg:border-l lg:border-zinc-300 lg:pl-8' : ''}`}>
          {scan && (
            <section id="kurzueberblick" className="scroll-mt-44">
              <h2 className="editorial-headline font-bold text-2xl">Kurzüberblick</h2>
              <div className={`relative mt-1 ${report && scanIsLong && !scanOpen ? 'max-h-[28rem] overflow-hidden' : ''}`}>
                <FastScanView scan={scan} compact={!!report} />
                {report && scanIsLong && !scanOpen && <div className="absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-paper to-transparent" />}
              </div>
              {report && scanIsLong && (
                <button onClick={() => setScanOpen(v => !v)} aria-expanded={scanOpen} className="mt-2 py-2 text-sm font-bold text-accent underline underline-offset-4">
                  {scanOpen ? 'Weniger anzeigen' : 'Weiterlesen'}
                </button>
              )}
            </section>
          )}
          {highlights.length > 0 && (
            <section>
              <h2 className="editorial-headline font-bold text-2xl">Deine Markierungen</h2>
              <ul className="mt-2 divide-y divide-zinc-200">
                {highlights.slice(0, 3).map(h => (
                  <li key={h.id} className="py-4">
                    <blockquote className="editorial-text text-base leading-relaxed line-clamp-5">{h.text}</blockquote>
                    <p className="text-sm text-zinc-600 mt-2">
                      {h.expertName},{' '}
                      <a href={h.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-accent">{h.sourceName || 'Quelle'}</a>
                    </p>
                  </li>
                ))}
              </ul>
              <button onClick={onOpenArchive} className="mt-1 py-2 text-sm font-bold text-accent underline underline-offset-4">
                {highlights.length > 3 ? `Alle ${highlights.length} im Archiv ansehen` : 'Im Archiv ansehen'}
              </button>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
