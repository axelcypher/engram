import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { antwortDaten } from '../core/antwort.ts';
import { kartenId } from '../core/lernstand.ts';
import type { Pruefung } from '../core/pruefung.ts';
import {
  aufbau, einstufung, gleicherLaut, gruppeVon, mitglieder, naechsteInSchleife, naechsteLektion, nurImWort, offenIn, type Schleifenaufgabe, type Schleifenstand, type Wortaufgabe, serie, tippbar, wortantwort, zaehle,
} from '../core/schleife.ts';
import type { Lage, Lernaufgabe } from '../core/sitzung.ts';
import type { AntwortDaten, Eintrag, Ergebnis } from '../core/types.ts';
import { mische, zufall } from '../core/zufall.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import type { Lager } from './lager.ts';
import { Bildchen, fokussiere, Haken, Kreuz, mehrzahl, sperre, SPERRE_MS, TonKnopf } from './teile.tsx';
import { Serienzeichen, Tafel } from './Tafel.tsx';
import { halt, spiele } from './ton.ts';

/** Was in der Schleife gerade läuft. Steht im Verlauf, damit Neuladen dabei bleibt. */
export type Lauf =
  | { art: 'lernen'; gruppe: string; lektion?: string }
  | { art: 'einstufung'; gruppe: string; lektion?: string; rest?: boolean }
  | { art: 'frei'; gruppe: string; lektion?: string; woerter?: boolean };

const WORT_ZEIGEN_MS = 1700, GEHOER_ZEIGEN_MS = 700, LEER_SPERRE_MS = 700, FRAGT_NACH = 5, LEISTE_HOECHSTENS = 8;
const kreislage = (lager: Lager): Lage => lager.lage(lager.fach, lager.kreis()!.id);

export function Schleife({ lager, beenden }: { lager: Lager; beenden: () => void }) {
  const [lauf, setLauf] = useState<Lauf>(() => (history.state as { lauf?: Lauf } | null)?.lauf ?? { art: 'lernen', gruppe: lager.gruppe }), [zug, setZug] = useState(0);
  const beginne = (neu: Lauf) => { halt(); history.replaceState({ ...(history.state as object | null), lauf: neu }, ''); if (neu.gruppe !== lager.gruppe) lager.waehleGruppe(neu.gruppe); setLauf(neu); setZug((n) => n + 1); };
  useEffect(() => halt, []);
  return lauf.art === 'einstufung' ? <Einstufung key={zug} lager={lager} lauf={lauf} beginne={beginne} beenden={beenden} /> : <Runde key={zug} lager={lager} lauf={lauf} beginne={beginne} beenden={beenden} />;
}

interface Rahmen<L extends Lauf> { lager: Lager; lauf: L; beginne: (l: Lauf) => void; beenden: () => void }
/** Die letzten Antworten, klein über der Frage: So sieht man das Ergebnis, ohne auf „Weiter“ zu warten. */
interface Spur { nr: number; text: string; laut: string; gut: boolean }

function Kopf({ beenden, zurueck, alt, children }: { beenden: () => void; zurueck?: () => void; alt: boolean; children: ComponentChildren }) {
  return (
    <div class="kopf zkopf">
      <button type="button" class="leise" onClick={beenden}><Bildchen n="zu" g={15} />Beenden</button>
      <div class="zstand">{children}</div>
      {zurueck ? <button type="button" class="leise" onClick={zurueck} aria-label="Rückgängig"><Bildchen n="zurueck" g={16} /><span>Rückgängig</span><kbd>{alt ? 'Alt+Z' : 'Z'}</kbd></button> : <span class="leise" />}
    </div>
  );
}

/** Tasten für eine Ansicht. Im Eingabefeld gilt nur, was `imFeld` annimmt. */
function useTasten(f: (e: KeyboardEvent, taste: string, imFeld: boolean) => boolean) {
  const jetzt = useRef(f);
  jetzt.current = f;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey) return;
      const ziel = e.target as HTMLElement, c = e.altKey ? `alt+${e.code.replace('Key', '').toLowerCase()}` : e.key.toLowerCase();
      if (c === 'enter' && ['BUTTON', 'A'].includes(ziel.tagName) && !e.repeat) return;
      if (e.repeat && (c === 'enter' || ziel.tagName !== 'INPUT')) return e.preventDefault();
      if (jetzt.current(e, c, ziel.tagName === 'INPUT')) e.preventDefault();
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, []);
}

