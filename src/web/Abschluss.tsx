import { useEffect, useRef } from 'preact/hooks';
import { gezaehlteDauer, istFrei, kartenId, paarId } from '../core/lernstand.ts';
import { neueEintraege } from '../core/sitzung.ts';
import { heute } from '../core/tagesziel.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import type { Lager } from './lager.ts';
import { mehrzahl, TonKnopf } from './teile.tsx';
import { spiele } from './ton.ts';

export function Abschluss({ lager, heim, lernen }: { lager: Lager; heim: () => void; lernen: () => void }) {
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { go.current?.focus({ preventScroll: true }); }, []);
  const l = lager.lage(), { inhalt, stand, lerntag } = l, d = darstellungFuer(inhalt.fach.id), schritte = stand.tag(lerntag).schritte;
  const antworten = schritte.flatMap((s) => (s.typ === 'antwort' ? [s.daten] : []));
  // Gezählt wird je Fähigkeit die erste freie Antwort, Übung nicht.
  const erste = new Map<string, boolean>();
  for (const a of antworten) if ((a.modus === 'lernen' || a.modus === 'pruefung') && istFrei(a.grundart) && a.ergebnis !== 'andere') { const k = kartenId(a.eintrag, a.faehigkeit); if (!erste.has(k)) erste.set(k, a.ergebnis === 'richtig'); }
  const richtig = [...erste.values()].filter(Boolean).length;
  const minuten = Math.max(1, Math.round(schritte.reduce((n, s) => n + gezaehlteDauer(s), 0) / 60_000));
  const gewusst = new Set(antworten.filter((a) => a.modus === 'pruefung' && a.ergebnis === 'richtig').map((a) => a.eintrag));
  const neu = [...stand.eingefuehrt].filter(([id, t]) => t === lerntag && !gewusst.has(id) && inhalt.eintrag(id)).map(([id]) => id);
  const fehler = new Map<string, string>();
  for (const a of antworten) if (istFrei(a.grundart) && a.modus !== 'paar' && (a.ergebnis === 'falsch' || a.ergebnis === 'leer') && !fehler.has(a.eintrag)) fehler.set(a.eintrag, a.eingaben.at(-1) ?? '');
  const paare = [...new Set(antworten.filter((a) => a.verwechselt).map((a) => paarId(a.eintrag, a.verwechselt!)))].flatMap((k) => stand.paare.get(k) ?? []);

  const zeile = (id: string, dazu?: string) => {
    const k = d.kurz(id, l);
    return (
      <div class="reihe" key={id}>
        <span class={k.klasse}><span class="bq klein" lang={k.lang}>{k.titel}</span>{k.neben && <small lang={k.lang}>{k.neben}</small>}</span>
        <span>{k.text}{dazu !== undefined && <small>{dazu ? `Deine Antwort: ${dazu}` : 'Nicht gewusst'}</small>}</span>
        {k.ton ? <TonKnopf spiele={() => void spiele(inhalt.tonVon(k.ton!)?.sha256)} name={`${k.titel} anhören`} /> : <span />}
      </div>
    );
  };
  const name = (id: string) => { const k = d.kurz(id, l); return <><span lang={k.lang}><b>{k.titel}{k.neben && ` (${k.neben})`}</b></span> {k.text}</>; };
  const mehr = inhalt.start.mehrEintraege, { bleiben } = heute(l);
  return (
    <div class="seite">
      <h1>{bleiben ? 'Zeitziel erreicht' : 'Für heute fertig'}</h1>
      {bleiben > 0 && <p class="leiste">{bleiben} {mehrzahl(bleiben, ['Wiederholung bleibt', 'Wiederholungen bleiben'])} fällig und {mehrzahl(bleiben, ['kommt', 'kommen'])} an den nächsten Tagen dran.</p>}
      <div class="zahlen">
        <p><b>{richtig}</b> <span>von {erste.size} richtig beantwortet</span></p>
        <p><b>{neu.length}</b> <span>neu gelernt</span></p>
        <p><b>{minuten}</b> Min. gelernt</p>
      </div>
      {fehler.size > 0 && <><h2>Noch einmal ansehen</h2>{[...fehler].map(([id, e]) => zeile(id, e))}</>}
      {paare.length > 0 && (
        <><h2>Verwechselt</h2>
          {paare.slice(0, 3).map((p) => <p key={p.schluessel} class="verwechselt">{name(p.a)} und {name(p.b)}. <span>{p.aktivSeit && !p.beendet ? 'Die nächsten Tage übst du beide nebeneinander.' : 'Passiert das noch einmal, übst du beide nebeneinander.'}</span></p>)}
          {paare.length > 3 && <p class="verwechselt"><span>Und {paare.length - 3} {mehrzahl(paare.length - 3, ['weiteres Paar', 'weitere Paare'])}.</span></p>}
        </>
      )}
      {neu.length > 0 && <><h2>Neu dazugekommen</h2>{neu.map((id) => zeile(id))}</>}
      <div class="knoepfe">
        <button type="button" class="go" ref={go} onClick={heim}>Zur Übersicht</button>
        {(bleiben > 0 || neueEintraege(l, 1, []).length > 0) && <button type="button" class="link" onClick={() => { void lager.schreibe('mehr', { fach: inhalt.fach.id }); lernen(); }}>{bleiben ? 'Trotzdem weiterlernen' : `${mehr} weitere ${d.einheit[1]} lernen`}</button>}
      </div>
    </div>
  );
}
