import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bereichsfeld } from '../core/bereiche.ts';
import { ZUSTAENDE, type Zustand, zustand } from '../core/graph.ts';
import { kranz } from '../core/kranz.ts';
import { gezaehlteDauer, kartenId } from '../core/lernstand.ts';
import { fuehrtEin, type Lage, mehrNeues, wartende } from '../core/sitzung.ts';
import { tagPlus } from '../core/tag.ts';
import { aufbau, faelligIn, gruppen, gruppeVon, naechsteLektion, schleifenzustand } from '../core/schleife.ts';
import { heute, type Rest } from '../core/tagesziel.ts';
import type { BereichDeklaration, Eintrag } from '../core/types.ts';
import { darstellungFuer, einheitVon } from '../subjects/darstellungen.ts';
import { ZUSTANDSNAMEN } from './Eintragsseite.tsx';
import type { Lager } from './lager.ts';
import { modulname } from './speicher.ts';
import { Bildchen, fokussiere, Knotenbild, mehrzahl, ZustandZeichen } from './teile.tsx';

/** Was heute nicht mehr drankommt, und warum. */
export function nichtMehrHeute({ bleiben, paareBleiben, neuesBleibt, grenze }: Rest): string {
  const n = bleiben + paareBleiben, wo = grenze === 'fragen' ? 'die Höchstzahl an Fragen für heute' : 'dein Zeitziel';
  if (!n) return neuesBleibt ? `Für mehr Neues reicht ${grenze === 'fragen' ? 'die Höchstzahl an Fragen' : 'dein Zeitziel'} heute nicht.` : '';
  const was = [bleiben && `${bleiben} ${mehrzahl(bleiben, ['Wiederholung', 'Wiederholungen'])}`, paareBleiben && `${paareBleiben} ${mehrzahl(paareBleiben, ['Verwechslungspaar', 'Verwechslungspaare'])}`].filter(Boolean).join(' und ');
  if (grenze === 'pause') return `${was} ${mehrzahl(n, ['kommt', 'kommen'])} an den nächsten Tagen dran, nach der Pause geht es in kleinen Schritten weiter.`;
  return `${was} ${mehrzahl(n, ['passt', 'passen'])} nicht mehr in ${wo} und ${mehrzahl(n, ['kommt', 'kommen'])} an den nächsten Tagen dran.${neuesBleibt ? ' Neues wartet so lange.' : ''}`;
}

const minutenAm = (l: Lage, tag: string) => l.stand.tag(tag).schritte.reduce((n, s) => n + gezaehlteDauer(s), 0) / 60_000;
const alsDatum = (tag: string) => new Date(`${tag}T12:00:00`);

/** Bogen von oben bis `bis`, als Anteil des Kreises. */
const Bogen = ({ r, bis, breit, farbe, blass }: { r: number; bis: number; breit: number; farbe: string; blass?: boolean }) =>
  bis <= 0 ? null : <circle r={r} fill="none" stroke={farbe} stroke-width={breit} stroke-linecap="round" pathLength="100" stroke-dasharray={`${Math.min(100, bis * 100)} 100`} transform="rotate(-90)" opacity={blass ? 0.35 : 1} />;