/** Lernen und freies Üben: eine Frage nach der anderen, bis man aufhört. */
function Runde({ lager, lauf, beginne, beenden }: Rahmen<Extract<Lauf, { art: 'lernen' | 'frei' }>>) {
  const l = kreislage(lager), { inhalt, stand } = l, fach = inhalt.fach.id, r = inhalt.schleife!, d = darstellungFuer(fach).schleife!, frei = lauf.art === 'frei';
  const [lektion] = useState(() => lauf.lektion ?? (frei ? undefined : naechsteLektion(l, lauf.gruppe)?.id));
  const erklaert = useRef(new Set<string>());
  // Beim freien Üben zählt eine eigene Abschrift der Serien, der Lernstand bleibt unberührt
  const eigene = useRef<{ stand: Schleifenstand; vorher: { stand: Schleifenstand; ereignis: Promise<string>; letzter?: string; richtig: number }[]; letzter?: string; richtig: number } | undefined>(undefined);
  if (frei && !eigene.current) eigene.current = { stand: abschrift(stand.schleife), vorher: [], richtig: 0 };
  const hole = (): Schleifenaufgabe | null => naechsteInSchleife(kreislage(lager), { gruppe: lauf.gruppe, lektion, erklaert: erklaert.current, ...(lauf.art === 'frei' && { nur: { lektion: lauf.lektion, woerter: lauf.woerter } }) }, eigene.current?.stand, eigene.current?.letzter);
  const [{ a, nr }, setAufgabe] = useState(() => ({ a: hole(), nr: 0 })), [spur, setSpur] = useState<Spur[]>([]);
  const beruehrt = useRef(false), fremd = useRef(lager.fremd);
  const weiter = useCallback(() => { beruehrt.current = false; fremd.current = lager.fremd; setAufgabe((x) => ({ a: hole(), nr: x.nr + 1 })); }, []);
  // Ein anderes Gerät hat weitergelernt: Eine noch unberührte Frage kann schon überholt sein.
  useEffect(() => { if (lager.fremd !== fremd.current && !beruehrt.current) weiter(); }, [lager.fremd]);

  const schreibe = (daten: AntwortDaten) => {
    beruehrt.current = true;
    if (!eigene.current) { void lager.schreibe('antwort', daten); return; }
    const x = eigene.current, e = lager.schreibe('antwort', { ...daten, modus: 'frei', einzeln: undefined, bewertung: undefined, verwechselt: undefined });
    x.vorher.push({ stand: abschrift(x.stand), ereignis: e.then((y) => y.id), letzter: x.letzter, richtig: x.richtig });
    zaehle(x.stand, { ...daten, modus: 'schleife' }, r);
    x.letzter = daten.eintrag;
    if (daten.ergebnis === 'richtig') x.richtig++;
  };
  const letzterSchritt = stand.tag(l.lerntag).schritte.at(-1), kannZurueck = frei ? eigene.current!.vorher.length > 0 : !!letzterSchritt;
  const zurueck = kannZurueck ? () => {
    halt();
    const x = eigene.current, v = x?.vorher.pop();
    if (x && v) { x.richtig = v.richtig; x.stand = v.stand; x.letzter = v.letzter; void v.ereignis.then((zu) => lager.schreibe('rueckgaengig', { zu })); }
    else if (letzterSchritt) void lager.schreibe('rueckgaengig', { zu: letzterSchritt.id });
    setSpur((s) => s.slice(0, -1));
    weiter();
  } : undefined;
  const merke = (text: string, laut: string, gut: boolean) => setSpur((s) => [...s.slice(-5), { nr, text, laut, gut }]);

  const aktuell = lektion ? inhalt.eintrag(lektion) : undefined, tippt = a?.art === 'wort' || (a?.art === 'lernen' && a.typ.art === 'tippen');
  const kopf = (
    <Kopf beenden={beenden} zurueck={zurueck} alt={tippt}>
      {!lager.online && <span class="offline">offline</span>}
      {frei ? <span class="stand">Frei üben: {aktuell?.titel ?? (lauf.woerter ? 'Wörter' : d.gruppen[lauf.gruppe])}{eigene.current!.vorher.length > 0 && `, ${eigene.current!.richtig} von ${eigene.current!.vorher.length} richtig`}</span>
        : aktuell ? <Lektionsleiste l={l} lektion={aktuell} /> : <span class="stand">{d.gruppen[lauf.gruppe]}: alles gelernt</span>}
    </Kopf>
  );
  const huelle = (kinder: ComponentChildren) => <section class="ueb schleife a-kanji" aria-label="Lernen">{kopf}{kinder}</section>;
  if (!a) return huelle(<Meldung titel="Hier gibt es noch nichts zu üben" text="Lerne zuerst ein paar Zeichen, dann kommen sie auch beim freien Üben dran."><button type="button" class="go" onClick={beenden}>Zur Übersicht</button></Meldung>);
  if (a.art === 'lektion') return huelle(<Lektionsanfang l={l} lektion={a.lektion} los={() => { erklaert.current.add(a.lektion.id); weiter(); }} kann={() => beginne({ art: 'einstufung', gruppe: lauf.gruppe, lektion: a.lektion.id })} />);
  if (a.art === 'geschafft') return huelle(<Geschafft lager={lager} l={l} lektion={a.lektion} naechste={a.naechste} gruppe={lauf.gruppe} beginne={beginne} beenden={beenden} />);
  if (a.art === 'paarschau') return huelle(<Paar key={nr} lager={lager} l={l} ids={[a.paar.a, a.paar.b]} zurueck={zurueck} weiter={(dauerMs) => { beruehrt.current = true; void lager.schreibe('paarschau', { fach, paar: a.paar.schluessel, dauerMs }); weiter(); }} />);
  if (a.art === 'lernen' && a.typ.art === 'einfuehrung') {
    return huelle(<Neu key={nr} lager={lager} l={l} e={a.eintrag} zurueck={zurueck} weiter={(dauerMs) => { beruehrt.current = true; void lager.schreibe('einfuehrung', { fach, eintrag: a.eintrag.id, wahl: 'weiter', dauerMs }); weiter(); }} />);
  }
  if (a.art === 'lernen' && a.typ.art === 'auswahl') {
    return huelle(<Gehoer key={nr} lager={lager} l={l} a={a} label={a.paar ? 'Leicht zu verwechseln: Was hörst du?' : 'Was hörst du?'} zurueck={zurueck} beruehre={() => { beruehrt.current = true; }}
      antworte={(gewaehlt, dauerMs) => { const gut = gewaehlt === a.eintrag.id; schreibe(antwortDaten(fach, a, { eingaben: [gewaehlt ?? ''], ergebnis: gut ? 'richtig' : gewaehlt ? 'falsch' : 'leer', anderer: gewaehlt && !gut ? gewaehlt : undefined, dauerMs })); merke(a.eintrag.titel!, d.laut(a.eintrag) ?? '', gut); }} weiter={weiter} />);
  }
  const karte = a.art === 'lernen' ? stand.karten.get(kartenId(a.eintrag.id, r.faehigkeit)) : undefined, faellig = !frei && !!karte && karte.faellig <= l.lerntag && karte.letzter < l.lerntag;
  return huelle(
    <Lesen lager={lager} l={l} nr={nr} a={a} spur={spur} zurueck={zurueck} beruehre={() => { beruehrt.current = true; }} weiter={weiter}
      label={a.art === 'wort' ? 'Wort' : a.paar ? 'Leicht zu verwechseln' : faellig ? 'Wiederholung' : ''}
      antworte={(p, eingabe, dauerMs) => {
        if (a.art === 'wort') { schreibe(wortantwort(inhalt, a, { eingabe, richtig: p.ergebnis === 'richtig', leer: p.ergebnis === 'leer', abweichend: p.abweichend ?? [], dauerMs })); const w = wortbild(l, a.wort); merke(w.silben.map((s) => s.text).join(''), w.silben.map((s) => s.laut).join(''), p.ergebnis === 'richtig'); }
        else { schreibe(antwortDaten(fach, a, { eingaben: [eingabe], ergebnis: p.ergebnis, anderer: p.anderer, dauerMs })); merke(a.eintrag.titel!, d.laut(a.eintrag) ?? '', p.ergebnis === 'richtig'); }
      }} />,
  );
}
const abschrift = (s: Schleifenstand): Schleifenstand => ({ ...s, je: new Map(s.je), worte: new Map(s.worte) });

