import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { baueGraph, ZUSTAENDE, type Zustand } from '../core/graph.ts';
import { kranz, nurTeils } from '../core/kranz.ts';
import { type Besonders, liste, type Listenfilter, themen } from '../core/liste.ts';
import { sicht } from '../core/bereiche.ts';
import { darstellungFuer, einheitVon } from '../subjects/darstellungen.ts';
import { zusammenfuehrbar } from '../core/eigen.ts';
import { EigenerEintrag, NEU } from './Eigenes.tsx';
import { Eintragsseite, wann, ZUSTANDSNAMEN } from './Eintragsseite.tsx';
import type { Lager } from './lager.ts';
import { Bildchen, Knotenbild, mehrzahl, Stufe, STUFENTEXT, Wahlfeld, ZustandZeichen } from './teile.tsx';

const ausUrl = () => new URLSearchParams(location.search).get('eintrag') ?? undefined;
const BESONDERS: Record<Besonders, string> = { schwierig: 'schwierig', gemeldet: 'von mir gemeldet', geaendert: 'mit eigener Notiz oder Antwort', eigen: 'selbst angelegt' };
/** Suche und Auswahl bleiben, bis das Fenster geschlossen wird, auch nach einem Abstecher in den Graphen. */
const ABLAGE = 'engram-liste';
const lies = (fach: string): { f?: Listenfilter; viele?: number; oben?: number } => { try { return (JSON.parse(sessionStorage.getItem(ABLAGE) ?? '{}') as Record<string, object>)[fach] ?? {}; } catch { return {}; } };
const merke = (fach: string, x: object) => { try { sessionStorage.setItem(ABLAGE, JSON.stringify({ [fach]: x })); } catch { /* nur bis zum Verlassen */ } };
/** Öffnet die Liste beim nächsten Mal mit dieser Auswahl. */
export const waehleVor = (fach: string, f: Listenfilter): void => merke(fach, { f });
/** So viele Zeilen kommen auf einmal dazu. */
const PORTION = 120;

