import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { inSchleife } from '../core/bereiche.ts';
import { anteil, aufgabentypen, bestand, lernzeit, MINDESTENS, MINDESTENS_TYP, oftFalsch, rat, schluessel, schwierige, trefferquote, type Typwert, verstaendlich, verwechslungen, vorschau, ZEITRAUM, zusammen } from '../core/statistik.ts';
import { tagPlus, tageZwischen } from '../core/tag.ts';
import { heute } from '../core/tagesziel.ts';
import { darstellungFuer, einheitVon } from '../subjects/darstellungen.ts';
import { nichtMehrHeute } from '../subjects/rueckblick.ts';
import { kranz } from '../core/kranz.ts';
import { zustand } from '../core/graph.ts';
import { Anteil, Anteilsring, datum, Kalender, Tagessaeulen, Verlauf, zahl } from './diagramme.tsx';
import type { Listenfilter } from '../core/liste.ts';
import type { Lager } from './lager.ts';
import { modulname } from './speicher.ts';
import { Bildchen, type Bildname, Bereichswahl, Knotenbild, mehrzahl } from './teile.tsx';

const TEILE = { schwierig: 'Schwierige Einträge', verwechslungen: 'Verwechslungen', typen: 'Aufgabentypen', zeit: 'Lernzeit', saetze: '' } as const;
type Teil = keyof typeof TEILE;
const ausUrl = (): Teil | undefined => { const t = new URLSearchParams(location.search).get('teil'); return t && t in TEILE ? (t as Teil) : undefined; };
const prozent = (x: number) => `${zahl(Math.round(x * 100))} %`;
const minutenText = (m: number) => (m < 1 ? 'weniger als 1 Minute' : `${zahl(Math.round(m))} ${mehrzahl(Math.round(m), ['Minute', 'Minuten'])}`);

interface Schritt {
  /** Die Unterseite kam von der ersten Seite, „Zurück“ führt also dorthin. */
  statistik?: boolean;
  oben?: number;
  von?: string;
}

interface Wege {
  lager: Lager;
  /** Zur Seite eines Eintrags in der Liste. */
  zumEintrag: (id: string) => void;
  einstellungen: () => void;
  /** Freies Üben mit dieser Auswahl. */
  ueben: (f: Listenfilter) => void;
}

