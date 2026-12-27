import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { sicht } from '../core/bereiche.ts';
import { zustand } from '../core/graph.ts';
import { kranz } from '../core/kranz.ts';
import { type Listenfilter, themen } from '../core/liste.ts';
import type { Lernaufgabe } from '../core/sitzung.ts';
import type { Ergebnis } from '../core/types.ts';
import { entpacke, type Merkfrage, nochmal, uebungsart, uebungsarten, uebungsrunde, uebungsstoff, type Uebungswahl, verpacke } from '../core/ueben.ts';
import { darstellungFuer, einheitVon } from '../subjects/darstellungen.ts';
import { gesuchteForm } from '../subjects/rueckblick.ts';
import { Rueckblickzeile } from './Abschluss.tsx';
import type { Lager } from './lager.ts';
import { Karte } from './Lernen.tsx';
import { Bereichswahl, Bildchen, fokussiere, Knotenbild, mehrzahl, Satz, sperre, Wahlfeld } from './teile.tsx';
import { halt } from './ton.ts';

type Quelle = 'alles' | 'schwierig' | 'thema' | 'liste';
/** Was man zuletzt eingestellt hat, je Fach. Abgewählte Typen statt gewählter, damit neue von selbst dabei sind. */
interface Gemerkt { aus?: string[]; anzahl?: number }
interface Antwort { frage: number; ereignis: string; ergebnis: Ergebnis; eingabe: string }
/** Die letzte Runde. Sie bleibt, bis das Fenster geschlossen wird, damit „Zurück“ und Neuladen sie wiederfinden. */
interface Runde { id: string; konto: string; fach: string; fragen: Merkfrage[]; antworten: Antwort[]; nr: number; fertig?: boolean }

const ABLAGE = 'engram-ueben', RUNDE = 'engram-runde', ANZAHLEN = [10, 20, 40];
const lies = (fach: string): Gemerkt => { try { return (JSON.parse(localStorage.getItem(ABLAGE) ?? '{}') as Record<string, Gemerkt>)[fach] ?? {}; } catch { return {}; } };
const merke = (fach: string, x: Gemerkt) => { try { localStorage.setItem(ABLAGE, JSON.stringify({ ...(JSON.parse(localStorage.getItem(ABLAGE) ?? '{}') as object), [fach]: x })); } catch { /* nur für diese Sitzung */ } };
const liesRunde = (konto?: string, fach?: string): Runde | null => { try { const r = JSON.parse(sessionStorage.getItem(RUNDE) ?? 'null') as Runde | null; return r?.konto === konto && r?.fach === fach ? r : null; } catch { return null; } };
/** Beantwortet und dann verlassen: Es geht mit der nächsten Frage weiter. */
const vorgerueckt = (r: Runde | null): Runde | null => { const a = r?.antworten.at(-1); return r && a && a.frage >= r.nr ? { ...r, nr: a.frage + 1 } : r; };
interface Verlaufsstand { filter?: Listenfilter; runde?: string; graph?: boolean }
const imVerlauf = () => (history.state ?? {}) as Verlaufsstand;
/** Der Lernbereich hat eine eigene Auswahl und zählt hier nicht mit. */
const gesetzt = ({ bereich: _, ...f }: Listenfilter) => Object.values(f).filter(Boolean).length;
const nur = (f: Listenfilter, q: Quelle) => gesetzt(f) === 1 && (q === 'thema' ? !!f.gruppe : f.besonders === 'schwierig');

