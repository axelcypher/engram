import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ausschnitt, baueGraph, einstieg, type Filter, ganzer, knoten, linienUm, suche, ZUSTAENDE, type Zustand, zustand } from '../core/graph.ts';
import { kranz } from '../core/kranz.ts';
import { neueEintraege } from '../core/sitzung.ts';
import { sicht } from '../core/bereiche.ts';
import { darstellungFuer, einheitVon } from '../subjects/darstellungen.ts';
import { Eintragsseite, ZUSTANDSNAMEN } from './Eintragsseite.tsx';
import { Graphbild, type Knotenangabe } from './graphbild.ts';
import type { Lager } from './lager.ts';
import { Bildchen, Knotenbild, Linienbild, mehrzahl, Wahlfeld, ZustandZeichen } from './teile.tsx';

const ABLAGE = 'engram-graph';
/** Nur was vom Fach abweicht, damit neue Linienarten nicht ausgeschaltet ankommen. */
const lies = (fach: string): Record<string, boolean> => { try { return (JSON.parse(localStorage.getItem(ABLAGE) ?? '{}') as Record<string, Record<string, boolean>>)[fach] ?? {}; } catch { return {}; } };
const merke = (fach: string, an: Record<string, boolean>) => { try { localStorage.setItem(ABLAGE, JSON.stringify({ ...(JSON.parse(localStorage.getItem(ABLAGE) ?? '{}') as object), [fach]: an })); } catch { /* nur für diese Sitzung */ } };
const ausUrl = () => new URLSearchParams(location.search).get('eintrag') ?? undefined;
const NAECHSTE = 6, WENIG = 8, KLEINER_SCHIRM = 8;

/** Muster für die Erklärung, wie ein Knoten zu lesen ist. */
const MUSTER = [4, 3, 1].map((stufe, i) => ({ faehigkeit: String(i), stufe, offen: true }));

/**
 * Der Graph eines Fachs, ganz oder als Ausschnitt um einen Eintrag, daneben die Seite des gewählten Eintrags
 * oder die Übersicht mit Schaltern. Aus der Lernsitzung geöffnet, bekommt er `start` und lässt die Adresse in Ruhe.
 */
