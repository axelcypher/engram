import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Rundensicht, Tat, Zeilen } from '../core/tutor.ts';
import type { Lager } from './lager.ts';
import { Bildchen, fokussiere, Haken, mehrzahl, sperre } from './teile.tsx';
import { alsText, frage, type Thema, type Uebersicht } from './tutornetz.ts';

const NACHFRAGEN_MS = 1000, LANGE_MS = 25_000;
const WARTET = { vorwissen: 'Einen Moment, ich überlege mir eine Frage', weg: 'Dein Weg entsteht', schritt: 'Der nächste Schritt entsteht', anders: 'Deine Antwort wird angesehen', abschluss: 'Alles wird zusammengefasst' } as const;

function Wartet({ text }: { text: string }) {
  const [lange, setLange] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLange(true), LANGE_MS); return () => clearTimeout(t); }, []);
  return <div class="twartet" role="status"><i aria-hidden="true" /><span>{text} …{lange && <small>Das dauert gerade etwas länger. Du kannst auch weggehen, dein Stand bleibt.</small>}</span></div>;
}

const Anschauung = ({ a }: { a: Zeilen }) => (
  <figure class="tzeilen">{a.titel && <figcaption>{a.titel}</figcaption>}{a.zeilen.map((z, i) => <div key={i}><span>{z.text}</span>{z.marke && <em>{z.marke}</em>}</div>)}</figure>
);
const Erklaerung = ({ r }: { r: Rundensicht }) => <>{r.erklaerung.split(/\n{2,}/).map((t, i) => <p key={i} class="klammer ttext">{t}</p>)}{r.anschauung && <Anschauung a={r.anschauung} />}</>;
const antworttext = (r: Rundensicht) => (!r.antwort || r.antwort.weissNicht ? 'Weiß ich nicht' : (r.antwort.text ?? r.frage.moeglichkeiten[r.antwort.wahl!] ?? ''));

const Gesagt = ({ r }: { r: Rundensicht }) => <><p class="ba tantwort">{antworttext(r)}</p>{r.antwort?.grund && <p class="tweil">{r.antwort.grund}</p>}</>;

/** Erst wählen, dann begründen. „Weiß ich nicht“ geht sofort ab. */
function Wahl({ moeglichkeiten, nimm, zu, gewaehlt, grund, ab }: { moeglichkeiten: string[]; nimm: (i: number | null) => void; zu: boolean; gewaehlt?: number; grund?: { text: string; setze: (t: string) => void }; ab?: () => void }) {
  const feld = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (gewaehlt !== undefined) { fokussiere(feld.current); feld.current?.scrollIntoView({ block: 'nearest' }); } }, [gewaehlt]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (zu || e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return;
      if (e.key === '0') nimm(null); else if (moeglichkeiten[Number(e.key) - 1]) nimm(Number(e.key) - 1);
    };
    document.addEventListener('keydown', f);
    return () => document.removeEventListener('keydown', f);
  });
  return <div class="wahl">{moeglichkeiten.map((t, i) => <button key={t} type="button" class={`opt${gewaehlt === i ? ' gewaehlt' : ''}`} aria-pressed={grund ? gewaehlt === i : undefined} disabled={zu} onClick={() => nimm(i)}><kbd>{i + 1}</kbd><span>{t}</span></button>)}
    {grund && gewaehlt !== undefined && <label class="tgrund"><span>Warum?</span><textarea ref={feld} rows={2} maxLength={1000} value={grund.text} disabled={zu} enterkeyhint="send" onInput={(e) => grund.setze(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ab?.(); } }} /></label>}
    <button type="button" class="opt weiss" disabled={zu} onClick={() => nimm(null)}><kbd>0</kbd><span>Weiß ich nicht</span></button></div>;
}