/** Neben dem Tagesplan: die letzten sieben Tage, der Lernstand und wie weit jede Art ist. */
function Stand({ l }: { l: Lage }) {
  const { inhalt, stand, lerntag } = l, d = darstellungFuer(inhalt.fach.id);
  const { je, klassen } = useMemo(() => {
    const je = new Map<Zustand, number>(), klassen = new Map<string, { alle: number; neu: number; gekonnt: number }>();
    for (const e of inhalt.reihe) {
      const z = zustand(inhalt, stand, e, lerntag)!, k = d.klassen ? d.kurz(e.id, l).klasse : 'a-wort', x = klassen.get(k) ?? { alle: 0, neu: 0, gekonnt: 0 };
      je.set(z, (je.get(z) ?? 0) + 1);
      x.alle++;
      if (stand.eingefuehrt.has(e.id)) x.neu++;
      if (stand.gekonnt.has(e.id)) x.gekonnt++;
      klassen.set(k, x);
    }
    return { je, klassen };
  }, [inhalt, stand, stand.tag(lerntag).schritte.length]);
  const woche = Array.from({ length: 7 }, (_, i) => tagPlus(lerntag, i - 6)).map((t) => ({ t, m: minutenAm(l, t) })), hoch = Math.max(l.minuten, ...woche.map((w) => w.m)), gesamt = woche.reduce((n, w) => n + w.m, 0), summe = gesamt ? Math.max(1, Math.round(gesamt)) : 0;
  const namen = Object.entries(d.klassen ?? { 'a-wort': d.einheit[1] }).filter(([k]) => klassen.has(k));
  return (
    <aside class="neben2" aria-label="Stand">
      <h2>Letzte sieben Tage<span>{summe} Min.</span></h2>
      <ul class="woche">{woche.map(({ t, m }) => <li key={t} class={t === lerntag ? 'jetzt' : ''} title={`${alsDatum(t).toLocaleDateString('de-DE', { weekday: 'long' })}: ${Math.round(m)} Min.`} style={{ '--h': m ? `${Math.max(5, (m / hoch) * 100)}%` : '0' }}><i data-min={m ? Math.max(1, Math.round(m)) : ''} />{alsDatum(t).toLocaleDateString('de-DE', { weekday: 'short' })}</li>)}</ul>
      <h2>Lernstand<span>{inhalt.reihe.length} {einheitVon(inhalt)[1]}</span></h2>
      <div class="bestand" aria-hidden="true">{(['gefestigt', 'gekonnt', 'wackelt', 'arbeit', 'neu'] as const).map((z) => je.get(z) ? <i key={z} class={`z-${z}`} style={{ '--n': je.get(z) }} /> : null)}</div>
      <ul class="zlegende">{ZUSTAENDE.filter((z) => je.get(z)).map((z) => <li key={z}><ZustandZeichen z={z} /><span>{ZUSTANDSNAMEN[z]}</span><b>{je.get(z)}</b></li>)}</ul>
      <h2>Nach Art</h2>
      <ul class="klassen">{namen.map(([k, name]) => { const x = klassen.get(k)!; return (
        <li key={k} class={k}>
          <svg width="46" height="46" viewBox="-23 -23 46 46" aria-hidden="true"><circle r="19.5" fill="none" stroke="var(--line)" stroke-width="3.6" /><Bogen r={19.5} bis={x.neu / x.alle} breit={3.6} farbe="var(--e)" blass /><Bogen r={19.5} bis={x.gekonnt / x.alle} breit={3.6} farbe="var(--e)" /><text y="3.8" text-anchor="middle">{Math.round((x.gekonnt / x.alle) * 100)} %</text></svg>
          <p><b>{name}</b><small><b>{x.gekonnt}</b> von {x.alle} sitzen</small><small>{x.neu} kennengelernt</small></p>
        </li>
      ); })}</ul>
    </aside>
  );
}

