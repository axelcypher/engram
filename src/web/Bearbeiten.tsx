import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { suche } from '../core/graph.ts';
import { kartenId } from '../core/lernstand.ts';
import { paarbar } from '../core/sitzung.ts';
import type { Eintrag } from '../core/types.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import type { Lager } from './lager.ts';
import { Bildchen } from './teile.tsx';

/** Angefangene Notizen überstehen das Blättern zu einem anderen Eintrag. */
const entwuerfe = new Map<string, string>();

/** Eigene Notiz, eigene Antworten und Verwechslungen. Alles gilt nur für dieses Konto und bleibt bei neuen Kartensätzen. */
export function Bearbeiten({ lager, e, melde }: { lager: Lager; e: Eintrag; melde: (text: string, zurueck: () => void) => void }) {
  const lage = lager.lage(), { inhalt } = lage, fach = inhalt.fach.id, d = darstellungFuer(fach);
  const [offen, setOffen] = useState<'' | 'notiz' | 'antwort' | 'verwechselt'>(entwuerfe.has(e.id) ? 'notiz' : '');
  const [text, setText] = useState(entwuerfe.get(e.id) ?? '');
  const teil = useRef<HTMLDivElement>(null), bewegt = useRef(false);
  const oeffne = (x: typeof offen) => { setText(x === 'notiz' ? (e.notiz ?? '') : ''); bewegt.current = true; setOffen(x); };
  const zu = () => { entwuerfe.delete(e.id); bewegt.current = true; setOffen(''); };
  // Beim Öffnen ins Feld, danach zurück auf den ersten Knopf, sonst verlöre die Tastatur ihre Stelle
  useLayoutEffect(() => { if (bewegt.current) teil.current?.querySelector<HTMLElement>(offen ? 'textarea, input' : '.etun button')?.focus(); }, [offen]);
  // Nur was getippt wird, vergleicht Antworten
  const getippt = inhalt.faehigkeiten(e).filter((f) => inhalt.regel(e, f.id)?.stufen.some((s) => s.typen.some((t) => ['tippen', 'luecke'].includes(inhalt.hatTyp(t)?.art ?? ''))));
  const eigene = getippt.flatMap((f) => [...new Set([...(inhalt.ueber.akzeptiert.get(kartenId(e.id, f.id))?.values() ?? [])].map((x) => x.text))].map((t) => ({ f, t })));
  const treffer = useMemo(() => (offen === 'verwechselt' ? suche(inhalt, text, Infinity).filter((x) => inhalt.leitend(x) && paarbar(inhalt, e, x)).slice(0, 5) : []), [offen, text, inhalt, e]);
  const name = (f: { id: string }) => d.faehigkeiten[f.id] ?? f.id.charAt(0).toUpperCase() + f.id.slice(1);
  const verwechsle = async (id: string) => {
    const x = await lager.schreibe('verwechslung', { fach, a: e.id, b: id });
    zu();
    melde(`Ab jetzt übst du ${e.titel} und ${inhalt.eintrag(id)?.titel} auch im Vergleich.`, () => void lager.schreibe('rueckgaengig', { zu: x.id }));
  };
  return (
    <div class="eteil ebearb" ref={teil}>
      <h3>Nur für mich</h3>
      {e.notiz && offen !== 'notiz' && <p class="enotiz">{e.notiz}</p>}
      {eigene.length > 0 && <ul>{eigene.map(({ f, t }) => <li key={`${f.id}|${t}`}><span>{t}<small>{name(f)}, gilt auch als richtig</small></span><button type="button" class="link" onClick={() => void lager.schreibe('akzeptiert', { eintrag: e.id, faehigkeit: f.id, text: t, weg: true })}>Entfernen</button></li>)}</ul>}
      {!offen && (
        <div class="etun">
          <button type="button" class="kn" onClick={() => oeffne('notiz')}><Bildchen n="stift" g={15} />{e.notiz ? 'Notiz ändern' : 'Notiz schreiben'}</button>
          {getippt.length > 0 && <button type="button" class="kn" onClick={() => oeffne('antwort')}><Bildchen n="plus" g={15} />Antwort ergänzen</button>}
          <button type="button" class="kn" onClick={() => oeffne('verwechselt')}><Bildchen n="paar" g={15} />Verwechsle ich mit …</button>
        </div>
      )}
      {offen === 'notiz' && (
        <form class="emelden" onSubmit={(ev) => { ev.preventDefault(); void lager.schreibe('setze', { bereich: 'eintrag', id: e.id, feld: 'notiz', wert: text.trim() || null }); zu(); }}>
          <label>Notiz<textarea rows={3} maxLength={1000} value={text} onInput={(ev) => { setText(ev.currentTarget.value); entwuerfe.set(e.id, ev.currentTarget.value); }} /><small>Erscheint beim Lernen nach der Antwort.</small></label>
          <div><button type="submit" class="go">Speichern</button><button type="button" class="link" onClick={zu}>Abbrechen</button></div>
        </form>
      )}
      {offen === 'antwort' && (
        <form class="emelden" onSubmit={(ev) => {
          ev.preventDefault();
          const t = text.trim(), f = String(new FormData(ev.currentTarget).get('f') ?? getippt[0]!.id);
          if (t) void lager.schreibe('akzeptiert', { eintrag: e.id, faehigkeit: f, text: t });
          zu();
        }}>
          {getippt.length > 1 && <label>Wofür<select name="f">{getippt.map((f) => <option key={f.id} value={f.id}>{name(f)}</option>)}</select></label>}
          <label>Gilt auch als richtig<input value={text} maxLength={200} autocomplete="off" autocapitalize="off" spellcheck={false} required onInput={(ev) => setText(ev.currentTarget.value)} />{getippt.some((f) => f.antwortsprache !== inhalt.fach.ausgangssprache) && <small>In der Fremdsprache gilt sie für die Grundform, nicht für gebeugte Formen in Sätzen.</small>}</label>
          <div><button type="submit" class="go">Speichern</button><button type="button" class="link" onClick={zu}>Abbrechen</button></div>
        </form>
      )}
      {offen === 'verwechselt' && (
        <form class="emelden" onSubmit={(ev) => { ev.preventDefault(); if (treffer[0]) void verwechsle(treffer[0].id); }}>
          <label>Womit verwechselst du es?<input value={text} autocomplete="off" autocapitalize="off" spellcheck={false} onInput={(ev) => setText(ev.currentTarget.value)} /></label>
          {treffer.length > 0 && <ul class="everw">{treffer.map((x) => { const k = d.kurz(x.id, lage); return <li key={x.id}><button type="button" onClick={() => void verwechsle(x.id)}><span class={`tag ${k.klasse}`} lang={k.lang}>{k.titel}</span><span>{k.text}</span></button></li>; })}</ul>}
          {text.trim() && !treffer.length && <p>Nichts gefunden, was sich damit vergleichen lässt.</p>}
          <div><button type="button" class="link" onClick={zu}>Abbrechen</button></div>
        </form>
      )}
    </div>
  );
}
