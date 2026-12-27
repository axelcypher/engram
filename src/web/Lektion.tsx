import type { Lektion } from '../core/bild.ts';
import type { Lager } from './lager.ts';
import { Schrift, TonKnopf } from './teile.tsx';
import { spiele } from './ton.ts';

/** Eine Erklärung mit Aufbau, Formen und Beispielen. */
export function Lektionstext({ lager, lektion: l, ohneKurz }: { lager: Lager; lektion: Lektion; ohneKurz?: boolean }) {
  const { inhalt } = lager.lage();
  return (
    <div class="lektion">
      {!!l.frage?.length && <p class="lfrage rb"><Schrift zeichen={l.frage} /></p>}
      {!ohneKurz && <p class="lkurz rb"><Schrift zeichen={l.kurz} /></p>}
      {l.erklaerung.length > 0 && <p class="lerkl rb"><Schrift zeichen={l.erklaerung} /></p>}
      {l.aufbau.length > 0 && <><h3>Aufbau</h3><ul class="laufbau">{l.aufbau.map((z, i) => <li key={i} class="rb"><Schrift zeichen={z} /></li>)}</ul></>}
      {l.tabelle.length > 0 && (
        <><h3>Formen</h3>
          <table class="ltab"><tbody>{l.tabelle.map((z, i) => <tr key={i}><td class="rb"><Schrift zeichen={z.von} /></td><td class="rb"><Schrift zeichen={z.zu} /></td><td>{z.heisst}</td></tr>)}</tbody></table></>
      )}
      {l.beispiele.length > 0 && (
        <><h3>Beispiele</h3>
          <ul class="lbsp">{l.beispiele.map((b, i) => <li key={i}><div><p class="satz2 rb"><Schrift zeichen={b.zeichen} /></p><p class="de">{b.text}</p></div>{b.ton && <TonKnopf name="Satz anhören" spiele={() => void spiele(inhalt.tonVon(b.ton!)?.sha256)} />}</li>)}</ul></>
      )}
    </div>
  );
}
