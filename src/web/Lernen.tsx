import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { antwortDaten } from '../core/antwort.ts';
import { abschluss, type Pruefung, rundenstand } from '../core/pruefung.ts';
import { type Aufgabe, auswahltext, faeden, type Lernaufgabe } from '../core/sitzung.ts';
import { istFrei, kartenId } from '../core/lernstand.ts';
import { festigkeit } from '../core/kranz.ts';
import { heute } from '../core/tagesziel.ts';
import type { Ergebnis } from '../core/types.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { Aussprache } from './Aussprache.tsx';
import { Graph } from './Graph.tsx';
import type { Lager } from './lager.ts';
import { Lektionstext } from './Lektion.tsx';
import { Abschnitt, Bildchen, fokussiere, Haken, Kreuz, MitKern, Satz, Schrift, sperre, SPERRE_MS, Stufe, STUFENTEXT, TonKnopf, TonZeichen } from './teile.tsx';
import { halt, spiele } from './ton.ts';

interface Resultat { ergebnis: Ergebnis; hinweis?: string; anderer?: string; gewaehlt?: string; ereignis: string }

const NOCHMAL: Partial<Record<Lernaufgabe['zweck'], string>> = { nachfehler: 'Noch einmal', pruefung: 'Kurze Prüfung', paar: 'Leicht zu verwechseln' };

export function Lernen({ lager, dunkel, beenden, fertig }: { lager: Lager; dunkel: boolean; beenden: () => void; fertig: () => void }) {
  const [aufgabe, setAufgabe] = useState<Aufgabe | null>(() => lager.naechste());
  const [runde, setRunde] = useState(0);
  const fremd = useRef(lager.fremd), beruehrt = useRef(false);

  const weiter = useCallback(() => {
    halt();
    const a = lager.naechste();
    beruehrt.current = false;
    fremd.current = lager.fremd;
    if (!a) return fertig();
    setAufgabe(a);
    setRunde((n) => n + 1);
  }, [lager, fertig]);

  // Ein anderes Gerät hat weitergelernt: Eine noch unberührte Frage kann schon überholt sein.
  useEffect(() => { if (lager.fremd !== fremd.current && !beruehrt.current) weiter(); }, [lager.fremd, weiter]);
  useEffect(() => { if (!aufgabe) fertig(); return halt; }, []);

  const schritte = lager.lernlage().stand.tag(lager.lerntag).schritte, letzter = schritte.at(-1);
  const zurueck = letzter ? () => { void lager.schreibe('rueckgaengig', { zu: letzter.id }); weiter(); } : undefined;
  if (!aufgabe) return null;
  const rahmen = { lager, dunkel, weiter, zurueck, beenden, beruehre: () => { beruehrt.current = true; } };
  return aufgabe.art === 'paarschau' ? <Gegenueber key={runde} {...rahmen} aufgabe={aufgabe} /> : <Karte key={runde} {...rahmen} a={aufgabe} />;
}

/** Eine Runde freies Üben: Sie zählt ihre Fragen selbst, der Tagesplan bleibt außen vor. */
export interface Rundenlauf { nr: number; von: number; /** Lernbereich, wenn nur einer geübt wird. */ wo?: string; notiere: (ereignis: string, ergebnis: Ergebnis, eingabe: string) => void }
interface Rahmen { lager: Lager; dunkel: boolean; weiter: () => void; zurueck?: () => void; beenden: () => void; beruehre: () => void; runde?: Rundenlauf }

function Kopf({ lager, beenden, zurueck, erledigt, tasteZ, runde }: { lager: Lager; beenden: () => void; zurueck?: () => void; erledigt: boolean; tasteZ: string; runde?: Rundenlauf }) {
  const rueck = zurueck && <button type="button" class="leise" onClick={zurueck} aria-label="Rückgängig"><Bildchen n="zurueck" g={16} /><span>Rückgängig</span><kbd>{tasteZ}</kbd></button>;
  if (runde) {
    return (
      <div class="kopf">
        <button type="button" class="leise" onClick={beenden}><Bildchen n="zu" g={15} />Beenden</button>
        <div class="bahn" aria-hidden="true"><i style={{ width: `${Math.round(((runde.nr - (erledigt ? 0 : 1)) / runde.von) * 100)}%` }} /></div>
        <span class="stand">{!lager.online && <span class="offline">offline</span>}<span class="breit">Frei üben{runde.wo && `, ${runde.wo}`}: </span>{runde.nr} von {runde.von}</span>
        {rueck}
      </div>
    );
  }
  const l = lager.lernlage(), getan = l.stand.tag(l.lerntag).schritte.length, { aufgaben: rest, bleiben } = heute(l);
  // Solange die Frage offen ist, zählt sie zum Rest; danach steht sie schon im Protokoll.
  const breite = Math.round((getan / Math.max(1, getan + rest)) * 100);
  return (
    <div class="kopf">
      <button type="button" class="leise" onClick={beenden}><Bildchen n="zu" g={15} />Beenden</button>
      <div class="bahn" aria-hidden="true"><i style={{ width: `${breite}%` }} /></div>
      <span class="stand">{!lager.online && <span class="offline">offline</span>}{rest === 0 ? (bleiben ? 'Ziel erreicht' : 'geschafft') : rest === 1 && !erledigt ? 'letzte Aufgabe' : `noch ${rest}`}</span>
      {rueck}
    </div>
  );
}

