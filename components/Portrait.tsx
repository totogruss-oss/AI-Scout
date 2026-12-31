import React, { useEffect, useState } from 'react';
import { Expert } from '../types';
import { matchesExpertName } from '../services/profileService';

export const findExpert = (experts: Expert[], name: string) =>
  experts.find(e => matchesExpertName(e.name, name));

const initials = (name: string) => {
  const parts = name.replace(/\(.*?\)/g, '').trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
};

/** Porträt im Hochformat; ohne Bild stehen dort die Initialen. Die Breite gibt className vor. */
export const Portrait: React.FC<{ name: string; imageUrl?: string; className?: string }> = ({ name, imageUrl, className = 'w-16' }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [imageUrl]);
  return (
    <span aria-hidden="true" className={`@container block shrink-0 self-start aspect-[4/5] overflow-hidden bg-zinc-200 ${className}`}>
      {imageUrl && !failed ? (
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <span className="w-full h-full flex items-center justify-center editorial-headline font-bold text-[38cqw] text-accent">{initials(name)}</span>
      )}
    </span>
  );
};
