import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { zustand } from '../core/graph.ts';
import { kranz } from '../core/kranz.ts';
import type { Listenfilter } from '../core/liste.ts';
import type { Lernaufgabe } from '../core/sitzung.ts';
import type { Ergebnis } from '../core/types.ts';
import { nochmal, uebungsart, uebungsarten, uebungsrunde, uebungsstoff, type Uebungswahl } from '../core/ueben.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { gesuchteForm, Rueckblickzeile } from './Abschluss.tsx';
import type { Lager } from './lager.ts';
import { Karte } from './Lernen.tsx';
import { Bildchen, fokussiere, Knotenbild, mehrzahl, sperre, Wahlfeld } from './teile.tsx';
import { halt } from './ton.ts';

type Quelle = 'alles' | 'schwierig' | 'thema' | 'liste';
/** Was man zuletzt eingestellt hat, je Fach. Abgewählte Typen statt gewählter, damit neue von selbst dabei sind. */
interface Gemerkt { aus?: string[]; anzahl?: number; mitHeute?: boolean; mitNeu?: boolean }
interface Antwort { ereignis: string; ergebnis: Ergebnis; eingabe: string }

const ABLAGE = 'engram-ueben', ANZAHLEN = [10, 20, 40];
const lies = (fach: string): Gemerkt => { try { return (JSON.parse(localStorage.getItem(ABLAGE) ?? '{}') as Record<string, Gemerkt>)[fach] ?? {}; } catch { return {}; } };
const merke = (fach: string, x: Gemerkt) => { try { localStorage.setItem(ABLAGE, JSON.stringify({ ...(JSON.parse(localStorage.getItem(ABLAGE) ?? '{}') as object), [fach]: x })); } catch { /* nur für diese Sitzung */ } };
interface Verlaufsstand { filter?: Listenfilter; runde?: boolean; graph?: boolean }
const imVerlauf = () => (history.state ?? {}) as Verlaufsstand;
const istThema = (f: Listenfilter) => !!f.gruppe && Object.values(f).filter(Boolean).length === 1;

/** Freies Üben: Auswahl, eine Runde Fragen, Ergebnis. Am Lernplan ändert sich nichts. */
export function Ueben({ lager, dunkel, setInRunde, heim, zumEintrag }: { lager: Lager; dunkel: boolean; setInRunde: (an: boolean) => void; heim: () => void; zumEintrag: (id: string) => void }) {
  const [aufgaben, setAufgaben] = useState<Lernaufgabe[] | null>(null), [antworten, setAntworten] = useState<Antwort[]>([]), [nr, setNr] = useState(0), [zug, setZug] = useState(0);
  const vonListe = useRef(imVerlauf().filter);
  const laeuft = !!aufgaben && nr < aufgaben.length;
  useLayoutEffect(() => { setInRunde(laeuft); return () => setInRunde(false); }, [laeuft]);
  useEffect(() => {
    // „Zurück“ beendet die Runde; über ihr kann noch der Graph liegen
    const f = () => { if (!imVerlauf().runde && !imVerlauf().graph) { halt(); setAufgaben(null); } };
    addEventListener('popstate', f);
    return () => { removeEventListener('popstate', f); halt(); };
  }, []);
  const beginne = (neue: Lernaufgabe[]) => {
    if (!neue.length) return;
    if (!imVerlauf().runde) history.pushState({ ...imVerlauf(), runde: true }, '');
    setAntworten([]);
    setNr(0);
    setZug((n) => n + 1);
    setAufgaben(neue);
  };
  const beenden = () => (imVerlauf().runde ? history.back() : setAufgaben(null));
  if (!aufgaben) return <Auswahl lager={lager} filter={vonListe.current} beginne={beginne} />;
  if (!laeuft) {
    return <Ergebnisseite lager={lager} aufgaben={aufgaben} antworten={antworten} beginne={beginne} neu={beenden} heim={heim} zumEintrag={zumEintrag} />;
  }
  const weiter = () => { halt(); setNr((n) => n + 1); setZug((n) => n + 1); };
  const zurueck = antworten.length ? () => {
    halt();
    void lager.schreibe('rueckgaengig', { zu: antworten.at(-1)!.ereignis });
    setAntworten(antworten.slice(0, -1));
    setNr(antworten.length - 1);
    setZug((n) => n + 1);
  } : undefined;
  const notiere = (ereignis: string, ergebnis: Ergebnis, eingabe: string) => setAntworten((a) => [...a.filter((x) => x.ereignis !== ereignis), { ereignis, ergebnis, eingabe }]);
  return <Karte key={zug} lager={lager} dunkel={dunkel} a={aufgaben[nr]!} weiter={weiter} zurueck={zurueck} beenden={beenden} beruehre={() => {}} runde={{ nr: nr + 1, von: aufgaben.length, notiere }} />;
}