/** Freies Üben: Auswahl, eine Runde Fragen, Ergebnis. Am Lernplan ändert sich nichts. */
export function Ueben({ lager, dunkel, setInRunde, heim, zumEintrag }: { lager: Lager; dunkel: boolean; setInRunde: (an: boolean) => void; heim: () => void; zumEintrag: (id: string) => void }) {
  const { inhalt } = lager.lage(), fach = inhalt.fach.id, konto = lager.konto!.id;
  const [runde, setRunde] = useState<Runde | null>(() => vorgerueckt(liesRunde(konto, fach))), [offen, setOffen] = useState(() => imVerlauf().runde), [zug, setZug] = useState(0);
  const filter = useRef(imVerlauf().filter);
  // Aus den Kennungen bei jedem Stand der Inhalte neu: Ein anderes Gerät kann etwas geändert oder gelöscht haben
  const fragen = useMemo(() => runde?.fragen.map((m) => entpacke(inhalt, m)) ?? [], [inhalt, runde?.fragen]);
  const zeigt = !!runde && offen === runde.id, nr = runde ? fragen.findIndex((a, i) => i >= runde.nr && a) : -1;
  const laeuft = zeigt && !runde.fertig && nr >= 0;
  useLayoutEffect(() => { setInRunde(laeuft); return () => setInRunde(false); }, [laeuft]);
  useEffect(() => { try { sessionStorage.setItem(RUNDE, JSON.stringify(runde)); } catch { /* nur bis zum Verlassen */ } }, [runde]);
  useEffect(() => {
    // Neu geladen ist nichts mehr, was über der Runde lag
    if (imVerlauf().graph) history.replaceState({ ...imVerlauf(), graph: undefined }, '');
    const f = () => { if (location.pathname !== '/ueben') return; if (imVerlauf().runde !== runde?.id) { halt(); setRunde(vorgerueckt); } setOffen(imVerlauf().runde); };
    addEventListener('popstate', f);
    return () => { removeEventListener('popstate', f); halt(); };
  }, [runde?.id]);

  const beginne = (neue: Lernaufgabe[]) => {
    if (!neue.length) return;
    const id = crypto.randomUUID(), stand = { ...imVerlauf(), runde: id };
    if (zeigt) history.replaceState(stand, ''); else history.pushState(stand, '');
    setRunde({ id, konto, fach, fragen: neue.map(verpacke), antworten: [], nr: 0 });
    setOffen(id);
    setZug((n) => n + 1);
  };
  const setzeFort = () => { history.pushState({ ...imVerlauf(), runde: runde!.id }, ''); setOffen(runde!.id); };
  const zurAuswahl = () => { setRunde(null); setOffen(undefined); if (imVerlauf().runde) history.back(); };
  if (!zeigt) return <Auswahl lager={lager} filter={filter.current} beginne={beginne} weiter={runde && !runde.fertig && nr >= 0 && runde.antworten.length ? { nr: nr + 1, von: fragen.length, los: setzeFort } : undefined} />;

  const zurueck = runde.antworten.length ? () => {
    const letzte = runde.antworten.at(-1)!;
    halt();
    void lager.schreibe('rueckgaengig', { zu: letzte.ereignis });
    setRunde({ ...runde, antworten: runde.antworten.slice(0, -1), nr: letzte.frage, fertig: false });
    setZug((n) => n + 1);
  } : undefined;
  if (!laeuft) return <Ergebnisseite lager={lager} fragen={fragen} antworten={runde.antworten} beginne={beginne} neu={zurAuswahl} zurueck={zurueck} heim={heim} zumEintrag={zumEintrag} />;
  const weiter = () => { halt(); setRunde((r) => r && { ...r, nr: nr + 1 }); setZug((n) => n + 1); };
  const beenden = () => { halt(); if (runde.antworten.length) setRunde({ ...runde, fertig: true }); else zurAuswahl(); };
  const notiere = (ereignis: string, ergebnis: Ergebnis, eingabe: string) => setRunde((r) => r && { ...r, antworten: [...r.antworten.filter((x) => x.frage !== nr), { frage: nr, ereignis, ergebnis, eingabe }] });
  const orte = new Set(fragen.map((a) => a && inhalt.bereichVon(a.eintrag, a.faehigkeit))), wo = orte.size === 1 ? lager.bereiche().find((b) => orte.has(b.id))?.name : undefined;
  return <Karte key={`${zug}|${nr}`} lager={lager} dunkel={dunkel} a={fragen[nr]!} weiter={weiter} zurueck={zurueck} beenden={beenden} beruehre={() => {}} runde={{ nr: nr + 1, von: fragen.length, wo, notiere }} />;
}

