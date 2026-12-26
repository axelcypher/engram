import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ausschnitt, baueGraph, einstieg, type Filter, ganzer, linienUm, suche, ZUSTAENDE, type Zustand, zustand } from '../core/graph.ts';
import { neueEintraege } from '../core/sitzung.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { Eintragsseite, ZUSTANDSNAMEN } from './Eintragsseite.tsx';
import { Graphbild, type Knotenangabe } from './graphbild.ts';
import type { Lager } from './lager.ts';
import { mehrzahl, ZustandZeichen } from './teile.tsx';

const ABLAGE = 'engram-graph';
/** Nur was vom Fach abweicht, damit neue Linienarten nicht ausgeschaltet ankommen. */
const lies = (fach: string): Record<string, boolean> => { try { return (JSON.parse(localStorage.getItem(ABLAGE) ?? '{}') as Record<string, Record<string, boolean>>)[fach] ?? {}; } catch { return {}; } };
const merke = (fach: string, an: Record<string, boolean>) => { try { localStorage.setItem(ABLAGE, JSON.stringify({ ...(JSON.parse(localStorage.getItem(ABLAGE) ?? '{}') as object), [fach]: an })); } catch { /* nur für diese Sitzung */ } };
const ausUrl = () => new URLSearchParams(location.search).get('eintrag') ?? undefined;
const NAECHSTE = 6, WENIG = 8;

const lupe = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'aria-hidden': true } as const;

/**
 * Der Graph eines Fachs, ganz oder als Ausschnitt um einen Eintrag, daneben die Seite des gewählten Eintrags
 * oder die Übersicht mit Schaltern. Aus der Lernsitzung geöffnet, bekommt er `start` und lässt die Adresse in Ruhe.
 */