function Auswahl({ lager, filter, beginne }: { lager: Lager; filter?: Listenfilter; beginne: (a: Lernaufgabe[]) => void }) {
  const l = lager.lage(), { inhalt, stand, lerntag } = l, fach = inhalt.fach.id, d = darstellungFuer(fach), arten = useMemo(() => uebungsarten(inhalt), [inhalt]);
  const alt = useMemo(() => lies(fach), []), ausListe = filter && Object.values(filter).some(Boolean) ? filter : undefined;
  const [quelle, setQuelle] = useState<Quelle>(!ausListe ? 'alles' : istThema(ausListe) ? 'thema' : ausListe.besonders === 'schwierig' && Object.values(ausListe).filter(Boolean).length === 1 ? 'schwierig' : 'liste');
  const eigeneListe = quelle === 'liste' || (ausListe && !istThema(ausListe) && ausListe.besonders !== 'schwierig');
  const gruppen = useMemo(() => [...inhalt.eintraege.values()].filter((e) => !e.entfallen && inhalt.rolle(e.id) === 'gruppe').sort((a, b) => (a.titel ?? '').localeCompare(b.titel ?? '', 'de')), [inhalt]);
  const [thema, setThema] = useState<string | undefined>(ausListe?.gruppe);
  const [g, setG] = useState<Gemerkt>(alt), [saat, setSaat] = useState(() => crypto.randomUUID());
  const setze = (x: Partial<Gemerkt>) => { const neu = { ...g, ...x }; setG(neu); merke(fach, neu); };
  const aus = new Set(g.aus), anzahl = g.anzahl ?? 20;
  const filterFuer = (q: Quelle): Listenfilter => (q === 'schwierig' ? { besonders: 'schwierig' } : q === 'thema' ? { gruppe: thema } : q === 'liste' ? (ausListe ?? {}) : {});
  const alle = arten.flatMap((a) => a.typen.map((t) => uebungsart(a.faehigkeit, t)));
  const wahl = (q: Quelle): Uebungswahl => ({ filter: filterFuer(q), typen: new Set(alle.filter((x) => !aus.has(x))), mitHeute: g.mitHeute, mitNeu: g.mitNeu });
  const gemeldet = lager.gemeldet(), stoff = (q: Quelle) => uebungsstoff(l, wahl(q), gemeldet);
  const jetzt = stoff(quelle), bereit = quelle !== 'thema' || !!thema;
  const runde = useMemo(() => (bereit ? uebungsrunde(l, wahl(quelle), jetzt.eintraege, anzahl, saat) : []), [inhalt, stand, lager.schalter, saat, quelle, thema, anzahl, JSON.stringify(g), jetzt.eintraege.length]);
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { fokussiere(go.current); }, []);
  const [e1, eN] = d.einheit, menge = (n: number) => `${n} ${mehrzahl(n, [e1, eN])}`;
  const quellen: [Quelle, string, string][] = [
    ['alles', 'Alles, was du gelernt hast', ''], ['schwierig', 'Was dir schwerfällt', 'zuletzt mehrmals nicht gewusst'],
    ...(gruppen.length ? [['thema', 'Ein Thema', ''] as [Quelle, string, string]] : []), ...(eigeneListe ? [['liste', 'Deine Auswahl aus der Liste', ''] as [Quelle, string, string]] : []),
  ];
  const schalte = (ids: string[], an: boolean) => { const n = new Set(aus); for (const i of ids) if (an) n.delete(i); else n.add(i); setze({ aus: [...n] }); };
  const inRunde = [...new Map(runde.map((a) => [a.eintrag.id, a.eintrag])).values()], jeF = new Map<string, number>();
  for (const a of runde) jeF.set(a.faehigkeit, (jeF.get(a.faehigkeit) ?? 0) + 1);
  const warum = !bereit ? 'Wähle zuerst ein Thema.'
    : aus.size >= alle.length ? 'Wähle mindestens eine Art zu fragen.'
    : !jetzt.eintraege.length ? (jetzt.heute && !g.mitHeute ? 'Alles davon kommt heute noch im Lernplan dran.' : jetzt.neu && !g.mitNeu ? 'Davon hast du noch nichts gelernt.' : 'Hier gibt es gerade nichts zu üben.')
    : 'Diese Arten zu fragen gibt es dafür noch nicht. Nimm eine andere dazu.';
  return (
    <div class="seite ueben">
      <div>
        <h1>Freies Üben</h1>
        <p class="leiste">Für zwischendurch. Dein Lernplan bleibt, wie er ist.</p>
        <fieldset class="uwas">
          <legend>Was</legend>
          {quellen.map(([q, name, dazu]) => {
            const n = q === 'thema' && !thema ? undefined : stoff(q).eintraege.length;
            return (
              <div key={q} class="uzeile">
                <label><input type="radio" name="quelle" checked={quelle === q} onChange={() => setQuelle(q)} /><span>{name}{dazu && <small>{dazu}</small>}</span></label>
                {q === 'thema' && <Wahlfeld name="Thema wählen" wert={thema} werte={gruppen.map((x) => [x.id, x.titel ?? ''])} nimm={(w) => { setThema(w); setQuelle('thema'); }} />}
                {n !== undefined && <b>{n}</b>}
              </div>
            );
          })}
          {jetzt.heute > 0 && bereit && <label class="uzeile dazu"><input type="checkbox" checked={!!g.mitHeute} onChange={(e) => setze({ mitHeute: e.currentTarget.checked })} /><span>Auch, was heute noch im Lernplan steht<small>Vorher geübt, wirkt es dort leichter, als es ist, und kommt zu spät wieder.</small></span><b>{jetzt.heute}</b></label>}
          {jetzt.neu > 0 && bereit && <label class="uzeile dazu"><input type="checkbox" checked={!!g.mitNeu} onChange={(e) => setze({ mitNeu: e.currentTarget.checked })} /><span>Auch, was du noch nicht gelernt hast<small>Es gilt danach weiter als neu.</small></span><b>{jetzt.neu}</b></label>}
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
          {runde.length < anzahl && <p class="satzung">Mehr Fragen gibt diese Auswahl nicht her.</p>}
        </> : <p class="satzung" role="status">{warum}</p>}
        <button type="button" class="go" ref={go} disabled={!runde.length} onClick={() => beginne(runde)}><Bildchen n="spiel" g={16} />{runde.length ? `${runde.length} ${mehrzahl(runde.length, ['Frage', 'Fragen'])} üben` : 'Üben'}</button>
      </aside>
    </div>
  );
}

