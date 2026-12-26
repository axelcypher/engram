import { useEffect, useRef, useState } from 'preact/hooks';
import { type Graph, verwandtschaft, type Zustand, zustand } from '../core/graph.ts';
import { kartenId } from '../core/lernstand.ts';
import { heuteDran } from '../core/sitzung.ts';
import { tageZwischen } from '../core/tag.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { Bearbeiten } from './Bearbeiten.tsx';
import type { Lager } from './lager.ts';
import { mehrzahl, Satz, TonKnopf, ZustandZeichen } from './teile.tsx';
import { spiele } from './ton.ts';

export const ZUSTANDSNAMEN: Record<Zustand, string> = { neu: 'neu', arbeit: 'in Arbeit', gekonnt: 'gekonnt', gefestigt: 'gefestigt', wackelt: 'wackelt', ausgesetzt: 'ausgesetzt' };
const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const GRUENDE = ['Ton', 'Übersetzung', 'Satz', 'Antwort', 'Beziehung'];
const SAETZE = 3, MITGLIEDER = 12;
const datum = (tag: string) => new Date(`${tag}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });

export function wann(faellig: string, heute: string): string {
  const n = tageZwischen(heute, faellig);
  return n <= 0 ? 'heute dran' : n === 1 ? 'morgen wieder dran' : n < 60 ? `wieder am ${datum(faellig)}` : `wieder in ${Math.round(n / 30)} Monaten`;
}

/** Alles zu einem Eintrag: Bedeutung, Lernstand, Verwandte, Beispiele und was man damit tun kann. */
export function Eintragsseite({ lager, graph, id, oeffne, schliesse, imLernen, imGraph }: { lager: Lager; graph: Graph; id: string; oeffne: (id: string) => void; schliesse?: () => void; imLernen?: boolean; imGraph?: (id: string) => void }) {
  const lage = lager.lage(), { inhalt, stand, lerntag } = lage, fach = inhalt.fach.id, d = darstellungFuer(fach), e = inhalt.eintrag(id);
  const [mehr, setMehr] = useState<ReadonlySet<string>>(new Set());
  const [melden, setMelden] = useState<'zu' | 'auf' | 'getan'>('zu');
  const [getan, setGetan] = useState<{ text: string; zurueck?: () => void } | null>(null);
  const oben = useRef<HTMLDivElement>(null);
  useEffect(() => { setMehr(new Set()); setMelden('zu'); setGetan(null); oben.current?.closest('.gtafel')?.scrollTo(0, 0); }, [id]);
  // Jedes Ereignis zeichnet neu, der Lernstand bleibt dabei oft dasselbe Objekt
  const heute = heuteDran(lage);
  if (!e) return null;
  const k = d.kurz(id, lage), a = d.angaben(id, lage), z = zustand(inhalt, stand, e, lerntag), rolle = inhalt.rolle(id), gruppe = rolle === 'gruppe';
  const setze = (feld: string, wert: unknown) => lager.schreibe('setze', { bereich: 'eintrag', id, feld, wert });
  const aus = stand.einstellung('eintrag', id, 'ausgesetzt'), selbst = aus === true || (typeof aus === 'string' && aus > lerntag), themaAus = stand.ausgesetztesThema(id, lerntag);
  const vorgezogen = typeof stand.einstellung('eintrag', id, 'vorgezogen') === 'string';
  const verschoben = !!z && stand.verschoben(id, lerntag), dran = !!z && !verschoben && heute.has(id);
  const meldungen = lager.meldungen(id);
  const verwandte = verwandtschaft(graph, id), saetze = inhalt.kontexteVon(id);
  const klappe = (s: string) => setMehr(new Set([...mehr, s]));
  const kenne = async () => {
    const x = await lager.schreibe('einfuehrung', { fach, eintrag: id, wahl: 'kenne', dauerMs: 0 });
    setGetan({ text: 'Beim nächsten Lernen kommt dazu eine kurze Prüfung.', zurueck: () => { void lager.schreibe('rueckgaengig', { zu: x.id }); setGetan(null); } });
  };
  const themaNeu = gruppe && verwandte.some((v) => v.ids.some((x) => !stand.eingefuehrt.has(x) && !inhalt.rolle(x)));
  return (
    <div class={`eintrag ${k.klasse}`} ref={oben}>
      <div class="ekopf">
        <div class="bq"><span lang={k.lang} class={[...k.titel].length > 8 ? 'gross lang' : 'gross'} style={{ '--n': [...k.titel].length }}>{k.titel}</span></div>
        {k.ton && <TonKnopf spiele={() => void spiele(inhalt.tonVon(k.ton!)?.sha256)} />}
        {schliesse && <button type="button" class="zu" onClick={schliesse} aria-label="Schließen" title="Schließen"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" /></svg></button>}
      </div>
      {k.neben && <p class="elesung" lang={k.lang}>{k.neben}</p>}
      {k.text && <p class="eheisst">{k.text}</p>}
      <div class="tags">{a.marken.map((m) => <span key={m} class="tag">{m}</span>)}</div>

      {z && (
        <dl class="estand">
          <div><dt>Lernstand</dt><dd><ZustandZeichen z={z} />{ZUSTANDSNAMEN[z]}</dd></div>
          {z !== 'ausgesetzt' && inhalt.faehigkeiten(e).filter((f) => stand.karten.has(kartenId(id, f.id))).map((f) => <div key={f.id}><dt>{d.faehigkeiten[f.id] ?? gross(f.id)}</dt><dd>{wann(stand.karten.get(kartenId(id, f.id))!.faellig, lerntag)}</dd></div>)}
        </dl>
      )}
      {(verschoben || dran) && <p class="eheute">{verschoben ? 'Auf morgen verschoben' : 'Heute dran'}</p>}
      {!z && !gruppe && rolle && <p class="eheisst nur">Zum Nachschlagen, wird nicht einzeln abgefragt.</p>}
      {(z || gruppe) && !imLernen && (
        <div class="etun">
          {(z === 'neu' || themaNeu) && (vorgezogen
            ? <button type="button" class="link" onClick={() => void setze('vorgezogen', null)}>Kommt als Nächstes, zurücknehmen</button>
            : <button type="button" class="link" onClick={() => void setze('vorgezogen', new Date().toISOString())}>{gruppe ? 'Thema als Nächstes lernen' : 'Als Nächstes lernen'}</button>)}
          {z === 'neu' && <button type="button" class="link" onClick={() => void kenne()}>Kenne ich schon</button>}
          {themaAus && !selbst ? <span>Ausgesetzt über das Thema <button type="button" class="link" onClick={() => oeffne(themaAus)}>{inhalt.eintrag(themaAus)?.titel}</button></span>
            : selbst ? <button type="button" class="link" onClick={() => void setze('ausgesetzt', false)}>Wieder lernen</button>
              : <button type="button" class="link" onClick={() => void setze('ausgesetzt', true)}>{gruppe ? 'Thema aussetzen' : 'Aussetzen'}</button>}
          {verschoben ? <button type="button" class="link" onClick={() => void setze('verschoben', null)}>Doch heute lernen</button>
            : dran && <button type="button" class="link" onClick={() => void setze('verschoben', lerntag)}>Auf morgen verschieben</button>}
          {imGraph && <button type="button" class="link" onClick={() => imGraph(id)}>Im Graph zeigen</button>}
        </div>
      )}
      <div aria-live="polite">{getan && <p class="egetan">{getan.text}{getan.zurueck && <> <button type="button" class="link" onClick={getan.zurueck}>Zurücknehmen</button></>}</p>}</div>

      {z && <Bearbeiten key={id} lager={lager} e={e} melde={(text, zurueck) => setGetan({ text, zurueck: () => { zurueck(); setGetan(null); } })} />}
      {a.erlaeuterungen.map((x) => <div key={x.label} class="eteil"><h3>{x.label}</h3><p lang={x.lang}>{x.text}</p></div>)}
      {verwandte.map((v) => {
        const s = `${v.linie.id}|${v.name}`, alle = mehr.has(s) ? v.ids : v.ids.slice(0, MITGLIEDER);
        return (
          <div key={s} class="eteil">
            <h3>{v.name}{v.ids.length > 3 && <span> {v.ids.length}</span>}</h3>
            <ul class="everw">
              {alle.map((x) => {
                const o = d.kurz(x, lage), oz = zustand(inhalt, stand, inhalt.eintrag(x)!, lerntag);
                return <li key={x}><button type="button" onClick={() => oeffne(x)}><span class={`tag ${o.klasse}`} lang={o.lang}>{o.titel}</span><span>{o.text}</span>{oz && <ZustandZeichen z={oz} name />}</button></li>;
              })}
            </ul>
            {alle.length < v.ids.length && <button type="button" class="link" onClick={() => klappe(s)}>{v.ids.length - alle.length} weitere zeigen</button>}
          </div>
        );
      })}
      {d.kontext && saetze.length > 0 && (
        <div class="eteil">
          <h3>{mehrzahl(saetze.length, ['Beispiel', 'Beispiele'])}{saetze.length > SAETZE && <span> {saetze.length}</span>}</h3>
          {(mehr.has('saetze') ? saetze : saetze.slice(0, SAETZE)).map((s) => {
            const b = d.kontext!(s, id, lage), sha = inhalt.tonVon(s.id)?.sha256;
            return <div key={s.id} class="esatz"><div><p class="satz2 rb" lang={b.lang}><Satz segmente={b.segmente} zielklasse={k.klasse} /></p>{b.text && <p class="de">{b.text}</p>}</div>{sha && <TonKnopf name="Satz anhören" spiele={() => void spiele(sha)} />}</div>;
          })}
          {saetze.length > SAETZE && !mehr.has('saetze') && <button type="button" class="link" onClick={() => klappe('saetze')}>{saetze.length - SAETZE} weitere zeigen</button>}
        </div>
      )}
      <div class="eteil">
        <div role="status">{melden === 'getan' && <p>Danke, der Fehler ist gemeldet.</p>}</div>
        {melden !== 'getan' && meldungen.length > 0 && <p class="egemeldet">Von dir gemeldet: {meldungen.map((m) => `${m.grund} (${datum(m.tag)})`).join(', ')}</p>}
        {melden !== 'auf' ? <button type="button" class="link" onClick={() => setMelden('auf')}>{melden === 'getan' ? 'Noch einen Fehler melden' : 'Fehler melden'}</button> : (
          <form class="emelden" onSubmit={(ev) => {
            ev.preventDefault();
            const f = new FormData(ev.currentTarget), text = String(f.get('text') ?? '').trim();
            void lager.schreibe('meldung', { eintrag: id, grund: String(f.get('grund')), ...(text ? { text } : {}) });
            setMelden('getan');
          }}>
            <label>Was stimmt nicht?<select name="grund" required><option value="">bitte wählen</option>{GRUENDE.map((g) => <option key={g}>{g}</option>)}</select></label>
            <label>Genauer (freiwillig)<input name="text" maxLength={500} autocomplete="off" /></label>
            <div><button type="submit" class="go">Melden</button><button type="button" class="link" onClick={() => setMelden('zu')}>Abbrechen</button></div>
          </form>
        )}
      </div>
    </div>
  );
}
