import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Download, ExternalLink, ImageDown, Loader2, RefreshCw, Undo2, X } from 'lucide-react';
import { Expert, ExpertForecast, ForecastSource, ForecastStatement, ForecastWatchInfo, Verification } from '../types';
import { FORECASTS_AS_OF, RISK_DESCRIPTIONS, RISK_LABELS } from '../forecasts';
import {
  MAP, PlacedForecast, dateValue, deriveForecasts, formatSourceDate, labelWidth, placeForecasts, riskToY, yearToX,
} from '../services/forecastLayout';
import { VerificationBadge } from './VerificationBadge';
import { reviewWarnings } from '../services/forecastWatch';

/** Farben angelehnt an ai-2027.com: Papierton, Tinte, ein grüner Akzent. */
const C = {
  paper: '#FDFCF6',
  band: '#F4F2E8',
  ink: '#18181B',
  muted: '#52525B',
  faint: '#A1A1AA',
  grid: '#E7E5DC',
  accent: '#2F6B4F',
};

const MONO = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';

const YEAR_TICKS = [2026, 2028, 2030, 2032, 2034, 2036];
const VERIFICATION_ORDER: Record<Verification, number> = { belegt: 0, teilweise: 1, unbelegt: 2 };

const SourceLink: React.FC<{ source?: ForecastSource }> = ({ source }) => {
  if (!source) return <span className="text-zinc-500">eigene Einordnung, ohne Quelle</span>;
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline decoration-zinc-300 underline-offset-2 hover:decoration-zinc-900">
      {source.title} ({formatSourceDate(source.date)}) <ExternalLink className="w-3 h-3 shrink-0" />
    </a>
  );
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const datedFileName = (ext: string) => `ki-prognose-landkarte-${todayIso()}.${ext}`;

const triggerDownload = (href: string, fileName: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  a.click();
};

const formatCheckedAt = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'noch nie';

/** „2030 · hoch“ bzw. Platzhalter, wenn keine Angabe vorliegt. */
const describePosition = (f?: ExpertForecast) =>
  f ? `${f.year ?? 'ohne Jahr'} · ${RISK_LABELS[f.risk]}` : 'noch nicht auf der Karte';

interface ForecastMapProps {
  experts: Expert[];
  statements: ForecastStatement[];
  watch: ForecastWatchInfo;
  onRunWatch: () => void;
  onDecide: (ids: string[], status: 'bestaetigt' | 'verworfen') => void;
  /** Holt übernommene Aussagen des Wächters zurück in den Eingang. */
  onReopen: (ids: string[]) => void;
}