/** Der Plan in Gruppen: was wiederholt wird, was neu ist und was erstmals in einer weiteren Richtung kommt. */
function gliedere(l: Lage, p: Rest) {
  const { inhalt, stand, lerntag } = l, einheit = einheitIn(l), n = p.aufgaben;
  // Ausgesetztes und Verschobenes hat heute keine Aufgaben mehr.
  const faeden = p.faeden.filter((f) => p.je.karten.has(kartenId(f.eintrag, f.faehigkeit)));
  // Was heute eingeführt wurde und noch eine Antwort braucht, zählt weiter als neu.
  const heuteNeu = faeden.map((f) => inhalt.eintrag(f.eintrag)!).filter((e) => stand.eingefuehrt.get(e.id) === lerntag && !stand.karten.has(kartenId(e.id, inhalt.leitend(e))));
  const neu = [...new Set([...heuteNeu, ...p.neu])];
  const angefangen = faeden.filter((f) => !neu.some((e) => e.id === f.eintrag));
  const erst = new Map<string, Eintrag[]>();
  const dazu = (f: string, e: Eintrag) => { const x = erst.get(f) ?? []; if (!x.includes(e)) x.push(e); erst.set(f, x); };
  for (const f of angefangen) { const e = inhalt.eintrag(f.eintrag)!; if (f.faehigkeit !== inhalt.leitend(e) && !stand.karten.has(kartenId(f.eintrag, f.faehigkeit))) dazu(f.faehigkeit, e); }
  for (const x of p.neueFaehigkeiten) dazu(x.faehigkeit, x.eintrag);
  /** Schon einmal beantwortet, oder an einem früheren Tag kennengelernt und noch zu prüfen. */
  const nochmal = angefangen.filter((f) => stand.karten.has(kartenId(f.eintrag, f.faehigkeit)) || f.faehigkeit === inhalt.leitend(inhalt.eintrag(f.eintrag)!));
  const wieder = new Set([...p.faellig.map((k) => k.eintrag), ...p.nachholen.map((x) => x.eintrag.id), ...nochmal.map((f) => f.eintrag)]).size;
  /** Wiederholungen je Fähigkeit; was am selben Eintrag hängt, zählt hier einzeln. */
  const jeRichtung = new Map<string, number>();
  for (const id of new Set([...p.faellig.map((k) => kartenId(k.eintrag, k.faehigkeit)), ...p.nachholen.map((x) => kartenId(x.eintrag.id, x.faehigkeit)), ...nochmal.map((x) => kartenId(x.eintrag, x.faehigkeit))])) { const f = id.slice(id.lastIndexOf('|') + 1), z = p.je.karten.get(id); if (z) jeRichtung.set(f, (jeRichtung.get(f) ?? 0) + z); }
  const zuTun = [...jeRichtung.values()].reduce((n, z) => n + z, 0);
  const mit = (liste: Eintrag[], f?: string) => liste.reduce((n, e) => n + (p.je.karten.get(kartenId(e.id, f ?? inhalt.leitend(e)!)) ?? 0), 0);
  /** Woraus der Plan besteht; der Ring zeigt es in denselben Farben wie die Zeichen vor den Abschnitten. */
  const anteile = [['wieder', zuTun], ['neu', mit(neu)], ...[...erst].map(([f, x], i): [string, number] => [erstart(l, i), mit(x, f)]), ['paar', p.je.paare]].filter(([, z]) => z) as [string, number][], ganz = anteile.reduce((s, [, z]) => s + z, 0);
  const bogen = anteile.map(([was, z], i) => ({ was, lang: Math.max(1.6, (z / ganz) * 100 - (anteile.length > 1 ? 1.4 : 0)), ab: -90 + (360 * anteile.slice(0, i).reduce((s, [, x]) => s + x, 0)) / ganz }));
  const verschieden = new Set([...p.faellig.map((k) => k.eintrag), ...p.nachholen.map((x) => x.eintrag.id), ...faeden.map((f) => f.eintrag), ...neu.map((e) => e.id), ...p.neueFaehigkeiten.map((x) => x.eintrag.id), ...p.paare.flatMap((x) => [x.a, x.b])]).size;
  const zuWie = verschieden > 0 && verschieden < n ? ` für ${verschieden} ${mehrzahl(verschieden, einheit)}` : '';
  return { faeden, neu, erst, wieder, jeRichtung, zuTun, mit, bogen, zuWie };
}

/** Farbe einer weiteren Richtung. Wo ein Bereich nichts einführt, ist sie sein Neues. */
const erstart = (l: Lage, i: number) => (!i && !fuehrtEin(l.inhalt) ? 'neu' : i % 2 ? 'erst2' : 'erst');

/** Wie die Einträge heißen, in einem Lernbereich mit eigenem Namen so wie dort. */
const einheitIn = (l: Lage): [string, string] => einheitVon(l.inhalt);

