import React, { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Expert, Report, LinkStatus, ReportItem, Highlight } from '../types';
import { Share2, Copy, Calendar, Newspaper, Youtube, FileText, MessageSquare, Mic, Link as LinkIcon, Lock, AlertTriangle, Download, Loader2, Volume2, Play, Pause, Square, Volume1, VolumeX, BookmarkPlus, BookmarkCheck } from 'lucide-react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';
import { getReportAudioUrl, isQuotaError } from '../services/geminiService';
import { MissingApiKeyError } from '../services/apiKeyStore';
import { Portrait, findExpert } from './Portrait';
import { notify } from './Notifications';
import { VerificationBadge, QualitySummary, attributionLabel, formatItemDate } from './VerificationBadge';

interface NewsletterProps {
  report: Report;
  experts?: Expert[];
  highlights?: Highlight[];
  onSaveHighlight?: (highlight: Highlight) => void;
}

const getSourceIcon = (type: string) => {
  switch (type?.toLowerCase()) {
    case 'video/youtube':
    case 'video':
      return <Youtube className="w-3 h-3" />;
    case 'podcast':
      return <Mic className="w-3 h-3" />;
    case 'paper':
      return <FileText className="w-3 h-3" />;
    case 'twitter/x':
    case 'linkedin':
      return <MessageSquare className="w-3 h-3" />;
    default:
      return <Newspaper className="w-3 h-3" />;
  }
};

const ValidationBadge: React.FC<{ status?: LinkStatus }> = ({ status }) => {
  if (status === 'paywall') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-xs font-bold bg-amber-100 text-amber-700 border border-amber-200" title="Diese Quelle erfordert möglicherweise ein kostenpflichtiges Abonnement.">
        <Lock className="w-3 h-3" />
        Bezahlschranke möglich
      </span>
    );
  }
  if (status === 'warning') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-xs font-bold bg-red-50 text-red-600 border border-red-100" title="Die Seite wurde nicht gefunden (Fehler 404 oder 410).">
        <AlertTriangle className="w-3 h-3" />
        Nicht erreichbar
      </span>
    );
  }
  if (status === 'accessible') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-xs font-bold text-zinc-600 border border-zinc-300" title="Die Seite war beim Erstellen des Berichts erreichbar. Das sagt nichts über den Inhalt aus.">
        <LinkIcon className="w-3 h-3" />
        Erreichbar
      </span>
    );
  }
  return null;
};

// Helper for time formatting
const toolBtn = 'inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-zinc-700 bg-paper border border-zinc-300 hover:border-zinc-900 hover:text-zinc-900 transition-colors disabled:opacity-50';

const A4_RATIO = 297 / 210;

/** Richtet die Kopie des Berichts fürs PDF her; die sichtbare Seite bleibt unberührt. */
const preparePdfPage = (doc: Document, root: HTMLElement) => {
  // Weißes statt getöntes Papier: spart Toner und sieht ausgedruckt sauber aus.
  doc.documentElement.style.setProperty('--color-paper', '#ffffff');
  // Was über den Seitenrand ragen würde, beginnt auf der nächsten Seite.
  const page = root.offsetWidth * A4_RATIO;
  root.querySelectorAll<HTMLElement>('article, section').forEach(block => {
    if (block.querySelector('article')) return;
    const { top, height } = block.getBoundingClientRect();
    const start = (top - root.getBoundingClientRect().top) % page;
    if (height > page || start + height <= page) return;
    block.style.marginTop = `${parseFloat(getComputedStyle(block).marginTop) + page - start}px`;
  });
};