/** Alle lernbaren Einträge eines Fachs mit Suche und Auswahl, daneben die Seite des gewählten Eintrags. */
export function Liste({ lager, ueben, imGraph }: { lager: Lager; ueben: (f: Listenfilter) => void; imGraph: (id: string) => void }) {
  const lage = lager.lage(), { inhalt, stand, lerntag } = lage, bereiche = lager.planbereiche(), d = darstellungFuer(inhalt.fach.id);
  const alt = useMemo(() => lies(inhalt.fach.id), []);
  const [f, setF] = useState<Listenfilter>(alt.f ?? {}), [viele, setViele] = useState(alt.viele ?? PORTION), [auf, setAuf] = useState(false);
  const [offen, setGewaehlt] = useState<string | undefined>(() => { const u = ausUrl(); return u && (u === NEU || inhalt.eintrag(inhalt.verweise.get(u) ?? u)) ? u : undefined; });
  // Ein zusammengeführter eigener Eintrag führt zu dem im Kartensatz
  const gewaehlt = offen && (inhalt.verweise.get(offen) ?? offen);
  const feld = useRef<HTMLInputElement>(null), rollt = useRef<HTMLDivElement>(null), ende = useRef<HTMLDivElement>(null);
  const paare = [...stand.paare.values()].filter((p) => p.aktivSeit && !p.beendet).map((p) => p.schluessel).join();
  const graph = useMemo(() => baueGraph(inhalt, stand), [inhalt, paare]);
  const zeilen = liste(inhalt, stand, lerntag, f, lager.gemeldet()), blick = sicht(lage, f.bereich), gefiltert = Object.values(f).some(Boolean);
  const auchDa = useMemo(() => zusammenfuehrbar(inhalt), [inhalt]);
  /** Gesetzte Auswahlfelder, für den Knopf, der sie am Handy ausklappt. */
  const gewaehlte = [f.bereich, f.zustand, f.gruppe, f.art, f.besonders, f.nach].filter(Boolean).length;
  const themaVon = (id: string) => { const b = inhalt.beziehungenVon(id).find((x) => x.von === id && inhalt.rolle(x.nach) === 'gruppe'); return b && inhalt.eintrag(b.nach)?.titel; };
  const gruppen = useMemo(() => themen(blick.inhalt, []), [blick.inhalt]);
  const einheit = einheitVon(blick.inhalt, f.art);
  const arten = inhalt.fach.arten.filter((a) => a.faehigkeiten.length);
  // Ohne Auswahl tragen die Spalten die Richtungen der ersten Art; was andere Richtungen hat, nennt sie in der Zeile
  const kopfart = f.art ?? (f.bereich ? undefined : arten[0]?.art);
  const richtungen = Object.keys(d.faehigkeiten).filter((r) => arten.some((a) => (!kopfart || a.art === kopfart) && a.faehigkeiten.some((x) => x.id === r)) && (!f.bereich || blick.inhalt.regeln.faehigkeiten.some((x) => x.faehigkeit === r)));
  const sichere = () => merke(inhalt.fach.id, { f, viele, oben: rollt.current?.scrollTop });
  useLayoutEffect(() => { if (alt.oben) rollt.current?.scrollTo(0, alt.oben); }, []);
  useEffect(sichere, [f, viele]);
  const setze = (x: Listenfilter) => { setF({ ...f, ...x }); setViele(PORTION); rollt.current?.scrollTo(0, 0); };
  // Die offene Zeile steht immer mit in der Liste, auch wenn der Eintrag über eine Adresse kam
  useLayoutEffect(() => {
    const i = gewaehlt ? zeilen.findIndex(({ e }) => e.id === gewaehlt) : -1;
    if (i >= viele) setViele(i + PORTION);
    else if (i >= 0) rollt.current?.querySelector(`[data-id="${CSS.escape(gewaehlt!)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [gewaehlt, viele]);
  const oeffne = (id?: string, ersetze = false) => {
    // Der eigene Schritt im Verlauf wird zurückgenommen, sonst führte „Zurück“ später mehrmals ins Leere
    const von = history.state as { liste?: boolean; fokus?: boolean } | null;
    if (!id && (von?.liste || von?.fokus)) return history.back();
    if (id) fokus.current = id;
    setGewaehlt(id);
    const ziel = id ? `/woerter?eintrag=${encodeURIComponent(id)}` : '/woerter';
    // Von Eintrag zu Eintrag bleibt es ein Schritt, damit „Zurück“ zur Liste führt
    if (location.pathname + location.search !== ziel) history[id && !ersetze && (!gewaehlt || gewaehlt === NEU) ? 'pushState' : 'replaceState'](id && (!gewaehlt || von?.liste) ? { liste: true } : id && von?.fokus ? von : null, '', ziel);
  };
  // Mit der Seite geht der Fokus auf, mit dem Schließen zurück in die Zeile
  const fokus = useRef<string>(undefined), seite = useRef<HTMLElement>(null);
  useEffect(() => { if ((history.state as { fokus?: boolean } | null)?.fokus) seite.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (!fokus.current) return; if (gewaehlt === NEU) return; if (gewaehlt) seite.current?.focus({ preventScroll: true }); else rollt.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(fokus.current)}"]`)?.focus({ preventScroll: true }); }, [!gewaehlt, gewaehlt === NEU]);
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
  return (
    <section class={`liste${gewaehlt ? ' offen' : ''}${f.nach ? ' termine' : ''}`} aria-label={d.einheit[1]}>
      <div class="lkopf">
        <div class={`lwahl${auf ? ' auf' : ''}`}>
          <div class="gsuche">
            <Bildchen n="suche" g={16} />
            <input ref={feld} type="search" value={f.text ?? ''} placeholder="Suchen" aria-label="In der Liste suchen" autocomplete="off" autocapitalize="off" spellcheck={false}
              onInput={(e) => setze({ text: e.currentTarget.value || undefined })}
              onKeyDown={(e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') { setze({ text: undefined }); e.currentTarget.blur(); } else if (e.key === 'Enter' && zeilen[0]) { e.currentTarget.blur(); oeffne(zeilen[0].e.id); } }} />
            {!f.text && <kbd>/</kbd>}
          </div>
          <button type="button" class="kn filterkn" aria-expanded={auf} onClick={() => setAuf(!auf)}><Bildchen n="einstellungen" g={16} />Filter{gewaehlte > 0 && <span class="zahlchen">{gewaehlte}</span>}</button>
          {bereiche.length > 0 && <Wahlfeld name="Alle Bereiche" wert={f.bereich} werte={bereiche.map((b) => [b.id, b.name])} nimm={(w) => setze({ bereich: w, gruppe: undefined })} />}
          <Wahlfeld name="Jeder Lernstand" wert={f.zustand} werte={ZUSTAENDE.map((z) => [z, ZUSTANDSNAMEN[z]])} nimm={(w) => setze({ zustand: w as Zustand | undefined })} />
          {gruppen.length > 0 && <Wahlfeld name="Alle Themen" wert={f.gruppe} werte={gruppen.map((g) => [g.id, g.titel ?? ''])} nimm={(w) => setze({ gruppe: w })} />}
          {arten.length > 1 && <Wahlfeld name="Alle Arten" wert={f.art} werte={arten.map((a) => [a.art, d.arten[a.art] ?? a.art])} nimm={(w) => setze({ art: w })} />}
          <Wahlfeld name="Alle Merkmale" wert={f.besonders} werte={Object.entries(BESONDERS)} nimm={(w) => setze({ besonders: w as Besonders | undefined })} />
          <button type="button" class="kn lneu" aria-label={`${d.eigenes ?? 'Eigener Eintrag'} anlegen`} title={`${d.eigenes ?? 'Eigener Eintrag'} anlegen`} onClick={() => oeffne(NEU)}><Bildchen n="plus" g={15} /><span>{d.eigenes ?? 'Eigener Eintrag'}</span></button>
        </div>
        {auchDa.length > 0 && <p class="lauch">Steht jetzt auch im Kartensatz: {auchDa.map(({ eigen }, i) => <>{i > 0 && ', '}<button type="button" class="link" lang={d.kurz(eigen.id, lage).lang} onClick={() => oeffne(eigen.id)}>{eigen.titel}</button></>)}</p>}
        <p class="lzahl" role="status">{zeilen.length} {f.text || f.bereich || f.art || f.gruppe || f.zustand || f.besonders ? 'Treffer' : mehrzahl(zeilen.length, einheit)}{gefiltert && <> <button type="button" class="link" onClick={() => { setF({}); setViele(PORTION); }}>Auswahl aufheben</button></>}{zeilen.length > 0 && <> <button type="button" class="link" onClick={() => { const { nach: _, ...filter } = f; sichere(); ueben(filter); }}>{gefiltert ? 'Diese üben' : 'Frei üben'}</button></>}<Wahlfeld name={f.text ? 'Beste Treffer zuerst' : 'Lernreihenfolge'} wert={f.nach} werte={[['termin', 'Was bald dran ist']]} nimm={(w) => setze({ nach: w as 'termin' | undefined })} /></p>
      </div>
      <div class="lrollt" ref={rollt} onScrollEnd={sichere}>
        {zeilen.length > 0 && <div class="lspalten"><span /><button type="button" aria-pressed={!f.nach} title="In Lernreihenfolge" onClick={() => setze({ nach: undefined })}>{einheit[0]}</button><span>Bedeutung</span><span class="lart">Art und Thema</span><span class="lricht">{richtungen.map((r) => <span key={r} title={d.faehigkeiten[r]}>{d.faehigkeitenKurz?.[r] ?? d.faehigkeiten[r]}</span>)}</span><span class="lstand"><button type="button" aria-pressed={f.nach === 'termin'} title="Was bald dran ist" onClick={() => setze({ nach: 'termin' })}>Nächster Termin<Bildchen n="auf" g={13} /></button><span class="lz">Lernstand</span></span></div>}
        <ul>
          {zeilen.slice(0, viele).map(({ e, zustand: z, faellig }, i) => {
            const abschnitt = f.nach || f.text ? undefined : d.abschnitt?.(e), davor = i ? d.abschnitt?.(zeilen[i - 1]!.e) : undefined;
            const k = d.kurz(e.id, lage), teile = kranz(blick.inhalt, blick.stand, e), teils = nurTeils(z, teile);
            return (<>
              {abschnitt !== davor && abschnitt && <li key={abschnitt} class="labschnitt"><h2>{abschnitt}</h2></li>}
              <li key={e.id}><button type="button" data-id={e.id} aria-current={e.id === gewaehlt ? 'true' : undefined} onClick={() => oeffne(e.id)}>
                <Knotenbild klasse={k.klasse} teile={teile} z={z} />
                <span class="lwort"><span class="wort1" lang={k.lang}>{k.titel}</span>{k.neben && <span lang={k.lang}>{k.neben}</span>}</span>
                <span class="ltext">{k.text}</span>
                <span class="lart">{[d.angaben(e.id, lage).marken[0], themaVon(e.id) ?? (typeof e.bereich === 'string' ? e.bereich : undefined)].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ')}</span>
                <span class="lricht">{!teile.some((t) => richtungen.includes(t.faehigkeit)) ? teile.map((t) => <span key={t.faehigkeit} class="eigene" title={`${d.faehigkeiten[t.faehigkeit]}: ${STUFENTEXT[t.stufe]}`}><small>{d.faehigkeiten[t.faehigkeit]}</small><Stufe n={t.stufe} /></span>) : richtungen.map((r) => { const t = teile.find((x) => x.faehigkeit === r); return <span key={r} title={t ? `${d.faehigkeiten[r]}: ${STUFENTEXT[t.stufe]}` : 'Wird hier nicht geübt'}>{t ? <Stufe n={t.stufe} /> : <i class="ohne">–</i>}</span>; })}</span>
                <span class="lstand">{faellig && <small class={faellig <= lerntag ? 'jetzt' : undefined}>{wann(faellig, lerntag)}</small>}<span class={`lz${z === 'gefestigt' || z === 'neu' ? '' : ' offen'}`}><ZustandZeichen z={z} teils={teils} /><span title={teils ? `„${d.faehigkeiten[inhalt.leitend(e) ?? ''] ?? ''}“ sitzt, eine andere Richtung noch nicht` : undefined}>{teils && 'teils '}{ZUSTANDSNAMEN[z]}</span></span></span>
              </button></li>
            </>);
          })}
        </ul>
        {!zeilen.length && <div class="lleer"><p>{f.text && Object.keys(f).some((k) => k !== 'text' && k !== 'nach' && f[k as keyof Listenfilter]) ? 'Mit dieser Auswahl nichts gefunden' : 'Nichts gefunden'}</p>{f.text && <button type="button" class="kn" onClick={() => oeffne(NEU)}><Bildchen n="plus" g={15} />„{f.text}“ selbst anlegen</button>}</div>}
        {viele < zeilen.length && <div ref={ende} />}
      </div>
      {gewaehlt === NEU && <aside class="gtafel" aria-label={d.eigenes ?? 'Eigener Eintrag'} ref={seite} tabIndex={-1}><EigenerEintrag lager={lager} text={zeilen.length ? undefined : f.text} fertig={(id) => oeffne(id, true)} abbrechen={() => oeffne(undefined)} oeffne={oeffne} /></aside>}
      {gewaehlt && inhalt.eintrag(gewaehlt) && <aside class="gtafel" aria-label="Eintrag" ref={seite} tabIndex={-1}><Eintragsseite lager={lager} graph={graph} id={gewaehlt} oeffne={oeffne} schliesse={() => oeffne(undefined)} imGraph={(id) => { sichere(); imGraph(id); }} /></aside>}
    </section>
  );
}