export function Karte({ lager, dunkel, a, weiter, zurueck, beenden, beruehre, runde }: Rahmen & { a: Lernaufgabe }) {
  const art = a.typ.art, einf = art === 'einfuehrung', auswahl = art === 'auswahl', tippen = art === 'tippen' || art === 'luecke', kacheln = art === 'kacheln', aufdecken = art === 'aufdecken';
  // Der Stand beim Stellen der Frage: Hilfen sollen sich durch die eigene Antwort nicht ändern.
  const lage = useMemo(() => lager.lage(), []), { inhalt } = lage, fach = inhalt.fach.id, d = darstellungFuer(fach);
  const regel = inhalt.pruefregel(a.eintrag, a.faehigkeit);

  const [phase, setPhase] = useState<'frage' | 'raten' | 'fertig'>(einf ? (a.kontext?.zahl === 0 ? 'raten' : 'fertig') : 'frage');
  const [hilfen, setHilfen] = useState<ReadonlySet<string>>(new Set());
  const [versuche, setVersuche] = useState<Pruefung[]>([]);
  const [eingaben, setEingaben] = useState<string[]>([]);
  const [text, setText] = useState({ roh: '', wert: '' });
  const [gelegt, setGelegt] = useState<number[]>([]);
  const [info, setInfo] = useState('');
  const [res, setRes] = useState<Resultat | null>(null);
  const [gezeigt, setGezeigt] = useState(false);
  const [korrektur, setKorrektur] = useState<'richtig' | 'falsch' | null>(null);
  const feld = useRef<HTMLInputElement>(null), haupt = useRef<HTMLButtonElement>(null), flaeche = useRef<HTMLDivElement>(null), hinweis = useRef<HTMLParagraphElement>(null), kan = useRef<HTMLDivElement>(null);
  const beginn = useRef(Date.now()), seit = useRef(Date.now()), cursor = useRef(0), arbeitet = useRef(false), erschwert = useRef(false);
  // Nachsprechen ist Zugabe: Seine Zeit zählt nicht zur Antwort, sonst käme deswegen weniger Neues
  const nebenher = useRef({ ms: 0, seit: 0 }), dauer = () => Date.now() - beginn.current - nebenher.current.ms - (nebenher.current.seit && Date.now() - nebenher.current.seit);
  const spricht = (an: boolean) => { const n = nebenher.current; if (an) { beruehre(); n.seit = Date.now(); } else { n.ms += Date.now() - n.seit; n.seit = 0; } };

  const unterschied = versuche[0]?.ergebnis === 'andere';
  let bild = d.bild(a, { lage, phase, hilfen, unterschied });
  const raten = phase === 'raten' && !!bild.raten;
  if (phase === 'raten' && !raten) bild = d.bild(a, { lage, phase: 'fertig', hilfen, unterschied });
  const offen = phase === 'fertig' || (einf && !raten);
  const ton = (zu?: string) => { if (zu && !lager.schalter.ohneTon) void spiele(inhalt.tonVon(zu)?.sha256); };
  const tonJetzt = offen ? bild.ton[0]?.zu : bild.tonFrage && inhalt.tonVon(bild.tonFrage) ? bild.tonFrage : undefined;

  useEffect(() => { ton(offen ? bild.ton[0]?.zu : bild.tonFrage); }, []);
  const abSperre = useMemo(sperre, [phase, versuche.length, gezeigt]);
  useLayoutEffect(() => {
    seit.current = Date.now();
    if (flaeche.current) flaeche.current.scrollTop = 0;
    // Als Eigenschaft gesetzt gälte „off“ als wahr und schaltete die Autokorrektur ein.
    feld.current?.setAttribute('autocorrect', 'off');
    const ziel = feld.current ?? haupt.current ?? flaeche.current;
    ziel?.focus({ preventScroll: true });
  }, [phase]);
  useLayoutEffect(() => {
    if (!versuche.length || phase !== 'frage') return;
    seit.current = Date.now();
    feld.current?.focus();
    feld.current?.select();
    hinweis.current?.scrollIntoView({ block: 'nearest' });
  }, [versuche.length]);
  // Öffnet sich die Bildschirmtastatur, bleibt das Feld im Bild.
  useEffect(() => {
    const f = () => {
      if (document.activeElement !== feld.current) return;
      feld.current?.closest('.eingabe')?.scrollIntoView({ block: 'nearest' });
      // Passt nicht alles ins Bild, geht die Lücke vor.
      const luecke = flaeche.current?.querySelector('.satz .luecke'), oben = flaeche.current?.getBoundingClientRect().top ?? 0;
      if (luecke && luecke.getBoundingClientRect().top < oben) flaeche.current!.scrollTop += luecke.getBoundingClientRect().top - oben - 4;
    };
    addEventListener('resize', f);
    visualViewport?.addEventListener('resize', f);
    f();
    return () => { removeEventListener('resize', f); visualViewport?.removeEventListener('resize', f); };
  }, []);
  // Die Kanji rücken neben die Lösung hoch, wenn beide nebeneinander Platz haben.
  useLayoutEffect(() => {
    const k = kan.current, b = k?.closest('.mitte')?.querySelector('.ba');
    if (!k || !b) return;
    k.classList.add('hoch');
    if (k.getBoundingClientRect().right + 20 > b.getBoundingClientRect().left) k.classList.remove('hoch');
  });
  // Der Cursor bleibt an seiner Stelle, wenn sich davor Zeichen umwandeln.
  useLayoutEffect(() => {
    const i = feld.current;
    if (!i || !cursor.current) return;
    const p = Math.max(0, i.value.length - cursor.current);
    i.setSelectionRange(p, p);
    cursor.current = 0;
  }, [text]);

  const wandle = regel.beimTippen;
  const tippe = (e: InputEvent) => {
    const i = e.target as HTMLInputElement, v = i.value;
    beruehre();
    if (!wandle || e.isComposing) return setText({ roh: v, wert: v });
    cursor.current = v.length - (i.selectionStart ?? v.length);
    let roh = v;
    // Die Eingabe bleibt in lateinischer Schrift bekannt: Nur so sind n, nn und n’ zu unterscheiden.
    if (v.startsWith(text.wert)) roh = text.roh + v.slice(text.wert.length);
    else if (text.wert.startsWith(v)) for (let n = text.roh.length; n >= 0; n--) if (wandle(text.roh.slice(0, n)) === v) { roh = text.roh.slice(0, n); break; }
    const wert = wandle(roh);
    setText({ roh, wert });
    if (i.value !== wert) i.value = wert;
  };
  const nachIme = (e: CompositionEvent) => { const v = (e.target as HTMLInputElement).value; if (wandle) setText({ roh: v, wert: wandle(v) }); };

  const schliesse = async (r: Omit<Resultat, 'ereignis'> & { bewertung?: 1 | 2 | 3 | 4 }, alle: string[]) => {
    if (arbeitet.current) return;
    arbeitet.current = true;
    beruehre();
    setEingaben(alle);
    const daten = antwortDaten(fach, a, { eingaben: alle, ergebnis: r.ergebnis, bewertung: r.bewertung, anderer: r.anderer, hilfe: [...hilfen].join(',') || undefined, dauerMs: dauer() });
    const e = lager.schreibe('antwort', daten);
    const nach = d.bild(a, { lage, phase: 'fertig', hilfen, unterschied });
    if (!aufdecken) ton(nach.ton[0]?.zu);
    const { id } = await e;
    setRes({ ...r, ereignis: id });
    runde?.notiere(id, r.ergebnis, r.gewaehlt && r.gewaehlt !== 'nichts' ? d.option(r.gewaehlt, a, lage).text : (alle.at(-1) ?? ''));
    setPhase('fertig');
    arbeitet.current = false;
  };

  const pruefe = () => {
    if (phase !== 'frage') return;
    const eingabe = text.roh || feld.current?.value || '';
    const soll = inhalt.soll(a.eintrag, a.faehigkeit, (id) => (lage.stand.eingefuehrt.has(id) ? 0 : 1), a.kontext, a.form);
    const p = regel.pruefe(eingabe, soll), v = [...versuche, p], alle = [...eingaben, regel.nachTippen?.(eingabe) ?? (text.wert || eingabe)], ende = abschluss(v, erschwert.current);
    if (!ende) {
      beruehre();
      setVersuche(v);
      setEingaben(alle);
      return;
    }
    void schliesse({ ...ende, hinweis: p.hinweis, anderer: p.anderer }, alle);
  };
  const blendeEin = () => { if (!bild.hilfe) return; if (bild.hilfe.erschwert) erschwert.current = true; beruehre(); setHilfen(new Set([...hilfen, bild.hilfe.id])); feld.current?.focus(); };

  const richtig = (o: string) => o === a.eintrag.id || o === auswahltext(inhalt, a);
  const waehle = (o: string | null) => {
    if (phase !== 'frage') return;
    const gut = o !== null && richtig(o);
    void schliesse({ ergebnis: o === null ? 'leer' : gut ? 'richtig' : 'falsch', anderer: o && !gut && inhalt.eintrag(o) ? o : undefined, gewaehlt: o ?? 'nichts' }, [o ?? '']);
  };
  const pruefeKacheln = () => {
    if (!gelegt.length) return;
    const t = gelegt.map((i) => a.kacheln!.angebot[i]!);
    void schliesse({ ergebnis: t.join('') === a.kacheln!.loesung.join('') ? 'richtig' : 'falsch' }, [t.join('')]);
  };
  const lege = (i: number) => { beruehre(); setGelegt(gelegt.includes(i) ? gelegt.filter((x) => x !== i) : [...gelegt, i]); };
  const weissNicht = () => { if (auswahl) waehle(null); else void schliesse({ ergebnis: 'leer', bewertung: 1 }, [...eingaben, '']); };
  // Die Lösung war schon zu sehen, deshalb geht es gleich weiter.
  const selbst = async (gut: boolean) => { if (!arbeitet.current) { await schliesse({ ergebnis: gut ? 'richtig' : 'falsch', bewertung: gut ? 3 : 1 }, ['']); weiter(); } };

  const zeige = () => { beruehre(); setPhase('fertig'); ton(d.bild(a, { lage, phase: 'fertig', hilfen, unterschied }).ton[0]?.zu); };
  const fuehreEin = async (wahl: 'weiter' | 'kenne') => {
    if (arbeitet.current) return;
    arbeitet.current = true;
    const daten = { fach, eintrag: a.eintrag.id, wahl, dauerMs: dauer(), ...(a.kontext ? { kontext: a.kontext.eintrag.id } : {}) };
    await lager.schreibe('einfuehrung', daten);
    weiter();
  };
  const eigene = eingaben.at(-1) && res ? eingaben.at(-1)! : text.wert;
  const korrigierbar = tippen && !!res && !a.paar && res.ergebnis !== 'andere' && !(res.ergebnis === 'leer');
  const istRichtig = korrektur ? korrektur === 'richtig' : res?.ergebnis === 'richtig';
  const korrigiere = () => {
    if (!korrigierbar) return;
    const neu = istRichtig ? 'falsch' : 'richtig';
    void lager.schreibe('korrektur', { zu: res!.ereignis, ergebnis: neu, ...(!runde && neu === 'richtig' && res!.ergebnis !== 'richtig' ? { akzeptiert: eigene } : {}) });
    setKorrektur(neu);
    runde?.notiere(res!.ereignis, neu, eigene);
  };
  const nimmZurueck = versuche.length && phase === 'frage'
    ? () => { setVersuche([]); setEingaben([]); setText({ roh: '', wert: '' }); feld.current?.focus(); }
    : zurueck;
  const vor = () => { if (einf) void fuehreEin('weiter'); else weiter(); };

  // Aufdecken: Lösung zeigen, dann selbst bewerten.
  const loesungOffen = offen || gezeigt;
  if (gezeigt && !offen) bild = d.bild(a, { lage, phase: 'fertig', hilfen, unterschied });
  const decke = () => { beruehre(); setGezeigt(true); const n = d.bild(a, { lage, phase: 'fertig', hilfen, unterschied }); ton(n.ton[0]?.zu); };
  useLayoutEffect(() => { if (gezeigt) { seit.current = Date.now(); haupt.current?.focus({ preventScroll: true }); } }, [gezeigt]);

  // Der Graph liegt über der Aufgabe, damit es danach an derselben Stelle weitergeht.
  const [graph, setGraph] = useState<string | null>(null);
  const verbunden = inhalt.beziehungenVon(a.eintrag.id).length > 0 || [...lager.lage().stand.paare.values()].some((p) => p.aktivSeit && !p.beendet && (p.a === a.eintrag.id || p.b === a.eintrag.id));
  // Frisch gelesen: Die Notiz kann gerade auf der Seite des Eintrags entstanden sein
  const notiz = lager.lage().inhalt.eintrag(a.eintrag.id)?.notiz;
  const zeigeGraph = () => { beruehre(); halt(); history.pushState({ ...(history.state as object | null), graph: true }, ''); setGraph(a.eintrag.id); };
  useEffect(() => { const f = () => setGraph(null); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  const lagen = useRef<HTMLDivElement>(null);
  // Was darunter liegt, darf weder Tasten noch den Fokus bekommen.
  useLayoutEffect(() => {
    const o = lagen.current;
    if (!graph || !o) return;
    const vorher = document.activeElement as HTMLElement | null, unten = [...o.parentElement!.children].filter((x) => x !== o) as HTMLElement[];
    for (const x of unten) x.inert = true;
    o.focus();
    return () => { for (const x of unten) x.inert = false; vorher?.focus(); };
  }, [graph]);

  const vorlage = inhalt.tonVon(a.eintrag.id)?.sha256;
  const taste = useRef<(e: KeyboardEvent) => void>(() => {});
  taste.current = (e) => {
    if (graph) return;
    if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey) return;
    const ziel = e.target as HTMLElement, imFeld = ziel === feld.current, knopf = ziel.tagName === 'BUTTON' || ziel.tagName === 'A', c = e.key.toLowerCase();
    const tu = (f?: () => void) => { e.preventDefault(); f?.(); };
    if (c === 'enter' && (e.repeat || (Date.now() - seit.current < SPERRE_MS && !(imFeld && text.wert && !versuche.length)))) return tu();
    if (e.repeat && c.length === 1 && !imFeld) return;
    if (e.altKey) return e.code === 'KeyT' ? tu(() => ton(tonJetzt)) : e.code === 'KeyZ' ? tu(nimmZurueck) : undefined;
    if (imFeld) return c === 'enter' ? tu(pruefe) : undefined;
    if (c === 'enter' && !knopf) return tu(raten ? zeige : offen ? vor : kacheln ? pruefeKacheln : aufdecken ? (gezeigt ? () => void selbst(true) : decke) : undefined);
    if (c === 'z') return tu(nimmZurueck);
    if (c === 't') return tu(() => ton(gezeigt ? bild.ton[0]?.zu : tonJetzt));
    if (c === 'k' && einf) return tu(() => void fuehreEin('kenne'));
    if (c === 'k' && phase === 'fertig') return tu(korrigiere);
    if (c === 'g' && offen) return tu(zeigeGraph);
    if (phase !== 'frage') return;
    if (auswahl && /^[1-4]$/.test(c)) return tu(() => { const o = a.angebot![Number(c) - 1]; if (o) waehle(o); });
    if (aufdecken && gezeigt && (c === '1' || c === '2')) return tu(() => void selbst(c === '1'));
    if (c === '0' && (auswahl || kacheln)) return tu(weissNicht);
    if (kacheln && /^[1-9]$/.test(c)) return tu(() => { const i = Number(c) - 1; if (i < a.kacheln!.angebot.length && !gelegt.includes(i)) lege(i); });
    if (kacheln && c === 'backspace') return tu(() => setGelegt(gelegt.slice(0, -1)));
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => taste.current(e);
    document.addEventListener('keydown', f);
    return () => document.removeEventListener('keydown', f);
  }, []);

  // Nach der Antwort zeigt die Stufe schon den neuen Stand.
  const stand = (phase === 'fertig' ? lager.lage() : lage).stand;
  const sitzt = festigkeit(inhalt, stand.karten.get(kartenId(a.eintrag.id, a.faehigkeit)));
  // Was nach der Antwort folgt, sagt der neue Stand.
  let folge = '', letzte = false;
  if (runde) {
    letzte = runde.nr >= runde.von;
    if (res?.ergebnis === 'andere') folge = 'Das zählt hier weder als richtig noch als falsch.';
  } else if (phase === 'fertig' && res) {
    const neu = lager.lernlage(), faden = faeden(neu.inhalt, neu.stand.tag(neu.lerntag).schritte).get(kartenId(a.eintrag.id, a.faehigkeit));
    letzte = !lager.naechste();
    if (a.zweck === 'pruefung') folge = istRichtig ? (neu.stand.gekonnt.has(a.eintrag.id) ? 'Gilt als gekonnt und wird nicht mehr eingeführt.' : 'Das wird nicht mehr eingeführt und kommt bald als Wiederholung.') : 'Dann stellen wir es dir richtig vor.';
    else if (res.ergebnis === 'andere') folge = 'Das wird nicht gewertet. Es kommt später anders dran.';
    else if (a.runde && faden?.phase === 'runde') { const n = rundenstand(faden.runde!).wertungen.filter((w) => !w).length; folge = n === 1 ? 'Dazu kommt gleich noch eine Frage.' : `Dazu kommen gleich noch ${n} Fragen.`; }
    else if (a.runde && faden?.runde) {
      const w = rundenstand(faden.runde).wertungen, gut = w.filter((x) => x !== 1).length;
      folge = `Damit ${gut === 1 ? 'war' : 'waren'} ${gut} von ${w.length} Fragen zu diesem Thema richtig. ${faden.phase === 'fertig' ? 'Das reicht.' : 'Das kommt heute noch einmal.'}`;
    } else if (!istRichtig && istFrei(art) && !a.paar) folge = faden?.phase === 'fertig' ? 'Morgen geht es damit weiter.' : 'Das kommt heute noch einmal.';
  }
  const korrText = korrektur === 'richtig' ? (runde || res!.ergebnis === 'richtig' ? 'Als richtig gewertet.' : `Als richtig gewertet. „${eigene}“ gilt ab jetzt auch.`) : korrektur === 'falsch' ? 'Als falsch gewertet.' : '';
  const note = [korrektur ? korrText : res?.hinweis, folge].filter(Boolean).join(' ');
  const letzter = versuche.at(-1);
  const hinweisText = letzter && phase === 'frage' ? `${letzter.hinweis ?? (letzter.ergebnis === 'andere' ? 'Auch richtig, gesucht ist etwas anderes.' : 'Fast richtig.')} Ein Versuch noch.` : '';
  const anderer = res?.anderer && res.ergebnis === 'falsch' && !korrektur && tippen ? d.kurz(res.anderer, lage) : undefined;
  const anderes = res?.anderer && res.ergebnis === 'andere' ? d.kurz(res.anderer, lage) : undefined;
  const nochmal = NOCHMAL[a.zweck], schild = bild.schild ?? (auswahl && offen ? bild.schildNachher : undefined);
  const frageTon = !loesungOffen && bild.tonFrage && bild.frage.art !== 'hoeren' && inhalt.tonVon(bild.tonFrage);
  const urteil = !res ? '' : res.ergebnis === 'leer' ? '' : res.ergebnis === 'andere' ? 'Passt auch' : istRichtig ? 'Richtig' : 'Falsch';

  return (
    <section class={`ueb ${bild.klasse}`} aria-label="Lernen" onClickCapture={abSperre}>
      <Kopf lager={lager} beenden={beenden} zurueck={nimmZurueck} erledigt={phase === 'fertig' && !einf} tasteZ={tippen && phase === 'frage' ? 'Alt+Z' : 'Z'} runde={runde} />
      <div class="body" ref={flaeche} tabIndex={-1}>
        <div class="mitte">
          <div class="labzeile"><p class="lab">{nochmal && <b>{nochmal}. </b>}{bild.label}</p>{!einf && !a.paar && <span class="festigkeit">{d.faehigkeiten[a.faehigkeit]}<Stufe n={sitzt} /><small>{STUFENTEXT[sitzt]}</small></span>}</div>
          <div class="zeile">
            <div class="bq">
              {bild.frage.art === 'hoeren' && <button type="button" class="hoer" onClick={() => { ton(bild.tonFrage); feld.current?.focus(); }}><TonZeichen /><span>Anhören</span></button>}
              {bild.frage.art === 'text' && <span lang={bild.frage.lang} class={`gross rb${bild.frage.klein ? ' lang' : ''}`}><Schrift zeichen={bild.frage.zeichen} /></span>}
              {bild.frage.art === 'satz' && <span lang={bild.frage.lang} class="satz rb"><Satz segmente={bild.frage.segmente} zielklasse={bild.zielklasse} zeigeHilfe={(t) => { setInfo(t); beruehre(); feld.current?.focus(); }} /></span>}
            </div>
            {schild && <div class="kan" lang={schild.lang}>{schild.text}</div>}
            {frageTon && <><TonKnopf spiele={() => { ton(bild.tonFrage); feld.current?.focus(); }} /><kbd class="neben">{tippen ? 'Alt+T' : 'T'}</kbd></>}
          </div>
          {bild.vorgabe && <p class="vorgabe">{bild.vorgabe.zeichen.length > 0 && <span class="rb" lang={bild.vorgabe.lang}><Schrift zeichen={bild.vorgabe.zeichen} /></span>}{bild.vorgabe.text && <b>{bild.vorgabe.text}</b>}</p>}
          {einf && bild.lektion && <Lektionstext lager={lager} lektion={bild.lektion} />}
          {info && !offen && <p class="info" role="status">{info}</p>}
          {loesungOffen && !auswahl && bild.antwort && !raten && <div class="ba"><span lang={bild.antwort.lang} class={bild.antwort.lang === 'ja' ? 'aja' : ''}>{bild.antwort.zeichen ? <span class="rb"><Schrift zeichen={bild.antwort.zeichen} /></span> : <MitKern {...bild.antwort} />}</span></div>}

          {!loesungOffen && bild.vorher && <Abschnitt label={bild.vorher.label}><div class="klammer"><p class="de">{bild.vorher.text}</p></div></Abschnitt>}
          {!loesungOffen && bild.hilfe && !hilfen.has(bild.hilfe.id) && <p class="mittig"><button type="button" class="link" onClick={blendeEin}>{bild.hilfe.text}</button></p>}
          {raten && <p class="raten">{bild.raten}</p>}

          {tippen && phase === 'frage' && bild.eingabe && (
            <div class="eingabe">
              <input ref={feld} value={text.wert} style={{ '--breit': Math.max(1, text.wert.length * (bild.eingabe.lang === 'ja' ? 1.02 : 0.56)) }} onInput={tippe} onCompositionEnd={nachIme} aria-label={bild.eingabe.folgt ? `${bild.eingabe.name}, danach ${bild.eingabe.folgt}` : bild.eingabe.name} lang={bild.eingabe.lang} autocomplete="off" autocapitalize="off" spellcheck={false} enterkeyhint="done" />
              {bild.eingabe.folgt && <span class="folgt" aria-hidden="true">{bild.eingabe.folgt}</span>}
              <p class="erwartet">Eingabe {bild.eingabe.vor} <u>{bild.eingabe.was}</u>{bild.eingabe.nach}</p>
            </div>
          )}
          <div aria-live="polite">{hinweisText && <p class="hint" ref={hinweis}>{hinweisText}</p>}</div>

          {auswahl && (
            <div class="wahl">
              {a.angebot!.map((o, i) => {
                const t = d.option(o, a, lage), gut = richtig(o), mein = res?.gewaehlt === o;
                return (
                  <button key={o} type="button" class={`opt${res ? (gut ? ' ja' : mein ? ' nein' : ' aus') : ''}`} disabled={!!res} onClick={() => waehle(o)}>
                    <kbd>{i + 1}</kbd><span lang={t.lang}>{t.text}</span>{res && mein && !gut && t.heisst && <em>{t.heisst}</em>}
                    {res && gut && <strong><Haken />Richtig</strong>}{res && mein && !gut && <strong><Kreuz />Falsch</strong>}
                  </button>
                );
              })}
              <button type="button" class="opt weiss" disabled={!!res} onClick={weissNicht}><kbd>0</kbd><span>Weiß nicht</span>{res?.gewaehlt === 'nichts' && <em>gewählt</em>}</button>
            </div>
          )}

          {kacheln && phase === 'frage' && (
            <div class="kacheln" lang={bild.eingabe?.lang}>
              <div class="gelegt" aria-label="Deine Antwort">{gelegt.map((i) => <button key={i} type="button" class="kachel" onClick={() => lege(i)}>{a.kacheln!.angebot[i]}</button>)}</div>
              <div class="vorrat">{a.kacheln!.angebot.map((k, i) => <button key={i} type="button" class="kachel" disabled={gelegt.includes(i)} onClick={() => lege(i)}>{k}{i < 9 && <kbd>{i + 1}</kbd>}</button>)}</div>
            </div>
          )}

          {loesungOffen && !raten && !auswahl && bild.schildNachher && <Abschnitt label="Schreibung"><div class="kan" ref={kan} lang={bild.schildNachher.lang}>{bild.schildNachher.text}</div></Abschnitt>}
          {loesungOffen && !raten && bild.beispiel && (
            <Abschnitt label={bild.beispiel.label}>
              <div class="klammer"><span lang={bild.beispiel.lang} class="satz2 rb"><Satz segmente={bild.beispiel.segmente} zielklasse={bild.zielklasse} /></span>{bild.beispiel.text && <p class="de klein">{bild.beispiel.text}</p>}</div>
            </Abschnitt>
          )}
          {loesungOffen && !raten && notiz && <Abschnitt label="Notiz"><div class="klammer"><p class="de erl">{notiz}</p></div></Abschnitt>}
          {loesungOffen && !raten && bild.erlaeuterungen.map((x) => <Abschnitt key={x.label} label={x.label}><div class="klammer"><p class="de erl">{x.text}</p></div></Abschnitt>)}
          {loesungOffen && !raten && bild.ton.length > 0 && (
            <Abschnitt label="Aussprache">
              <div class="spielen">{bild.ton.map((t, i) => <button key={t.zu} type="button" onClick={() => void spiele(inhalt.tonVon(t.zu)?.sha256)}><TonZeichen />{t.name}{i === 0 && <kbd>T</kbd>}</button>)}</div>
              {vorlage && !graph && <Aussprache lager={lager} eintrag={a.eintrag.id} vorlage={vorlage} hilfe={d.aussprache?.(a.eintrag)} name={bild.ton.find((t) => t.zu === a.eintrag.id)?.name} aktiv={spricht} taste />}
              <hr />
            </Abschnitt>
          )}

          {res && (tippen || kacheln) && (
            <div class="erg" role="status">
              <hr class="oben" />
              <p class="lab">Deine Antwort</p>
              <div class="marken">
                <span class={res.ergebnis === 'leer' || res.ergebnis === 'andere' ? 'm-grau' : istRichtig ? 'm-ja' : 'm-nein'} lang={res.ergebnis === 'leer' ? undefined : bild.eingabe?.lang}>
                  {res.ergebnis !== 'leer' && res.ergebnis !== 'andere' && (istRichtig ? <Haken /> : <Kreuz />)}
                  {res.ergebnis === 'leer' ? 'Weiß nicht' : kacheln ? gelegt.map((i) => a.kacheln!.angebot[i]).join('') : eigene}{urteil && <b>{urteil}</b>}
                </span>
              </div>
            </div>
          )}
          {anderer && <p class="note">Deine Antwort gehört zu <span lang={anderer.lang}>{anderer.titel}{anderer.neben && ` (${anderer.neben})`}</span>: {anderer.text}</p>}
          {anderes && <p class="note">Deine Antwort passt zu <span lang={anderes.lang}>{anderes.titel}{anderes.neben && ` (${anderes.neben})`}</span>.</p>}
          {res && note && <p class="note">{note}</p>}

          {loesungOffen && !einf && bild.lektion && <details class={`thema ${bild.zielklasse}`}><summary><i>Thema</i><span>{bild.lektion.titel}<em class="rb"><Schrift zeichen={bild.lektion.kurz} /></em></span><small>Lektion</small></summary><Lektionstext lager={lager} lektion={bild.lektion} ohneKurz /></details>}
          {loesungOffen && bild.verwandt.length > 0 && !raten && (
            <div class="tags">{bild.verwandt.map((v) => <span key={v.id} class={`rand ${v.klasse}`}><i>{v.art}</i><span lang={v.lang}>{v.titel}</span> {v.text}</span>)}</div>
          )}
          {!loesungOffen && <hr class="frage" />}
          <div class={`tags ${bild.zielklasse}`}>{bild.marken.map((m) => <span key={m} class="tag">{m}</span>)}{offen && <button type="button" class="kn imgraph" onClick={zeigeGraph}><Bildchen n="graph" g={16} />{verbunden ? 'Verwandte und Notiz' : 'Notiz und mehr'}<kbd>G</kbd></button>}</div>
        </div>
      </div>
      {graph && <div class="ueberlage" ref={lagen} tabIndex={-1}><Graph lager={lager} dunkel={dunkel} start={graph} zurueck={() => history.back()} /></div>}
      {!(auswahl && !res) && (
        <div class="fuss"><div class="mitte">
          {tippen && phase === 'frage' && <button type="button" class="go" onClick={pruefe}>Prüfen<kbd>Enter</kbd></button>}
          {kacheln && phase === 'frage' && <button type="button" class="go" ref={haupt} disabled={!gelegt.length} onClick={pruefeKacheln}>Prüfen<kbd>Enter</kbd></button>}
          {raten && <button type="button" class="go" ref={haupt} onClick={zeige}>Bedeutung zeigen<kbd>Enter</kbd></button>}
          {aufdecken && phase === 'frage' && !gezeigt && <button type="button" class="go" ref={haupt} onClick={decke}>Antwort zeigen<kbd>Enter</kbd></button>}
          {aufdecken && phase === 'frage' && gezeigt && (
            <>
              {bild.selbst && <span class="selbst">{bild.selbst}</span>}
              <button type="button" class="go" ref={haupt} onClick={() => void selbst(true)}>Gewusst<kbd>1</kbd></button>
              <button type="button" class="go zweit" onClick={() => void selbst(false)}>Nicht gewusst<kbd>2</kbd></button>
            </>
          )}
          {offen && <button type="button" class="go" ref={haupt} onClick={vor}>{!letzte ? 'Weiter' : runde ? 'Zum Ergebnis' : 'Zum Tagesabschluss'}<kbd>Enter</kbd></button>}
          {phase === 'frage' && (tippen || kacheln) && <button type="button" class="go zweit" onClick={weissNicht}>Weiß nicht<kbd>{tippen ? 'Enter ohne Eingabe' : '0'}</kbd></button>}
          {einf && <button type="button" class="go zweit" onClick={() => void fuehreEin('kenne')}>Kenne ich schon<kbd>K</kbd></button>}
          {korrigierbar && phase === 'fertig' && <button type="button" class="go zweit" onClick={korrigiere}>{istRichtig ? 'War falsch' : 'Meine Antwort war richtig'}<kbd>K</kbd></button>}
        </div></div>
      )}
    </section>
  );
}