/** Was heute drankommt, Abschnitt für Abschnitt. Nur Neues steht mit Namen da, alles andere wird ja noch abgefragt. */
function Tagesplan({ l, p }: { l: Lage; p: Rest }) {
  const { inhalt, stand, lerntag } = l, d = darstellungFuer(inhalt.fach.id), einheit = einheitIn(l), { neu, erst, wieder, jeRichtung, zuTun, mit, bogen } = gliedere(l, p);
  /** Zahl neben der Überschrift: Alle zusammen ergeben die Aufgaben von oben. */
  const zahl = (n: number, wofuer: string) => <span class="zahlchen">{n} {mehrzahl(n, ['Aufgabe', 'Aufgaben'])}<span class="breit"> für {wofuer}</span></span>;
  /** Vor jedem Abschnitt derselbe Ring in klein, mit nur seinem Stück: So erklärt sich der große. */
  const stueck = (was: string, zeichen: 'wiederholen' | 'neu' | 'richtung' | 'stift' | 'paar') => { const b = bogen.find((x) => x.was === was); return <svg class="teilring" width="28" height="28" viewBox="-14 -14 28 28" fill="none" aria-hidden="true"><circle r="12.4" stroke="var(--line)" stroke-width="2.2" />{b && <circle r="12.4" stroke="currentColor" stroke-width="2.6" pathLength="100" stroke-dasharray={`${Math.max(3, b.lang)} 100`} transform={`rotate(${b.ab})`} />}<g transform="translate(-7 -7)"><Bildchen n={zeichen} g={14} /></g></svg>; };
  return (
    <div class="plan">
      {wieder > 0 && <section class="p-wieder"><h2>{stueck('wieder', 'wiederholen')}Wiederholen{zahl(zuTun, `${wieder} ${mehrzahl(wieder, einheit)}`)}</h2><ul class="aufteilung">{[...jeRichtung].map(([f, z]) => <li key={f}><b>{z}</b> {d.faehigkeiten[f] ?? f}</li>)}</ul></section>}
      {neu.length > 0 && <section class="p-neu"><h2>{stueck('neu', 'neu')}Neu lernen{zahl(mit(neu), `${neu.length} ${mehrzahl(neu.length, einheit)}`)}</h2>
        <ul class="woerter">{neu.map((e) => { const k = d.kurz(e.id, l); return <li key={e.id}><Knotenbild klasse={k.klasse} teile={kranz(inhalt, stand, e)} z={zustand(inhalt, stand, e, lerntag)} g={32} /><p><span class="wort1" lang={k.lang}>{k.titel}{k.neben && <small>{k.neben}</small>}</span><span class="wort2">{k.text}</span></p></li>; })}</ul>
      </section>}
      {[...erst].map(([f, liste], i) => <section key={f} class={`p-${erstart(l, i)}`}><h2>{stueck(erstart(l, i), i % 2 ? 'stift' : 'richtung')}{d.erstmals[f] ?? 'Neue Richtung üben'}{zahl(mit(liste, f), `${liste.length} ${mehrzahl(liste.length, einheit)}`)}</h2></section>)}
      {p.paare.length > 0 && <section class="p-paar"><h2>{stueck('paar', 'paar')}Hast du verwechselt{zahl(p.je.paare, `${p.paare.length} ${mehrzahl(p.paare.length, ['Paar', 'Paare'])}`)}</h2></section>}
    </div>
  );
}

function Tagring({ bogen, anteil, g = 124, children }: { bogen: { was: string; lang: number; ab: number }[]; anteil: number; g?: number; children: ComponentChildren }) {
  const klein = g < 100, breit = klein ? 7 : 5;
  return (
    <div class={klein ? 'tagring klein' : 'tagring'}>
      <svg width={g} height={g} viewBox="-62 -62 124 124" aria-hidden="true"><circle r="55" fill="none" stroke="var(--line)" stroke-width={breit} />{bogen.length ? bogen.map((b, i) => <circle key={i} class={`p-${b.was}`} r="55" fill="none" stroke="currentColor" stroke-width={breit} pathLength="100" stroke-dasharray={`${b.lang} 100`} transform={`rotate(${b.ab})`} />) : <Bogen r={55} bis={anteil} breit={breit} farbe="var(--acc)" />}{!klein && Array.from({ length: 48 }, (_, i) => { const w = (i * Math.PI) / 24; return <circle key={i} cx={(46.5 * Math.sin(w)).toFixed(2)} cy={(-46.5 * Math.cos(w)).toFixed(2)} r="1.1" fill={i / 48 < anteil ? 'var(--acc)' : 'var(--kante)'} />; })}</svg>
      <p>{children}</p>
    </div>
  );
}

const Schaltleiste = ({ lager }: { lager: Lager }) => (
  <div class="schalter">
      <label><input type="checkbox" checked={!!lager.schalter.ohneTippen} onChange={(e) => lager.setzeSchalter({ ohneTippen: e.currentTarget.checked })} />Ohne Tippen</label>
      <label><input type="checkbox" checked={!!lager.schalter.ohneTon} onChange={(e) => lager.setzeSchalter({ ohneTon: e.currentTarget.checked })} />Ohne Ton</label>
    </div>
);

/** Alle Lernmodule mit ihrer Restzeit. */
function Faecher({ lager }: { lager: Lager }) {
  if (lager.aktive.length < 2) return null;
  const je = lager.aktive.map((f) => { const x = lager.rest(f.id); return { f, pausiert: lager.ruht(f.id), minuten: x.aufgaben ? Math.max(1, Math.round(x.minuten)) : 0 }; });
  return (
    <div class="faecher" role="group" aria-label="Fach">
      {je.map(({ f, pausiert, minuten: m }) => <button key={f.id} type="button" aria-pressed={f.id === lager.fach} onClick={() => lager.waehle(f.id)}>{modulname(f)}<small>{pausiert ? 'pausiert' : m ? `${m} Min.` : 'erledigt'}</small></button>)}
      <span>zusammen {je.reduce((s, x) => s + (x.pausiert ? 0 : x.minuten), 0)} Min.</span>
    </div>
  );
}