function Auswahl({ lager, filter, beginne, weiter }: { lager: Lager; filter?: Listenfilter; beginne: (a: Lernaufgabe[]) => void; weiter?: { nr: number; von: number; los: () => void } }) {
  const l = lager.lage(), { inhalt, stand, lerntag } = l, fach = inhalt.fach.id, d = darstellungFuer(fach), bereiche = lager.planbereiche();
  const [bereich, setBereich] = useState<string | undefined>(filter ? filter.bereich : bereiche.find((b) => b.haupt)?.id), teil = sicht(l, bereich).inhalt, arten = useMemo(() => uebungsarten(teil), [teil]);
  const alt = useMemo(() => lies(fach), []), ausListe = filter && gesetzt(filter) ? filter : undefined;
  const [quelle, setQuelle] = useState<Quelle>(!ausListe ? 'alles' : nur(ausListe, 'thema') ? 'thema' : nur(ausListe, 'schwierig') ? 'schwierig' : 'liste');
  const eigeneListe = ausListe && !nur(ausListe, 'thema') && !nur(ausListe, 'schwierig');
  const gruppen = useMemo(() => themen(teil, Object.keys(d.nachschlagen ?? {})), [teil]);
  const [gewaehlt, setThema] = useState<string | undefined>(ausListe?.gruppe), thema = gruppen.some((x) => x.id === gewaehlt) ? gewaehlt : undefined;
  // Was am Lernplan vorbei dazukommt, gilt nur für diesen Besuch
  const [mitHeute, setMitHeute] = useState(false), [mitNeu, setMitNeu] = useState(false);
  const [g, setG] = useState<Gemerkt>(alt), [saat, setSaat] = useState(() => crypto.randomUUID());
  const setze = (x: Partial<Gemerkt>) => { const neu = { ...g, ...x }; setG(neu); merke(fach, neu); };
  const aus = new Set(g.aus), anzahl = g.anzahl ?? 20;
  const filterFuer = (q: Quelle): Listenfilter => ({ ...(q === 'schwierig' ? { besonders: 'schwierig' } : q === 'thema' ? { gruppe: thema } : q === 'liste' ? (ausListe ?? {}) : {}), bereich });
  const alle = arten.flatMap((a) => a.typen.map((t) => uebungsart(a.faehigkeit, t)));
  const wahl = (q: Quelle): Uebungswahl => ({ filter: filterFuer(q), typen: new Set(alle.filter((x) => !aus.has(x))), mitHeute, mitNeu });
  const gemeldet = lager.gemeldet(), stoff = (q: Quelle) => uebungsstoff(l, wahl(q), gemeldet);
  const jetzt = stoff(quelle), bereit = quelle !== 'thema' || !!thema;
  const runde = useMemo(() => (bereit ? uebungsrunde(l, wahl(quelle), jetzt.eintraege, anzahl, saat) : []), [inhalt, stand, lager.schalter, saat, quelle, thema, bereich, anzahl, mitHeute, mitNeu, JSON.stringify(g), jetzt.eintraege.length]);
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { fokussiere(go.current); }, []);
  const [e1, eN] = einheitVon(teil), menge = (n: number) => `${n} ${mehrzahl(n, [e1, eN])}`;
  const quellen: [Quelle, string, string][] = [
    ['alles', 'Alles, was du gelernt hast', ''], ['schwierig', 'Was dir schwerfällt', 'in letzter Zeit mehrmals nicht gewusst'],
    ...(gruppen.length ? [['thema', 'Ein Thema', ''] as [Quelle, string, string]] : []), ...(eigeneListe ? [['liste', 'Deine Auswahl aus der Liste', ''] as [Quelle, string, string]] : []),
  ];
  const schalte = (ids: string[], an: boolean) => { const n = new Set(aus); for (const i of ids) if (an) n.delete(i); else n.add(i); setze({ aus: [...n] }); };
  const inRunde = [...new Map(runde.map((a) => [a.eintrag.id, a.eintrag])).values()], jeF = new Map<string, number>();
  for (const a of runde) jeF.set(a.faehigkeit, (jeF.get(a.faehigkeit) ?? 0) + 1);
  const fehlt = bereit && !mitHeute && jetzt.heute > 0 && runde.length < anzahl;
  const warum = !bereit ? 'Wähle zuerst ein Thema.'
    : aus.size >= alle.length ? 'Wähle mindestens eine Art zu fragen.'
    : !jetzt.eintraege.length ? (jetzt.heute && !mitHeute ? 'Alles davon ist heute noch beim Lernen dran.' : jetzt.neu && !mitNeu ? 'Davon hast du noch nichts gelernt.' : 'Hier gibt es gerade nichts zu üben.')
    : 'Diese Arten zu fragen gibt es dafür noch nicht. Nimm eine andere dazu.';
  return (
    <div class="seite ueben">
      <div>
        <h1>Frei üben</h1>
        <p class="leiste">Fragen für zwischendurch. Richtig oder falsch, an deinem Lernplan ändert das nichts.</p>
        {weiter && <p class="uweiter">Deine letzte Runde ist noch offen. <button type="button" class="link" onClick={weiter.los}>Weiter mit Frage {weiter.nr} von {weiter.von}</button></p>}
        {bereiche.length > 0 && <Bereichswahl bereiche={bereiche} wert={bereich} nimm={setBereich} />}
        <fieldset class="uwas">
          <legend>Was</legend>
          {quellen.map(([q, name, dazu]) => {
            const s = q === 'thema' && !thema ? undefined : stoff(q), n = s?.basis, mehr = q === 'schwierig' && s ? s.heute : 0;
            return (
              <div key={q} class="uzeile">
                <label><input type="radio" name="quelle" checked={quelle === q} onChange={() => setQuelle(q)} /><span>{name}{(dazu || mehr > 0) && <small>{[dazu, mehr > 0 && `heute noch beim Lernen dran: ${mehr}`].filter(Boolean).join(', ')}</small>}</span></label>
                {q === 'thema' && <Wahlfeld name="Thema wählen" wert={thema} werte={gruppen.map((x) => [x.id, x.titel ?? ''])} nimm={(w) => { setThema(w); setQuelle('thema'); }} />}
                {n !== undefined && <b>{n}</b>}
              </div>
            );
          })}
          {jetzt.heute > 0 && bereit && <label class="uzeile dazu"><input type="checkbox" checked={mitHeute} onChange={(e) => setMitHeute(e.currentTarget.checked)} /><span>Auch, was heute noch beim Lernen dran ist<small>Besser erst danach: Frisch geübt weißt du es beim Lernen leichter, als du es wirklich kannst.</small></span><b>{jetzt.heute}</b></label>}
          {jetzt.neu > 0 && bereit && <label class="uzeile dazu"><input type="checkbox" checked={mitNeu} onChange={(e) => setMitNeu(e.currentTarget.checked)} /><span>Auch, was noch nie dran war<small>Neue {eN} und neue Richtungen bei bekannten. Sie gelten danach weiter als neu.</small></span><b>{jetzt.neu}</b></label>}
        </fieldset>
        <div class="uarten">
          <h2>Wie gefragt wird</h2>
          {arten.map((a) => {
            const ids = a.typen.map((t) => uebungsart(a.faehigkeit, t)), an = ids.filter((i) => !aus.has(i)).length;
            return (
              <div key={a.faehigkeit} class="uart" role="group" aria-label={d.faehigkeiten[a.faehigkeit]}>
                <button type="button" class="ualle" aria-pressed={an === ids.length} onClick={() => schalte(ids, an < ids.length)}>{d.faehigkeiten[a.faehigkeit] ?? a.faehigkeit}<small>{an === ids.length ? 'alle' : an ? `${an} von ${ids.length}` : 'keine'}</small></button>
                <p>{a.typen.map((t, i) => <button key={t} type="button" class="uwahl" aria-pressed={!aus.has(ids[i]!)} onClick={() => schalte([ids[i]!], aus.has(ids[i]!))}><Bildchen n={aus.has(ids[i]!) ? 'plus' : 'haken'} g={13} />{d.typen[t] ?? t}</button>)}</p>
              </div>
            );
          })}
        </div>
        <div class="uzahl">
          <h2 id="uzahl">Wie viele Fragen</h2>
          <div class="gwechsel" role="group" aria-labelledby="uzahl">{ANZAHLEN.map((n) => <button key={n} type="button" aria-pressed={anzahl === n} onClick={() => setze({ anzahl: n })}>{n}</button>)}</div>
        </div>
      </div>
      <aside class="neben2 urunde" aria-label="Diese Runde">
        <h2>Diese Runde{runde.length > 0 && <button type="button" class="link" onClick={() => setSaat(crypto.randomUUID())}>Neu mischen</button>}</h2>
        {runde.length ? <>
          <p class="ugross"><b>{runde.length}</b>{' '}{mehrzahl(runde.length, ['Frage', 'Fragen'])}, {menge(inRunde.length)}</p>
          <div class="uknoten" aria-hidden="true">{inRunde.map((e) => <Knotenbild key={e.id} klasse={d.kurz(e.id, l).klasse} teile={kranz(inhalt, stand, e)} z={zustand(inhalt, stand, e, lerntag)} g={30} />)}</div>
          <ul class="aufteilung">{[...jeF].map(([f, n]) => <li key={f}><b>{n}</b> {d.faehigkeiten[f] ?? f}</li>)}</ul>
          {runde.length < anzahl && !fehlt && <p class="satzung">Mehr Fragen gibt diese Auswahl nicht her.</p>}
        </> : <p class="satzung" role="status">{warum}{bereit && !jetzt.eintraege.length && !jetzt.heute && jetzt.neu > 0 && !mitNeu && <> <button type="button" class="link" onClick={() => setMitNeu(true)}>Trotzdem mitüben</button></>}</p>}
        {fehlt && <p class="satzung">{jetzt.eintraege.length > 0 && `${menge(jetzt.heute)} ${mehrzahl(jetzt.heute, ['fehlt, es ist', 'fehlen, sie sind'])} heute noch beim Lernen dran. `}<button type="button" class="link" onClick={() => setMitHeute(true)}>Trotzdem mitüben</button></p>}
        <button type="button" class="go" ref={go} disabled={!runde.length} onClick={() => beginne(runde)}><Bildchen n="spiel" g={16} />{runde.length ? `${runde.length} ${mehrzahl(runde.length, ['Frage', 'Fragen'])} üben` : 'Üben'}</button>
      </aside>
    </div>
  );
}

