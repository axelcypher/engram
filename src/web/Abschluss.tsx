import { useEffect, useRef, useState } from 'preact/hooks';
import { type Lage, mehrNeues } from '../core/sitzung.ts';
import { heute } from '../core/tagesziel.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { nichtMehrHeute, tagesrueckblick, tagestitel } from '../subjects/rueckblick.ts';
import type { Lager } from './lager.ts';
import { fokussiere, mehrzahl, sperre, TonKnopf } from './teile.tsx';
import { spiele } from './ton.ts';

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
  const { richtig, gefragt, runden, minuten, neu, fehler, paare, schwer } = tagesrueckblick(l);
  const zeile = (id: string, dazu?: string, gesucht?: string) => <Rueckblickzeile key={id} l={l} id={id} antwort={dazu} gesucht={gesucht} />;
  const name = (id: string) => { const k = d.kurz(id, l); return <><span lang={k.lang}><b>{k.titel}{k.neben && ` (${k.neben})`}</b></span> {k.text}</>; };
  const mehr = inhalt.start.mehrEintraege, plan = heute(l), uebrig = nichtMehrHeute(plan), [abSperre] = useState(sperre);
  return (
    <div class="seite" onClickCapture={abSperre}>
      {b && <p class="datum">{b.name}</p>}
      <h1>{tagestitel(plan)}</h1>
      {uebrig && <p class="leiste">{uebrig}</p>}
      <div class="zahlen">
        <p><b>{richtig}</b> <span>von {gefragt} {runden ? 'gewusst' : 'beim ersten Versuch richtig'}</span></p>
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