/** Vier Auswertungen auf der ersten Seite, die übrigen eine Ebene tiefer. */
export function Statistik({ lager, zumEintrag: oeffneEintrag, einstellungen: zuEinstellungen, ueben: zumUeben }: Wege) {
  const l = lager.lage(undefined, lager.blick), { inhalt, stand, lerntag } = l, d = darstellungFuer(inhalt.fach.id);
  const [teil, setTeil] = useState<Teil | undefined>(ausUrl), titel = useRef<HTMLHeadingElement>(null), erstes = useRef(true);
  const rollt = () => titel.current?.closest('.main');
  useEffect(() => { const p = () => { if (location.pathname === '/statistik') setTeil(ausUrl()); }; addEventListener('popstate', p); return () => removeEventListener('popstate', p); }, []);
  // Hinein beginnt es oben mit dem Fokus auf der Überschrift; zurück geht es an dieselbe Stelle, auch von der Seite eines Eintrags
  useEffect(() => {
    const st = history.state as Schritt | null, neu = erstes.current;
    erstes.current = false;
    if (neu && !st?.von) return;
    rollt()?.scrollTo(0, st?.oben ?? 0);
    ((st?.von && rollt()?.querySelector<HTMLElement>(`[data-von="${CSS.escape(st.von)}"]`)) || titel.current)?.focus({ preventScroll: true });
  }, [teil]);
  /** Merkt sich im Verlauf, von wo aus es weitergeht. */
  const verlasse = (von: string) => history.replaceState({ ...(history.state as Schritt | null), oben: rollt()?.scrollTop ?? 0, von }, '');
  const zumEintrag = (id: string) => { verlasse(id); oeffneEintrag(id); }, einstellungen = () => { verlasse('menge'); zuEinstellungen(); };
  const ueben = (f: Listenfilter) => { verlasse('ueben'); zumUeben(f); };
  const oeffne = (t: Teil) => { verlasse(t); history.pushState({ statistik: true }, '', `/statistik?teil=${t}`); setTeil(t); };
  const zurueck = () => { if ((history.state as Schritt | null)?.statistik) return history.back(); history.replaceState(null, '', '/statistik'); setTeil(undefined); };
  const name = (t: Teil) => (t === 'saetze' ? (d.verstaendlich ?? '') : TEILE[t]);
  if (teil && (teil !== 'saetze' || d.verstaendlich)) {
    return (
      <div class="seite stat">
        <button type="button" class="link zurueck" onClick={zurueck}><Bildchen n="weiter" g={15} />Statistik</button>
        <h1 ref={titel} tabIndex={-1}>{name(teil)}</h1>
        {teil === 'schwierig' ? <Schwierig lager={lager} zumEintrag={zumEintrag} ueben={ueben} /> : teil === 'verwechslungen' ? <Verwechselt lager={lager} zumEintrag={zumEintrag} /> : teil === 'typen' ? <Typen lager={lager} zumEintrag={zumEintrag} /> : teil === 'zeit' ? <Zeit lager={lager} einstellungen={einstellungen} /> : <Saetze lager={lager} zumEintrag={zumEintrag} />}
      </div>
    );
  }
  const alle = lager.bereiche(), b0 = alle.find((x) => x.id === lager.blick);
  const kopf = <h1 ref={titel} tabIndex={-1}>Statistik</h1>, b = bestand(l), aktiv = lager.aktive;
  const wahl = <>{aktiv.length > 1 && <div class="faecher" role="group" aria-label="Fach">{aktiv.map((f) => <button key={f.id} type="button" aria-pressed={f.id === lager.fach} onClick={() => lager.waehle(f.id)}>{modulname(f)}</button>)}</div>}{alle.length > 0 && <Bereichswahl bereiche={alle} wert={lager.blick} nimm={(x) => lager.waehleBlick(x)} />}</>;
  if (!b.verlauf.length) return <div class="seite stat">{kopf}{wahl}<p class="leiste">Hier siehst du, wie du vorankommst, sobald du die ersten {einheitVon(inhalt)[1]} gelernt hast.</p></div>;

  const rest = b0 || !alle.length ? heute(l) : undefined, p = rest ?? { ...lager.rest(), faellig: [] }, getan = stand.tag(lerntag).schritte.length, v = vorschau(l), summe = v.rueckstand + v.tage.reduce((n, t) => n + t.anzahl, 0), minuten = Math.max(1, Math.round(p.minuten)), uebrig = rest ? nichtMehrHeute(rest) : '';
  const pausiert = (aktiv.length > 1 && !!lager.fachwert<boolean>(lager.fach, 'pausiert')) || (!!b0 && !!lager.bereichswert<boolean>(lager.fach, b0, 'pausiert')), faellig = p.faellig.length, ziel = Math.round(lager.zeitziel(undefined, lager.blick)), zeiten = lernzeit(stand), quoten = trefferquote(l), r = rest && rat(l, { ziel, pausiert }, v, quoten, zeiten);
  const menge = <button type="button" class="link" data-von="menge" onClick={einstellungen}>Menge ändern</button>, genug = zusammen(quoten.values()).gesamt >= MINDESTENS;
  // In der Schleife heißt „sitzt“ etwas anderes: dreimal hintereinander richtig
  const sitzen = inSchleife(inhalt) ? 'gekonnt' : 'sitzen';
  const letzter = b.verlauf.at(-1)!, jetzt = [...zeiten].filter(([t]) => tageZwischen(t, lerntag) < ZEITRAUM), paare = verwechslungen(l), schwer = schwierige(l).length, saetze = d.verstaendlich && !inSchleife(inhalt) ? verstaendlich(inhalt, stand)[0] : undefined, typ = schwaechster(aufgabentypen(l));
  const tiefer: [Teil, Bildname, string][] = [
    ['schwierig', 'berg', schwer ? zahl(schwer) : 'keine'],
    ['verwechslungen', 'paar', paare.aktiv.length ? `${zahl(paare.aktiv.length)} ${mehrzahl(paare.aktiv.length, ['Paar', 'Paare'])} in Übung` : 'keine in Übung'],
    ['typen', 'stift', typ ? `am schwersten: ${d.typen[typ.typ] ?? typ.typ}` : 'Treffer und Dauer'],
    ['zeit', 'uhr', jetzt.length ? `im Schnitt ${minutenText(jetzt.reduce((n, [, m]) => n + m, 0) / jetzt.length)}` : ''],
    ...(saetze?.gesamt ? [['saetze', 'satz', `${zahl(saetze.ganz)} von ${zahl(saetze.gesamt)}`] as [Teil, Bildname, string]] : []),
  ];
  const gekonntAb = Math.round(inhalt.start.gekonntAbS), festAb = Math.round(inhalt.start.gefestigtAbS);
  return (
    <div class="seite stat breit">
      <header class="skopf">
        <div>{kopf}<p class="datum">Heute, {datum(lerntag, { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
        <dl class="sheute">
          <div><dt>Erledigt</dt><dd>{zahl(getan)}<small>{mehrzahl(getan, ['Aufgabe', 'Aufgaben'])}</small></dd></div>
          <div><dt>Offen</dt><dd>{zahl(p.aufgaben)}<small>{mehrzahl(p.aufgaben, ['Aufgabe', 'Aufgaben'])}</small></dd></div>
          {p.aufgaben > 0 && <div><dt>Noch etwa</dt><dd>{zahl(minuten)}<small>{mehrzahl(minuten, ['Minute', 'Minuten'])}</small></dd></div>}
        </dl>
        {(uebrig || (faellig > 0 && faellig < p.aufgaben)) && <p class="satzung">{faellig > 0 && faellig < p.aufgaben && `Davon ${mehrzahl(faellig, ['ist', 'sind'])} ${zahl(faellig)} fällige ${mehrzahl(faellig, ['Wiederholung', 'Wiederholungen'])}, der Rest ist Neues und Übung dazu. `}{uebrig}</p>}
      </header>
      {wahl}
      <div class="sspalten">
        <div>
          <section>
            <h2>Die nächsten 14 Tage</h2>
            {summe > 0 ? <Tagessaeulen name="Wiederholungen je Tag" tage={v.tage} rueckstand={v.rueckstand} einheit={['Wiederholung', 'Wiederholungen']} ruhe={<><b>{zahl(summe)}</b> {mehrzahl(summe, ['Wiederholung', 'Wiederholungen'])} <span>aus dem, was du bisher gelernt hast{v.rueckstand > 0 && `, davon ${zahl(v.rueckstand)} von früheren Tagen`}</span></>} /> : <p class="satzung">In den nächsten 14 Tagen steht noch keine Wiederholung an.</p>}
            {summe > 0 && <p class="satzung">{pausiert ? b0 ? 'Sobald du hier fortsetzt, brauchst' : 'Sobald du das Fach fortsetzt, brauchst' : 'In den nächsten 7 Tagen brauchst'} du dafür {v.minuten < 1 ? '' : 'etwa '}{minutenText(v.minuten)} am Tag{pausiert ? '.' : `, dazu kommt Neues. Dein Ziel: ${zahl(ziel)} Minuten.`} {r?.was === 'mehr' ? <>Wenn du magst, ist noch Platz für mehr Neues. {menge}</> : r && !r.schwach.length ? <>Mit weniger Neuem wird es leichter. {menge}</> : ''}</p>}
          </section>
          <section>
            <h2>Bestand</h2>
            {b.verlauf.length > 2
              ? <Verlauf name="Bestand über die Zeit" tage={b.verlauf.map((x) => x.tag)} reihen={[{ name: 'kennengelernt', werte: b.verlauf.map((x) => x.eingefuehrt) }, { name: sitzen, werte: b.verlauf.map((x) => x.gekonnt) }, { name: 'davon gefestigt', werte: b.verlauf.map((x) => x.gefestigt) }]} />
              : <p class="dlies"><span class="dlegende"><span class="wann">Heute</span>{([['kennengelernt', letzter.eingefuehrt], [sitzen, letzter.gekonnt], ['davon gefestigt', letzter.gefestigt]] as const).map(([name, n], j) => <span key={name}><i class={`d${j + 1}`} /><b>{zahl(n)}</b> {name}</span>)}</span></p>}
            <p class="satzung">„{sitzen[0]!.toUpperCase() + sitzen.slice(1)}“ heißt, du hast es schon einmal etwa {gekonntAb} Tage lang behalten, „gefestigt“ hält zurzeit mindestens {festAb}. {letzter.eingefuehrt >= b.gesamt ? `Alle ${zahl(b.gesamt)} ${einheitVon(inhalt)[1]} hast du kennengelernt.` : b.tage < 7 ? `Insgesamt sind es ${zahl(b.gesamt)} ${einheitVon(inhalt)[1]}. Nach einer Woche steht hier, wie schnell du vorankommst.` : <>
              {b.tempo > 0 ? `${b.tage < ZEITRAUM ? 'Bisher' : `In den letzten ${ZEITRAUM} Tagen`} kamen im Schnitt ${zahl(b.tempo, 1)} neue ${einheitVon(inhalt)[1]} am Tag dazu.` : `In den letzten ${ZEITRAUM} Tagen kam nichts Neues dazu.`}
              {b.durch && (b0 || !lager.bereiche().length) && (tageZwischen(lerntag, b.durch) > 3650 ? ` So dauert es länger als zehn Jahre, bis du alle ${zahl(b.gesamt)} kennst.` : ` So kennst du alle ${zahl(b.gesamt)} etwa ${tageZwischen(lerntag, b.durch) < 45 ? `am ${datum(b.durch, { day: 'numeric', month: 'long' })}` : `im ${datum(b.durch, { month: 'long', year: 'numeric' })}`}.`)}
            </>}</p>
          </section>
        </div>
        <aside>
          <section>
            <h2>Trefferquote<span>{ZEITRAUM} Tage</span></h2>
            {genug ? <>
              <ul class="quoten">{[...quoten].map(([f, q]) => { const da = q.gesamt >= MINDESTENS; return (
                <li key={f} class={da && anteil(q) < inhalt.start.erinnerung - 0.1 ? 'tief' : da ? '' : 'leer'}><Anteilsring wert={da ? anteil(q) : undefined} ziel={inhalt.start.erinnerung} /><p><b>{d.faehigkeiten[f] ?? f}</b><small>{da ? `${zahl(q.richtig)} von ${zahl(q.gesamt)} richtig` : `erst ${zahl(q.gesamt)} von ${MINDESTENS} Antworten`}</small></p></li>
              ); })}</ul>
              <p class="satzung">Beim ersten Versuch richtig, wenn eine Wiederholung fällig war. Der Strich ist das Ziel, {prozent(inhalt.start.erinnerung)}.</p>
            </> : <p class="satzung">Wie oft du bei fälligen Wiederholungen richtig liegst, steht hier ab {MINDESTENS} Antworten. Bisher sind es {zahl(zusammen(quoten.values()).gesamt)}.</p>}
            {r && r.schwach.length > 0 && <p class="satzung rat">{r.schwach.length === quoten.size && quoten.size > 1 ? 'Alle Richtungen liegen' : <>{new Intl.ListFormat('de').format(r.schwach.map((f) => `„${d.faehigkeiten[f] ?? f}“`))} {mehrzahl(r.schwach.length, ['liegt', 'liegen'])}</>} weit unter dem Ziel. Weniger Neues hilft, bis es besser geht. {menge}</p>}
          </section>
          <section>
            <h2>Genauer</h2>
            <div class="stiefer">{tiefer.map(([t, bild, wert]) => <button key={t} type="button" data-von={t} onClick={() => oeffne(t)}><Bildchen n={bild} g={18} /><span>{name(t)}<small>{wert}</small></span><Bildchen n="weiter" g={15} /></button>)}</div>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** Aufgabentyp mit genug Antworten, der deutlich unter den anderen liegt oder oft falsch ist. */
const schwaechster = (liste: Typwert[]): Typwert | undefined => liste.find((t) => t.gesamt >= MINDESTENS_TYP && anteil(t) < 0.85);

function Balken({ zeilen, ziel }: { zeilen: { name: string; wert?: number; text: string; dazu?: string; auch?: number }[]; ziel?: number }) {
  return <ul class="balkenliste">{zeilen.map((z) => <li key={z.name} tabIndex={-1}><span>{z.name}{z.dazu && <small>{z.dazu}</small>}</span>{<Anteil wert={z.wert} ziel={ziel} dazu={z.auch} />}<span class={z.wert === undefined ? 'ohnewert' : ''}>{z.text}</span></li>)}</ul>;
}

/** Ein Eintrag als Zeile, die zu seiner Seite führt. */
function Eintragszeile({ lager, id, zumEintrag, children }: { lager: Lager; id: string; zumEintrag: (id: string) => void; children?: ComponentChildren }) {
  const l = lager.lage(undefined, lager.blick), k = darstellungFuer(l.inhalt.fach.id).kurz(id, l), e = l.inhalt.eintrag(id)!;
  return <button type="button" data-von={id} onClick={() => zumEintrag(id)}><Knotenbild klasse={k.klasse} teile={kranz(l.inhalt, l.stand, e)} z={zustand(l.inhalt, l.stand, e, l.lerntag)} g={34} /><span class="swas"><span class="wort1" lang={k.lang}>{k.titel}{k.neben && <small>{k.neben}</small>}</span><span class="wort2">{k.text}</span></span>{children && <small>{children}</small>}<Bildchen n="weiter" g={14} /></button>;
}

function Schwierig({ lager, zumEintrag, ueben }: Pick<Wege, 'lager' | 'zumEintrag' | 'ueben'>) {
  const l = lager.lage(undefined, lager.blick), d = darstellungFuer(l.inhalt.fach.id), liste = schwierige(l), s = l.inhalt.start;
  if (!liste.length) return <p class="leiste">Zurzeit nichts. Hier steht {ZEITRAUM} Tage lang, was du schon konntest und dann {s.schwierigAb}-mal nicht gewusst hast.</p>;
  return (
    <>
      <p class="leiste">Hier hilft oft eine Eselsbrücke. Auf der Seite eines Eintrags kannst du sie notieren, angeben, womit du ihn verwechselst, oder ihn für 30 Tage aussetzen. <button type="button" class="link" data-von="ueben" onClick={() => ueben({ bereich: lager.blick, besonders: 'schwierig' })}>Frei üben</button></p>
      {([['Zuletzt falsch', false], ['Zuletzt richtig', true]] as const).map(([name, richtig]) => { const x = liste.filter((y) => y.zuletztRichtig === richtig); return x.length > 0 && <section key={name}><h2>{name}</h2><div class="szeilen">{x.map((y) => <Eintragszeile key={y.eintrag.id} lager={lager} id={y.eintrag.id} zumEintrag={zumEintrag}>{zahl(y.fehler)} von {zahl(y.antworten)} Mal nicht gewusst<span class="trenn"> · </span><br />{y.faehigkeiten.map((f) => d.faehigkeiten[f] ?? f).join(', ')}</Eintragszeile>)}</div></section>; })}
    </>
  );
}

function Verwechselt({ lager, zumEintrag }: Pick<Wege, 'lager' | 'zumEintrag'>) {
  const l = lager.lage(undefined, lager.blick), { aktiv, geschafft } = verwechslungen(l), tage = l.inhalt.start.verwechslungGeschaffteTage;
  const paar = (p: (typeof aktiv)[number], dazu: string) => <div key={p.schluessel} class="spaar"><p>{dazu}</p><div class="szeilen"><Eintragszeile lager={lager} id={p.a} zumEintrag={zumEintrag} /><Eintragszeile lager={lager} id={p.b} zumEintrag={zumEintrag} /></div></div>;
  return (
    <>
      <p class="leiste">{aktiv.length ? `Diese Paare übst du nebeneinander, bis du sie an ${tage} Tagen ohne Fehler unterscheidest.` : 'Zurzeit ist kein Paar in Übung. Verwechselst du zwei Einträge öfter, übst du sie nebeneinander, und sie stehen hier.'}</p>
      {aktiv.map((p) => paar(p, `${p.ereignisse.length}-mal verwechselt, an ${p.geschafft.length} von ${tage} Tagen geschafft`))}
      {geschafft.length > 0 && <><h2>Zuletzt geschafft</h2>{geschafft.map((p) => paar(p, `Geschafft am ${datum(p.beendet!, { day: 'numeric', month: 'long' })}`))}</>}
    </>
  );
}

function Typen({ lager, zumEintrag }: Pick<Wege, 'lager' | 'zumEintrag'>) {
  const l = lager.lage(undefined, lager.blick), d = darstellungFuer(l.inhalt.fach.id), liste = aufgabentypen(l);
  const schwach = schwaechster(liste), oft = schwach ? oftFalsch(l, schwach.typ) : [];
  if (!liste.length) return <p class="leiste">In den letzten {ZEITRAUM} Tagen gab es noch keine Aufgaben.</p>;
  return (
    <>
      <p class="leiste">Wie oft du je Aufgabentyp richtig lagst, in den letzten {ZEITRAUM} Tagen und das Schwerste zuerst. Die Übung mit Neuem zählt mit.</p>
      <Balken zeilen={liste.map((t) => ({ name: d.typen[t.typ] ?? t.typ, wert: t.gesamt >= MINDESTENS_TYP ? anteil(t) : undefined, text: t.gesamt >= MINDESTENS_TYP ? prozent(anteil(t)) : '–', dazu: `${zahl(t.gesamt)} ${mehrzahl(t.gesamt, ['Antwort', 'Antworten'])}, meist ${zahl(Math.max(1, Math.round(t.sekunden)))} Sek.${t.gesamt < MINDESTENS_TYP ? ', noch zu wenig für eine Quote' : ''}` }))} />
      {schwach && oft.length > 0 && <><h2>Bei „{d.typen[schwach.typ] ?? schwach.typ}“ oft falsch</h2><div class="szeilen">{oft.map((x) => <Eintragszeile key={x.id} lager={lager} id={x.id} zumEintrag={zumEintrag}>{zahl(x.fehler)}-mal</Eintragszeile>)}</div></>}
    </>
  );
}

function Zeit({ lager, einstellungen }: Pick<Wege, 'lager' | 'einstellungen'>) {
  const l = lager.lage(undefined, lager.blick), zeiten = lernzeit(l.stand), seit = tagPlus(l.lerntag, 1 - ZEITRAUM), jetzt = [...zeiten].filter(([t]) => t >= seit && t <= l.lerntag).map(([, m]) => m), summe = jetzt.reduce((a, b) => a + b, 0), alle = [...zeiten.values()].reduce((a, b) => a + b, 0);
  const ziel = Math.max(2, Math.round(lager.zeitziel(undefined, lager.blick))), wer = lager.aktive.length > 1 ? ` in ${l.inhalt.fach.name}` : '';
  const montag = tagPlus(l.lerntag, -((new Date(`${l.lerntag}T12:00:00`).getDay() + 6) % 7)), erster = [...zeiten.keys()].sort()[0] ?? l.lerntag;
  const wochen = Array.from({ length: 6 }, (_, i) => tagPlus(montag, -7 * i)).filter((t) => tagPlus(t, 6) >= erster).map((t, i) => {
    const m = Array.from({ length: 7 }, (_, k) => zeiten.get(tagPlus(t, k)) ?? 0);
    return { name: i === 0 ? 'Diese Woche' : i === 1 ? 'Letzte Woche' : `ab ${datum(t, { day: 'numeric', month: 'long' })}`, summe: m.reduce((a, b) => a + b, 0), tage: m.filter((x) => x > 0).length };
  }), hoch = Math.max(1, ...wochen.map((w) => w.summe));
  const geuebt = [...l.stand.freiMs].reduce((n, [t, ms]) => n + (t >= seit && t <= l.lerntag ? ms : 0), 0) / 60_000;
  const frei = geuebt > 0 && <p class="satzung">Freies Üben kommt dazu: {minutenText(geuebt)} in den letzten {ZEITRAUM} Tagen. Es zählt nicht zum Ziel.</p>;
  if (!zeiten.size) return <p class="leiste">Noch keine Lernzeit{wer}. {geuebt > 0 && `Frei geübt hast du ${minutenText(geuebt)}.`}</p>;
  return (
    <>
      <p class="leiste">Letzte {ZEITRAUM} Tage{wer}: gelernt an {jetzt.length} {mehrzahl(jetzt.length, ['Tag', 'Tagen'])}{jetzt.length > 0 && `, im Schnitt ${minutenText(summe / jetzt.length)}`}. Seit dem {datum([...zeiten.keys()].sort()[0]!, { day: 'numeric', month: 'long' })} waren es {alle >= 120 ? `${zahl(Math.round(alle / 60))} Stunden` : minutenText(alle)}. Dein Ziel: {ziel} {mehrzahl(ziel, ['Minute', 'Minuten'])} am Tag. <button type="button" class="link" data-von="menge" onClick={einstellungen}>Ziel ändern</button></p>
      <Kalender name="Lernzeit je Tag" minuten={zeiten} heute={l.lerntag} ab={[Math.round(ziel / 2), Math.max(Math.round(ziel / 2) + 1, Math.round(ziel * 0.9))]} />
      {frei}
      <h2>Je Woche</h2>
      <Balken zeilen={wochen.map((w) => ({ name: w.name, wert: w.summe / hoch, text: `${zahl(Math.round(w.summe))} Min.`, dazu: w.tage ? `an ${w.tage} ${mehrzahl(w.tage, ['Tag', 'Tagen'])}` : 'nicht gelernt' }))} />
    </>
  );
}

/** So viele Gruppen stehen ohne „Alle zeigen“ da. */
const ERSTE = 5;

function Saetze({ lager, zumEintrag }: Pick<Wege, 'lager' | 'zumEintrag'>) {
  const { inhalt, stand } = lager.lage(undefined, lager.blick), [alle, ...je] = verstaendlich(inhalt, stand), [ganz, setGanz] = useState(false), fehlt = alle ? alle.fast - alle.ganz : 0, naechste = schluessel(inhalt, stand), liste = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ganz) liste.current?.querySelector<HTMLElement>(`li:nth-child(${ERSTE + 1})`)?.focus({ preventScroll: true }); }, [ganz]);
  if (!alle?.gesamt) return <p class="leiste">Der Kartensatz enthält keine Beispiele.</p>;
  return (
    <>
      <div class="saetze"><Anteilsring wert={alle.ganz / alle.gesamt} g={92} /><p><b>{zahl(alle.ganz)} von {zahl(alle.gesamt)} Sätzen</b> bestehen nur aus Wörtern, die du schon kannst.{fehlt > 0 && <> Bei {zahl(fehlt)} weiteren fehlt dir nur ein Wort.</>}</p></div>
      {naechste.length > 0 && <>
        <h2>Das bringt am meisten</h2>
        <p class="satzung">Mit jedem dieser Wörter verstehst du auf einen Schlag weitere Sätze. Auf der Seite eines neuen Wortes kannst du es als Nächstes lernen.</p>
        <div class="szeilen">{naechste.map((x) => <Eintragszeile key={x.id} lager={lager} id={x.id} zumEintrag={zumEintrag}>{zahl(x.beispiele)} {mehrzahl(x.beispiele, ['Satz', 'Sätze'])} mehr</Eintragszeile>)}</div>
      </>}
      {je.length > 0 && <div ref={liste}>
        <h2>Nach Thema</h2>
        <p class="satzung">Der blasse Teil sind Sätze, bei denen dir nur ein Wort fehlt.</p>
        <Balken zeilen={(ganz ? je : je.slice(0, ERSTE)).map((x) => ({ name: x.gruppe?.titel ?? '', wert: x.ganz / x.gesamt, auch: x.fast / x.gesamt, text: prozent(x.ganz / x.gesamt), dazu: `${zahl(x.ganz)} von ${zahl(x.gesamt)}${x.fast > x.ganz ? `, bei ${zahl(x.fast - x.ganz)} fehlt ein Wort` : ''}` }))} />
        {je.length > ERSTE && !ganz && <div class="knoepfe"><button type="button" class="link" onClick={() => setGanz(true)}>Alle {je.length} Themen zeigen</button></div>}
      </div>}
    </>
  );
}
