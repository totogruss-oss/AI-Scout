import React from 'react';
import { Verification } from '../types';
import { Portrait } from './Portrait';
import { VerificationBadge } from './VerificationBadge';

/** Bewusst erfundene Personen und Meldungen: Echten Menschen soll nichts zugeschrieben werden. */
const EXAMPLES: { person: string; source: string; level: Verification; headline: string; summary: string }[] = [
  {
    person: 'Mira Muster',
    source: 'Podcast',
    level: 'belegt',
    headline: 'Kleine KI-Modelle reichen für viele Alltagsaufgaben',
    summary: 'Im Gespräch erklärt sie, bei welchen Aufgaben ein kleines Modell genügt und wann sich ein großes lohnt.',
  },
  {
    person: 'Jonas Beispiel',
    source: 'Blog',
    level: 'teilweise',
    headline: 'Warum KI-Assistenten klare Aufträge brauchen',
    summary: 'Er vergleicht zwölf Büroaufgaben und zeigt, wie stark das Ergebnis von der Formulierung abhängt.',
  },
];

export const ExampleReport: React.FC = () => (
  <section aria-labelledby="example-title">
    <div className="border-b border-zinc-300 pb-4 mb-8">
      <h2 id="example-title" className="editorial-headline text-3xl font-bold">So sieht ein Bericht aus</h2>
      <p className="mt-2 text-sm text-zinc-600">Ein Beispiel zum Anschauen. Personen und Meldungen sind erfunden.</p>
    </div>
    <div className="space-y-8">
      {EXAMPLES.map(item => (
        <article key={item.person} className="flex gap-4 sm:gap-6 border-b border-zinc-200 pb-8 last:border-b-0">
          <Portrait name={item.person} className="w-16 sm:w-24" />
          <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-bold">{item.person}</span>
            <span className="text-zinc-600">{item.source}</span>
            <VerificationBadge level={item.level} />
          </div>
          <div className="mt-2">
            <h3 className="editorial-headline text-2xl font-bold leading-tight text-balance">{item.headline}</h3>
            <p className="editorial-text text-lg leading-relaxed text-zinc-800 mt-2">{item.summary}</p>
          </div>
          </div>
        </article>
      ))}
    </div>
    <p className="text-sm leading-relaxed text-zinc-700 max-w-[65ch]">
      <strong>Was die Schildchen bedeuten:</strong> AI Scout gleicht jede Meldung mit den Treffern der Google-Suche ab.
      So siehst du sofort, was gut belegt ist und was du vor dem Weitergeben selbst prüfen solltest.
    </p>
  </section>
);