function wortbild({ inhalt }: Lage, wort: Eintrag) {
  const aus = inhalt.modul.schleife!, gruppe = [...new Set(inhalt.schleifenreihe.map((e) => gruppeVon(inhalt, e)))].find((g) => aufbau(inhalt, g).worte.some((x) => x.wort.id === wort.id)), b = aufbau(inhalt, gruppe ?? '');
  return { ...darstellungFuer(inhalt.fach.id).schleife!.wort(wort, (aus.zerlege(wort, b.nachTitel) ?? []).flatMap((id) => inhalt.eintrag(id) ?? [])), nachTitel: b.nachTitel };
}

/** Die Zeichen der Lektion mit ihren Serien. Lesungen stehen hier nicht. */
function Lektionsleiste({ l, lektion }: { l: Lage; lektion: Eintrag }) {
  const alle = mitglieder(l.inhalt, lektion), d = darstellungFuer(l.inhalt.fach.id).schleife!, offen = offenIn(l, lektion), viele = alle.length > LEISTE_HOECHSTENS;
  // Bei langen Lektionen nur die Zeichen, um die es gerade geht
  const da = offen.filter((e) => l.stand.eingefuehrt.has(e.id)), zeigt = !viele ? alle : (da.length ? da : offen.length ? offen : alle).slice(0, l.inhalt.schleife!.neuAufEinmal);
  return (
    <div class="zleiste" role="img" aria-label={`Lektion ${lektion.titel}: ${alle.filter((e) => serie(l.stand.schleife, e.id).n >= l.inhalt.schleife!.sitztAb).length} von ${alle.length} sitzen`}>
      <span class="zname">{lektion.titel}{viele && ` ${alle.length - offen.length}/${alle.length}`}</span>
      <span class="zreihe" lang={d.lang}>{zeigt.map((e) => <span key={e.id}>{e.titel}<Serienzeichen l={l} e={e} /></span>)}</span>
    </div>
  );
}

type Wertung = Pruefung & { abweichend?: string[]; stellen?: number[] };

