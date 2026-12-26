import { useEffect, useRef } from 'preact/hooks';
import { kartenId } from '../core/lernstand.ts';
import { neueEintraege } from '../core/sitzung.ts';
import { heute, type Rest } from '../core/tagesziel.ts';
import type { Eintrag } from '../core/types.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import type { Lager } from './lager.ts';
import { fokussiere, mehrzahl } from './teile.tsx';

/** Was heute nicht mehr drankommt, und warum. */
export function nichtMehrHeute({ bleiben, paareBleiben, neuesBleibt, grenze }: Rest): string {
  const n = bleiben + paareBleiben, wo = grenze === 'fragen' ? 'die Höchstzahl an Fragen für heute' : 'dein Zeitziel';
  if (!n) return neuesBleibt ? `Für mehr Neues reicht ${grenze === 'fragen' ? 'die Höchstzahl an Fragen' : 'dein Zeitziel'} heute nicht.` : '';
  const was = [bleiben && `${bleiben} ${mehrzahl(bleiben, ['Wiederholung', 'Wiederholungen'])}`, paareBleiben && `${paareBleiben} ${mehrzahl(paareBleiben, ['Verwechslungspaar', 'Verwechslungspaare'])}`].filter(Boolean).join(' und ');
  return `${was} ${mehrzahl(n, ['passt', 'passen'])} nicht mehr in ${wo} und ${mehrzahl(n, ['kommt', 'kommen'])} an den nächsten Tagen dran.${neuesBleibt ? ' Neues wartet so lange.' : ''}`;
}

