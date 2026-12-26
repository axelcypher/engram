import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { baueGraph, ZUSTAENDE, type Zustand } from '../core/graph.ts';
import { type Besonders, liste, type Listenfilter } from '../core/liste.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { Eintragsseite, wann, ZUSTANDSNAMEN } from './Eintragsseite.tsx';
import type { Lager } from './lager.ts';
import { mehrzahl, ZustandZeichen } from './teile.tsx';

const ausUrl = () => new URLSearchParams(location.search).get('eintrag') ?? undefined;
const BESONDERS: Record<Besonders, string> = { schwierig: 'schwierig', gemeldet: 'von mir gemeldet', geaendert: 'mit eigener Notiz oder Antwort' };
/** Suche und Auswahl bleiben, bis das Fenster geschlossen wird, auch nach einem Abstecher in den Graphen. */
const ABLAGE = 'engram-liste';
const lies = (fach: string): { f?: Listenfilter; viele?: number; oben?: number } => { try { return (JSON.parse(sessionStorage.getItem(ABLAGE) ?? '{}') as Record<string, object>)[fach] ?? {}; } catch { return {}; } };
const merke = (fach: string, x: object) => { try { sessionStorage.setItem(ABLAGE, JSON.stringify({ [fach]: x })); } catch { /* nur bis zum Verlassen */ } };
/** So viele Zeilen kommen auf einmal dazu. */
const PORTION = 120;