/** Zeichen oder Wort groß, Lesung tippen, Return. Das Feld bleibt über alle Fragen dasselbe, damit am Handy die Tastatur offen bleibt. */
function Lesen({ lager, l, nr, a, label, spur, ohneLoesung, antworte, weiter, zurueck, beruehre }: {
  lager: Lager; l: Lage; nr: number; a: Lernaufgabe | Wortaufgabe; label: string; spur?: Spur[]; ohneLoesung?: boolean;
  antworte: (p: Wertung, eingabe: string, dauerMs: number) => void; weiter: () => void; zurueck?: () => void; beruehre: () => void;
}) {
  const { inhalt } = l, d = darstellungFuer(inhalt.fach.id).schleife!, e = a.art === 'wort' ? a.wort : a.eintrag, w = a.art === 'wort' ? wortbild(l, a.wort) : undefined, r = inhalt.schleife!;
  interface Zustand { nr: number; phase: 'frage' | 'gezeigt' | 'richtig' | 'falsch'; text: string; hinweis: string; versuche: number; wertung?: Wertung; eingabe: string }
  const [z, setZ] = useState<Zustand>({ nr: -1, phase: 'frage', text: '', hinweis: '', versuche: 0, eingabe: '' }), jetzt: Zustand = z.nr === nr ? z : { nr, phase: 'frage', text: '', hinweis: '', versuche: 0, eingabe: '' };
  const setze = (x: Partial<Zustand>) => setZ({ ...jetzt, ...x }), { phase } = jetzt, aufdecken = a.typ.art === 'aufdecken';
  const feld = useRef<HTMLInputElement>(null), haupt = useRef<HTMLButtonElement>(null), beginn = useRef({ nr: -1, zeit: 0 }), seit = useRef(0);
  if (beginn.current.nr !== nr) beginn.current = { nr, zeit: Date.now() };
  useLayoutEffect(() => { seit.current = Date.now(); feld.current?.setAttribute('autocorrect', 'off'); (feld.current ?? haupt.current)?.focus({ preventScroll: true }); }, [nr, phase]);
  const ton = () => { if (!lager.schalter.ohneTon) void spiele(inhalt.tonVon(e.id)?.sha256); };
  // Nach einem richtigen Wort bleibt die Bedeutung kurz stehen
  useEffect(() => { if (phase !== 'richtig') return; const t = setTimeout(weiter, WORT_ZEIGEN_MS); return () => clearTimeout(t); }, [phase, nr]);

  const werte = (text: string): Wertung => (w ? inhalt.modul.schleife!.pruefeWort(text, e, w.nachTitel) : inhalt.pruefregel(e, r.faehigkeit).pruefe(text, inhalt.soll(e, r.faehigkeit, (id) => (l.stand.eingefuehrt.has(id) ? 0 : 1))));
  const schliesse = (p: Wertung, eingabe: string) => {
    antworte(p, eingabe, Date.now() - beginn.current.zeit);
    if (ohneLoesung) return weiter();
    ton();
    if (p.ergebnis !== 'richtig') return setze({ phase: 'falsch', wertung: p, eingabe, text: '', hinweis: '' });
    if (w) return setze({ phase: 'richtig', wertung: p, eingabe, text: '' });
    weiter();
  };
  const pruefe = () => {
    const text = feld.current?.value ?? jetzt.text, leer = !text.trim();
    if (phase === 'richtig') return weiter();
    if (phase === 'falsch') {
      if (leer) return;
      if (werte(text).ergebnis === 'richtig') return weiter();
      return setze({ text: '', hinweis: 'Noch nicht. Schau auf die Lesung und tipp sie noch einmal.' });
    }
    // Ein zweites Return nach der letzten Antwort heißt nicht „weiß nicht“
    if (leer && Date.now() - beginn.current.zeit < LEER_SPERRE_MS) return;
    const p = werte(text);
    if (p.ergebnis === 'fast' && !jetzt.versuche) return setze({ versuche: 1, hinweis: `${p.hinweis ?? 'Fast richtig.'} Ein Versuch noch.`, text: '' });
    schliesse(p.ergebnis === 'fast' || p.ergebnis === 'andere' ? { ...p, ergebnis: 'falsch' } : p, text.trim());
  };
  const weissNicht = () => schliesse({ ergebnis: 'leer', abweichend: [] }, '');
  const decke = () => { beruehre(); ton(); setze({ phase: 'gezeigt' }); };
  // Wer selbst urteilt, hat die Lösung schon gesehen
  const selbst = (gut: boolean) => { antworte({ ergebnis: gut ? 'richtig' : 'falsch', abweichend: [] }, '', Date.now() - beginn.current.zeit); weiter(); };
  useTasten((_, c, imFeld) => {
    if (c === 'alt+z' || (c === 'z' && !imFeld)) { zurueck?.(); return true; }
    if ((c === 'alt+t' || (c === 't' && !imFeld)) && phase !== 'frage') { ton(); return true; }
    if (imFeld) { if (c === 'enter') pruefe(); return c === 'enter'; }
    if (aufdecken && phase === 'gezeigt' && (c === '1' || c === '2')) { selbst(c === '1'); return true; }
    if (c !== 'enter' || Date.now() - seit.current < SPERRE_MS) return c === 'enter';
    if (aufdecken) { if (phase === 'frage') decke(); else selbst(true); } else pruefe();
    return true;
  });

  const offen = phase !== 'frage', falsch = phase === 'falsch', anderer = falsch && !w && jetzt.wertung?.anderer ? inhalt.eintrag(jetzt.wertung.anderer) : undefined, ab = new Set([...(jetzt.wertung?.abweichend ?? []), ...(falsch && a.art === 'wort' && a.fuer ? [a.fuer] : [])]);
  const tonDa = !!inhalt.tonVon(e.id), laut = w ? w.silben.map((s) => s.laut).join('') : d.laut(e);
  return (
    <>
      <div class="body"><div class="mitte zmitte">
        <Verlaufszeile spur={spur} lang={d.lang} />
        <p class="lab zlab">{label || '\u00a0'}</p>
        <div class={`zgross${w ? ' wort' : ''}`} lang={d.lang}>
          {w ? <span class="silben">{w.silben.map((s, i) => <span key={i} class={(jetzt.wertung?.stellen?.includes(i) ?? ab.has(s.id)) ? 'ab' : ''}>{s.text}{offen && <i lang="en">{s.laut}</i>}</span>)}</span> : e.titel}
        </div>
        {!w && <p class={`zlaut${offen ? '' : ' zu'}`} aria-hidden={!offen}>{offen ? laut : '\u00a0'}{offen && tonDa && <TonKnopf spiele={() => void spiele(inhalt.tonVon(e.id)?.sha256)} />}</p>}
        {w && offen && <p class="zsinn">{w.neben && <b class={w.klasse} lang={d.lang}>{w.neben}</b>}<span>{w.text}</span>{tonDa && <TonKnopf spiele={() => void spiele(inhalt.tonVon(e.id)?.sha256)} />}</p>}

        {!aufdecken && (
          <div class={`eingabe zfeld${falsch ? ' nach' : ''}${phase === 'richtig' ? ' gut' : ''}`}>
            <input ref={feld} value={phase === 'richtig' ? jetzt.eingabe : jetzt.text} readOnly={phase === 'richtig'} onInput={(x) => { beruehre(); setze({ text: x.currentTarget.value, hinweis: '' }); }} aria-label={falsch ? 'Lesung einmal nachtippen' : d.eingabe} autocomplete="off" autocapitalize="off" spellcheck={false} enterkeyhint="done" />
            <p class="erwartet">{falsch ? 'Tipp die Lesung einmal nach, das zählt nicht.' : phase === 'richtig' ? <span class="m-ja"><Haken />Richtig</span> : d.eingabe}</p>
          </div>
        )}
        <div aria-live="polite">
          {jetzt.hinweis && <p class="hint">{jetzt.hinweis}</p>}
          {falsch && <p class="zdeine"><span class={jetzt.eingabe ? 'm-nein' : 'm-grau'}>{jetzt.eingabe && <Kreuz />}{jetzt.eingabe || 'Weiß nicht'}</span></p>}
          {offen && jetzt.wertung?.hinweis && <p class="note">{jetzt.wertung.hinweis}</p>}
        </div>
        {offen && !w && (anderer && !gleicherLaut(inhalt, anderer, e)
          ? <Vergleich l={l} paar={[e, anderer]} lager={lager} namen={['Gefragt', 'Deine Antwort']} />
          : e.merkhilfe && <p class="zmerk">{e.merkhilfe}</p>)}
        {falsch && w && ab.size > 0 && <ul class="zab">{[...ab].flatMap((id) => { const x = inhalt.eintrag(id); return x ? [<li key={id}><b lang={d.lang}>{x.titel}</b><span>{d.laut(x) && <strong>{d.laut(x)}</strong>}{x.merkhilfe}</span></li>] : []; })}</ul>}
      </div></div>
      <div class="fuss"><div class="mitte">
        {aufdecken ? (phase === 'frage' ? <button type="button" class="go" ref={haupt} onClick={decke}>Lesung zeigen<kbd>Enter</kbd></button>
          : <><button type="button" class="go" ref={haupt} onClick={() => selbst(true)}>Gewusst<kbd>1</kbd></button><button type="button" class="go zweit" onClick={() => selbst(false)}>Nicht gewusst<kbd>2</kbd></button></>)
          : phase === 'frage' ? <><button type="button" class="go" onPointerDown={(x) => x.preventDefault()} onClick={pruefe}>Prüfen<kbd>Enter</kbd></button><button type="button" class="go zweit" onPointerDown={(x) => x.preventDefault()} onClick={weissNicht}>Weiß nicht</button></>
            : <>{falsch && <button type="button" class="go" onPointerDown={(x) => x.preventDefault()} onClick={pruefe}>Prüfen<kbd>Enter</kbd></button>}<button type="button" class="go zweit" onPointerDown={(x) => x.preventDefault()} onClick={weiter}>{falsch ? 'Ohne Nachtippen weiter' : 'Weiter'}</button></>}
      </div></div>
    </>
  );
}