/** Zwei verwechselte Einträge nebeneinander, bevor sie abgefragt werden. */
function Gegenueber({ lager, aufgabe, weiter, zurueck, beenden }: Rahmen & { aufgabe: Extract<Aufgabe, { art: 'paarschau' }> }) {
  const lage = useMemo(() => lager.lage(), []), { inhalt } = lage, fach = inhalt.fach.id, d = darstellungFuer(fach), beginn = useRef(Date.now()), haupt = useRef<HTMLButtonElement>(null), einmal = useRef(false);
  const vor = async () => {
    if (einmal.current) return;
    einmal.current = true;
    await lager.schreibe('paarschau', { fach, paar: aufgabe.paar.schluessel, dauerMs: Date.now() - beginn.current });
    weiter();
  };
  const beide = [aufgabe.paar.a, aufgabe.paar.b].map((id) => ({ id, ...d.kurz(id, lage), satz: d.beispiel?.(id, lage) })), abSperre = useMemo(sperre, []);
  useLayoutEffect(() => { haupt.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter' && (e.repeat || Date.now() - beginn.current < SPERRE_MS)) e.preventDefault();
      else if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') { e.preventDefault(); void vor(); } else if (e.key.toLowerCase() === 'z' && zurueck) { e.preventDefault(); zurueck(); }
    };
    document.addEventListener('keydown', f);
    return () => document.removeEventListener('keydown', f);
  }, [zurueck]);
  return (
    <section class="ueb" aria-label="Lernen" onClickCapture={abSperre}>
      <Kopf lager={lager} beenden={beenden} zurueck={zurueck} erledigt={false} tasteZ="Z" />
      <div class="body" tabIndex={-1}><div class="mitte">
        <p class="lab">Leicht zu verwechseln: Achte auf den Unterschied</p>
        <div class="paar">
          {beide.map((x) => (
            <div key={x.id} class={x.klasse}>
              <div class="bq"><span class="gross" lang={x.lang}>{x.titel}</span></div>
              {x.neben && <p class="lesung" lang={x.lang}>{x.neben}</p>}
              <p class="heisst">{x.text}</p>
              {x.ton && <TonKnopf spiele={() => void spiele(inhalt.tonVon(x.ton!)?.sha256)} name={`${x.titel} anhören`} />}
              {x.satz && <div class="klammer"><span lang={x.satz.lang} class="satz2 rb"><Satz segmente={x.satz.segmente} zielklasse={x.klasse} /></span>{x.satz.text && <p class="de klein">{x.satz.text}</p>}</div>}
            </div>
          ))}
        </div>
      </div></div>
      <div class="fuss"><div class="mitte"><button type="button" class="go" ref={haupt} onClick={() => void vor()}>Beide üben<kbd>Enter</kbd></button></div></div>
    </section>
  );
}