function Ergebnisseite({ lager, fragen, antworten, beginne, neu, zurueck, heim, zumEintrag }: { lager: Lager; fragen: (Lernaufgabe | undefined)[]; antworten: Antwort[]; beginne: (a: Lernaufgabe[]) => void; neu: () => void; zurueck?: () => void; heim: () => void; zumEintrag: (id: string) => void }) {
  const l = lager.lage(), d = darstellungFuer(l.inhalt.fach.id), go = useRef<HTMLButtonElement>(null), [abSperre] = useState(sperre);
  useEffect(() => { fokussiere(go.current); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'z' && zurueck && !e.ctrlKey && !e.metaKey) { e.preventDefault(); zurueck(); } };
    document.addEventListener('keydown', f);
    return () => document.removeEventListener('keydown', f);
  });
  const gewertet = antworten.flatMap((x) => { const a = fragen[x.frage]; return a && x.ergebnis !== 'andere' ? [{ ...x, a }] : []; }), falsch = gewertet.filter((x) => x.ergebnis !== 'richtig');
  const offen = fragen.filter(Boolean).length - antworten.filter((x) => fragen[x.frage]).length;
  const je = new Map<string, [richtig: number, gesamt: number]>();
  for (const { a, ergebnis } of gewertet) { const x = je.get(a.faehigkeit) ?? [0, 0]; je.set(a.faehigkeit, [x[0] + Number(ergebnis === 'richtig'), x[1] + 1]); }
  // Ein Eintrag steht einmal da, auch wenn er in mehreren Richtungen falsch war
  const zeilen = new Map<string, typeof falsch>();
  for (const x of falsch) zeilen.set(x.a.eintrag.id, [...(zeilen.get(x.a.eintrag.id) ?? []), x]);
  const noch = () => beginne(nochmal(lager.lage(), falsch.map((x) => x.a), crypto.randomUUID()));
  return (
    <div class="seite" onClickCapture={abSperre}>
      <h1>{offen > 0 ? 'Runde beendet' : falsch.length || !gewertet.length ? 'Runde geschafft' : 'Alles richtig'}</h1>
      <div class="zahlen">
        <p><b>{gewertet.length - falsch.length}</b> <span>von {gewertet.length} richtig{offen > 0 && `, ${offen} nicht mehr gefragt`}</span></p>
      </div>
      {je.size > 1 && <ul class="aufteilung uteile">{[...je].map(([f, [r, n]]) => <li key={f}>{d.faehigkeiten[f] ?? f} <b>{r}</b> von {n}</li>)}</ul>}
      <div class="knoepfe">
        {falsch.length > 0 && <button type="button" class="go" ref={go} onClick={noch}>{falsch.length === 1 ? 'Diese Frage noch einmal' : `Diese ${falsch.length} Fragen noch einmal`}</button>}
        <button type="button" class={falsch.length ? 'link' : 'go'} ref={falsch.length ? undefined : go} onClick={neu}>Neue Runde</button>
        {zurueck && <button type="button" class="link" onClick={zurueck}>Letzte Antwort zurücknehmen</button>}
        <button type="button" class="link" onClick={heim}>Zur Übersicht</button>
      </div>
      {zeilen.size > 0 && <><h2>Noch einmal ansehen</h2>{[...zeilen].map(([id, xs]) => {
        const k = d.kurz(id, l);
        return (
          <div key={id} class="uruck">
            <Rueckblickzeile l={l} id={id} />
            {xs.map(({ a, frage }) => { const s = a.kontext && d.kontext?.(a.kontext.eintrag, id, l); return s && <p key={frage} class="usatz"><span class="satz2 rb" lang={s.lang}><Satz segmente={s.segmente} zielklasse={k.klasse} /></span>{s.text && <span>{s.text}</span>}</p>; })}
            <p>{xs.map(({ a, frage, eingabe }) => { const form = gesuchteForm(l, { eintrag: id, faehigkeit: a.faehigkeit, grundart: a.typ.art, kontext: a.kontext?.eintrag.id ?? a.form?.wort }); return <span key={frage}><b>{eingabe ? `Deine Antwort: ${eingabe}` : 'Nicht gewusst'}</b>{form && form !== k.titel && form !== k.neben && <>, gesucht war <span lang={k.lang}>{form}</span></>}{' '}<small>{d.typen[a.typ.id] ?? a.typ.id}</small></span>; })}<button type="button" class="link" onClick={() => zumEintrag(id)}>Zum Eintrag</button></p>
          </div>
        );
      })}</>}
    </div>
  );
}