export const ForecastMap: React.FC<ForecastMapProps> = ({ experts, statements, watch, onRunWatch, onDecide, onReopen }) => {
  const derived = useMemo(() => deriveForecasts(statements), [statements]);
  const placed = useMemo(() => placeForecasts(derived, experts), [derived, experts]);
  const [selectedId, setSelectedId] = useState<string | null>(() => placed.find(p => p.expert.id === '29')?.expert.id ?? placed[0]?.expert.id ?? null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const expertById = useMemo(() => new Map(experts.map(e => [e.id, e])), [experts]);
  const forecastById = useMemo(() => new Map(derived.map(f => [f.expertId, f])), [derived]);

  const proposals = useMemo(() => statements
    .filter(s => s.status === 'vorschlag' && expertById.has(s.expertId))
    .sort((a, b) => VERIFICATION_ORDER[a.verification ?? 'unbelegt'] - VERIFICATION_ORDER[b.verification ?? 'unbelegt'] || dateValue(b.date) - dateValue(a.date)),
  [statements, expertById]);
  // Sammel-Übernahme nur für unauffällige Fälle: belegt, ohne Warnhinweis, Person schon auf der Karte.
  // „Belegt“ heißt nur, dass die Aussage existiert – nicht, dass Jahr und Stufe richtig gedeutet sind.
  const safeProposalIds = proposals
    .filter(p => p.verification === 'belegt' && reviewWarnings(p).length === 0 && forecastById.has(p.expertId))
    .map(p => p.id);
  // Bereits übernommene Aussagen, die nach heutigen Prüfregeln auffallen.
  const flaggedAccepted = useMemo(() => statements
    .filter(s => s.status === 'bestaetigt' && expertById.has(s.expertId) && reviewWarnings(s).length > 0), [statements, expertById]);

  const activeId = hoverId ?? selectedId;
  const active = placed.find(p => p.expert.id === activeId);
  const activeHistory = useMemo(() => statements
    .filter(s => s.expertId === activeId && s.status === 'bestaetigt' && s.source)
    .sort((a, b) => dateValue(b.date) - dateValue(a.date)), [statements, activeId]);

  const withYear = placed.filter(p => p.forecast.year !== undefined).length;
  const staleCount = placed.filter(p => p.forecast.stale).length;

  const serializeSvg = (): string => {
    const svg = svgRef.current;
    if (!svg) return '';
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(MAP.width));
    clone.setAttribute('height', String(MAP.height));
    return new XMLSerializer().serializeToString(clone);
  };

  const downloadSvg = () => {
    const blob = new Blob([serializeSvg()], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, datedFileName('svg'));
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadPng = () => {
    const scale = 3; // scharf genug für Folien und Arbeitsblätter
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = MAP.width * scale;
      canvas.height = MAP.height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = C.paper;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      triggerDownload(canvas.toDataURL('image/png'), datedFileName('png'));
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serializeSvg());
  };

  const renderTrail = (p: PlacedForecast) => {
    if (p.forecast.year === undefined || p.forecast.trail.length === 0) return null;
    const isActive = p.expert.id === activeId;
    const color = isActive ? C.accent : C.faint;
    const points = [...p.forecast.trail.map(t => ({ x: yearToX(t.year), y: riskToY(t.risk), date: t.date })), { x: p.x, y: p.y, date: '' }];
    return (
      <g key={`trail-${p.expert.id}`} aria-hidden="true">
        <polyline points={points.map(pt => `${pt.x},${pt.y}`).join(' ')} fill="none" stroke={color} strokeWidth={1.5} strokeDasharray="3 3" />
        {points.slice(0, -1).map((pt, i) => (
          <g key={i}>
            <circle cx={pt.x} cy={pt.y} r={3.5} fill={C.paper} stroke={color} strokeWidth={1.5} />
            {isActive && (
              <text x={pt.x} y={pt.y - 9} textAnchor="middle" fontFamily={MONO} fontSize={9} fill={C.accent}>{formatSourceDate(pt.date)}</text>
            )}
          </g>
        ))}
      </g>
    );
  };

  const renderPoint = (p: PlacedForecast) => {
    const isActive = p.expert.id === activeId;
    const color = isActive ? C.accent : C.ink;
    return (
      <g
        key={p.expert.id}
        role="button"
        tabIndex={0}
        aria-label={`${p.expert.name}: ${p.forecast.timeline.replace(/\.$/, "")}. Risiko ${RISK_LABELS[p.forecast.risk]}.${p.forecast.stale ? ' Angabe veraltet.' : ''}`}
        onMouseEnter={() => setHoverId(p.expert.id)}
        onMouseLeave={() => setHoverId(null)}
        onFocus={() => setHoverId(p.expert.id)}
        onBlur={() => setHoverId(null)}
        onClick={() => setSelectedId(p.expert.id)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(p.expert.id); } }}
        style={{ cursor: 'pointer', outline: 'none' }}
        opacity={p.forecast.stale && !isActive ? 0.4 : 1}
      >
        {/* Unsichtbare, größere Trefferfläche */}
        <rect x={p.x - 10} y={p.y - 10} width={20} height={20} fill="transparent" />
        <rect
          x={p.labelAnchor === 'start' ? p.labelX - 2 : p.labelX - labelWidth(p.label) - 2}
          y={p.labelY - 12} width={labelWidth(p.label) + 4} height={16} fill="transparent"
        />
        {isActive && <circle cx={p.x} cy={p.y} r={12} fill="none" stroke={C.accent} strokeWidth={1} opacity={0.5} />}
        <circle
          cx={p.x} cy={p.y} r={6}
          fill={p.riskBacked ? color : C.paper}
          stroke={color} strokeWidth={2}
        />
        <text x={p.labelX + (isActive && p.labelY === p.y + 4 ? (p.labelAnchor === 'start' ? 4 : -4) : 0)} y={p.labelY} textAnchor={p.labelAnchor} fontFamily={MONO} fontSize={12} fill={color} fontWeight={isActive ? 600 : 400} stroke={C.paper} strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
          {p.label}
        </text>
      </g>
    );
  };

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">
          {placed.length} Personen · {staleCount > 0 ? `${staleCount} mit veralteter Angabe · ` : ''}zuletzt geprüft {formatCheckedAt(watch.checkedAt)}
        </p>
        <h2 className="editorial-headline text-4xl md:text-5xl text-zinc-900">Prognose-Landkarte</h2>
        <p className="editorial-text text-lg leading-relaxed text-zinc-700 max-w-3xl">
          Wann erwarten die Expert:innen transformative KI, und wie groß ist ihre Sorge vor katastrophalen Folgen?
          Nur {withYear} von {placed.length} nennen überhaupt eine Jahreszahl.
        </p>
      </header>

      {/* Prognose-Wächter: Status und Eingang */}
      <section className="border border-zinc-300 p-4 sm:p-5 space-y-4" style={{ background: C.paper }} aria-live="polite">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[220px]">
            <h3 className="font-mono text-[11px] uppercase tracking-widest" style={{ color: C.accent }}>Prognose-Wächter</h3>
            <p className="text-sm text-zinc-700">
              {watch.running
                ? 'Sucht gerade nach neuen Aussagen …'
                : proposals.length
                  ? `${proposals.length} neue ${proposals.length === 1 ? 'Aussage wartet' : 'Aussagen warten'} auf deine Prüfung.`
                  : 'Keine offenen Vorschläge. Läuft automatisch nach jedem ausführlichen Bericht mit.'}
            </p>
            {watch.error && !watch.running && <p className="text-xs text-red-700 mt-1">{watch.error}</p>}
          </div>
          {safeProposalIds.length > 1 && (
            <button
              onClick={() => onDecide(safeProposalIds, 'bestaetigt')}
              title="Nur Vorschläge, die belegt sind, keinen Warnhinweis haben und Personen betreffen, die schon auf der Karte stehen."
              className="inline-flex items-center gap-1.5 text-xs font-mono border px-3 py-1.5 text-white hover:opacity-90" style={{ background: C.accent, borderColor: C.accent }}
            >
              <Check className="w-3.5 h-3.5" /> {safeProposalIds.length} unauffällige übernehmen
            </button>
          )}
          <button
            onClick={onRunWatch}
            disabled={watch.running}
            className="inline-flex items-center gap-1.5 text-xs font-mono border border-zinc-900 px-3 py-1.5 hover:bg-zinc-900 hover:text-white transition-colors disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-zinc-900"
          >
            {watch.running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Jetzt prüfen
          </button>
        </div>

        {flaggedAccepted.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="flex-1 min-w-[220px]">
              {flaggedAccepted.length} bereits übernommene {flaggedAccepted.length === 1 ? 'Aussage fällt' : 'Aussagen fallen'} nach den Prüfregeln auf
              (z. B. Jahreszahl ohne Zeitangabe im Zitat). Bitte noch einmal ansehen.
            </span>
            <button onClick={() => onReopen(flaggedAccepted.map(s => s.id))} className="inline-flex items-center gap-1.5 text-xs font-mono border border-amber-700 px-3 py-1.5 hover:bg-amber-100">
              <Undo2 className="w-3.5 h-3.5" /> Zurück in den Eingang
            </button>
          </div>
        )}

        {proposals.length > 0 && (
          <ul className="space-y-3">
            {proposals.map(p => {
              const expert = expertById.get(p.expertId)!;
              const current = forecastById.get(p.expertId);
              const next = deriveForecasts(statements.map(s => (s.id === p.id ? { ...s, status: 'bestaetigt' as const } : s)))
                .find(f => f.expertId === p.expertId);
              return (
                <li key={p.id} className="border border-zinc-200 bg-white p-4 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-zinc-900">{expert.name}</span>
                    <span className="font-mono text-[11px] text-zinc-500">{new Date(p.date).toLocaleDateString('de-DE')}</span>
                    <VerificationBadge level={p.verification} />
                  </div>
                  {p.timeline && <p className="text-sm text-zinc-800"><span className="font-mono text-[10px] uppercase tracking-widest text-zinc-500 mr-2">Zeitpunkt{p.year ? ` · ${p.year}` : ''}</span>{p.timeline}</p>}
                  {p.risk && <p className="text-sm text-zinc-800"><span className="font-mono text-[10px] uppercase tracking-widest text-zinc-500 mr-2">Risiko · {RISK_LABELS[p.risk]}</span>{p.riskText}</p>}
                  {p.quote && <p className="editorial-text text-sm italic text-zinc-600">„{p.quote.replace(/^["„“]|["“”]$/g, '')}"</p>}
                  {reviewWarnings(p).filter(w => !w.startsWith('Quelle nicht')).map(w => (
                    <p key={w} className="flex items-start gap-1.5 text-xs text-amber-800"><AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" />{w}</p>
                  ))}
                  <p className="font-mono text-[11px] text-zinc-600">
                    Karte: {describePosition(current)} → <span style={{ color: C.accent }}>{describePosition(next)}</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <span className="text-xs"><SourceLink source={p.source} /></span>
                    <span className="ml-auto flex gap-2">
                      <button onClick={() => onDecide([p.id], 'verworfen')} className="inline-flex items-center gap-1 text-xs font-mono border border-zinc-300 px-2.5 py-1 hover:border-zinc-900">
                        <X className="w-3.5 h-3.5" /> Verwerfen
                      </button>
                      <button onClick={() => onDecide([p.id], 'bestaetigt')} className="inline-flex items-center gap-1 text-xs font-mono border px-2.5 py-1 text-white hover:opacity-90" style={{ background: C.accent, borderColor: C.accent }}>
                        <Check className="w-3.5 h-3.5" /> Übernehmen
                      </button>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <figure className="min-w-0 border border-zinc-300 p-3 sm:p-5" style={{ background: C.paper }}>
          <p className="sm:hidden mb-2 text-sm text-zinc-700">Zum Weiterschauen seitlich wischen. Tippe auf einen Namen für Details.</p>
          <div className="overflow-x-auto">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${MAP.width} ${MAP.height}`}
            className="w-full h-auto min-w-[640px]"
            role="img"
            aria-labelledby="forecast-map-title"
          >
            <title id="forecast-map-title">Prognose-Landkarte: Zeithorizont und Risikoeinschätzung von KI-Expert:innen</title>
            <rect x={0} y={0} width={MAP.width} height={MAP.height} fill={C.paper} />

            {/* Feld ohne Jahreszahl */}
            <rect x={MAP.bandLeft} y={MAP.top - 24} width={MAP.bandRight - MAP.bandLeft} height={MAP.bottom - MAP.top + 48} fill={C.band} />
            <text x={MAP.bandLeft + 10} y={MAP.top - 8} fontFamily={MONO} fontSize={10} fill={C.muted} letterSpacing={1}>OHNE JAHRESZAHL</text>

            {/* Rasterlinien Risiko */}
            {([1, 2, 3, 4, 5] as const).map(r => (
              <g key={r}>
                <line x1={MAP.plotLeft - 10} x2={MAP.bandRight} y1={riskToY(r)} y2={riskToY(r)} stroke={C.grid} strokeWidth={1} />
                <text x={MAP.plotLeft - 18} y={riskToY(r) + 4} textAnchor="end" fontFamily={MONO} fontSize={11} fill={C.muted}>
                  {RISK_LABELS[r]}
                </text>
              </g>
            ))}

            {/* Jahresachse */}
            {YEAR_TICKS.map(y => (
              <g key={y}>
                <line x1={yearToX(y)} x2={yearToX(y)} y1={MAP.top - 10} y2={MAP.bottom + 6} stroke={C.grid} strokeWidth={1} />
                <text x={yearToX(y)} y={MAP.bottom + 24} textAnchor="middle" fontFamily={MONO} fontSize={11} fill={C.muted}>{y}</text>
              </g>
            ))}
            <text x={(MAP.plotLeft + MAP.yearRight) / 2} y={MAP.height - 12} textAnchor="middle" fontFamily={MONO} fontSize={10} fill={C.muted} letterSpacing={1}>
              ERWARTET TRANSFORMATIVE KI AB →
            </text>
            <text
              transform={`translate(16 ${(MAP.top + MAP.bottom) / 2}) rotate(-90)`}
              textAnchor="middle" fontFamily={MONO} fontSize={10} fill={C.muted} letterSpacing={1}
            >
              SORGE VOR KATASTROPHE →
            </text>

            {/* Heute-Markierung */}
            <text x={yearToX(2026) + 4} y={MAP.top - 8} fontFamily={MONO} fontSize={10} fill={C.accent}>heute</text>
            <line x1={yearToX(2026) + 0.5} x2={yearToX(2026) + 0.5} y1={MAP.top - 4} y2={MAP.bottom + 6} stroke={C.accent} strokeWidth={1} strokeDasharray="2 3" />

            {placed.map(renderTrail)}
            {placed.map(renderPoint)}

            {/* Fußzeile: reist bei SVG/PNG-Export mit */}
            <text x={MAP.width - 10} y={MAP.height - 12} textAnchor="end" fontFamily={MONO} fontSize={9} fill={C.faint}>
              AI Scout · {formatSourceDate(todayIso())} · ● belegt  ○ Einordnung  ┄ frühere Aussage
            </text>
          </svg>
          </div>
          <figcaption className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11px] text-zinc-600">
            <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full bg-zinc-900" /> Risiko belegt</span>
            <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-zinc-900" /> eigene Einordnung</span>
            <span className="inline-flex items-center gap-1.5"><span className="inline-block w-5 border-t border-dashed border-zinc-400" /> frühere Aussage</span>
            <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full bg-zinc-900 opacity-40" /> älter als 6 Monate</span>
            <span className="ml-auto flex gap-2">
              <button onClick={downloadPng} className="inline-flex items-center gap-1 border border-zinc-900 px-2.5 py-1 hover:bg-zinc-900 hover:text-white transition-colors">
                <ImageDown className="w-3.5 h-3.5" /> PNG
              </button>
              <button onClick={downloadSvg} className="inline-flex items-center gap-1 border border-zinc-900 px-2.5 py-1 hover:bg-zinc-900 hover:text-white transition-colors">
                <Download className="w-3.5 h-3.5" /> SVG
              </button>
            </span>
          </figcaption>
        </figure>

        {/* Detailspalte, wie die mitlaufende Leiste bei AI 2027 */}
        <aside className="border border-zinc-300 p-5 space-y-4 self-start lg:sticky lg:top-6" style={{ background: C.paper }} aria-live="polite">
          {active ? (
            <>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">{active.expert.category}</p>
                <h3 className="editorial-headline text-2xl text-zinc-900">{active.expert.name}</h3>
                <p className="text-xs text-zinc-500">{active.expert.role}</p>
                {active.forecast.stale && (
                  <p className="mt-2 inline-block font-mono text-[10px] uppercase tracking-widest border border-amber-300 bg-amber-50 text-amber-800 px-1.5 py-0.5">
                    veraltet · neueste Aussage {formatSourceDate(active.forecast.asOf)}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-widest" style={{ color: C.accent }}>
                  Zeithorizont{active.forecast.year ? ` · ${active.forecast.year}` : ''}
                </p>
                <p className="editorial-text text-sm leading-relaxed text-zinc-800">{active.forecast.timeline}</p>
                {active.forecast.timelineSource && <p className="text-xs"><SourceLink source={active.forecast.timelineSource} /></p>}
              </div>
              <div className="space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-widest" style={{ color: C.accent }}>
                  Sorge vor Katastrophe · {RISK_LABELS[active.forecast.risk]}
                </p>
                <p className="editorial-text text-sm leading-relaxed text-zinc-800">{active.forecast.riskText}</p>
                <p className="text-xs"><SourceLink source={active.forecast.riskSource} /></p>
              </div>
              {activeHistory.length > 0 && (
                <div className="space-y-1.5 border-t border-zinc-200 pt-3">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">Verlauf</p>
                  <ol className="space-y-1.5">
                    {activeHistory.map(s => (
                      <li key={s.id} className="text-xs text-zinc-700 leading-snug">
                        <span className="font-mono text-zinc-500 mr-1.5">{formatSourceDate(s.date)}</span>
                        {s.year ? `${s.year}: ` : ''}{s.timeline ?? (s.risk ? `Risiko ${RISK_LABELS[s.risk]}` : '')}
                        {reviewWarnings(s).length > 0 && <AlertTriangle className="inline w-3 h-3 ml-1 text-amber-700" aria-label="Warnhinweis" />}
                        {s.origin === 'waechter' && (
                          <button onClick={() => onReopen([s.id])} className="ml-1.5 inline-flex items-center gap-0.5 font-mono text-[10px] text-zinc-500 underline decoration-zinc-300 hover:text-zinc-900" title="Zurück in den Eingang">
                            <Undo2 className="w-3 h-3" /> zurück
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-zinc-500">Keine der kartierten Personen steht aktuell in deiner Liste.</p>
          )}
        </aside>
      </div>

      {/* Tabellenansicht: zum Nachprüfen und für Screenreader */}
      <section className="space-y-3">
        <h3 className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">Alle Einordnungen mit Quellen</h3>
        <div className="overflow-x-auto border border-zinc-200">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left font-mono text-[10px] uppercase tracking-widest text-zinc-500">
              <tr>
                <th className="px-3 py-2">Person</th>
                <th className="px-3 py-2">Jahr</th>
                <th className="px-3 py-2">Risiko</th>
                <th className="px-3 py-2">Stand</th>
                <th className="px-3 py-2">Quellen</th>
              </tr>
            </thead>
            <tbody>
              {placed.map(p => (
                <tr key={p.expert.id} className={`border-t border-zinc-200 align-top ${p.expert.id === selectedId ? 'bg-[#F4F2E8]' : ''}`}>
                  <td className="px-3 py-2 font-medium whitespace-nowrap">
                    <button onClick={() => setSelectedId(p.expert.id)} className="hover:underline text-left">{p.expert.name}</button>
                  </td>
                  <td className="px-3 py-2 text-zinc-700">{p.forecast.year ?? '–'}</td>
                  <td className="px-3 py-2 text-zinc-700 whitespace-nowrap">
                    {RISK_LABELS[p.forecast.risk]}{p.riskBacked ? '' : ' (Einordnung)'}
                  </td>
                  <td className={`px-3 py-2 whitespace-nowrap font-mono text-xs ${p.forecast.stale ? 'text-amber-700' : 'text-zinc-600'}`}>
                    {formatSourceDate(p.forecast.asOf)}{p.forecast.stale ? ' · veraltet' : ''}
                  </td>
                  <td className="px-3 py-2 text-xs space-y-1">
                    {p.forecast.timelineSource && <div><SourceLink source={p.forecast.timelineSource} /></div>}
                    {p.forecast.riskSource && <div><SourceLink source={p.forecast.riskSource} /></div>}
                    {!p.forecast.timelineSource && !p.forecast.riskSource && <div className="text-zinc-500">keine Quelle</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Methodik */}
      <section className="border-t border-zinc-200 pt-6 grid gap-6 md:grid-cols-2 text-sm text-zinc-700">
        <div className="space-y-2">
          <h3 className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">So ist die Karte zu lesen</h3>
          <p>Eine Jahreszahl steht nur, wenn die Person einen Zeitpunkt selbst genannt hat; bei Spannen gilt die Mitte. „Transformative KI“ heißt dabei nicht für alle dasselbe: AGI, „powerful AI“ oder vollständig automatisierte KI-Forschung. Die Karte zeigt Tendenzen, keinen exakten Vergleich.</p>
          <p>Der Prognose-Wächter sucht nach jedem ausführlichen Bericht nach neuen Aussagen. Neue Funde verändern die Karte erst, wenn du sie übernimmst. Frühere Positionen bleiben als gestrichelte Spur sichtbar. Kuratierte Ausgangsdaten: Stand {formatSourceDate(FORECASTS_AS_OF)}.</p>
        </div>
        <div className="space-y-2">
          <h3 className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">Stufen der Risiko-Achse</h3>
          <ul className="space-y-1">
            {([5, 4, 3, 2, 1] as const).map(r => (
              <li key={r}><span className="font-mono text-xs text-zinc-500 inline-block w-24">{RISK_LABELS[r]}</span>{RISK_DESCRIPTIONS[r]}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
};