export function Graph({ lager, dunkel, start, zurueck }: { lager: Lager; dunkel: boolean; start?: string; zurueck?: () => void }) {
  const lage = lager.lage(), { inhalt, stand, lerntag } = lage, fach = inhalt.fach.id, d = darstellungFuer(fach);
  const paare = [...stand.paare.values()].filter((p) => p.aktivSeit && !p.beendet).map((p) => p.schluessel).join();
  const graph = useMemo(() => baueGraph(inhalt, stand), [inhalt, paare]);
  const [linien, setLinien] = useState<ReadonlySet<string>>(() => { const a = lies(fach); return new Set(graph.linien.filter((l) => a[l.id] ?? l.an).map((l) => l.id)); });
  const klein = useMemo(() => matchMedia('(max-width: 720px)').matches, []);
  const erster = useMemo(() => { const u = start ?? ausUrl(); return u && inhalt.eintrag(u) ? u : klein ? einstieg(graph, inhalt, stand, linien) : undefined; }, []);
  const [gewaehlt, setGewaehlt] = useState<string | undefined>(erster);
  const [mitte, setMitte] = useState<string | undefined>(erster);
  const [tafel, setTafel] = useState(true);
  const [filter, setFilter] = useState<Omit<Filter, 'linien'>>({});
  const [text, setText] = useState('');
  const [treffer, setTreffer] = useState(0);
  const buehne = useRef<HTMLDivElement>(null), bild = useRef<Graphbild>(undefined), spitze = useRef<HTMLDivElement>(null), feld = useRef<HTMLInputElement>(null);
  const waehle = useRef<(id: string | null) => void>(() => {});

  const zustaende = new Map<string, Zustand>();
  for (const e of inhalt.reihe) zustaende.set(e.id, zustand(inhalt, stand, e, lerntag)!);
  const zahl = new Map<Zustand, number>();
  for (const z of zustaende.values()) zahl.set(z, (zahl.get(z) ?? 0) + 1);
  const standText = [...zustaende.values()].map((z) => z[1] + z[2]!).join('');
  const f: Filter = { ...filter, linien }, gefiltert = !!(filter.art || filter.gruppe || filter.zustand);
  const sichtbar = useMemo(() => (mitte ? ausschnitt(graph, inhalt, mitte, linienUm(graph, mitte, linien)) : ganzer(graph, inhalt, f, zustaende)), [graph, mitte, linien, filter, mitte || !filter.zustand ? '' : standText]);
  /** Lernbare Einträge im Bild, ohne Kanji, Themen und Sätze. */
  const zuordenbar = sichtbar.knoten.filter((id) => zustaende.has(id)).length;

  const angaben = (): Knotenangabe[] => sichtbar.knoten.map((id) => {
    const k = d.kurz(id, lage), r = inhalt.rolle(id);
    const gebiet = inhalt.beziehungenVon(id).find((b) => b.von === id && inhalt.rolle(b.nach) === 'gruppe')?.nach;
    return { id, gebiet: r === 'gruppe' ? { id, name: k.titel } : gebiet && !filter.gruppe ? { id: gebiet, name: inhalt.eintrag(gebiet)?.titel ?? '' } : undefined, klasse: k.klasse, titel: k.titel, text: k.text, lang: k.lang, zustand: zustaende.get(id), form: r === 'gruppe' ? 'gruppe' : r === 'kontext' ? 'kontext' : r ? 'zeichen' : 'eintrag' };
  });

  useLayoutEffect(() => {
    const b = new Graphbild(buehne.current!, {
      waehle: (id) => waehle.current(id),
      zeige: (id, x, y) => {
        const t = spitze.current!;
        const l = lager.lage(), e = id ? l.inhalt.eintrag(id) : undefined;
        t.hidden = !e;
        if (!id || !e) return;
        const k = d.kurz(id, l), z = zustand(l.inhalt, l.stand, e, l.lerntag);
        t.replaceChildren(...[k.titel, k.neben, k.text, z && ZUSTANDSNAMEN[z]].filter(Boolean).map((s, i) => { const p = document.createElement(i ? 'span' : 'b'); p.textContent = s!; if (s === k.titel || s === k.neben) p.lang = k.lang ?? ''; return p; }));
        const B = buehne.current!;
        t.style.left = `${Math.max(8, Math.min(x + 16, B.clientWidth - t.offsetWidth - 8))}px`;
        t.style.top = `${y + 18 + t.offsetHeight > B.clientHeight ? y - t.offsetHeight - 14 : y + 18}px`;
      },
    });
    bild.current = b;
    // Damit „Zurück“ hierher führt und nicht in den ganzen Graphen
    if (!start && erster && !ausUrl()) history.replaceState(null, '', `/graph?eintrag=${encodeURIComponent(erster)}`);
    return () => b.schliesse();
  }, []);
  useLayoutEffect(() => bild.current!.liesFarben(), [dunkel]);
  // Eine Einstellung am Eintrag baut den Inhalt neu, ändert aber meist nichts an der Anordnung.
  const gezeigt = useRef('');
  useLayoutEffect(() => {
    const s = [mitte, ...sichtbar.knoten, ...sichtbar.kanten.map((k) => `${k.art.id}|${k.a}|${k.b}`)].join();
    if (s !== gezeigt.current) { gezeigt.current = s; bild.current!.setze(angaben(), sichtbar.kanten, mitte); }
    bild.current!.waehle(gewaehlt);
  }, [sichtbar]);
  useLayoutEffect(() => bild.current!.erneuere(angaben()), [standText, inhalt]);

  const adresse = (id?: string) => { if (!start && (ausUrl() ?? '') !== (id ?? '')) history.pushState(null, '', id ? `/graph?eintrag=${encodeURIComponent(id)}` : '/graph'); };
  /** Im Ausschnitt wandert die Mitte mit, im ganzen Graphen wird nur hervorgehoben. */
  const oeffne = (id: string | undefined, merken = true) => {
    setGewaehlt(id);
    if (id) setTafel(true);
    if (merken) adresse(id);
    if (id && (mitte || !bild.current!.gibt(id))) setMitte(id);
    else bild.current!.waehle(id, !!id);
  };
  waehle.current = (id) => { if (id) { setGewaehlt(id); setTafel(true); adresse(id); if (mitte && id !== mitte) setMitte(id); else bild.current!.waehle(id); } else if (!mitte && gewaehlt) oeffne(undefined); };
  useEffect(() => {
    if (start) return;
    const g = () => { if (location.pathname !== '/graph') return; const id = ausUrl(); if (id && !inhalt.eintrag(id)) return; setGewaehlt(id); if (id && (mitte || !bild.current!.gibt(id))) setMitte(id); else { if (!id) setMitte(undefined); bild.current!.waehle(id, !!id); } };
    addEventListener('popstate', g);
    return () => removeEventListener('popstate', g);
  }, [mitte, inhalt]);

  const gegangen = useRef(false);
  const geh = () => { if (!gegangen.current) { gegangen.current = true; zurueck!(); } };
  const schalte = (id: string) => {
    const n = new Set(linien), an = !n.has(id);
    const setze = (x: string) => { if (an) n.add(x); else n.delete(x); };
    setze(id);
    for (const l of graph.linien) if (l.mit && (an ? l.id === id : l.mit === id)) setze(an ? l.mit : l.id);
    setLinien(n);
    merke(fach, Object.fromEntries(graph.linien.filter((l) => l.an !== n.has(l.id)).map((l) => [l.id, n.has(l.id)])));
  };
  const setzeFilter = (x: Omit<Filter, 'linien'>) => { setFilter({ ...filter, ...x }); setMitte(undefined); };
  const gefunden = useMemo(() => suche(inhalt, text), [text, inhalt]);
  const nimm = (id?: string) => { if (!id) return; setText(''); feld.current?.blur(); oeffne(id); };
  const jeLinie = useMemo(() => { const m = new Map<string, number>(); for (const k of graph.kanten) m.set(k.art.id, (m.get(k.art.id) ?? 0) + 1); return m; }, [graph]);
  const naechste = neueEintraege(lage, NAECHSTE, []);
  const themen = useMemo(() => [...inhalt.eintraege.values()].filter((e) => !e.entfallen && inhalt.rolle(e.id) === 'gruppe').sort((a, b) => (a.titel ?? '').localeCompare(b.titel ?? '', 'de')), [inhalt]);
  const arten = inhalt.fach.arten.filter((a) => a.faehigkeiten.length);
  // Was an der Mitte hängt, aber gerade ausgeblendet ist
  const verborgen = mitte && sichtbar.knoten.length <= WENIG ? [...new Set((graph.je.get(mitte) ?? []).map((k) => k.art))].filter((l) => !linienUm(graph, mitte, linien).has(l.id)) : [];
  const seite = gewaehlt && tafel && inhalt.eintrag(gewaehlt);

  useEffect(() => {
    const t = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, select, textarea, form') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); feld.current?.focus(); } else if (e.key === '+' || e.key === '-') bild.current?.zoome(e.key === '+' ? 1.35 : 1 / 1.35);
      else if (e.key === 'Escape' && !e.repeat) { if (zurueck) geh(); else if (gewaehlt && !mitte) oeffne(undefined); }
    };
    document.addEventListener('keydown', t);
    return () => document.removeEventListener('keydown', t);
  });

  return (
    <section class="graph" aria-label="Graph">
      <div class="gleiste">
        {zurueck && <button type="button" class="leise" onClick={geh}>Zurück<span class="breit"> zur Aufgabe</span></button>}
        <div class="gsuche">
          <svg width="18" height="18" viewBox="0 0 18 18" {...lupe}><circle cx="8" cy="8" r="5" /><path d="M12 12l4 4" /></svg>
          <input ref={feld} type="search" value={text} placeholder="Suchen" aria-label="Eintrag suchen" autocomplete="off" autocapitalize="off" spellcheck={false}
            onInput={(e) => { setText(e.currentTarget.value); setTreffer(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setTreffer((treffer + (e.key === 'ArrowDown' ? 1 : gefunden.length - 1)) % Math.max(1, gefunden.length)); } else if (e.key === 'Enter' && !e.isComposing) nimm(gefunden[treffer]?.id);
              else if (e.key === 'Escape') { setText(''); e.currentTarget.blur(); }
            }} />
          {text.trim() && (
            <div class="gtreffer">
              {gefunden.map((e, i) => { const k = d.kurz(e.id, lage); return <button key={e.id} type="button" class={i === treffer ? 'an' : ''} onClick={() => nimm(e.id)}><span class={`tag ${k.klasse}`} lang={k.lang}>{k.titel}</span>{k.neben && <span lang={k.lang}>{k.neben}</span>}<span>{k.text}</span></button>; })}
              {!gefunden.length && <p>Nichts gefunden</p>}
            </div>
          )}
        </div>
        <div class="gwechsel" role="group" aria-label="Ausschnitt">
          <button type="button" aria-pressed={!mitte} onClick={() => { if (!mitte) return; setMitte(undefined); oeffne(undefined); }}>Alles</button>
          <button type="button" aria-pressed={!!mitte} onClick={() => { const id = gewaehlt ?? einstieg(graph, inhalt, stand, linien); if (id) { setGewaehlt(id); setMitte(id); setTafel(true); adresse(id); } }}>Umgebung</button>
        </div>
      </div>
      <div class="gfeld">
      <div class="gbuehne" ref={buehne}>
        <canvas /><canvas /><canvas aria-label={mitte ? `Umgebung von ${inhalt.eintrag(mitte)?.titel ?? ''}` : 'Alle Verbindungen'} role="img" />
        <div class="gspitze" ref={spitze} hidden />
        {!sichtbar.knoten.length && <p class="gleer">Mit dieser Auswahl ist nichts zu sehen.</p>}
        <p class="gzahl">{!mitte && !gefiltert && zuordenbar < inhalt.reihe.length ? `${zuordenbar} von ${inhalt.reihe.length} Einträgen` : `${sichtbar.knoten.length} ${mehrzahl(sichtbar.knoten.length, ['Eintrag', 'Einträge'])}`}<span>, {sichtbar.kanten.length} {mehrzahl(sichtbar.kanten.length, ['Verbindung', 'Verbindungen'])}</span></p>
        <div class="gzoom">
          <button type="button" onClick={() => bild.current!.zoome(1 / 1.35)} aria-label="Kleiner"><svg width="18" height="18" viewBox="0 0 18 18" {...lupe}><path d="M4 9h10" /></svg></button>
          <button type="button" onClick={() => bild.current!.zoome(1.35)} aria-label="Größer"><svg width="18" height="18" viewBox="0 0 18 18" {...lupe}><path d="M4 9h10M9 4v10" /></svg></button>
          <button type="button" onClick={() => bild.current!.alles()} aria-label="Alles ins Bild"><svg width="18" height="18" viewBox="0 0 18 18" {...lupe}><path d="M3 7V3h4M11 3h4v4M15 11v4h-4M7 15H3v-4" /></svg></button>
        </div>
      </div>
      {mitte && (verborgen.length > 0 || sichtbar.knoten.length === 1) && <div class="gmehr">{verborgen.length ? 'Mehr zeigen:' : 'Hier hängt nichts daran.'}{verborgen.map((l) => <button key={l.id} type="button" class="link" onClick={() => schalte(l.id)}>{l.name}</button>)}</div>}
      </div>
      <aside class="gtafel" aria-label={seite ? 'Eintrag' : 'Übersicht'}>
        {seite ? <Eintragsseite lager={lager} graph={graph} id={gewaehlt!} oeffne={(id) => oeffne(id)} schliesse={() => { if (mitte) setTafel(false); else oeffne(undefined); }} imLernen={!!zurueck} /> : (
          <div class="guebersicht">
            {gewaehlt && !tafel && <button type="button" class="link" onClick={() => setTafel(true)}>Zurück zu {inhalt.eintrag(gewaehlt)?.titel}</button>}
            <h2>Lernstand</h2>
            <div class="gliste">
              {ZUSTAENDE.filter((z) => zahl.get(z) || z !== 'ausgesetzt').map((z) => <button key={z} type="button" aria-pressed={filter.zustand === z} disabled={!zahl.get(z)} onClick={() => setzeFilter({ zustand: filter.zustand === z ? undefined : z })}><ZustandZeichen z={z} /><span>{ZUSTANDSNAMEN[z]}</span><b>{zahl.get(z) ?? 0}</b></button>)}
            </div>
            {naechste.length > 0 && <><h2>Als Nächstes neu</h2><div class="gmarken">{naechste.map((e) => { const k = d.kurz(e.id, lage); return <button key={e.id} type="button" class={`tag ${k.klasse}`} lang={k.lang} title={k.text} onClick={() => oeffne(e.id)}>{k.titel}</button>; })}</div></>}
            <h2>Verbindungen</h2>
            <div class="gliste">
              {graph.linien.map((l) => <label key={l.id}><input type="checkbox" checked={linien.has(l.id)} onChange={() => schalte(l.id)} /><svg class={`glinie v${l.farbe ?? 3} ${l.muster ?? 'voll'}`} width="34" height="12" viewBox="0 0 34 12" aria-hidden="true"><path d={l.pfeil ? 'M1 6h25' : 'M1 6h32'} />{l.pfeil && <path class="pfeil" d="M25 1.5L33 6l-8 4.5z" />}</svg><span>{l.name}</span><b>{jeLinie.get(l.id) ?? 0}</b></label>)}
            </div>
            <h2>Auswahl</h2>
            <div class="gliste">
              {themen.length > 0 && <label><span>Thema</span><select value={filter.gruppe ?? ''} onChange={(e) => setzeFilter({ gruppe: e.currentTarget.value || undefined })}><option value="">alle</option>{themen.map((t) => <option key={t.id} value={t.id}>{t.titel}</option>)}</select></label>}
              {arten.length > 1 && <label><span>Art</span><select value={filter.art ?? ''} onChange={(e) => setzeFilter({ art: e.currentTarget.value || undefined })}><option value="">alle</option>{arten.map((a) => <option key={a.art} value={a.art}>{d.arten[a.art] ?? a.art.charAt(0).toUpperCase() + a.art.slice(1)}</option>)}</select></label>}
              {!gefiltert && <label><input type="checkbox" checked={!!filter.einzelne} onChange={(e) => setzeFilter({ einzelne: e.currentTarget.checked })} /><span>Auch {d.einheit[1]} ohne Verbindung</span></label>}
            </div>
            {gefiltert && <button type="button" class="link" onClick={() => setFilter({})}>Auswahl aufheben</button>}
          </div>
        )}
      </aside>
    </section>
  );
}