/** Ein Thema mit dem KI-Tutor. Der Stand liegt auf dem Server, hier steht nur, was davon gerade zu sehen ist. */
export function Tutor({ id, lager, beenden, einstellungen }: { id: string; lager: Lager; beenden: () => void; einstellungen: () => void }) {
  const [s, setS] = useState<Thema>(), [fehler, setFehler] = useState(''), [sendet, setSendet] = useState(false);
  /** Welche Runde schon gelesen ist, also ihre Frage zeigt; und auf welchen früheren Schritt jemand zurückblickt. */
  const [gelesen, setGelesen] = useState(''), [rueck, setRueck] = useState<string>(), [text, setText] = useState(''), [gewaehlt, setGewaehlt] = useState<number>(), [offen, setOffen] = useState(false), [zwischen, setZwischen] = useState(''), [ohne, setOhne] = useState<ReadonlySet<number>>(new Set()), [clis, setClis] = useState<Uebersicht['clis']>([]);
  const flaeche = useRef<HTMLDivElement>(null), haupt = useRef<HTMLButtonElement>(null), feld = useRef<HTMLInputElement>(null), zfeld = useRef<HTMLInputElement>(null), nr = useRef(0), sendend = useRef(false);

  /** Eine Antwort, die unterwegs überholt wurde, gilt nicht mehr. */
  const hole = useCallback(async (tat?: Tat) => {
    const n = ++nr.current;
    try { const x = await frage<Thema>(`/themen/${encodeURIComponent(id)}`, tat); if (n === nr.current) { setS(x); setFehler(''); } return true; } catch (e) { if (n === nr.current) setFehler(alsText(e)); return false; }
  }, [id]);
  const tue = useCallback(async (tat: Tat) => {
    if (sendend.current) return false;
    sendend.current = true;
    setSendet(true);
    const gut = await hole(tat);
    // Auf einem anderen Gerät kann es weitergegangen sein. Der Hinweis bleibt stehen, der Stand wird frisch.
    if (!gut) { const n = ++nr.current; try { const x = await frage<Thema>(`/themen/${encodeURIComponent(id)}`); if (n === nr.current) setS(x); } catch { /* die Meldung steht schon da */ } }
    sendend.current = false;
    setSendet(false);
    return gut;
  }, [hole, id]);
  const wartetAuf = s?.wartet && !s.wartet.fehler ? s.wartet.art : undefined, letzte = s?.zwischen.at(-1), antwortet = !!letzte && letzte.antwort === undefined && !letzte.fehler;
  useEffect(() => {
    void hole();
    frage<Uebersicht>('').then((x) => setClis(x.clis), () => {});
    const f = () => { if (document.visibilityState === 'visible' && !sendend.current) void hole(); };
    document.addEventListener('visibilitychange', f);
    return () => { document.removeEventListener('visibilitychange', f); nr.current++; };
  }, [hole]);
  useEffect(() => {
    if (!wartetAuf && !antwortet && !(fehler && !s)) return;
    const t = setInterval(() => { if (!sendend.current && document.visibilityState === 'visible') void hole(); }, NACHFRAGEN_MS);
    return () => clearInterval(t);
  }, [wartetAuf, antwortet, hole, !!fehler && !s]);

  const schritt = s?.weg.find((x) => x.id === (rueck ?? s.jetzt)), runden = (schritt && s?.runden[schritt.id]) || [], n = runden.length - 1, r = runden[n], vorher = runden[n - 1];
  const schluessel = s ? `${s.phase}|${schritt?.id}|${n}|${s.vorfrage?.nummer}|${wartetAuf ?? ''}|${!!r?.urteil}` : '', fragt = !rueck && gelesen === `${schritt?.id}|${n}`, stelle = `${schluessel}|${fragt}`;
  const abSperre = useMemo(sperre, [stelle]);
  useEffect(() => {
    flaeche.current?.scrollTo(0, 0);
    if (offen) return;
    if (feld.current) fokussiere(feld.current); else (haupt.current ?? flaeche.current)?.focus({ preventScroll: true });
  }, [stelle]);
  useEffect(() => { setText(''); setGewaehlt(undefined); }, [schritt?.id, n, s?.vorfrage?.nummer]);
  useEffect(() => { if (offen) zfeld.current?.focus(); }, [offen]);

  if (!s) return <section class="ueb a-tutor" aria-label="Lernen"><div class="kopf"><Zu beenden={beenden} /></div><div class="body"><div class="mitte">{fehler ? <p class="hint" role="alert">{fehler}</p> : <Wartet text="Dein Thema wird geöffnet" />}</div></div></section>;

  const nummer = schritt ? s.weg.indexOf(schritt) + 1 : 0, von = s.weg.length, offene = s.weg.filter((x) => x.stand === 'offen').length, lernt = s.phase === 'lernen' || !!rueck, karten = s.abschluss?.karten ?? [], behalten = karten.flatMap((_, i) => (ohne.has(i) ? [] : [i]));
  const lies = () => setGelesen(`${schritt!.id}|${n}`), geh = (x?: string) => { setRueck(x); setOffen(false); };
  const sende = async (tat: Tat) => { setOffen(false); return tue(tat); };
  const antworte = (a: { wahl?: number; grund?: string; text?: string }) => void sende({ art: 'antworte', schritt: schritt!.id, runde: n, ...a });
  const fragZwischen = async () => { const t = zwischen.trim(); if (t && !antwortet && (await tue({ art: 'zwischenfrage', text: t }))) setZwischen(''); };
  const zu = sendet || !!wartetAuf, grund = { text, setze: setText };

  let inhalt: ComponentChildren = null, knopf: { text: string; tue: () => void; zu?: boolean } | undefined, zweit: { text: string; tue: () => void } | undefined;
  const urteil = (x: Rundensicht, gut: boolean) => <><p class="lab">Aus dem Kopf</p><p class="bq tfrage">{x.frage.text}</p><Gesagt r={x} /><p class={`turteil ${gut ? 'ja' : 'nein'}`}>{gut && <Haken />}{gut ? 'Stimmt' : x.urteil?.auswahlStimmt ? 'Die Wahl stimmt, die Begründung noch nicht' : x.fehlt ? 'Dafür fehlt noch etwas' : 'Noch nicht, anders erklärt'}</p></>;

  if (rueck && schritt) {
    const gut = r?.urteil?.richtig;
    inhalt = <><p class="lab">Schritt {nummer} von {von}, schon verstanden</p><p class="bq tname">{schritt.name}</p>{r ? <Erklaerung r={r} /> : <p class="klammer ttext">{schritt.aussage}</p>}{r && gut && <div class="trueck"><p class="bq tfrage">{r.frage.text}</p><Gesagt r={r} /><p class="klammer ttext">{r.urteil!.rueckmeldung ?? r.urteil!.bestaetigung}</p></div>}</>;
    knopf = { text: s.phase === 'lernen' ? 'Zurück zum Schritt' : 'Zurück', tue: () => geh() };
  } else if (s.phase === 'vorwissen' && s.vorfrage && !wartetAuf) {
    const v = s.vorfrage, ab = () => { if (!zu && gewaehlt !== undefined && text.trim()) void sende({ art: 'vorwissen', frage: v.nummer, wahl: gewaehlt, grund: text.trim() }); };
    inhalt = <><p class="lab">Was weißt du schon? Frage {v.nummer + 1}, höchstens {v.hoechstens}</p><p class="bq tfrage">{v.text}</p><Wahl moeglichkeiten={v.moeglichkeiten} zu={zu} gewaehlt={gewaehlt} grund={v.begruenden ? grund : undefined} ab={ab} nimm={(wahl) => { if (wahl === null || !v.begruenden) void sende({ art: 'vorwissen', frage: v.nummer, wahl }); else setGewaehlt(wahl); }} /></>;
    if (gewaehlt !== undefined) knopf = { text: 'Antworten', tue: ab, zu: zu || !text.trim() };
  } else if (s.phase === 'weg' && !wartetAuf && von > 0) {
    inhalt = <>
      <h1>Dein Weg</h1>
      <p class="leiste">{offene === von ? `${von} Schritte bis zum Ziel. Was du schon kennst, kannst du überspringen.` : offene ? `Noch ${offene} von ${von} Schritten. Den Rest kennst du schon, du kannst ihn trotzdem dazunehmen.` : 'Du kennst alles schon. Nimm dazu, was du auffrischen willst.'}</p>
      <ol class="tplan">{s.weg.map((x, i) => <li key={x.id}><span class={`tkn${x.stand === 'offen' ? '' : ' kann'}`} aria-hidden="true">{x.stand === 'offen' ? i + 1 : <Haken />}</span><b class={x.stand === 'offen' ? '' : 'kannb'}>{x.name}</b><button type="button" class="link" disabled={sendet} aria-label={`${x.name}: ${x.stand === 'offen' ? 'Kenne ich' : 'Doch erklären'}`} onClick={() => void sende({ art: 'kenne', schritt: x.id, ja: x.stand === 'offen' })}>{x.stand === 'offen' ? 'Kenne ich' : 'Doch erklären'}</button></li>)}</ol>
    </>;
    knopf = { text: offene ? 'So lernen' : 'Zum Abschluss', tue: () => void sende({ art: 'beginne' }), zu };
  } else if (s.phase === 'lernen' && schritt && r) {
    if (r.urteil && !wartetAuf && (r.urteil.richtig || r.fehlt)) {
      inhalt = <>{urteil(r, r.urteil.richtig)}<p class="klammer ttext">{r.urteil.rueckmeldung ?? r.urteil.bestaetigung}</p>{r.fehlt && r.fehlt.id !== schritt.id && <p class="tdazu">Zuerst kommt ein neuer Schritt: <b>{r.fehlt.name}</b></p>}</>;
      knopf = { text: 'Weiter', tue: () => void sende({ art: 'weiter', schritt: schritt.id }), zu };
    } else if (r.antwort) {
      inhalt = <><p class="lab">Aus dem Kopf</p><p class="bq tfrage">{r.frage.text}</p><Gesagt r={r} /></>;
    } else if (fragt) {
      const frei = r.frage.art === 'frei', ab = () => { if (!zu && text.trim() && (frei || gewaehlt !== undefined)) antworte(frei ? { text: text.trim() } : { wahl: gewaehlt, grund: text.trim() }); };
      inhalt = <><p class="lab">Aus dem Kopf</p><p class="bq tfrage">{r.frage.text}</p>{frei ? <div class="eingabe"><input ref={feld} aria-label="Deine Antwort" maxLength={2000} value={text} autocomplete="off" enterkeyhint="send" onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ab(); } }} /><p class="erwartet">In deinen Worten, ein kurzer Satz reicht</p><button type="button" class="opt weiss" disabled={zu} onClick={() => antworte({})}>Weiß ich nicht</button></div> : <Wahl moeglichkeiten={r.frage.moeglichkeiten} zu={zu} gewaehlt={gewaehlt} grund={grund} ab={ab} nimm={(wahl) => (wahl === null ? antworte({}) : setGewaehlt(wahl))} />}</>;
      zweit = { text: 'Noch einmal lesen', tue: () => setGelesen('') };
      if (frei || gewaehlt !== undefined) knopf = { text: 'Antworten', tue: ab, zu: zu || !text.trim() };
    } else if (vorher?.urteil) {
      inhalt = <>{urteil(vorher, false)}<p class="klammer ttext">{vorher.urteil.rueckmeldung}</p><Erklaerung r={r} /></>;
      knopf = { text: 'Noch einmal versuchen', tue: lies };
    } else {
      inhalt = <><p class="lab">Schritt {nummer} von {von}{schritt.faustregel && ', eine Faustregel'}</p><p class="bq tname">{schritt.name}</p><Erklaerung r={r} /></>;
      knopf = { text: 'Verstanden, frag mich', tue: lies };
      zweit = { text: 'Kenne ich', tue: () => void sende({ art: 'kenne', schritt: schritt.id, ja: true }) };
    }
  } else if (s.phase === 'lernen' && schritt) inhalt = <><p class="lab">Schritt {nummer} von {von}</p><p class="bq tname">{schritt.name}</p></>;
  else if ((s.phase === 'abschluss' || s.phase === 'fertig') && s.abschluss) {
    const fertig = s.phase === 'fertig', liste = fertig ? s.behalten : karten.map((_, i) => i);
    inhalt = <>
      <h1>{s.titel}</h1><p class="leiste">{fertig ? 'Verstanden.' : 'Geschafft. So hängt es zusammen:'}</p>
      <ul class="tkette">{s.abschluss.zusammenhang.map((t, i) => <li key={i}>{t}</li>)}</ul>
      {liste.length > 0 && <><h2>{fertig ? 'Deine Karten' : 'Als Karten behalten?'}</h2>{!fertig && <p class="leiste tknapp">Was du ankreuzt, kommt ab morgen in deine Wiederholungen.</p>}
        <ul class="tkarten">{liste.map((i) => { const k = karten[i]!, t = <span><b>{k.frage}</b><span>{k.antwort}</span></span>; return <li key={i}>{fertig ? t : <label><input type="checkbox" checked={!ohne.has(i)} onChange={() => setOhne((alt) => { const neu = new Set(alt); if (!neu.delete(i)) neu.add(i); return neu; })} />{t}</label>}</li>; })}</ul></>}
    </>;
    knopf = fertig ? { text: 'Beenden', tue: beenden } : { text: behalten.length ? `${behalten.length} ${mehrzahl(behalten.length, ['Karte', 'Karten'])} behalten` : 'Ohne Karten beenden', zu, tue: () => void sende({ art: 'karten', nummern: behalten }).then((gut) => { if (gut) { void lager.gleicheAb(); beenden(); } }) };
  }

  const kaputt = !rueck && s.wartet?.fehler, andere = clis.find((c) => c.cli !== s.cli), kannFragen = !rueck && (s.phase === 'weg' || s.phase === 'lernen') && von > 0;
  const hier = s.zwischen.filter((z) => z.schritt === s.jetzt);
  if (kaputt) { knopf = { text: 'Noch einmal', tue: () => void sende({ art: 'nochmal' }), zu }; zweit = andere && { text: `Mit ${andere.name} weiter`, tue: () => void sende({ art: 'nochmal', cli: andere.cli }) }; }
  return (
    <section class="ueb a-tutor" aria-label="Lernen" onClickCapture={abSperre}>
      <div class="kopf">
        <Zu beenden={beenden} />
        <div class="tweg">{s.weg.map((x) => { const ist = lernt && x.id === schritt?.id, war = x.stand === 'sitzt'; return <button key={x.id} type="button" class={ist ? 'ist' : war ? 'war' : x.stand === 'kannte' ? 'kannte' : ''} disabled={ist || !(war || (rueck && x.id === s.jetzt))} aria-label={`${x.name}${war ? ', verstanden' : x.stand === 'kannte' ? ', kanntest du schon' : ''}`} title={x.name} onClick={() => geh(x.id === s.jetzt ? undefined : x.id)}><i /></button>; })}</div>
        <span class="stand">{s.phase === 'vorwissen' ? 'Vorwissen' : s.phase === 'weg' ? 'Dein Weg' : schritt ? `${nummer} von ${von}` : 'Abschluss'}</span>
        {kannFragen && <button type="button" class="leise" aria-expanded={offen} aria-label="Zwischenfrage" onClick={() => setOffen(!offen)}><Bildchen n="satz" /><span>Zwischenfrage</span></button>}
      </div>
      <div class="body" ref={flaeche} tabIndex={-1}><div class="mitte"><div class="tutor" aria-live="polite">
        {inhalt}
        {!rueck && wartetAuf && <Wartet key={wartetAuf} text={WARTET[wartetAuf]} />}
        {kaputt && <p class="tfehler" role="alert">{kaputt}{/nicht angemeldet/.test(kaputt) && <> <button type="button" class="link" onClick={einstellungen}>Zu den Einstellungen</button></>}</p>}
        {fehler && <p class="tfehler" role="alert">{fehler}</p>}
      </div></div></div>
      {(knopf || zweit) && <div class="fuss"><div class="mitte">{zweit && <button type="button" class="go zweit" disabled={zu} onClick={zweit.tue}>{zweit.text}</button>}{knopf && <button type="button" class="go" ref={haupt} disabled={knopf.zu} onClick={knopf.tue}>{knopf.text}</button>}</div></div>}
      {offen && kannFragen && (
        <div class="tzw" role="dialog" aria-label="Zwischenfrage" onKeyDown={(e) => { if (e.key === 'Escape') setOffen(false); }}>
          <div class="tzwk"><b>Was ist unklar?</b><button type="button" class="leise" aria-label="Schließen" onClick={() => setOffen(false)}><Bildchen n="zu" /></button></div>
          <div class="tzwl">{hier.map((z, i) => <div key={i}><p class="tzwf">{z.frage}</p>{z.antwort ? <p class="tzwa">{z.antwort}</p> : z.fehler ? <p class="tzwa">{z.fehler}</p> : <Wartet text="Einen Moment" />}</div>)}</div>
          <form onSubmit={(e) => { e.preventDefault(); void fragZwischen(); }}><input ref={zfeld} class="feld" aria-label="Deine Frage" maxLength={1000} value={zwischen} autocomplete="off" enterkeyhint="send" onInput={(e) => setZwischen(e.currentTarget.value)} /><button type="submit" class="go" disabled={sendet || antwortet || !zwischen.trim()}>Fragen</button></form>
        </div>
      )}
    </section>
  );
}

const Zu = ({ beenden }: { beenden: () => void }) => <button type="button" class="leise" aria-label="Beenden" onClick={beenden}><Bildchen n="zu" /><span>Beenden</span></button>;
