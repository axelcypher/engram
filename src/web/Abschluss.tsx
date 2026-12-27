import { useEffect, useRef, useState } from 'preact/hooks';
import { gezaehlteDauer, istFrei, kartenId, paarId } from '../core/lernstand.ts';
import { type Lage, mehrNeues } from '../core/sitzung.ts';
import type { AntwortDaten } from '../core/types.ts';
import { schwierige } from '../core/statistik.ts';
import { heute } from '../core/tagesziel.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import type { Lager } from './lager.ts';
import { nichtMehrHeute } from './Heute.tsx';
import { fokussiere, mehrzahl, sperre, TonKnopf } from './teile.tsx';
import { spiele } from './ton.ts';

/** Im Satz ist oft eine gebeugte Form gefragt, in der Liste steht die Grundform. */
export function gesuchteForm(l: Lage, a: Pick<AntwortDaten, 'eintrag' | 'faehigkeit' | 'grundart' | 'kontext'>): string | undefined {
  const { inhalt } = l, e = inhalt.eintrag(a.eintrag), kontext = inhalt.eintrag(a.kontext ?? ''), luecke = a.grundart === 'luecke';
  const teil = kontext?.teile?.find((t) => t.eintrag === a.eintrag && (luecke ? t.luecke : t.haupt));
  if (e && kontext && !teil) return darstellungFuer(inhalt.fach.id).gesucht?.(a, l);
  if (!e || !kontext || !teil || (!luecke && a.faehigkeit === inhalt.leitend(e))) return undefined;
  return luecke ? teil.text : inhalt.soll(e, a.faehigkeit, () => 0, { eintrag: kontext, teil, luecke }).akzeptiert[0];
}

/** Ein Eintrag im Rückblick, auf Wunsch mit der eigenen Antwort; leer heißt nicht gewusst. */
export function Rueckblickzeile({ l, id, antwort, gesucht }: { l: Lage; id: string; antwort?: string; gesucht?: string }) {
  const k = darstellungFuer(l.inhalt.fach.id).kurz(id, l);
  return (
    <div class={`reihe${k.lang ? '' : ' lang'}`}>
      <span class={k.klasse}><span class="bq klein" lang={k.lang}>{k.titel}</span>{k.neben && <small lang={k.lang}>{k.neben}</small>}</span>
      <span>{k.text}{antwort !== undefined && <small>{antwort ? `Deine Antwort: ${antwort}` : 'Nicht gewusst'}{gesucht && gesucht !== k.titel && gesucht !== k.neben && <>, gesucht war <span lang={k.lang}>{gesucht}</span></>}</small>}</span>
      {k.ton ? <TonKnopf spiele={() => void spiele(l.inhalt.tonVon(k.ton!)?.sha256)} name={`${k.titel} anhören`} /> : <span />}
    </div>
  );
}

