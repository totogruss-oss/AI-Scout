import React from 'react';
import Markdown from 'react-markdown';
import { FastScanResult } from '../types';

interface FastScanViewProps {
  scan: FastScanResult;
  /** Schmale Spalte neben dem Bericht. */
  compact?: boolean;
}

export const FastScanView: React.FC<FastScanViewProps> = ({ scan, compact }) => (
  <div>
    <p className="text-sm text-zinc-600">
      {new Date(scan.createdAt).toLocaleString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} Uhr
    </p>
    <div className={`prose prose-zinc max-w-none editorial-text mt-4 prose-headings:font-bold prose-headings:text-base prose-a:text-accent break-words ${compact ? 'prose-base' : 'prose-lg'}`}>
      <Markdown>{scan.content}</Markdown>
    </div>
    {scan.sources.length > 0 && (
      <p className="mt-5 text-sm leading-relaxed text-zinc-600 break-words">
        Quellen:{' '}
        {scan.sources.map((source, idx) => (
          <React.Fragment key={source.uri}>
            {idx > 0 && ', '}
            <a href={source.uri} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-accent">{source.title}</a>
          </React.Fragment>
        ))}
      </p>
    )}
  </div>
);