/** Ein Lernbereich mit eigenem Einstieg: was dort heute ansteht und ein Knopf, der nur ihn öffnet. */
function Bereich({ lager, b, lernen, abschluss, nachschlagen }: { lager: Lager; b: BereichDeklaration; lernen: () => void; abschluss: () => void; nachschlagen: (art: string) => void }) {
  const [auf, setAuf] = useState(false);
  const l = lager.lage(lager.fach, b.id), { inhalt, stand, lerntag } = l, p = heute(l), n = p.aufgaben, pausiert = !!lager.bereichswert<boolean>(lager.fach, b, 'pausiert');
  const { bogen, neu, erst, zuTun } = gliedere(l, p), getan = stand.tag(lerntag).schritte.length, minuten = Math.max(1, Math.round(p.minuten)), uebrig = nichtMehrHeute(p);
  const kasten = useRef<HTMLElement>(null);
  const setze = (wert: boolean) => { setAuf(false); umgestellt.current = true; void lager.schreibe('setze', { bereich: 'fach', id: lager.fach, feld: bereichsfeld(b, 'pausiert'), wert }); };
  // Der gedrückte Knopf verschwindet, der Fokus geht an seinen Nachfolger
  const umgestellt = useRef(false);
  useEffect(() => { if (umgestellt.current) fokussiere(kasten.current?.querySelector<HTMLElement>('.kn, .go, .bmehr button') ?? null); umgestellt.current = false; }, [pausiert]);
  const los = (f: () => void) => () => { lager.waehleBereich(b.id); f(); };
  const mehr = los(() => { void lager.schreibe('mehr', { fach: lager.fach, bereich: b.id }); lernen(); });
  const richtungen = [...erst.values()].reduce((x, liste) => x + liste.length, 0), warten = wartende(l).length, dazu = mehrNeues(l);
  /** Der Bereich, dessen Einträge hier weitergehen. */
  const vorher = lager.bereiche().find((x) => x.id !== b.id && inhalt.reihe.some((e) => bereichVonLeitend(l, e) === x.id));
  const zu = !stand.karten.size || !inhalt.reihe.some((e) => stand.karten.has(kartenId(e.id, inhalt.gezeigt(e))));
  const buch = Object.entries(darstellungFuer(lager.fach).nachschlagen ?? {}).find(([art]) => b.umfasst.some((x) => x.art === art));
  const text = pausiert ? 'Pausiert, es wird nichts eingeplant.'
    : n > 0 ? ''
    : zu && vorher && !warten ? `Öffnet sich von selbst, sobald in „${vorher.name}“ die ersten ${darstellungFuer(lager.fach).einheit[1]} sitzen.`
    : uebrig ? `${{ fragen: 'Genug Fragen für heute.', zeit: 'Zeitziel erreicht.', pause: 'Genug für heute.' }[p.grenze]} ${uebrig}` : getan ? 'Für heute erledigt.' : warten && !dazu ? 'Heute noch nichts. Morgen kommt hier Neues dazu.' : 'Heute steht nichts an.';
  const wer = `b-${b.id}`;
  return (
    <section ref={kasten} class={`bereich${pausiert ? ' ruht' : ''}`} aria-labelledby={wer}>
      <Tagring bogen={n > 0 && !pausiert ? bogen : []} anteil={getan && !pausiert ? 1 : 0} g={68}>{pausiert ? <Bildchen n="pause" g={16} /> : n > 0 ? <><b>{minuten}</b>Min.</> : getan ? <Bildchen n="haken" g={20} /> : <b>–</b>}</Tagring>
      <div class="bwas">
        <h2 id={wer}>{b.name}</h2>
        {text ? <p class="satzung">{text}</p> : (
          <ul class="aufteilung">
            {zuTun > 0 && <li class="p-wieder"><b>{zuTun}</b> wiederholen</li>}
            {neu.length > 0 && <li class="p-neu"><b>{neu.length}</b> neu</li>}
            {richtungen > 0 && <li class={`p-${erstart(l, 0)}`}><b>{richtungen}</b> {!fuehrtEin(inhalt) ? 'neu' : richtungen === 1 ? 'neue Richtung' : 'neue Richtungen'}</li>}
            {p.paare.length > 0 && <li class="p-paar"><b>{p.paare.length}</b> verwechselt</li>}
          </ul>
        )}
      </div>
      {((!pausiert && (n > 0 || getan > 0 || dazu)) || buch) && (
        <p class="bmehr">
          {!pausiert && n > 0 && <button type="button" class="link" aria-expanded={auf} onClick={() => setAuf(!auf)}>{auf ? 'Weniger zeigen' : 'Was drankommt'}</button>}
          {!pausiert && getan > 0 && <button type="button" class="link" onClick={los(abschluss)}>{n > 0 ? 'Bisher heute' : 'Tagesabschluss'}</button>}
          {!pausiert && n === 0 && (uebrig || dazu) && <button type="button" class="link" onClick={mehr}>{uebrig ? 'Trotzdem weiterlernen' : 'Mehr lernen'}</button>}
          {buch && <button type="button" class="link" onClick={() => nachschlagen(buch[0])}>{buch[1]}</button>}
        </p>
      )}
      {pausiert ? <button type="button" class="kn" aria-label={`${b.name} fortsetzen`} onClick={() => setze(false)}>Fortsetzen</button>
        : n > 0 && <button type="button" class="go" aria-label={`${b.name}: ${getan ? 'weiterlernen' : 'lernen'}`} onClick={los(lernen)}><Bildchen n="spiel" g={16} />{getan ? 'Weiter' : 'Lernen'}</button>}
      {auf && n > 0 && !pausiert && (
        <div class="bplan">
          {p.pause && <p class="satzung">Nach der Pause kommen zuerst nur Wiederholungen.</p>}
          {uebrig && <p class="satzung">{uebrig}</p>}
          <Tagesplan l={l} p={p} />
          <button type="button" class="link" onClick={() => setze(true)}>{b.name} pausieren</button>
        </div>
      )}
    </section>
  );
}