const Verlaufszeile = ({ spur, lang }: { spur?: Spur[]; lang: string }) => (
  <p class="zspur" aria-live="polite">{spur?.slice(-5).map((s, i, alle) => <span key={s.nr} class={`${s.gut ? 'm-ja' : 'm-nein'}${i === alle.length - 1 ? ' jetzt' : ''}`}>{s.gut ? <Haken /> : <Kreuz />}<b lang={lang}>{s.text}</b><i>{s.laut}</i></span>)}</p>
);

/** Ein neues Zeichen kennenlernen. */
function Neu({ lager, l, e, weiter, zurueck }: { lager: Lager; l: Lage; e: Eintrag; weiter: (dauerMs: number) => void; zurueck?: () => void }) {
  const d = darstellungFuer(l.inhalt.fach.id).schleife!, beginn = useRef(Date.now()), haupt = useRef<HTMLButtonElement>(null), abSperre = useMemo(sperre, []), sha = l.inhalt.tonVon(e.id)?.sha256;
  const ton = () => void spiele(sha), los = () => { if (Date.now() - beginn.current >= SPERRE_MS) weiter(Date.now() - beginn.current); };
  useEffect(() => { fokussiere(haupt.current); if (!lager.schalter.ohneTon) ton(); }, []);
  useTasten((_, c) => { if (c === 'enter') los(); else if (c === 't') ton(); else if (c === 'z') zurueck?.(); else return false; return true; });
  return (
    <>
      <div class="body" onClickCapture={abSperre}><div class="mitte zmitte neu">
        <p class="lab zlab"><b>Neu</b></p>
        <div class="zgross" lang={d.lang}>{e.titel}</div>
        <p class="zlaut">{d.laut(e) ?? <small>hat allein keinen Laut</small>}{sha && <><TonKnopf spiele={ton} /><kbd>T</kbd></>}</p>
        {e.merkhilfe && <p class="zmerk">{e.merkhilfe}</p>}
      </div></div>
      <div class="fuss" onClickCapture={abSperre}><div class="mitte"><button type="button" class="go" ref={haupt} onClick={los}>Weiter<kbd>Enter</kbd></button></div></div>
    </>
  );
}