function Ergebnisseite({ lager, aufgaben, antworten, beginne, neu, heim, zumEintrag }: { lager: Lager; aufgaben: Lernaufgabe[]; antworten: Antwort[]; beginne: (a: Lernaufgabe[]) => void; neu: () => void; heim: () => void; zumEintrag: (id: string) => void }) {
  const l = lager.lage(), d = darstellungFuer(l.inhalt.fach.id), go = useRef<HTMLButtonElement>(null), [abSperre] = useState(sperre);
  useEffect(() => { fokussiere(go.current); }, []);
  const mit = aufgaben.map((a, i) => ({ a, e: antworten[i]?.ergebnis, text: antworten[i]?.eingabe })), gewertet = mit.filter((x) => x.e && x.e !== 'andere'), falsch = gewertet.filter((x) => x.e !== 'richtig').map((x) => x.a);
  const je = new Map<string, [richtig: number, gesamt: number]>();
  for (const { a, e } of gewertet) { const x = je.get(a.faehigkeit) ?? [0, 0]; je.set(a.faehigkeit, [x[0] + Number(e === 'richtig'), x[1] + 1]); }
  // Ein Eintrag steht einmal da, auch wenn er in mehreren Richtungen falsch war
  const zeilen = new Map<string, { a: Lernaufgabe; text?: string }[]>();
  for (const x of gewertet) if (x.e !== 'richtig') zeilen.set(x.a.eintrag.id, [...(zeilen.get(x.a.eintrag.id) ?? []), x]);
  const noch = () => beginne(nochmal(lager.lage(), falsch, crypto.randomUUID()));
  return (
    <div class="seite" onClickCapture={abSperre}>
      <h1>{falsch.length ? 'Geübt' : 'Alles richtig'}</h1>
      <div class="zahlen">
        <p><b>{gewertet.length - falsch.length}</b> <span>von {gewertet.length} richtig</span></p>
      </div>
      {je.size > 1 && <ul class="aufteilung uteile">{[...je].map(([f, [r, n]]) => <li key={f}>{d.faehigkeiten[f] ?? f} <b>{r}</b>von {n}</li>)}</ul>}
      {zeilen.size > 0 && <><h2>Noch einmal ansehen</h2>{[...zeilen].map(([id, as]) => (
        <div key={id} class="uruck">
          <Rueckblickzeile l={l} id={id} />
          <p>{as.map(({ a, text }) => { const k = d.kurz(id, l), form = gesuchteForm(l, { eintrag: id, faehigkeit: a.faehigkeit, grundart: a.typ.art, kontext: a.kontext?.eintrag.id }); return <span key={`${a.faehigkeit}${a.typ.id}`}>{d.typen[a.typ.id] ?? a.typ.id}{text && `: „${text}“`}{form && form !== k.titel && form !== k.neben && <>, gesucht war <span lang={k.lang}>{form}</span></>}</span>; })}<button type="button" class="link" onClick={() => zumEintrag(id)}>Zum Eintrag</button></p>
        </div>
      ))}</>}
      <div class="knoepfe">
        {falsch.length > 0 && <button type="button" class="go" ref={go} onClick={noch}>{falsch.length === 1 ? 'Diese Frage noch einmal' : `Diese ${falsch.length} Fragen noch einmal`}</button>}
        <button type="button" class={falsch.length ? 'link' : 'go'} ref={falsch.length ? undefined : go} onClick={neu}>Neue Runde</button>
        <button type="button" class="link" onClick={heim}>Zur Übersicht</button>
      </div>
    </div>
  );
}