/** Der Bereich, in dem in einer Schleife gelernt wird: fällig ist hier wenig, neue Lektionen gibt es so viele, wie man mag. */
function Kreisbereich({ lager, b, lernen, uebersicht }: { lager: Lager; b: BereichDeklaration; lernen: () => void; uebersicht: () => void }) {
  const l = lager.lage(lager.fach, b.id), p = heute(l), pausiert = !!lager.bereichswert<boolean>(lager.fach, b, 'pausiert'), d = darstellungFuer(lager.fach).schleife!, { bogen } = gliedere(l, p);
  const alle = gruppen(l.inhalt), je = alle.map((g) => ({ g, n: faelligIn(l, g).length })).filter((x) => x.n), neu = !l.inhalt.reihe.some((e) => l.stand.eingefuehrt.has(e.id)), hier = naechsteLektion(l, lager.gruppe);
  // Ist eine Gruppe fertig, geht es in der anderen weiter
  const gruppe = hier ? lager.gruppe : (alle.find((g) => naechsteLektion(l, g)) ?? lager.gruppe), naechste = hier ?? naechsteLektion(l, gruppe), zeichen = l.inhalt.schleifenreihe.filter((e) => gruppeVon(l.inhalt, e) === gruppe), sitzen = zeichen.filter((e) => ['sitzt', 'gekonnt'].includes(schleifenzustand(l.inhalt, l.stand, e.id))).length;
  const getan = l.stand.tag(l.lerntag).schritte.length > 0, minuten = Math.max(1, Math.round(p.minuten)), wer = `b-${b.id}`;
  // Steht nur in der anderen Gruppe etwas an, geht es dort weiter
  const wo = !je.length ? gruppe : je.some((x) => x.g === lager.gruppe) ? undefined : je[0]!.g;
  const los = () => { lager.waehleBereich(b.id); if (wo) lager.waehleGruppe(wo); lernen(); };
  return (
    <section class={`bereich${pausiert ? ' ruht' : ''}`} aria-labelledby={wer}>
      <Tagring bogen={p.aufgaben && !pausiert ? bogen : []} anteil={pausiert ? 0 : p.aufgaben ? (getan ? 1 : 0) : sitzen / Math.max(1, zeichen.length)} g={68}>{pausiert ? <Bildchen n="pause" g={16} /> : p.aufgaben ? <><b>{minuten}</b>Min.</> : <span lang={d.lang} class="zring">{aufbau(l.inhalt, gruppe).nachTitel.keys().next().value}</span>}</Tagring>
      <div class="bwas">
        <h2 id={wer}>{b.name}</h2>
        {pausiert ? <p class="satzung">Pausiert, es wird nichts eingeplant.</p> : neu ? <p class="satzung">Lesen lernen, Lektion für Lektion. Was du schon kannst, überspringst du.</p> : (
          <ul class="aufteilung">
            {je.map(({ g, n }) => <li key={g} class="p-wieder"><b>{n}</b> {alle.length > 1 && `${d.gruppen[g]} `}wiederholen</li>)}
            <li>{naechste ? <>{d.gruppen[gruppe]}, {naechste.titel}, <b>{sitzen}</b> von {zeichen.length} sitzen</> : alle.length > 1 ? `Alle Lektionen in ${alle.map((g) => d.gruppen[g]).join(' und ')} geschafft` : 'Alle Lektionen geschafft'}</li>
          </ul>
        )}
      </div>
      {!pausiert && !neu && <p class="bmehr"><button type="button" class="link" onClick={uebersicht}>Übersicht</button></p>}
      {pausiert ? <button type="button" class="kn" aria-label={`${b.name} fortsetzen`} onClick={() => void lager.schreibe('setze', { bereich: 'fach', id: lager.fach, feld: bereichsfeld(b, 'pausiert'), wert: false })}>Fortsetzen</button>
        : neu ? <button type="button" class="go" onClick={uebersicht}>Anfangen</button>
          : (je.length > 0 || naechste) && <button type="button" class="go" aria-label={`${b.name} lernen`} onClick={los}><Bildchen n="spiel" g={16} />{getan ? 'Weiter' : 'Lernen'}</button>}
    </section>
  );
}
const bereichVonLeitend = ({ inhalt }: Lage, e: Eintrag) => inhalt.bereichVon(e, inhalt.leitend(e));

