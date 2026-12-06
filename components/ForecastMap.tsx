import React, { useMemo, useRef, useState } from 'react';
import { Download, ExternalLink, ImageDown } from 'lucide-react';
import { Expert, ForecastSource } from '../types';
import { FORECASTS, FORECASTS_AS_OF, RISK_DESCRIPTIONS, RISK_LABELS } from '../forecasts';
import { MAP, PlacedForecast, formatSourceDate, placeForecasts, riskToY, yearToX } from '../services/forecastLayout';

/** Farben angelehnt an ai-2027.com: Papierton, Tinte, ein grüner Akzent. */
const C = {
  paper: '#FDFCF6',
  ink: '#18181B',
  muted: '#52525B',
  faint: '#A1A1AA',
  grid: '#E7E5DC',
  accent: '#2F6B4F',
};

const MONO = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
const SERIF = '"Merriweather", Georgia, "Times New Roman", serif';

const YEAR_TICKS = [2026, 2028, 2030, 2032, 2034, 2036];

const SourceLink: React.FC<{ source?: ForecastSource }> = ({ source }) => {
  if (!source) return <span className="text-zinc-500">eigene Einordnung, ohne Quelle</span>;
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline decoration-zinc-300 underline-offset-2 hover:decoration-zinc-900">
      {source.title} ({formatSourceDate(source.date)}) <ExternalLink className="w-3 h-3" />
    </a>
  );
};

const datedFileName = (ext: string) => `ki-prognose-landkarte-${FORECASTS_AS_OF}.${ext}`;

const triggerDownload = (href: string, fileName: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  a.click();
};

interface ForecastMapProps {
  experts: Expert[];
}

export const ForecastMap: React.FC<ForecastMapProps> = ({ experts }) => {
  const placed = useMemo(() => placeForecasts(FORECASTS, experts), [experts]);
  const [selectedId, setSelectedId] = useState<string | null>(() => placed.find(p => p.expert.id === '29')?.expert.id ?? placed[0]?.expert.id ?? null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const activeId = hoverId ?? selectedId;
  const active = placed.find(p => p.expert.id === activeId);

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

  const withYear = placed.filter(p => p.forecast.year !== undefined).length;

  const renderPoint = (p: PlacedForecast) => {
    const isActive = p.expert.id === activeId;
    const color = isActive ? C.accent : C.ink;
    return (
      <g
        key={p.expert.id}
        role="button"
        tabIndex={0}
        aria-label={`${p.expert.name}: ${p.forecast.timeline}. Risiko ${RISK_LABELS[p.forecast.risk]}.`}
        onMouseEnter={() => setHoverId(p.expert.id)}
        onMouseLeave={() => setHoverId(null)}
        onFocus={() => setHoverId(p.expert.id)}
        onBlur={() => setHoverId(null)}
        onClick={() => setSelectedId(p.expert.id)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(p.expert.id); } }}
        style={{ cursor: 'pointer', outline: 'none' }}
      >
        {/* Unsichtbare, größere Trefferfläche */}
        <rect x={p.x - 12} y={p.y - 12} width={p.label.length * 7.4 + 30} height={24} fill="transparent" />
        {isActive && <circle cx={p.x} cy={p.y} r={12} fill="none" stroke={C.accent} strokeWidth={1} opacity={0.5} />}
        <circle
          cx={p.x} cy={p.y} r={6}
          fill={p.riskBacked ? color : C.paper}
          stroke={color} strokeWidth={2}
        />
        <text x={p.x + (isActive ? 16 : 12)} y={p.y + 4} fontFamily={MONO} fontSize={12} fill={color} fontWeight={isActive ? 600 : 400}>
          {p.label}
        </text>
      </g>
    );
  };

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">Stand {formatSourceDate(FORECASTS_AS_OF)} · {placed.length} Personen</p>
        <h2 className="editorial-headline text-4xl md:text-5xl text-zinc-900">Prognose-Landkarte</h2>
        <p className="editorial-text text-lg leading-relaxed text-zinc-700 max-w-3xl">
          Wann erwarten die Expert:innen transformative KI, und wie groß ist ihre Sorge vor katastrophalen Folgen?
          Nur {withYear} von {placed.length} nennen überhaupt eine Jahreszahl.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <figure className="border border-zinc-300 p-3 sm:p-5" style={{ background: C.paper }}>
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
            <rect x={MAP.bandLeft} y={MAP.top - 24} width={MAP.bandRight - MAP.bandLeft} height={MAP.bottom - MAP.top + 48} fill="#F4F2E8" />
            <text x={MAP.bandLeft + 10} y={MAP.top - 8} fontFamily={MONO} fontSize={10} fill={C.muted} letterSpacing={1}>OHNE JAHRESZAHL</text>

            {/* Rasterlinien Risiko */}
            {[1, 2, 3, 4, 5].map(r => (
              <g key={r}>
                <line x1={MAP.plotLeft - 10} x2={MAP.bandRight} y1={riskToY(r)} y2={riskToY(r)} stroke={C.grid} strokeWidth={1} />
                <text x={MAP.plotLeft - 18} y={riskToY(r) + 4} textAnchor="end" fontFamily={MONO} fontSize={11} fill={C.muted}>
                  {RISK_LABELS[r as 1]}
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

            {placed.map(renderPoint)}

            {/* Fußzeile: reist bei SVG/PNG-Export mit */}
            <text x={MAP.width - 10} y={MAP.height - 12} textAnchor="end" fontFamily={MONO} fontSize={9} fill={C.faint}>
              AI Scout · Stand {formatSourceDate(FORECASTS_AS_OF)} · ● belegt  ○ eigene Einordnung
            </text>
          </svg>
          </div>
          <figcaption className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11px] text-zinc-600">
            <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full bg-zinc-900" /> Risiko belegt (Zitat/Zahl)</span>
            <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-zinc-900" /> eigene Einordnung, bitte prüfen</span>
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
                <th className="px-3 py-2">Zeithorizont</th>
                <th className="px-3 py-2">Risiko</th>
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
          <p>Eine Jahreszahl steht nur, wenn die Person sie selbst genannt hat. „Transformative KI" heißt dabei nicht für alle dasselbe: AGI, „powerful AI" oder vollständig automatisierte KI-Forschung. Die Karte zeigt Tendenzen, keinen exakten Vergleich.</p>
          <p>Aussagen ändern sich. Jede Angabe trägt ihr Datum. Ältere Angaben bitte vor dem Weitergeben gegenprüfen.</p>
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