/** Ton hören, Zeichen auswählen. Zählt nicht als Antwort. */
function Gehoer({ lager, l, a, label, antworte, weiter, zurueck, beruehre }: { lager: Lager; l: Lage; a: Lernaufgabe; label: string; antworte: (gewaehlt: string | null, dauerMs: number) => void; weiter: () => void; zurueck?: () => void; beruehre: () => void }) {
  const { inhalt } = l, d = darstellungFuer(inhalt.fach.id).schleife!, [wahl, setWahl] = useState<string | null | undefined>(undefined), beginn = useRef(Date.now()), seit = useRef(0), haupt = useRef<HTMLButtonElement>(null);
  const ton = () => void spiele(inhalt.tonVon(a.eintrag.id)?.sha256), gut = wahl === a.eintrag.id, offen = wahl !== undefined;
  useEffect(ton, []);
  useEffect(() => { if (!gut) return; const t = setTimeout(weiter, GEHOER_ZEIGEN_MS); return () => clearTimeout(t); }, [gut]);
  useLayoutEffect(() => { if (offen && !gut) fokussiere(haupt.current); }, [offen]);
  const nimm = (o: string | null) => { if (offen) return; beruehre(); seit.current = Date.now(); setWahl(o); antworte(o, Date.now() - beginn.current); if (o !== a.eintrag.id) ton(); };
  useTasten((_, c) => {
    if (c === 't') ton();
    else if (c === 'z') zurueck?.();
    else if (/^[1-9]$/.test(c) && a.angebot![Number(c) - 1]) nimm(a.angebot![Number(c) - 1]!);
    else if (c === '0') nimm(null);
    else if (c === 'enter') { if (offen && Date.now() - seit.current >= SPERRE_MS) weiter(); } else return false;
    return true;
  });
  return (
    <>
      <div class="body"><div class="mitte zmitte">
        <p class="lab zlab">{label}</p>
        <button type="button" class="hoer zhoer" onClick={ton}><Bildchen n="spiel" g={20} /><span>Noch einmal hören</span><kbd>T</kbd></button>
        <div class={`zwahl w${a.angebot!.length}`}>
          {a.angebot!.map((o, i) => { const x = inhalt.eintrag(o)!, ja = o === a.eintrag.id; return <button key={o} type="button" class={offen ? (ja ? 'ja' : o === wahl ? 'nein' : 'aus') : ''} disabled={offen} onClick={() => nimm(o)}><b lang={d.lang}>{x.titel}</b><small>{offen ? <>{ja ? <Haken /> : o === wahl ? <Kreuz /> : null}{d.laut(x)}</> : <kbd>{i + 1}</kbd>}</small></button>; })}
        </div>
        {offen && !gut && <p class="note" role="status">{wahl === null ? 'Das war' : 'Zu hören war'} <span lang={d.lang}>{a.eintrag.titel}</span>, {d.laut(a.eintrag)}.{a.eintrag.merkhilfe && ` ${a.eintrag.merkhilfe}`}</p>}
      </div></div>
      <div class="fuss"><div class="mitte">{offen ? <button type="button" class="go" ref={haupt} onClick={weiter}>Weiter<kbd>Enter</kbd></button> : <button type="button" class="go zweit" onClick={() => nimm(null)}>Weiß nicht<kbd>0</kbd></button>}
        {!offen && <button type="button" class="link" onClick={() => { lager.setzeSchalter({ ohneTon: true }); weiter(); }}>Ohne Ton weiter</button>}</div></div>
    </>
  );
}

/** Zwei Zeichen nebeneinander mit ihren Merkhilfen. */
function Vergleich({ l, paar, lager, namen }: { l: Lage; paar: [Eintrag, Eintrag]; lager: Lager; namen?: [string, string] }) {
  const d = darstellungFuer(l.inhalt.fach.id).schleife!;
  return (
    <div class="paar zpaar">
      {paar.map((x, i) => (
        <div key={x.id}>
          {namen && <p class="lab">{namen[i]}</p>}
          <p class="zz"><b lang={d.lang}>{x.titel}</b><span>{d.laut(x)}</span>{l.inhalt.tonVon(x.id) && <TonKnopf name={`${x.titel} anhören`} spiele={() => { if (lager.hat()) void spiele(l.inhalt.tonVon(x.id)?.sha256); }} />}</p>
          {x.merkhilfe && <p class="zmerk">{x.merkhilfe}</p>}
        </div>
      ))}
    </div>
  );
}

function Paar({ lager, l, ids, weiter, zurueck }: { lager: Lager; l: Lage; ids: [string, string]; weiter: (dauerMs: number) => void; zurueck?: () => void }) {
  const beginn = useRef(Date.now()), haupt = useRef<HTMLButtonElement>(null), abSperre = useMemo(sperre, []), los = () => { if (Date.now() - beginn.current >= SPERRE_MS) weiter(Date.now() - beginn.current); };
  useEffect(() => fokussiere(haupt.current), []);
  useTasten((_, c) => { if (c === 'enter') los(); else if (c === 'z') zurueck?.(); else return false; return true; });
  return (
    <>
      <div class="body"><div class="mitte zmitte breit"><p class="lab">Leicht zu verwechseln: Achte auf den Unterschied</p><Vergleich lager={lager} l={l} paar={ids.map((id) => l.inhalt.eintrag(id)!) as [Eintrag, Eintrag]} /></div></div>
      <div class="fuss" onClickCapture={abSperre}><div class="mitte"><button type="button" class="go" ref={haupt} onClick={los}>Beide üben<kbd>Enter</kbd></button></div></div>
    </>
  );
}