export function Graph({ lager, dunkel, start, zurueck }: { lager: Lager; dunkel: boolean; start?: string; zurueck?: () => void }) {
  const lage = lager.lage(), { inhalt, stand, lerntag } = lage, fach = inhalt.fach.id, d = darstellungFuer(fach);
  const paare = [...stand.paare.values()].filter((p) => p.aktivSeit && !p.beendet).map((p) => p.schluessel).join();
  const graph = useMemo(() => baueGraph(inhalt, stand), [inhalt, paare]);
  const [linien, setLinien] = useState<ReadonlySet<string>>(() => { const a = lies(fach); return new Set(graph.linien.filter((l) => a[l.id] ?? l.an).map((l) => l.id)); });
  /** Was in der Umgebung ausdrücklich ausgeschaltet wurde, sonst käme es bei wenigen Nachbarn von selbst dazu. */
  const [weg, setWeg] = useState<ReadonlySet<string>>(new Set());
  const klein = useMemo(() => matchMedia('(max-width: 720px)').matches, []);
  const erster = useMemo(() => { const u = start ?? ausUrl(); return u && inhalt.eintrag(u) ? u : klein ? einstieg(graph, inhalt, stand, linien) : undefined; }, []);
  const [gewaehlt, setGewaehlt] = useState<string | undefined>(erster);
  const [mitte, setMitte] = useState<string | undefined>(erster);
  const [tafel, setTafel] = useState(true);
  /** Nur Einträge dieses Lernbereichs, mit dem Lernstand dort. */
  const [bereich, setBereich] = useState<string>();
  const [filter, setFilter] = useState<Omit<Filter, 'linien'>>({});
  const [text, setText] = useState('');
  /** Am Handy klappt ein Knopf die Schalter der Linien aus. */
  const [auf, setAuf] = useState(false);
  const zeige = (id?: string) => bild.current!.betone(id);
  const [treffer, setTreffer] = useState(0);
  const buehne = useRef<HTMLDivElement>(null), bild = useRef<Graphbild>(undefined), spitze = useRef<HTMLDivElement>(null), prozent = useRef<HTMLSpanElement>(null), feld = useRef<HTMLInputElement>(null);
  // Am Handy rollt die ganze Ansicht: Ein neues Wort beginnt wieder oben beim Graphen.
  useEffect(() => buehne.current?.closest('.graph')?.scrollTo(0, 0), [gewaehlt]);
  const waehle = useRef<(id: string | null) => void>(() => {});

  /** Im ganzen Graphen zeigt das gewählte Wort alles, was an ihm hängt, auch wenn die Linienart sonst aus ist. */
  const dazu = (id?: string) => (id && !mitte ? (graph.je.get(id) ?? []).filter((k) => k.art.quelle !== 'kontext' && !linien.has(k.art.id) && !weg.has(k.art.id)) : []);

  const bereiche = lager.planbereiche(), blick = sicht(lage, bereich);
  const zustaende = new Map<string, Zustand>();
  for (const e of knoten(blick.inhalt)) zustaende.set(e.id, zustand(blick.inhalt, blick.stand, e, lerntag)!);
  const zahl = new Map<Zustand, number>();
  for (const z of zustaende.values()) zahl.set(z, (zahl.get(z) ?? 0) + 1);
  const kraenze = useMemo(() => new Map(blick.inhalt.reihe.map((e) => [e.id, kranz(blick.inhalt, blick.stand, e)])), [blick.inhalt, blick.stand]);
  const standText = [...zustaende.values()].map((z) => z[1] + z[2]!).join('') + [...kraenze.values()].map((k) => k.map((t) => t.stufe).join('')).join();
  const f: Filter = { ...filter, linien, einzelne: filter.einzelne || !!bereich }, gefiltert = !!(bereich || filter.art || filter.gruppe || filter.zustand);
  const umgebung = useMemo(() => (mitte ? linienUm(graph, mitte, linien, weg) : linien), [graph, mitte, linien, weg]);
  const sichtbar = useMemo(() => (mitte ? ausschnitt(graph, inhalt, mitte, umgebung, klein ? (innerWidth < 360 ? 7 : KLEINER_SCHIRM) : undefined) : ganzer(graph, blick.inhalt, f, zustaende)), [graph, mitte, umgebung, filter, bereich, mitte || !filter.zustand ? '' : standText]);
  /** Lernbare Einträge im Bild, ohne Kanji, Themen und Sätze. */
  const zuordenbar = sichtbar.knoten.filter((id) => zustaende.has(id)).length;

  const angaben = (): Knotenangabe[] => sichtbar.knoten.map((id) => {
    const k = d.kurz(id, lage), r = inhalt.rolle(id);
    const gebiet = inhalt.beziehungenVon(id).find((b) => b.von === id && inhalt.rolle(b.nach) === 'gruppe')?.nach;
    return { id, gebiet: r === 'gruppe' ? { id, name: k.titel } : gebiet && !filter.gruppe ? { id: gebiet, name: inhalt.eintrag(gebiet)?.titel ?? '' } : undefined, sorte: d.arten[inhalt.eintrag(id)?.art ?? ''], klasse: k.klasse, titel: k.titel, text: k.text, lang: k.lang, zustand: zustaende.get(id), kranz: kraenze.get(id), form: r === 'gruppe' ? 'gruppe' : r === 'kontext' ? 'kontext' : r && !inhalt.modul.verstanden?.includes(inhalt.eintrag(id)!.art) ? 'zeichen' : 'eintrag' };
  });

  useLayoutEffect(() => {
    const b = new Graphbild(buehne.current!, {
      waehle: (id) => waehle.current(id),
      vergroessert: (k, uebersicht) => { if (hinweis.current) hinweis.current.hidden = !uebersicht; if (rueck.current) rueck.current.hidden = uebersicht; if (prozent.current) prozent.current.textContent = `${Math.round(k * 100)} %`; },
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
    bild.current!.waehle(gewaehlt, false, dazu(gewaehlt));
  }, [sichtbar]);
  useLayoutEffect(() => bild.current!.erneuere(angaben()), [standText, inhalt]);

  const adresse = (id?: string) => { if (!start && (ausUrl() ?? '') !== (id ?? '')) history.pushState(null, '', id ? `/graph?eintrag=${encodeURIComponent(id)}` : '/graph'); };
  /** Im Ausschnitt wandert die Mitte mit, im ganzen Graphen wird nur hervorgehoben. */
  const oeffne = (id: string | undefined, merken = true) => {
    if (id) setAuf(false);
    setGewaehlt(id);
    if (id) setTafel(true);
    if (merken) adresse(id);
    if (id && (mitte || !bild.current!.gibt(id))) setMitte(id);
    else bild.current!.waehle(id, !!id, dazu(id));
  };
  waehle.current = (id) => { if (id) { setAuf(false); setGewaehlt(id); setTafel(true); adresse(id); if (mitte && id !== mitte) setMitte(id); else bild.current!.waehle(id, false, dazu(id)); } else if (!mitte && gewaehlt) oeffne(undefined); };
  useEffect(() => {
    if (start) return;
    const g = () => { if (location.pathname !== '/graph') return; const id = ausUrl(); if (id && !inhalt.eintrag(id)) return; setGewaehlt(id); if (id && (mitte || !bild.current!.gibt(id))) setMitte(id); else { if (!id) setMitte(undefined); bild.current!.waehle(id, !!id, dazu(id)); } };
    addEventListener('popstate', g);
    return () => removeEventListener('popstate', g);
  }, [mitte, inhalt]);

  const hinweis = useRef<HTMLElement>(null), rueck = useRef<HTMLButtonElement>(null), knopf = useRef<HTMLButtonElement>(null);
  const gegangen = useRef(false);
  const geh = () => { if (!gegangen.current) { gegangen.current = true; zurueck!(); } };
  const schalte = (id: string) => {
    const n = new Set(linien), an = !umgebung.has(id), w = new Set(weg);
    const setze = (x: string) => { if (an) { n.add(x); w.delete(x); } else { n.delete(x); w.add(x); } };
    setze(id);
    for (const l of graph.linien) if (l.mit && (an ? l.id === id : l.mit === id)) setze(an ? l.mit : l.id);
    setLinien(n);
    setWeg(w);
    merke(fach, Object.fromEntries(graph.linien.filter((l) => l.an !== n.has(l.id)).map((l) => [l.id, n.has(l.id)])));
  };
  const setzeFilter = (x: Omit<Filter, 'linien'>) => { setFilter({ ...filter, ...x }); setMitte(undefined); };
  const gefunden = useMemo(() => suche(inhalt, text), [text, inhalt]);
  const nimm = (id?: string) => { if (!id) return; setText(''); feld.current?.blur(); oeffne(id); };
  const jeLinie = useMemo(() => { const m = new Map<string, number>(); for (const k of mitte ? [...sichtbar.kanten, ...graph.kanten.filter((k) => !umgebung.has(k.art.id) && (k.a === mitte || k.b === mitte))] : graph.kanten) m.set(k.art.id, (m.get(k.art.id) ?? 0) + 1); return m; }, [graph, mitte, sichtbar, umgebung]);
  /** Arten, die nur für das gewählte Wort zu sehen sind, obwohl ihr Schalter aus ist. */
  const mitgezeigt = new Set(dazu(gewaehlt).filter((k) => sichtbar.knoten.includes(k.a) && sichtbar.knoten.includes(k.b)).map((k) => k.art.id));
  const naechste = neueEintraege(lage, NAECHSTE, []);
  const themen = useMemo(() => [...inhalt.eintraege.values()].filter((e) => !e.entfallen && inhalt.rolle(e.id) === 'gruppe').sort((a, b) => (a.titel ?? '').localeCompare(b.titel ?? '', 'de')), [inhalt]);
  const arten = inhalt.fach.arten.filter((a) => a.faehigkeiten.length);
  // Was an der Mitte hängt, aber gerade ausgeblendet ist
  const verborgen = mitte && sichtbar.knoten.length <= WENIG ? [...new Set((graph.je.get(mitte) ?? []).map((k) => k.art))].filter((l) => !umgebung.has(l.id) && (l.quelle !== 'kontext' || sichtbar.knoten.length === 1)) : [];
  const seite = gewaehlt && tafel && inhalt.eintrag(gewaehlt);

  useEffect(() => {
    const t = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, select, textarea, form') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); feld.current?.focus(); } else if (e.key === '+' || e.key === '-') bild.current?.zoome(e.key === '+' ? 1.35 : 1 / 1.35);
      else if (e.key === 'Escape' && !e.repeat) { if (auf) schliesseListe(); else if (zurueck) geh(); else if (gewaehlt && !mitte) oeffne(undefined); }
    };
    document.addEventListener('keydown', t);
    return () => document.removeEventListener('keydown', t);
  });

  const schliesseListe = () => { setAuf(false); knopf.current?.focus(); };
  const wort = gewaehlt && inhalt.eintrag(gewaehlt)?.titel;
  const linienliste = (blatt?: boolean) => (
    <div class="glinien" role="group" aria-label="Verbindungen">
      {blatt && <div class="gblatt">Linien zeigen<button type="button" aria-label="Schließen" onClick={schliesseListe}><Bildchen n="zu" g={16} /></button></div>}
      {[...new Set(graph.linien.map((l) => l.gruppe))].map((g) => { const dabei = graph.linien.filter((l) => l.gruppe === g && jeLinie.has(l.id)); return dabei.length > 0 && (
        <div key={g} role="group" aria-label={g}><h3>{g}</h3>{dabei.map((l) => {
          const an = umgebung.has(l.id), mit = !an && mitgezeigt.has(l.id);
          return (
            <button key={l.id} type="button" aria-pressed={an} class={mit ? 'mit' : ''} onPointerEnter={(e) => { if (e.pointerType === 'mouse') zeige(l.id); }} onPointerLeave={() => zeige()} onFocus={(e) => e.currentTarget.matches(':focus-visible') && zeige(l.id)} onBlur={() => zeige()} onClick={() => schalte(l.id)}>
              <Linienbild l={l} /><span>{l.name}</span><small>{mit ? `nur für ${wort}` : jeLinie.get(l.id) ?? 0}</small><i class="an"><Bildchen n="haken" g={13} /></i>
              {l.erklaerung && <em>{l.erklaerung}</em>}
            </button>
          );
        })}</div>
      ); })}
    </div>
  );

  return (
    <section class={seite ? 'graph mitwort' : 'graph'} aria-label="Graph">
      <div class="gleiste">
        {zurueck && <button type="button" class="leise" onClick={geh}><Bildchen n="zurueck" g={16} />Zurück<span class="breit"> zur Aufgabe</span></button>}
        <div class="gsuche">
          <Bildchen n="suche" g={16} />
          <input ref={feld} type="search" value={text} placeholder="Suchen" aria-label="Eintrag suchen" autocomplete="off" autocapitalize="off" spellcheck={false}
            onInput={(e) => { setText(e.currentTarget.value); setTreffer(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setTreffer((treffer + (e.key === 'ArrowDown' ? 1 : gefunden.length - 1)) % Math.max(1, gefunden.length)); } else if (e.key === 'Enter' && !e.isComposing) nimm(gefunden[treffer]?.id);
              else if (e.key === 'Escape') { setText(''); e.currentTarget.blur(); }
            }} />
          {!text && <kbd>/</kbd>}
          {text.trim() && (
            <div class="gtreffer">
              {gefunden.map((e, i) => { const k = d.kurz(e.id, lage); return <button key={e.id} type="button" class={i === treffer ? 'an' : ''} onClick={() => nimm(e.id)}><i class={`punktfarbe ${k.klasse}`} /><span class="wort1" lang={k.lang}>{k.titel}</span>{k.neben && <span lang={k.lang}>{k.neben}</span>}<span>{k.text}</span></button>; })}
              {!gefunden.length && <p>Nichts gefunden</p>}
            </div>
          )}
        </div>
        {bereiche.length > 0 && <Wahlfeld name="Alle Bereiche" wert={bereich} werte={bereiche.map((b) => [b.id, b.name])} nimm={(b) => { setBereich(b); setMitte(undefined); }} />}
        {themen.length > 0 && <Wahlfeld name="Alle Themen" wert={filter.gruppe} werte={themen.map((t) => [t.id, t.titel ?? ''])} nimm={(gruppe) => setzeFilter({ gruppe })} />}
        {arten.length > 1 && <Wahlfeld name="Alle Arten" wert={filter.art} werte={arten.map((a) => [a.art, d.arten[a.art] ?? a.art.charAt(0).toUpperCase() + a.art.slice(1)])} nimm={(art) => setzeFilter({ art })} />}
        <div class="gauf">
          <button type="button" ref={knopf} class="kn filterkn" aria-expanded={auf} aria-label="Linien auswählen" onClick={(e) => { if (!auf) e.currentTarget.closest('.graph')?.scrollTo(0, 0); setAuf(!auf); }}><Bildchen n="linien" g={16} /><span>Linien</span></button>
          {auf && klein && linienliste(true)}
        </div>
        <div class="gwechsel" role="group" aria-label="Ausschnitt">
          <button type="button" aria-pressed={!mitte} onClick={() => { if (!mitte) return; setMitte(undefined); oeffne(undefined); }}>Alles</button>
          <button type="button" aria-pressed={!!mitte} onClick={() => { const id = gewaehlt ?? einstieg(graph, inhalt, stand, linien); if (id) { setGewaehlt(id); setMitte(id); setTafel(true); adresse(id); } }}>Umgebung</button>
        </div>
      </div>
      <div class="gfeld" onPointerDown={() => auf && klein && setAuf(false)}>
      <div class="gbuehne" ref={buehne}>
        <canvas /><canvas /><canvas aria-label={mitte ? `Umgebung von ${inhalt.eintrag(mitte)?.titel ?? ''}` : 'Alle Verbindungen'} role="img" />
        <div class="gspitze" ref={spitze} hidden />
        {!sichtbar.knoten.length && <p class="gleer">Mit dieser Auswahl ist nichts zu sehen.</p>}
        <p class="gzahl"><span><b>{!mitte && !gefiltert ? zuordenbar : sichtbar.knoten.length}</b> {!mitte && !gefiltert && zuordenbar < inhalt.reihe.length ? `von ${inhalt.reihe.length} Einträgen` : mehrzahl(sichtbar.knoten.length, ['Eintrag', 'Einträge'])}</span><span><b>{sichtbar.kanten.length}</b> {mehrzahl(sichtbar.kanten.length, ['Verbindung', 'Verbindungen'])}</span>{klein && !mitte && <><i ref={hinweis} hidden>Farbe: häufigste Art. Ring: was sitzt.</i>{!gefiltert && <button type="button" class="kn" ref={rueck} hidden onClick={() => bild.current!.alles()}><Bildchen n="zurueck" g={15} />Alle Themen</button>}</>}</p>
        <div class="gzoom">
          <button type="button" onClick={() => bild.current!.zoome(1 / 1.35)} aria-label="Kleiner"><Bildchen n="minus" g={15} /></button>
          <span ref={prozent} />
          <button type="button" onClick={() => bild.current!.zoome(1.35)} aria-label="Größer"><Bildchen n="plus" g={15} /></button>
          <button type="button" onClick={() => bild.current!.alles()} aria-label="Alles ins Bild"><Bildchen n="ganz" g={15} /></button>
        </div>
      </div>
      {mitte && (verborgen.length > 0 || sichtbar.knoten.length === 1) && <div class="gmehr">{verborgen.length ? 'Mehr zeigen:' : 'Hier hängt nichts daran.'}{verborgen.map((l) => <button key={l.id} type="button" class="kn" onClick={() => schalte(l.id)}><Linienbild l={l} />{l.name}</button>)}</div>}
      </div>
      <aside class="gtafel" aria-label={auf && !klein ? 'Linien' : seite ? 'Eintrag' : 'Übersicht'}>
        {auf && !klein ? linienliste(true) : seite ? <Eintragsseite lager={lager} graph={graph} id={gewaehlt!} oeffne={(id) => oeffne(id)} schliesse={() => { if (mitte) setTafel(false); else oeffne(undefined); }} imLernen={!!zurueck} /> : (
          <div class="guebersicht">
            {gewaehlt && !tafel && <button type="button" class="link" onClick={() => setTafel(true)}>Zurück zu {inhalt.eintrag(gewaehlt)?.titel}</button>}
            <h2>Lernstand<span>alle {blick.inhalt.reihe.length} {einheitVon(blick.inhalt)[1]}</span></h2>
            <div class="gliste">
              {ZUSTAENDE.filter((z) => zahl.get(z) || z !== 'ausgesetzt').map((z) => <button key={z} type="button" aria-pressed={filter.zustand === z} disabled={!zahl.get(z)} onClick={() => setzeFilter({ zustand: filter.zustand === z ? undefined : z })}><ZustandZeichen z={z} /><span>{ZUSTANDSNAMEN[z]}</span><b>{zahl.get(z) ?? 0}</b></button>)}
            </div>
            {!gefiltert && <div class="gliste"><label><input type="checkbox" checked={!!filter.einzelne} onChange={(e) => setzeFilter({ einzelne: e.currentTarget.checked })} /><span>Auch {d.einheit[1]} ohne Verbindung zeigen</span>{!filter.einzelne && zuordenbar < inhalt.reihe.length && <b>{inhalt.reihe.length - zuordenbar}</b>}</label></div>}
            {gefiltert && <button type="button" class="link" onClick={() => { setFilter({}); setBereich(undefined); }}>Auswahl aufheben</button>}
            <h2>So liest du einen Knoten</h2>
            <div class="glegende"><Knotenbild klasse="a-wort" teile={MUSTER} z="gekonnt" g={92} /><div>
              <p><b>Farbe</b> ist die Art{d.klassen ? <>: {Object.entries(d.klassen).map(([k, name]) => <span key={k} class={`garten ${k}`}><i class="punktfarbe" />{name}</span>)}</> : '.'}</p>
              <p><b>Punkte</b> zeigen, wie fest es sitzt, vier je Richtung: {[...new Set(arten.filter((a) => blick.inhalt.reihe.some((e) => e.art === a.art)).map((a) => a.faehigkeiten.map((x) => d.faehigkeiten[x.id] ?? x.id).join(', ')))].join('; ')}.</p>
              <p class="gstufen"><span class="z-arbeit"><i />angefangen</span><span class="z-gekonnt"><i />gekonnt</span><span class="z-gefestigt"><i />gefestigt</span></p>
              <p><b>Ring</b> doppelt: gefestigt, „{((f) => d.faehigkeiten[f] ?? f)(arten[0]?.faehigkeiten[0]?.id ?? '')}“ hält mindestens {inhalt.start.gefestigtAbS} Tage. Gestrichelt: wackelt wieder.</p>
              <p><ZustandZeichen z="gefestigt" teils /> <b>Halb gefüllt</b> („teils“): Eine andere begonnene Richtung ist noch nicht gekonnt.</p>
              <p><b>Grau</b> sind Themen, mit <b>Zeichen</b> darin Einträge zum Nachschlagen.</p>
            </div></div>
            <h2>Linien zeigen</h2>
            {linienliste()}
            {naechste.length > 0 && <><h2>Als Nächstes neu</h2><ul class="wliste">{naechste.map((e) => { const k = d.kurz(e.id, lage); return <li key={e.id}><button type="button" class="wzeile" onClick={() => oeffne(e.id)}><Knotenbild klasse={k.klasse} teile={kraenze.get(e.id) ?? []} z={zustaende.get(e.id)} /><span><span class="wort1" lang={k.lang}>{k.titel}{k.neben && <small>{k.neben}</small>}</span><span class="wort2">{k.text}</span></span></button></li>; })}</ul></>}
          </div>
        )}
      </aside>
    </section>
  );
}