export function Abschluss({ lager, heim, lernen, zumEintrag }: { lager: Lager; zumEintrag: (id: string) => void; heim: () => void; lernen: () => void }) {
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { fokussiere(go.current); }, []);
  const l = lager.lernlage(), b = l.inhalt.bereich, { inhalt, stand, lerntag } = l, d = darstellungFuer(inhalt.fach.id), schritte = stand.tag(lerntag).schritte;
  const antworten = schritte.flatMap((s) => (s.typ === 'antwort' ? [s.daten] : []));
  // Gezählt wird je Fähigkeit die erste freie Antwort, Übung nicht.
  const erste = new Map<string, boolean>();
  // Eine Runde zählt einmal, mit ihrer Bewertung.
  for (const a of antworten) if (a.runde) { if (a.bewertung) erste.set(kartenId(a.eintrag, a.faehigkeit), a.bewertung > 1); } else if ((a.modus === 'lernen' || a.modus === 'pruefung') && istFrei(a.grundart) && a.ergebnis !== 'andere') { const k = kartenId(a.eintrag, a.faehigkeit); if (!erste.has(k)) erste.set(k, a.ergebnis === 'richtig'); }
  const runden = antworten.some((a) => a.runde), richtig = [...erste.values()].filter(Boolean).length;
  const minuten = Math.max(1, Math.round(schritte.reduce((n, s) => n + gezaehlteDauer(s), 0) / 60_000));
  const gewusst = new Set(antworten.filter((a) => a.modus === 'pruefung' && a.ergebnis === 'richtig').map((a) => a.eintrag));
  const neu = [...stand.eingefuehrt].filter(([id, t]) => t === lerntag && !gewusst.has(id) && inhalt.eintrag(id) && inhalt.regel(inhalt.eintrag(id)!, inhalt.leitend(inhalt.eintrag(id)!))).map(([id]) => id);
  const fehler = new Map<string, [eingabe: string, gesucht?: string]>();
  for (const a of antworten) if (istFrei(a.grundart) && a.modus !== 'paar' && (a.ergebnis === 'falsch' || a.ergebnis === 'leer') && !fehler.has(a.eintrag)) fehler.set(a.eintrag, [a.eingaben.at(-1) ?? '', gesuchteForm(l, a)]);
  const paare = [...new Set(antworten.filter((a) => a.verwechselt).map((a) => paarId(a.eintrag, a.verwechselt!)))].flatMap((k) => stand.paare.get(k) ?? []);

  const schwer = schwierige(l).filter((x) => x.faehigkeiten.some((f) => stand.karten.get(kartenId(x.eintrag.id, f))?.letzter === lerntag));
  const zeile = (id: string, dazu?: string, gesucht?: string) => <Rueckblickzeile key={id} l={l} id={id} antwort={dazu} gesucht={gesucht} />;
  const name = (id: string) => { const k = d.kurz(id, l); return <><span lang={k.lang}><b>{k.titel}{k.neben && ` (${k.neben})`}</b></span> {k.text}</>; };
  const mehr = inhalt.start.mehrEintraege, plan = heute(l), uebrig = nichtMehrHeute(plan), [abSperre] = useState(sperre);
  return (
    <div class="seite" onClickCapture={abSperre}>
      {b && <p class="datum">{b.name}</p>}
      <h1>{plan.aufgaben > 0 ? 'Bisher heute' : !uebrig ? 'Für heute fertig' : { fragen: 'Genug Fragen für heute', zeit: 'Zeitziel erreicht', pause: 'Genug für heute' }[plan.grenze]}</h1>
      {uebrig && <p class="leiste">{uebrig}</p>}
      <div class="zahlen">
        <p><b>{richtig}</b> <span>von {erste.size} {runden ? 'gewusst' : 'beim ersten Versuch richtig'}</span></p>
        <p><b>{neu.length}</b> <span>neu gelernt</span></p>
        <p><b>{minuten}</b> Min. gelernt</p>
      </div>
      {fehler.size > 0 && <><h2>Noch einmal ansehen</h2>{[...fehler].map(([id, e]) => zeile(id, ...e))}</>}
      {paare.length > 0 && (
        <><h2>Verwechselt</h2>
          {paare.slice(0, 3).map((p) => <p key={p.schluessel} class="verwechselt">{name(p.a)} und {name(p.b)}. <span>{p.aktivSeit && !p.beendet ? 'Die nächsten Tage übst du beide nebeneinander.' : 'Passiert das noch einmal, übst du beide nebeneinander.'}</span></p>)}
          {paare.length > 3 && <p class="verwechselt"><span>Und {paare.length - 3} {mehrzahl(paare.length - 3, ['weiteres Paar', 'weitere Paare'])}.</span></p>}
        </>
      )}
      {schwer.length > 0 && (
        <><h2>Fällt dir schwer</h2><p class="leiste">Hier hilft oft eine Eselsbrücke, oder du setzt den Eintrag für 30 Tage aus. Beides geht auf seiner Seite.</p>
          <div class="knoepfe">{schwer.map((x) => { const k = d.kurz(x.eintrag.id, l); return <button key={x.eintrag.id} type="button" class="kn" lang={k.lang} onClick={() => zumEintrag(x.eintrag.id)}>{k.titel}</button>; })}</div></>
      )}
      {neu.length > 0 && <><h2>Neu dazugekommen</h2>{neu.map((id) => zeile(id))}</>}
      <div class="knoepfe">
        <button type="button" class="go" ref={go} onClick={heim}>Zur Übersicht</button>
        {(uebrig || mehrNeues(l)) && <button type="button" class="link" onClick={() => { void lager.schreibe('mehr', { fach: inhalt.fach.id, bereich: b?.id }); lernen(); }}>{uebrig ? 'Trotzdem weiterlernen' : b ? 'Mehr lernen' : `${mehr} weitere ${d.einheit[1]} lernen`}</button>}
      </div>
    </div>
  );
}