const Meldung = ({ titel, text, children, dazu }: { titel: ComponentChildren; text?: ComponentChildren; children: ComponentChildren; dazu?: ComponentChildren }) => (
  <div class="body"><div class="mitte zmeldung"><h1>{titel}</h1>{text && <p class="leiste">{text}</p>}{dazu}<div class="knoepfe">{children}</div></div></div>
);

function Lektionsanfang({ l, lektion, los, kann }: { l: Lage; lektion: Eintrag; los: () => void; kann: () => void }) {
  const d = darstellungFuer(l.inhalt.fach.id).schleife!, r = l.inhalt.schleife!, f = lektion.fachdaten as Record<string, string>, haupt = useRef<HTMLButtonElement>(null), alle = mitglieder(l.inhalt, lektion), beginn = useRef(Date.now()), abSperre = useMemo(sperre, []);
  const auf = () => { if (Date.now() - beginn.current >= SPERRE_MS) los(); }, prueft = einstufung(l, gruppeVon(l.inhalt, lektion), lektion.id).grundlage.length > 0;
  useEffect(() => fokussiere(haupt.current), []);
  useTasten((_, c) => { if (c !== 'enter') return false; auf(); return true; });
  return (
    <div class="body" onClickCapture={abSperre}><div class="mitte zmeldung">
      <p class="datum">{d.gruppen[gruppeVon(l.inhalt, lektion)]}, {f[r.abschnitt]}</p>
      <h1>{lektion.titel}</h1>
      <p class="zneue" lang={d.lang}>{alle.map((e) => <span key={e.id}>{e.titel}</span>)}</p>
      <p class="zerkl">{f.erklaerung}</p>
      <div class="knoepfe"><button type="button" class="go" ref={haupt} onClick={auf}>Los<kbd>Enter</kbd></button>{prueft && <button type="button" class="link" onClick={kann}>Kann ich schon</button>}</div>
    </div></div>
  );
}

function Geschafft({ lager, l, lektion, naechste, gruppe, beginne, beenden }: { lager: Lager; l: Lage; lektion: Eintrag; naechste?: Eintrag; gruppe: string; beginne: (l: Lauf) => void; beenden: () => void }) {
  const d = darstellungFuer(l.inhalt.fach.id).schleife!, haupt = useRef<HTMLButtonElement>(null), beginn = useRef(Date.now()), abSperre = useMemo(sperre, []), alle = mitglieder(l.inhalt, lektion), nochmal = alle.filter((e) => l.stand.eingefuehrt.has(e.id) && serie(l.stand.schleife, e.id).n < l.inhalt.schleife!.sitztAb);
  const andere = Object.keys(d.gruppen).find((g) => g !== gruppe && naechsteLektion(l, g));
  const weiter = naechste ? () => beginne({ art: 'lernen', gruppe, lektion: naechste.id }) : andere ? () => beginne({ art: 'lernen', gruppe: andere }) : undefined;
  useEffect(() => fokussiere(haupt.current), []);
  useTasten((_, c) => { if (c !== 'enter' || Date.now() - beginn.current < SPERRE_MS) return c === 'enter'; (weiter ?? beenden)(); return true; });
  return (
    <div class="body" onClickCapture={abSperre}><div class="mitte zmeldung">
      <p class="datum">{lektion.titel}</p>
      <h1>{naechste ? 'Lektion geschafft' : `Alle ${d.gruppen[gruppe]} sitzen`}</h1>
      <p class="zneue sitzt" lang={d.lang}>{alle.map((e) => <span key={e.id}>{e.titel}<Serienzeichen l={l} e={e} /></span>)}</p>
      {nochmal.length > 0 && <p class="leiste"><span lang={d.lang}>{nochmal.map((e) => e.titel).join(' ')}</span>: zuletzt falsch, kommt zwischendurch wieder.</p>}
      <p class="leiste">{naechste ? <>Als Nächstes: <b>{naechste.titel}</b>, <span lang={d.lang}>{mitglieder(l.inhalt, naechste).slice(0, 5).map((e) => e.titel).join(' ')}{mitglieder(l.inhalt, naechste).length > 5 && ' …'}</span></> : 'Ab jetzt kommen sie nur noch ab und zu zum Auffrischen.'}</p>
      <div class="knoepfe">
        {weiter && <button type="button" class="go" ref={haupt} onClick={weiter}>{naechste ? 'Weiter' : `Weiter mit ${d.gruppen[andere!]}`}<kbd>Enter</kbd></button>}
        <button type="button" class={weiter ? 'link' : 'go'} ref={weiter ? undefined : haupt} onClick={beenden}>Schluss für heute</button>
      </div>
      {!lager.online && <p class="satzung">Keine Verbindung. Übertragen wird später.</p>}
    </div></div>
  );
}