const formatTime = (seconds: number) => {
    if (!seconds || isNaN(seconds) || !isFinite(seconds)) return "00:00";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

export const Newsletter: React.FC<NewsletterProps> = ({ report, experts = [], highlights = [], onSaveHighlight }) => {
  const contentRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  
  const [isExporting, setIsExporting] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showUnproven, setShowUnproven] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [selectedVoice, setSelectedVoice] = useState('Fenrir');
  
  // Player State
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);

  // Highlight State
  const [selection, setSelection] = useState<{ text: string, x: number, y: number, item: ReportItem } | null>(null);

  // Auswahl über selectionchange beobachten: funktioniert mit Maus, Finger und Tastatur.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const readSelection = () => {
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      if (!sel || sel.isCollapsed || !text || sel.rangeCount === 0) return setSelection(null);
      const range = sel.getRangeAt(0);
      const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
      const article = start?.closest<HTMLElement>('[data-item-index]');
      if (!article || !contentRef.current?.contains(article)) return setSelection(null);
      const item = report.items[Number(article.dataset.itemIndex)];
      if (!item) return setSelection(null);
      const rect = range.getBoundingClientRect();
      setSelection({ text, item, x: rect.left + rect.width / 2, y: rect.top + window.scrollY - 12 });
    };
    const onChange = () => {
      clearTimeout(timer);
      // Kurz warten, bis die Auswahl fertig gezogen ist und ein Klick auf „Markieren“ durch ist.
      timer = setTimeout(readSelection, 250);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onChange);
    };
  }, [report]);

  const saveText = (item: ReportItem, text: string) => onSaveHighlight?.({
    id: crypto.randomUUID(),
    text,
    expertName: item.expertName,
    sourceUrl: item.sourceUrl,
    sourceName: item.sourceName,
    sourceDate: item.date,
    highlightDate: new Date().toISOString(),
  });

  const saveSelection = () => {
    if (!selection) return;
    saveText(selection.item, selection.text);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  useEffect(() => {
    // Cleanup URL on unmount
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const copyToClipboard = async () => {
    if (!contentRef.current) return;
    const copy = contentRef.current.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[data-html2canvas-ignore]').forEach(el => el.remove());
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([copy.innerHTML], { type: 'text/html' }) })]);
      notify({ text: 'Bericht kopiert. Du kannst ihn jetzt in eine Mail oder ein Dokument einfügen.' });
    } catch {
      notify({ tone: 'error', text: 'Der Browser hat das Kopieren nicht erlaubt. Speichere den Bericht stattdessen als PDF.' });
    }
  };

  const handleMailTo = () => {
    const subject = encodeURIComponent(report.title);
    const body = encodeURIComponent(`KI Update:\n\n${report.intro}`);
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  const handleInitializeAudio = async () => {
    if (audioUrl) return; // Already generated
    
    setIsGeneratingAudio(true);
    try {
        const url = await getReportAudioUrl(report, selectedVoice);
        setAudioUrl(url);
        // Auto play after generation
        setTimeout(() => {
            if (audioRef.current) {
                audioRef.current.play();
                setIsPlaying(true);
            }
        }, 100);
    } catch (e) {
        console.error(e);
        if (!(e instanceof MissingApiKeyError)) notify({
          tone: 'error',
          text: isQuotaError(e)
            ? 'Das Google-Kontingent für das Vorlesen ist erschöpft. Versuche es später noch einmal.'
            : 'Das Vorlesen hat nicht geklappt. Bei langen Berichten kann der Text zu umfangreich sein.',
        });
    } finally {
        setIsGeneratingAudio(false);
    }
  };

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play();
    }
    setIsPlaying(!isPlaying);
  };

  const handleStop = () => {
    if (!audioRef.current) return;
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!audioRef.current) return;
    const time = parseFloat(e.target.value);
    audioRef.current.currentTime = time;
    setCurrentTime(time);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!audioRef.current) return;
    const vol = parseFloat(e.target.value);
    audioRef.current.volume = vol;
    setVolume(vol);
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      const dur = audioRef.current.duration;
      if (isFinite(dur)) {
        setDuration(dur);
      }
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const handleExportPDF = async () => {
    if (!contentRef.current) return;
    
    setIsExporting(true);
    try {
      const element = contentRef.current;
      const canvas = await html2canvas(element, { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff',
        onclone: preparePdfPage });
      // JPEG statt PNG: gleiche Lesbarkeit, aber ein Bruchteil der Dateigröße (per Mail versendbar).
      const imgData = canvas.toDataURL('image/jpeg', 0.85);
      const pdfWidth = 210;
      const pdfHeight = 297;
      const imgPropsWidth = pdfWidth;
      const imgPropsHeight = (canvas.height * pdfWidth) / canvas.width;
      
      const doc = new jsPDF('p', 'mm', 'a4');
      let heightLeft = imgPropsHeight;
      let position = 0;

      doc.addImage(imgData, 'JPEG', 0, position, imgPropsWidth, imgPropsHeight);
      heightLeft -= pdfHeight;

      while (heightLeft >= 0) {
        position = heightLeft - imgPropsHeight;
        doc.addPage();
        doc.addImage(imgData, 'JPEG', 0, position, imgPropsWidth, imgPropsHeight);
        heightLeft -= pdfHeight;
      }

      const dateStr = new Date(report.createdAt).toISOString().split('T')[0];
      doc.save(`AI-Scout-Bericht_${dateStr}.pdf`);
    } catch (error) {
      console.error("PDF Export failed:", error);
      notify({ tone: 'error', text: 'Das PDF konnte nicht erstellt werden. Versuche es noch einmal oder nutze die Druckfunktion des Browsers.' });
    } finally {
      setIsExporting(false);
    }
  };

  // Neuere Berichte zeigen aufgeklappt nur „Das Wichtigste“; der Rest ist eingeklappt.
  // Ältere Berichte ohne Auswahl zeigen wie bisher alles.
  const hasSelection = report.items.some(i => i.highlight);
  const topItems = hasSelection ? report.items.filter(i => i.highlight) : report.items;
  const moreItems = hasSelection ? report.items.filter(i => !i.highlight && i.verification !== 'unbelegt') : [];
  const unprovenItems = hasSelection ? report.items.filter(i => !i.highlight && i.verification === 'unbelegt') : [];

  const isMarked = (item: ReportItem) =>
    highlights.some(h => h.text === item.headline && h.sourceUrl === item.sourceUrl);

  const renderItem = (item: ReportItem, idx: number) => (
                  <article 
                    key={`${item.sourceUrl}-${idx}`} 
                    className="border-t border-zinc-300 pt-8 mt-8 first:border-t-0 first:pt-0 first:mt-0"
                    data-item-index={report.items.indexOf(item)}
                  >
                    <div className="flex flex-col md:flex-row gap-x-8 gap-y-4">
                      {/* Person und Quelle */}
                      <div className="md:w-44 shrink-0 flex md:flex-col gap-4 md:gap-3 text-sm">
                        <Portrait name={item.expertName} imageUrl={findExpert(experts, item.expertName)?.imageUrl} className="w-16 md:w-28" />
                        <div className="min-w-0 flex flex-col items-start gap-1 text-zinc-600">
                          <span className="font-bold text-base text-zinc-900">{item.expertName}</span>
                          <span>{formatItemDate(item.date)}</span>
                          {attributionLabel(item.attribution) && <span>{attributionLabel(item.attribution)}</span>}
                          <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 underline underline-offset-4 hover:text-accent">
                            {getSourceIcon(item.sourceType)}
                            {item.sourceName || "Quelle"}
                          </a>
                          <span className="mt-1.5 flex flex-wrap md:flex-col items-start gap-1.5">
                            <VerificationBadge level={item.verification} />
                            <ValidationBadge status={item.linkStatus} />
                          </span>
                        </div>
                      </div>
                      
                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <h3 className="text-2xl md:text-3xl font-bold text-balance text-zinc-900 mb-3 editorial-headline leading-tight">
                          <a href={item.sourceUrl || '#'} target="_blank" rel="noopener noreferrer" className="hover:text-zinc-600 transition-colors">
                            {item.headline}
                          </a>
                        </h3>
                        <div className="editorial-text text-lg leading-relaxed text-zinc-800 max-w-[65ch]">
                          <p>{item.summary}</p>
                        </div>
                        {item.groundedSources && item.groundedSources.length > 0 && (
                          <div className="mt-4 text-xs text-zinc-500">
                            <span className="font-bold text-xs text-zinc-700">Treffer der Websuche: </span>
                            {item.groundedSources.map((source, sourceIdx) => (
                              <React.Fragment key={source.uri}>
                                {sourceIdx > 0 && ', '}
                                <a href={source.uri} target="_blank" rel="noopener noreferrer" className="underline hover:text-zinc-900">{source.title}</a>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                        {onSaveHighlight && (
                          <button
                            data-html2canvas-ignore
                            onClick={() => saveText(item, item.headline)}
                            disabled={isMarked(item)}
                            aria-label={`${isMarked(item) ? 'Bereits markiert' : 'Markieren'}: ${item.headline}`}
                            className="mt-4 inline-flex items-center gap-2 border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:border-zinc-900 hover:text-zinc-900 disabled:border-transparent disabled:pl-0 disabled:text-emerald-700"
                          >
                            {isMarked(item) ? <BookmarkCheck className="w-4 h-4" /> : <BookmarkPlus className="w-4 h-4" />}
                            {isMarked(item) ? 'Markiert' : 'Markieren'}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
  );

  return (
    <div className="bg-paper border border-zinc-200 overflow-hidden">
      {/* Hidden Audio Element */}
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onEnded={handleEnded}
        />
      )}

      {/* Knopf zur Textauswahl: am Computer an der Auswahl, am Handy unten (dort liegt sonst das Systemmenü) */}
      {selection && onSaveHighlight && createPortal(
        <div
          className="selection-action absolute z-[70] -translate-x-1/2 -translate-y-full"
          style={{ left: selection.x, top: selection.y }}
        >
          <button
            onPointerDown={e => e.preventDefault()}
            onMouseDown={e => e.preventDefault()}
            onClick={saveSelection}
            className="flex items-center gap-2 bg-accent text-white px-4 py-3 shadow-xl hover:bg-accent-dark text-sm font-bold whitespace-nowrap"
          >
            <BookmarkPlus className="w-4 h-4" />
            Auswahl markieren
          </button>
        </div>,
        document.body,
      )}

      {/* Toolbar */}
      <div className="bg-zinc-50 border-b border-zinc-200 px-4 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-zinc-700 text-sm font-bold whitespace-nowrap">
          <Calendar className="w-4 h-4" />
          {new Date(report.createdAt).toLocaleDateString('de-DE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          {/* Audio Player Controls */}
          <div className="flex items-center border border-zinc-300 bg-paper p-1.5 gap-2 min-h-[40px]">
            {!audioUrl ? (
                // Initial State: Voice Selector + Generate Button
                isGeneratingAudio ? (
                    <div className="flex items-center justify-center gap-2 px-4 py-1 text-sm font-bold text-zinc-900 w-full">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Wird vorbereitet …</span>
                    </div>
                ) : (
                    <>
                        <select 
                        aria-label="Stimme zum Vorlesen"
                        value={selectedVoice}
                        onChange={(e) => setSelectedVoice(e.target.value)}
                        className="bg-transparent text-xs font-bold text-zinc-600 py-1 pl-1 pr-1 focus:outline-hidden cursor-pointer border-none"
                        >
                        <option value="Fenrir">Tiefe Stimme 1</option>
                        <option value="Charon">Tiefe Stimme 2</option>
                        <option value="Puck">Mittlere Stimme</option>
                        <option value="Kore">Weibliche Stimme 1</option>
                        <option value="Zephyr">Weibliche Stimme 2</option>
                        </select>
                        <button 
                        onClick={handleInitializeAudio}
                        className="flex items-center gap-1.5 px-3 py-1 text-sm font-bold text-white bg-accent hover:bg-accent-dark transition-colors"
                        >
                        <Play className="w-4 h-4 fill-current" />
                        Vorlesen
                        </button>
                    </>
                )
            ) : (
                // Player UI State
                <div className="flex items-center gap-3 px-1">
                    {/* Play/Pause */}
                    <button onClick={togglePlay} className="p-1.5 bg-accent text-white hover:bg-accent-dark transition" title={isPlaying ? "Pause" : "Abspielen"}>
                        {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                    </button>
                    
                    {/* Stop */}
                    <button onClick={handleStop} className="p-1.5 text-zinc-600 hover:bg-zinc-100 transition" title="Stoppen">
                        <Square className="w-4 h-4 fill-current" />
                    </button>

                    {/* Progress Bar & Time */}
                    <div className="flex flex-col w-32 sm:w-48 gap-1">
                        <input
                            type="range"
                            min="0"
                            max={isFinite(duration) && duration > 0 ? duration : 100}
                            step="0.1"
                            value={isFinite(duration) && duration > 0 ? currentTime : 0}
                            onChange={handleSeek}
                            disabled={!isFinite(duration) || duration <= 0}
                            className="w-full h-1.5 bg-zinc-200 appearance-none cursor-pointer accent-zinc-900 disabled:opacity-50"
                        />
                        <div className="flex justify-between text-xs text-zinc-500 font-bold">
                            <span>{formatTime(currentTime)}</span>
                            <span>{formatTime(duration)}</span>
                        </div>
                    </div>

                    {/* Volume Control */}
                    <div className="flex items-center gap-1 group relative">
                        <button 
                            onClick={() => {
                                if (!audioRef.current) return;
                                const newVol = volume === 0 ? 1 : 0;
                                audioRef.current.volume = newVol;
                                setVolume(newVol);
                            }}
                            className="text-zinc-600 hover:text-zinc-900 transition-colors p-1 hover:bg-zinc-100"
                            title={volume === 0 ? "Stummschaltung aufheben" : "Stummschalten"}
                        >
                            {volume === 0 ? <VolumeX className="w-4 h-4" /> : volume < 0.5 ? <Volume1 className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                        </button>
                        <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={volume}
                            onChange={handleVolumeChange}
                            className="w-16 h-1.5 bg-zinc-200 appearance-none cursor-pointer accent-zinc-900"
                            title={`Lautstärke: ${Math.round(volume * 100)}%`}
                        />
                    </div>
                </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={handleExportPDF} disabled={isExporting} className={toolBtn}>
              {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} PDF
            </button>
            <button onClick={copyToClipboard} className={toolBtn}>
              <Copy className="w-4 h-4" /> Kopieren
            </button>
            <button onClick={handleMailTo} className={toolBtn}>
              <Share2 className="w-4 h-4" /> E-Mail
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div ref={contentRef} className="bg-paper">
        {/* Hero Section */}
        <div className="px-4 sm:px-8 pt-10 pb-10">
            <h1 className="editorial-headline font-bold text-4xl sm:text-5xl md:text-6xl text-zinc-900 leading-[1.05] text-balance hyphens-auto break-words">
              {report.title}
            </h1>
            <p className="editorial-text text-lg md:text-xl leading-relaxed text-zinc-700 mt-6 max-w-[65ch]">
              {report.intro}
            </p>
        </div>

        <QualitySummary quality={report.quality} />

        <div className="px-4 sm:px-8 pb-12">
          <div className="space-y-16">
            {/* Main News Items */}
            <section>
              {hasSelection && (
                <div className="border-b border-zinc-300 pb-3 mb-8">
                  <h2 className="editorial-headline font-bold text-3xl">Das Wichtigste</h2>
                  <p className="text-sm text-zinc-600 mt-1">{topItems.length} von {report.items.length} Meldungen</p>
                </div>
              )}
              <div>
                {topItems.map(renderItem)}
              </div>

              {moreItems.length > 0 && (
                <div className="mt-16">
                  <button
                    onClick={() => setShowMore(v => !v)}
                    className="w-full flex items-center justify-between gap-4 border border-zinc-500 px-5 py-4 text-left hover:bg-zinc-50 transition-colors"
                    aria-expanded={showMore}
                  >
                    <span className="text-xs font-bold text-zinc-900">Weitere Meldungen ({moreItems.length})</span>
                    <span className="text-xs text-zinc-500">{showMore ? 'Einklappen' : 'Anzeigen'}</span>
                  </button>
                  {showMore && <div className="mt-8">{moreItems.map(renderItem)}</div>}
                </div>
              )}

              {unprovenItems.length > 0 && (
                <div className="mt-6">
                  <button
                    onClick={() => setShowUnproven(v => !v)}
                    className="w-full flex items-center justify-between gap-4 border border-red-200 bg-red-50 px-5 py-4 text-left hover:bg-red-100 transition-colors"
                    aria-expanded={showUnproven}
                  >
                    <span className="text-xs font-bold text-red-700">Unbelegt – nicht ungeprüft verwenden ({unprovenItems.length})</span>
                    <span className="text-xs text-red-700">{showUnproven ? 'Einklappen' : 'Anzeigen'}</span>
                  </button>
                  {showUnproven && <div className="mt-8">{unprovenItems.map(renderItem)}</div>}
                </div>
              )}
              <div>
              </div>
            </section>

            {/* Strategic Action Steps */}
            {report.actionSteps.length > 0 && (
              <section className="bg-zinc-100 p-5 sm:p-8 mt-14">
                <h2 className="text-3xl editorial-headline font-bold text-zinc-900 mb-6">
                  Impulse für Schulleitung & IT
                </h2>
                <ul className="space-y-5">
                  {report.actionSteps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-4">
                      <span className="flex-shrink-0 w-8 h-8 bg-accent text-white flex items-center justify-center font-bold text-sm rounded-full">
                        {idx + 1}
                      </span>
                      <span className="editorial-text text-lg text-zinc-800 leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
        
        <div className="mt-12 pt-8 border-t border-zinc-200 flex flex-col items-center gap-2 pb-8">
           <div className="text-zinc-500 text-xs font-bold">
            AI Scout, Recherche für Bildung und Führung
          </div>
          <div className="text-zinc-500 text-xs text-center max-w-lg">
            Jeder Eintrag wird mit den Treffern der Websuche abgeglichen. „Belegt“ heißt: Die Suche stützt den Eintrag. Es ersetzt nicht den eigenen Blick in die Quelle, bevor etwas weitergegeben wird.
          </div>
        </div>
      </div>
    </div>
  );
};