export function Heute({ lager, lernen, abschluss, einstellungen }: { lager: Lager; lernen: () => void; abschluss: () => void; einstellungen: () => void }) {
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
  const l = lager.lage(), { inhalt, stand, lerntag } = l, d = darstellungFuer(inhalt.fach.id), p = heute(l), tag = stand.tag(lerntag);
  const n = p.aufgaben, minuten = Math.max(1, Math.round(p.minuten)), begonnen = tag.schritte.length > 0, aktiv = lager.aktive;
  // Was heute eingeführt wurde und noch eine Antwort braucht, zählt weiter als neu.
  const heuteNeu = p.faeden.map((f) => inhalt.eintrag(f.eintrag)!).filter((e) => stand.eingefuehrt.get(e.id) === lerntag && !stand.karten.has(kartenId(e.id, inhalt.leitend(e))));
  const neu = [...new Set([...heuteNeu, ...p.neu])];
  const angefangen = p.faeden.filter((f) => !neu.some((e) => e.id === f.eintrag));
  const erst = new Map<string, Eintrag[]>();
  const dazu = (f: string, e: Eintrag) => { const x = erst.get(f) ?? []; if (!x.includes(e)) x.push(e); erst.set(f, x); };
  for (const f of angefangen) { const e = inhalt.eintrag(f.eintrag)!; if (f.faehigkeit !== inhalt.leitend(e) && !stand.karten.has(kartenId(f.eintrag, f.faehigkeit))) dazu(f.faehigkeit, e); }
  for (const x of p.neueFaehigkeiten) dazu(x.faehigkeit, x.eintrag);
  const wieder = new Set([...p.faellig.map((k) => k.eintrag), ...p.nachholen.map((x) => x.eintrag.id), ...angefangen.filter((f) => stand.karten.has(kartenId(f.eintrag, f.faehigkeit))).map((f) => f.eintrag)]).size;
  const marken = (liste: Eintrag[]) => liste.map((e) => { const k = d.kurz(e.id, l); return <span key={e.id} class={`tag ${k.klasse}`} lang={k.lang}>{k.titel}</span>; });

  const uebrig = nichtMehrHeute(p), bleiben = uebrig && ` ${uebrig}`;
  const rest = n === 0 ? (uebrig ? 'Dein Tagesziel ist erreicht.' : begonnen ? 'Alles erledigt. Morgen geht es weiter.' : 'Heute steht nichts an.') : begonnen ? `Noch ${n} ${mehrzahl(n, ['Aufgabe', 'Aufgaben'])}, etwa ${minuten} ${mehrzahl(minuten, ['Minute', 'Minuten'])}.` : `${n} ${mehrzahl(n, ['Aufgabe', 'Aufgaben'])}, etwa ${minuten} ${mehrzahl(minuten, ['Minute', 'Minuten'])}.`;
  const jeFach = aktiv.length > 1 ? aktiv.map((f) => { const x = heute(lager.lage(f.id)); return { f, pausiert: !!lager.fachwert<boolean>(f.id, 'pausiert'), minuten: x.aufgaben ? Math.max(1, Math.round(x.minuten)) : 0 }; }) : [];
  const quellen = (inhalt.manifest.quellen ?? []).filter((q) => q.nennung);
  const mehr = () => { void lager.schreibe('mehr', { fach: inhalt.fach.id }); lernen(); };
  const kannMehr = n === 0 && !uebrig && neueEintraege(l, 1, []).length > 0;
  return (
    <div class="seite">
      <h1>Heute</h1>
      {aktiv.length > 1 && (
        <div class="faecher" role="group" aria-label="Fach">
          {jeFach.map(({ f, pausiert, minuten: m }) => <button key={f.id} type="button" aria-pressed={f.id === lager.fach} onClick={() => lager.waehle(f.id)}>{f.name}<small>{pausiert ? 'pausiert' : m ? `${m} Min.` : 'erledigt'}</small></button>)}
          <span>zusammen {jeFach.reduce((s, x) => s + (x.pausiert ? 0 : x.minuten), 0)} Min.</span>
        </div>
      )}
      {!lager.online && <p class="leiste ohnenetz">Keine Verbindung. Du kannst trotzdem lernen, übertragen wird später.</p>}
      <p class="leiste">{rest}{bleiben}{p.pause && n > 0 && <><br />Nach der Pause kommen zuerst nur Wiederholungen.</>}</p>
      {n > 0 && (
        <dl class="plan">
          {wieder > 0 && <div><dt>Wiederholen</dt><dd><b>{wieder}</b> {mehrzahl(wieder, d.einheit)}</dd></div>}
          {neu.length > 0 && <div><dt>Neu lernen</dt><dd>{marken(neu)}</dd></div>}
          {[...erst].map(([f, liste]) => <div key={f}><dt>{d.erstmals[f] ?? 'Neue Richtung üben'}</dt><dd>{marken(liste)}</dd></div>)}
          {p.paare.length > 0 && <div><dt>Leicht zu verwechseln</dt><dd><b>{p.paare.length}</b> {mehrzahl(p.paare.length, ['Paar', 'Paare'])}</dd></div>}
        </dl>
      )}
      <div class="knoepfe">
        {n > 0 && <button type="button" class="go" ref={go} onClick={lernen}>{begonnen ? 'Weiterlernen' : 'Lernen beginnen'}</button>}
        {n === 0 && begonnen && <button type="button" class="go" ref={go} onClick={abschluss}>Tagesabschluss ansehen</button>}
        {n === 0 && uebrig && <button type="button" class="link" onClick={mehr}>Trotzdem weiterlernen</button>}
        {kannMehr && <button type="button" class={begonnen ? 'link' : 'go'} ref={begonnen ? undefined : go} onClick={mehr}>{inhalt.start.mehrEintraege} {begonnen ? 'weitere' : 'neue'} {d.einheit[1]} lernen</button>}
      </div>
      {n > 0 && (
        <div class="schalter">
          <label><input type="checkbox" checked={!!lager.schalter.ohneTippen} onChange={(e) => lager.setzeSchalter({ ohneTippen: e.currentTarget.checked })} />Ohne Tippen</label>
          <label><input type="checkbox" checked={!!lager.schalter.ohneTon} onChange={(e) => lager.setzeSchalter({ ohneTon: e.currentTarget.checked })} />Ohne Ton</label>
        </div>
      )}
      {quellen.length > 0 && (
        <footer class="quellen">
          <h2>Quellen</h2>
          {quellen.map((q) => <p key={q.nennung}>{q.was}: {q.nennung}{q.link && <> <a href={q.link} target="_blank" rel="noreferrer">Lizenz{q.lizenz ? ` (${q.lizenz})` : ''}</a></>}</p>)}
        </footer>
      )}
    </div>
  );
}