/** Jedes noch nicht eingeführte Zeichen einmal, ohne Lösung. Richtig heißt gekonnt, sonst passiert nichts. */
function Einstufung({ lager, lauf, beginne, beenden }: Rahmen<Extract<Lauf, { art: 'einstufung' }>>) {
  const l = kreislage(lager), { inhalt } = l, fach = inhalt.fach.id, r = inhalt.schleife!, d = darstellungFuer(fach).schleife!, lektion = lauf.lektion ? inhalt.eintrag(lauf.lektion) : undefined;
  const [liste] = useState(() => { const x = einstufung(l, lauf.gruppe, lauf.lektion); return mische(lauf.rest ? x.rest : x.grundlage, zufall(crypto.randomUUID())); });
  const log = useRef<{ id: string; gut: boolean; ereignis: Promise<string> }[]>([]), [, zeichne] = useReducer((n: number) => n + 1, 0), [fragt, setFragt] = useState(false), [schluss, setSchluss] = useState(false), gefragtBei = useRef(0);
  const pos = log.current.length, e = liste[pos], fertig = schluss || !e, haupt = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (fertig || fragt) fokussiere(haupt.current); }, [fertig, fragt]);
  const zurueck = pos > 0 ? () => { const x = log.current.pop()!; gefragtBei.current = Math.min(gefragtBei.current, log.current.length); setSchluss(false); setFragt(false); void x.ereignis.then((zu) => lager.schreibe('rueckgaengig', { zu })); zeichne(undefined as never); } : undefined;
  const a = useMemo((): Lernaufgabe | undefined => (e ? { art: 'lernen', zweck: 'pruefung', eintrag: e, faehigkeit: r.faehigkeit, typ: tippbar(l, r.typen.tippen) } : undefined), [e, lager.schalter]);
  const antworte = (p: { ergebnis: Ergebnis; anderer?: string }, eingabe: string, dauerMs: number) => {
    const gut = p.ergebnis === 'richtig';
    log.current.push({ id: e!.id, gut, ereignis: lager.schreibe('antwort', antwortDaten(fach, a!, { eingaben: [eingabe], ergebnis: p.ergebnis, bewertung: gut ? 3 : 1, dauerMs })).then((x) => x.id) });
    const n = log.current.length, letzte = log.current.slice(Math.max(gefragtBei.current, n - FRAGT_NACH));
    if (letzte.length === FRAGT_NACH && letzte.every((x) => !x.gut) && n < liste.length) { gefragtBei.current = n; setFragt(true); }
  };
  const lernen = () => beginne({ art: 'lernen', gruppe: lauf.gruppe, lektion: lektion && offenIn(l, lektion).length ? lektion.id : undefined });
  const huelle = (kinder: ComponentChildren, mitKopf = true) => (
    <section class="ueb schleife a-kanji" aria-label="Einstufung">
      {mitKopf && <Kopf beenden={() => { if (pos) { setFragt(false); setSchluss(true); } else beenden(); }} zurueck={zurueck} alt={a?.typ.art === 'tippen' && !fragt}><div class="bahn" aria-hidden="true"><i style={{ width: `${(pos / Math.max(1, liste.length)) * 100}%` }} /></div><span class="stand">{fragt ? pos : Math.min(pos + 1, liste.length)} von {liste.length}</span></Kopf>}
      {kinder}
    </section>
  );
  if (fragt) {
    return huelle(<Meldung titel="Lieber von vorn?" text="Fünf Zeichen hintereinander waren nicht dabei. Du kannst weiter prüfen oder gleich mit der ersten Lektion anfangen. Was richtig war, bleibt.">
      <button type="button" class="go" ref={haupt} onClick={lernen}>Von vorn beginnen</button><button type="button" class="link" onClick={() => setFragt(false)}>Weiter prüfen</button>
    </Meldung>);
  }
  if (!fertig) return huelle(<Lesen lager={lager} l={l} nr={pos} a={a!} label={lektion ? `Kannst du „${lektion.titel}“ schon?` : 'Was kannst du schon?'} ohneLoesung antworte={antworte} weiter={() => zeichne(undefined as never)} zurueck={zurueck} beruehre={() => {}} />);

  const gut = log.current.filter((x) => x.gut).length, rest = !lauf.lektion && !lauf.rest && pos >= liste.length ? einstufung(l, lauf.gruppe).rest.length : 0, naechste = naechsteLektion(l, lauf.gruppe);
  return huelle(
    <div class="body"><div class="mitte zmeldung breit">
      <h1>{gut === pos && pos >= liste.length && pos ? 'Alles richtig' : `${gut} von ${pos} kannst du schon`}</h1>
      <p class="leiste">{gut < pos ? `${mehrzahl(pos - gut, ['Das fehlende Zeichen kommt', `Die ${pos - gut} fehlenden kommen`])} in den Lektionen als neu dran.` : naechste ? `Weiter geht es mit der Lektion „${naechste.titel}“.` : 'Ab jetzt kommen sie nur noch ab und zu zum Auffrischen.'}</p>
      <div class="knoepfe">
        {rest > 0 && <button type="button" class="go" ref={haupt} onClick={() => beginne({ art: 'einstufung', gruppe: lauf.gruppe, rest: true })}>Die übrigen {rest} prüfen</button>}
        {naechste && <button type="button" class={rest > 0 ? 'go zweit' : 'go'} ref={rest > 0 ? undefined : haupt} onClick={lernen}>Weiter lernen</button>}
        <button type="button" class="link" onClick={beenden}>Zur Übersicht</button>
        {zurueck && <button type="button" class="link" onClick={zurueck}>Letzte Antwort zurücknehmen</button>}
      </div>
      <Tafel l={l} gruppe={lauf.gruppe} nur={new Set(liste.map((x) => x.id))} ergebnis={new Map(log.current.map((x) => [x.id, x.gut]))} />
    </div></div>, false);
}