/** Alle lernbaren Einträge eines Fachs mit Suche und Auswahl, daneben die Seite des gewählten Eintrags. */
export function Liste({ lager, imGraph }: { lager: Lager; imGraph: (id: string) => void }) {
  const lage = lager.lage(), { inhalt, stand, lerntag } = lage, d = darstellungFuer(inhalt.fach.id);
  const alt = useMemo(() => lies(inhalt.fach.id), []);
  const [f, setF] = useState<Listenfilter>(alt.f ?? {}), [viele, setViele] = useState(alt.viele ?? PORTION);
  const [gewaehlt, setGewaehlt] = useState<string | undefined>(() => { const u = ausUrl(); return u && inhalt.eintrag(u) ? u : undefined; });
  const feld = useRef<HTMLInputElement>(null), rollt = useRef<HTMLDivElement>(null), ende = useRef<HTMLDivElement>(null);
  const paare = [...stand.paare.values()].filter((p) => p.aktivSeit && !p.beendet).map((p) => p.schluessel).join();
  const graph = useMemo(() => baueGraph(inhalt, stand), [inhalt, paare]);
  const zeilen = liste(inhalt, stand, lerntag, f, lager.gemeldet()), gefiltert = Object.values(f).some(Boolean);
  const gruppen = useMemo(() => [...inhalt.eintraege.values()].filter((e) => !e.entfallen && inhalt.rolle(e.id) === 'gruppe').sort((a, b) => (a.titel ?? '').localeCompare(b.titel ?? '', 'de')), [inhalt]);
  const arten = inhalt.fach.arten.filter((a) => a.faehigkeiten.length);
  const sichere = () => merke(inhalt.fach.id, { f, viele, oben: rollt.current?.scrollTop });
  useLayoutEffect(() => { if (alt.oben) rollt.current?.scrollTo(0, alt.oben); }, []);
  useEffect(sichere, [f, viele]);
  const setze = (x: Listenfilter) => { setF({ ...f, ...x }); setViele(PORTION); rollt.current?.scrollTo(0, 0); };
  const oeffne = (id?: string) => {
    // Der eigene Schritt im Verlauf wird zurückgenommen, sonst führte „Zurück“ später mehrmals ins Leere
    if (!id && (history.state as { liste?: boolean } | null)?.liste) return history.back();
    if (id) fokus.current = id;
    setGewaehlt(id);
    const ziel = id ? `/woerter?eintrag=${encodeURIComponent(id)}` : '/woerter';
    // Von Eintrag zu Eintrag bleibt es ein Schritt, damit „Zurück“ zur Liste führt
    if (location.pathname + location.search !== ziel) history[id && !gewaehlt ? 'pushState' : 'replaceState'](id && (!gewaehlt || (history.state as { liste?: boolean } | null)?.liste) ? { liste: true } : null, '', ziel);
  };
  // Mit der Seite geht der Fokus auf, mit dem Schließen zurück in die Zeile
  const fokus = useRef<string>(undefined), seite = useRef<HTMLElement>(null);
  useEffect(() => { if (!fokus.current) return; if (gewaehlt) seite.current?.focus({ preventScroll: true }); else rollt.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(fokus.current)}"]`)?.focus({ preventScroll: true }); }, [!gewaehlt]);
  useEffect(() => {
    const p = () => { if (location.pathname === '/woerter') setGewaehlt(ausUrl()); };
    const t = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, select, textarea, form') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); feld.current?.focus(); } else if (e.key === 'Escape' && gewaehlt) oeffne(undefined);
    };
    addEventListener('popstate', p);
    document.addEventListener('keydown', t);
    return () => { removeEventListener('popstate', p); document.removeEventListener('keydown', t); };
  });
  useEffect(() => {
    const b = new IntersectionObserver(([x]) => { if (x?.isIntersecting) setViele((n) => n + PORTION); }, { root: rollt.current, rootMargin: '600px' });
    if (ende.current) b.observe(ende.current);
    return () => b.disconnect();
  }, [viele < zeilen.length, viele]);
  const auswahl = (name: string, wert: string | undefined, werte: [string, string][], nimm: (w: string | undefined) => void, alle = 'alle') => (
    <label><span>{name}</span><select value={wert ?? ''} class={wert ? 'an' : ''} onChange={(e) => nimm(e.currentTarget.value || undefined)}><option value="">{alle}</option>{werte.map(([w, t]) => <option key={w} value={w}>{t}</option>)}</select></label>
  );
  return (
    <section class={`liste${gewaehlt ? ' offen' : ''}${f.nach ? ' termine' : ''}`} aria-label={d.einheit[1]}>
      <div class="lkopf">
        <div class="gsuche">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5" /><path d="M12 12l4 4" /></svg>
          <input ref={feld} type="search" value={f.text ?? ''} placeholder="Suchen" aria-label="In der Liste suchen" autocomplete="off" autocapitalize="off" spellcheck={false}
            onInput={(e) => setze({ text: e.currentTarget.value || undefined })}
            onKeyDown={(e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { setze({ text: undefined }); e.currentTarget.blur(); } else if (e.key === 'Enter' && zeilen[0]) { e.currentTarget.blur(); oeffne(zeilen[0].e.id); } }} />
        </div>
        <div class="lwahl">
          {auswahl('Lernstand', f.zustand, ZUSTAENDE.map((z) => [z, ZUSTANDSNAMEN[z]]), (w) => setze({ zustand: w as Zustand | undefined }))}
          {gruppen.length > 0 && auswahl('Thema', f.gruppe, gruppen.map((g) => [g.id, g.titel ?? '']), (w) => setze({ gruppe: w }))}
          {arten.length > 1 && auswahl('Art', f.art, arten.map((a) => [a.art, d.arten[a.art] ?? a.art]), (w) => setze({ art: w }))}
          {auswahl('Nur', f.besonders, Object.entries(BESONDERS), (w) => setze({ besonders: w as Besonders | undefined }))}
          {auswahl('Zuerst', f.nach, [['termin', 'was bald dran ist']], (w) => setze({ nach: w as 'termin' | undefined }), f.text ? 'beste Treffer' : 'Lernreihenfolge')}
        </div>
        <p class="lzahl" role="status">{zeilen.length} {f.text || f.art || f.gruppe || f.zustand || f.besonders ? 'Treffer' : mehrzahl(zeilen.length, d.einheit)}{gefiltert && <> <button type="button" class="link" onClick={() => { setF({}); setViele(PORTION); }}>Auswahl aufheben</button></>}</p>
      </div>
      <div class="lrollt" ref={rollt} onScrollEnd={sichere}>
        <ul>
          {zeilen.slice(0, viele).map(({ e, zustand: z, faellig }) => {
            const k = d.kurz(e.id, lage);
            return (
              <li key={e.id}><button type="button" data-id={e.id} aria-current={e.id === gewaehlt ? 'true' : undefined} onClick={() => oeffne(e.id)}>
                <span class="lwort"><span class={`tag ${k.klasse}`} lang={k.lang}>{k.titel}</span>{k.neben && <span lang={k.lang}>{k.neben}</span>}</span>
                <span class="ltext">{k.text}</span>
                <span class="lstand">{faellig && <small>{wann(faellig, lerntag)}</small>}<ZustandZeichen z={z} name /></span>
              </button></li>
            );
          })}
        </ul>
        {!zeilen.length && <p class="lleer">Nichts gefunden</p>}
        {viele < zeilen.length && <div ref={ende} />}
      </div>
      {gewaehlt && inhalt.eintrag(gewaehlt) && <aside class="gtafel" aria-label="Eintrag" ref={seite} tabIndex={-1}><Eintragsseite lager={lager} graph={graph} id={gewaehlt} oeffne={oeffne} schliesse={() => oeffne(undefined)} imGraph={(id) => { sichere(); imGraph(id); }} /></aside>}
    </section>
  );
}