/** Ein Fach mit Lernbereichen: Jeder hat seinen eigenen Knopf, einen für alles zusammen gibt es nicht. */
function Bereiche({ lager, nachschlagen, ueben, lernen, abschluss, uebersicht }: { lager: Lager; nachschlagen: (art: string) => void; ueben: () => void; lernen: () => void; abschluss: () => void; uebersicht: () => void }) {
  const l = lager.lage(), { stand, lerntag } = l, { aufgaben: n, minuten } = lager.rest(), alleRuhen = lager.ruht(), eineRuht = lager.bereiche().some((b) => lager.bereichswert<boolean>(lager.fach, b, 'pausiert')), begonnen = stand.tag(lerntag).schritte.length > 0, m = Math.max(1, Math.round(minuten)), gelernt = Math.round(minutenAm(l, lerntag));
  return (
    <div class="seite heute">
      <div>
        <div class="bkopf">
          <p class="datum">{alsDatum(lerntag).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>Heute</h1>
          {!lager.online && <p class="leiste ohnenetz">Keine Verbindung. Du kannst trotzdem lernen, übertragen wird später.</p>}
          <p class="leiste">{n ? `${begonnen ? 'Noch etwa' : 'Etwa'} ${m} ${mehrzahl(m, ['Minute', 'Minuten'])}.` : alleRuhen ? 'Alle Bereiche sind pausiert, es wird nichts eingeplant.' : eineRuht ? 'Bis auf das Pausierte steht heute nichts mehr an.' : begonnen ? 'Alles erledigt. Morgen geht es weiter.' : 'Heute steht nichts an.'}{gelernt > 0 && ` Gelernt hast du heute ${gelernt} ${mehrzahl(gelernt, ['Minute', 'Minuten'])}.`}</p>
          <div class="bleiste">{n > 0 && <Schaltleiste lager={lager} />}{stand.eingefuehrt.size > 0 && <button type="button" class="link" onClick={ueben}>Frei üben</button>}</div>
        </div>
        <Faecher lager={lager} />
        {lager.einstiege().map((b) => b === lager.kreis() ? <Kreisbereich key={`${lager.fach}|${b.id}`} lager={lager} b={b} lernen={lernen} uebersicht={uebersicht} /> : <Bereich key={`${lager.fach}|${b.id}`} lager={lager} b={b} lernen={lernen} abschluss={abschluss} nachschlagen={nachschlagen} />)}
      </div>
      <Stand l={l} />
    </div>
  );
}

export function Heute({ lager, nachschlagen, ueben, lernen, abschluss, einstellungen, uebersicht }: { lager: Lager; uebersicht: () => void; nachschlagen: (art: string) => void; ueben: () => void; lernen: () => void; abschluss: () => void; einstellungen: () => void }) {
  const go = useRef<HTMLButtonElement>(null);
  const da = lager.hat();
  useEffect(() => { fokussiere(go.current); }, [da]);
  if (!lager.hat()) {
    return (
      <div class="seite">
        <h1>Heute</h1>
        {lager.ladend ? <p class="leiste">Kartensatz wird geladen …</p> : lager.konto?.verwaltet ? (
          <><p class="leiste">Es ist noch kein Kartensatz eingespielt.</p><button type="button" class="go" ref={go} onClick={einstellungen}>Kartensatz einspielen</button></>
        ) : <p class="leiste">Es gibt noch keinen Kartensatz.</p>}
      </div>
    );
  }
  if (lager.bereiche().length) return <Bereiche lager={lager} nachschlagen={nachschlagen} ueben={ueben} lernen={lernen} abschluss={abschluss} uebersicht={uebersicht} />;
  const l = lager.lage(), { inhalt, stand, lerntag } = l, d = darstellungFuer(inhalt.fach.id), p = heute(l), tag = stand.tag(lerntag);
  const n = p.aufgaben, minuten = Math.max(1, Math.round(p.minuten)), begonnen = tag.schritte.length > 0, aktiv = lager.aktive;
  const { bogen, zuWie } = gliedere(l, p);
  const getan = tag.schritte.length, anteil = getan + n ? getan / (getan + n) : 1, gelernt = Math.round(minutenAm(l, lerntag));

  const uebrig = nichtMehrHeute(p), bleiben = uebrig && ` ${uebrig}`;
  const rest = n === 0 ? (uebrig ? 'Dein Tagesziel ist erreicht.' : begonnen ? 'Alles erledigt. Morgen geht es weiter.' : 'Heute steht nichts an.') : begonnen ? `Noch ${n} ${mehrzahl(n, ['Aufgabe', 'Aufgaben'])}${zuWie}, etwa ${minuten} ${mehrzahl(minuten, ['Minute', 'Minuten'])}.` : `${n} ${mehrzahl(n, ['Aufgabe', 'Aufgaben'])}${zuWie}, etwa ${minuten} ${mehrzahl(minuten, ['Minute', 'Minuten'])}.`;
  const mehr = () => { void lager.schreibe('mehr', { fach: inhalt.fach.id }); lernen(); };
  const kannMehr = n === 0 && !uebrig && mehrNeues(l);
  const knoepfe = (
    <div class="knoepfe">
      {n > 0 && <button type="button" class="go" ref={go} onClick={lernen}><Bildchen n="spiel" g={16} />{begonnen ? 'Weiterlernen' : 'Lernen beginnen'}</button>}
      {n === 0 && begonnen && <button type="button" class="go" ref={go} onClick={abschluss}>Tagesabschluss ansehen</button>}
      {n === 0 && uebrig && <button type="button" class="link" onClick={mehr}>Trotzdem weiterlernen</button>}
      {kannMehr && <button type="button" class={begonnen ? 'link' : 'go'} ref={begonnen ? undefined : go} onClick={mehr}>{inhalt.start.mehrEintraege} {begonnen ? 'weitere' : 'neue'} {d.einheit[1]} lernen</button>}
      {stand.eingefuehrt.size > 0 && <button type="button" class="link" onClick={ueben}>Frei üben</button>}
    </div>
  );
  return (
    <div class="seite heute">
      <div>
        <div class="hkopf">
          <Tagring bogen={n > 0 ? bogen : []} anteil={n > 0 ? anteil : 1}>{n > 0 ? <><b>{minuten}</b>Min. {begonnen ? 'übrig' : 'geplant'}</> : <><b>{gelernt}</b>Min. gelernt</>}</Tagring>
          <div>
            <p class="datum">{alsDatum(lerntag).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1>Heute</h1>
            {!lager.online && <p class="leiste ohnenetz">Keine Verbindung. Du kannst trotzdem lernen, übertragen wird später.</p>}
            <p class="leiste">{rest}{bleiben}{p.pause && n > 0 && <><br />Nach der Pause kommen zuerst nur Wiederholungen.</>}</p>
            {knoepfe}
            {n > 0 && <Schaltleiste lager={lager} />}
          </div>
        </div>
        <Faecher lager={lager} />
        {n > 0 && <Tagesplan l={l} p={p} />}
      </div>
      <Stand l={l} />
    </div>
  );
}
