import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { type Graph, verwandtschaft, type Zustand, zustand } from '../core/graph.ts';
import { type Ast, aufbau, imBaum, kranz, nurTeils } from '../core/kranz.ts';
import { kartenId } from '../core/lernstand.ts';
import { heuteDran } from '../core/sitzung.ts';
import { warSchwierig } from '../core/statistik.ts';
import { tageZwischen, tagPlus } from '../core/tag.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import { formFuer, zusammenfuehrbar } from '../core/eigen.ts';
import { Bearbeiten } from './Bearbeiten.tsx';
import { EigeneKnoepfe, EigenerEintrag, EigenesBeispiel } from './Eigenes.tsx';
import { Aussprache } from './Aussprache.tsx';
import { Lektionstext } from './Lektion.tsx';
import type { Lager } from './lager.ts';
import { Bildchen, Knotenbild, Linienbild, mehrzahl, Satz, Stufe, TonKnopf, ZustandZeichen } from './teile.tsx';
import { spiele } from './ton.ts';

export const ZUSTANDSNAMEN: Record<Zustand, string> = { neu: 'neu', arbeit: 'in Arbeit', gekonnt: 'gekonnt', gefestigt: 'gefestigt', wackelt: 'wackelt', ausgesetzt: 'ausgesetzt' };
const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const GRUENDE = ['Ton', 'Übersetzung', 'Satz', 'Antwort', 'Beziehung'];
const SAETZE = 3, MITGLIEDER = 12, BAUM = 9;
const datum = (tag: string) => new Date(`${tag}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: innerWidth < 360 ? 'short' : 'long' });

export function wann(faellig: string, heute: string): string {
  const n = tageZwischen(heute, faellig);
  return n <= 0 ? 'heute dran' : n === 1 ? 'morgen wieder dran' : n < 60 ? `wieder am ${datum(faellig)}` : `wieder in ${Math.round(n / 30)} Monaten`;
}

/** Abschnitt zum Auf- und Zuklappen. */
export const Teil = ({ name, zahl, zu, klasse = '', children }: { name: string; zahl?: number; zu?: boolean; klasse?: string; children: ComponentChildren }) => (
  <details class={`eteil ${klasse}`} open={!zu}><summary>{name}{zahl !== undefined && <span class="zahlchen">{zahl}</span>}<Bildchen n="auf" g={15} /></summary>{children}</details>
);
const zaehle = (a: Ast): number => 1 + a.kinder.reduce((n, k) => n + zaehle(k), 0);
const versteckt = (a: Ast): number => a.mehr + a.kinder.reduce((n, k) => n + versteckt(k), 0);

/** Alles zu einem Eintrag: Bedeutung, Lernstand, Verwandte, Beispiele und was man damit tun kann. */
export function Eintragsseite({ lager, graph, id, oeffne, schliesse, imLernen, imGraph }: { lager: Lager; graph: Graph; id: string; oeffne: (id: string) => void; schliesse?: () => void; imLernen?: boolean; imGraph?: (id: string) => void }) {
  const lage = lager.lage(), { inhalt, stand, lerntag } = lage, fach = inhalt.fach.id, d = darstellungFuer(fach), e = inhalt.eintrag(id);
  const [mehr, setMehr] = useState<ReadonlySet<string>>(new Set());
  const [melden, setMelden] = useState<'zu' | 'auf' | 'getan'>('zu');
  const [getan, setGetan] = useState<{ text: string; zurueck?: () => void } | null>(null);
  const [aendert, setAendert] = useState(false), [beispiel, setBeispiel] = useState('');
  const oben = useRef<HTMLDivElement>(null);
  useEffect(() => { setMehr(new Set()); setMelden('zu'); setGetan(null); setAendert(false); setBeispiel(''); oben.current?.closest('.gtafel')?.scrollTo(0, 0); }, [id]);
  // Jedes Ereignis zeichnet neu, der Lernstand bleibt dabei oft dasselbe Objekt
  const heute = heuteDran(lage);
  if (!e) return null;
  // Die Seite rückt wieder an die Stelle des Formulars, der Fokus mit ihr
  const zurSeite = () => { const t = document.querySelector<HTMLElement>('.gtafel'); setAendert(false); t?.focus({ preventScroll: true }); };
  if (aendert && e.eigen) return <EigenerEintrag key={id} lager={lager} e={e} fertig={zurSeite} abbrechen={zurSeite} oeffne={oeffne} />;
  const k = d.kurz(id, lage), a = d.angaben(id, lage), z = zustand(inhalt, stand, e, lerntag), rolle = inhalt.rolle(id), gruppe = rolle === 'gruppe';
  const setze = (feld: string, wert: unknown) => lager.schreibe('setze', { bereich: 'eintrag', id, feld, wert });
  const aus = stand.einstellung('eintrag', id, 'ausgesetzt'), selbst = aus === true || (typeof aus === 'string' && aus > lerntag), themaAus = stand.ausgesetztesThema(id, lerntag);
  const vorgezogen = typeof stand.einstellung('eintrag', id, 'vorgezogen') === 'string';
  const verschoben = !!z && stand.verschoben(id, lerntag), dran = !!z && !verschoben && heute.has(id);
  const schwierig = !!z && inhalt.faehigkeiten(e).some((f) => warSchwierig(stand.karten.get(kartenId(id, f.id)), lerntag));
  const meldungen = lager.meldungen(id);
  // Was aufeinander aufbaut, steht im Baum; ein zweites Grundwort hat dort keinen Platz und bleibt bei den Verbindungen
  const verwandte = verwandtschaft(graph, id), baum = aufbau(graph, id, mehr.has('baum') ? Infinity : BAUM), steht = new Set(imBaum(baum && aufbau(graph, id, Infinity))), neben = verwandte.map((v) => (v.linie.pfeil === 'vor' ? { ...v, ids: v.ids.filter((x) => !steht.has(x)) } : v)).filter((v) => v.ids.length), saetze = [...inhalt.kontexteVon(id)].sort((a, b) => Number(!!b.eigen) - Number(!!a.eigen));
  const klappe = (s: string) => setMehr(new Set([...mehr, s]));
  const loescheBeispiel = (s: string) => {
    const geloescht = (wert: boolean) => void lager.schreibe('setze', { bereich: 'eigen', id: s, feld: 'geloescht', wert });
    geloescht(true);
    setGetan({ text: 'Dein Beispiel ist gelöscht.', zurueck: () => { geloescht(false); setGetan(null); } });
  };
  const kenne = async () => {
    const x = await lager.schreibe('einfuehrung', { fach, eintrag: id, wahl: 'kenne', dauerMs: 0 });
    setGetan({ text: 'Beim nächsten Lernen kommt dazu eine kurze Prüfung.', zurueck: () => { void lager.schreibe('rueckgaengig', { zu: x.id }); setGetan(null); } });
  };
  const teile = z ? kranz(inhalt, stand, e) : [], leit = inhalt.leitend(e), nameVon = (f: string) => d.faehigkeiten[f] ?? gross(f), wartet = teile.filter((t) => !t.offen);
  const ast = (a: Ast) => {
    const o = d.kurz(a.id, lage), oz = zustand(inhalt, stand, inhalt.eintrag(a.id)!, lerntag);
    return <li key={a.id}><button type="button" class={`${o.klasse}${a.id === id ? ' hier' : ''}`} aria-current={a.id === id ? 'true' : undefined} onClick={() => a.id !== id && oeffne(a.id)}><span class={`chip${o.satz ? ' allein' : ''}`} lang={o.lang}>{o.titel}</span>{!o.satz && <span>{o.text}</span>}{oz && <ZustandZeichen z={oz} name />}</button>{a.kinder.length > 0 && <ul>{a.kinder.map(ast)}</ul>}</li>;
  };
  const themaNeu = gruppe && verwandte.some((v) => v.ids.some((x) => !stand.eingefuehrt.has(x) && !inhalt.rolle(x)));
  return (
    <div class={`eintrag ${k.klasse}`} ref={oben}>
      <div class="ekopf">
        {z && <Knotenbild klasse={k.klasse} teile={teile} z={z} g={54} />}
        <div>
          <h2 lang={k.lang} class={[...k.titel].length > 10 ? 'etitel lang' : 'etitel'} style={{ '--n': [...k.titel].length }}>{k.titel}</h2>
          {k.neben && <p class="elesung" lang={k.lang}>{k.neben}</p>}
        </div>
        <div class="knoepfe2">
          {k.ton && <TonKnopf spiele={() => void spiele(inhalt.tonVon(k.ton!)?.sha256)} />}
          {schliesse && <button type="button" class="zu" onClick={schliesse} aria-label="Schließen" title="Schließen"><Bildchen n="zu" g={17} /></button>}
        </div>
      </div>
      {k.text && !a.lektion && <p class="eheisst">{k.text}</p>}
      {k.ton === id && inhalt.tonVon(id) && <Aussprache key={id} lager={lager} eintrag={id} vorlage={inhalt.tonVon(id)!.sha256} hilfe={d.aussprache?.(e)} />}
      <p class="emeta">
        {[...a.marken, ...(e.eigen ? ['selbst angelegt'] : [])].map((m, i) => <span key={m}>{i === 0 && <i class="punktfarbe" />}{m}</span>)}
        {z && <span><ZustandZeichen z={z} teils={nurTeils(z, teile)} />{nurTeils(z, teile) && 'teils '}{ZUSTANDSNAMEN[z]}</span>}
        {(verschoben || dran) && <strong>{verschoben ? 'auf morgen verschoben' : 'heute dran'}</strong>}
      </p>
      {!z && !gruppe && rolle && <p class="eheisst nur">Zum Nachschlagen, wird nicht einzeln abgefragt.</p>}
      {(z || gruppe) && !imLernen && (
        <div class="etun">
          {(z === 'neu' || themaNeu) && (vorgezogen
            ? <button type="button" class="kn" onClick={() => void setze('vorgezogen', null)}><Bildchen n="zurueck" g={15} />Kommt als Nächstes, zurücknehmen</button>
            : <button type="button" class="kn" onClick={() => void setze('vorgezogen', new Date().toISOString())}><Bildchen n="neu" g={15} />{gruppe ? 'Thema als Nächstes lernen' : 'Als Nächstes lernen'}</button>)}
          {z === 'neu' && <button type="button" class="kn" onClick={() => void kenne()}><Bildchen n="haken" g={15} />Kenne ich schon</button>}
          {themaAus && !selbst ? <span>Ausgesetzt über das Thema <button type="button" class="kn" onClick={() => oeffne(themaAus)}>{inhalt.eintrag(themaAus)?.titel}</button></span>
            : selbst ? <button type="button" class="kn" onClick={() => void setze('ausgesetzt', false)}><Bildchen n="spiel" g={15} />Wieder lernen</button>
              : <button type="button" class="kn" onClick={() => void setze('ausgesetzt', true)}><Bildchen n="pause" g={15} />{gruppe ? 'Thema aussetzen' : 'Aussetzen'}</button>}
          {schwierig && !selbst && !themaAus && <button type="button" class="kn" onClick={() => void setze('ausgesetzt', tagPlus(lerntag, 30))}><Bildchen n="pause" g={15} />30 Tage aussetzen</button>}
          {verschoben ? <button type="button" class="kn" onClick={() => void setze('verschoben', null)}><Bildchen n="heute" g={15} />Doch heute lernen</button>
            : dran && <button type="button" class="kn" onClick={() => void setze('verschoben', lerntag)}><Bildchen n="morgen" g={15} />Auf morgen</button>}
          {imGraph && <button type="button" class="kn" onClick={() => imGraph(id)}><Bildchen n="graph" g={15} />Im Graph</button>}
        </div>
      )}
      {e.eigen && !imLernen && <EigeneKnoepfe key={id} lager={lager} e={e} ziel={zusammenfuehrbar(inhalt).find((x) => x.eigen.id === id)?.ziel} aendern={() => setAendert(true)} oeffne={oeffne} geloescht={() => schliesse?.()} />}
      <div aria-live="polite">{getan && <p class="egetan">{getan.text}{getan.zurueck && <> <button type="button" class="link" onClick={getan.zurueck}>Zurücknehmen</button></>}</p>}</div>

      {a.lektion && <Teil name="Lektion"><Lektionstext lager={lager} lektion={a.lektion} /></Teil>}
      {baum && <Teil name="Lernreihenfolge" zahl={zaehle(baum) + versteckt(baum)}><ul class="baum">{ast(baum)}</ul>{versteckt(baum) > 0 && <button type="button" class="link" onClick={() => klappe('baum')}>Noch {versteckt(baum)} zeigen</button>}</Teil>}
      {teile.length > 0 && (
        <Teil name="Richtungen" zahl={teile.length}>
          <table class="ekarten">
            <thead><tr><th>Was geübt wird</th><th>Nächster Termin</th><th title="So lange weißt du es voraussichtlich noch">Hält etwa</th></tr></thead>
            <tbody>{teile.map((t) => <tr key={t.faehigkeit}><td><b>{nameVon(t.faehigkeit)}</b><Stufe n={t.stufe} /></td><td>{t.karte ? wann(t.karte.faellig, lerntag).replace('wieder ', '') : t.offen ? 'noch neu' : <><Bildchen n="schloss" g={14} />wartet</>}</td><td>{t.karte ? `${Math.max(1, Math.round(t.karte.s))} ${mehrzahl(Math.max(1, Math.round(t.karte.s)), ['Tag', 'Tage'])}` : '–'}</td></tr>)}</tbody>
          </table>
          {wartet.length > 0 && <p class="egrund"><Bildchen n="schloss" g={15} /><span>{wartet.map((t) => nameVon(t.faehigkeit)).join(' und ')} {mehrzahl(wartet.length, ['kommt', 'kommen'])} dazu, sobald „{nameVon(leit)}“ {inhalt.start.gekonntAbS} Tage hält.</span></p>}
        </Teil>
      )}
      {a.erlaeuterungen.map((x) => <Teil key={x.label} name={x.label}><p lang={x.lang}>{x.text}</p></Teil>)}
      {neben.length > 0 && (
        <Teil name="Verbindungen" zahl={neben.reduce((n, v) => n + v.ids.length, 0)}>
          <div class="everw">{neben.map((v) => {
            const s = `${v.linie.id}|${v.name}`, alle = mehr.has(s) ? v.ids : v.ids.slice(0, MITGLIEDER);
            return (
              <div key={s}>
                <h4><Linienbild l={v.linie} />{v.name}</h4>
                {alle.map((x) => { const o = d.kurz(x, lage), oz = zustand(inhalt, stand, inhalt.eintrag(x)!, lerntag); return <button key={x} type="button" class={o.klasse} onClick={() => oeffne(x)}><span class="chip" lang={o.lang}>{o.titel}</span><span>{o.text}</span>{oz && <ZustandZeichen z={oz} name />}</button>; })}
                {alle.length < v.ids.length && <button type="button" class="link" onClick={() => klappe(s)}>Noch {v.ids.length - alle.length} zeigen</button>}
              </div>
            );
          })}</div>
        </Teil>
      )}
      {d.kontext && saetze.length > 0 && (
        <Teil name={mehrzahl(saetze.length, ['Beispiel', 'Beispiele'])} zahl={saetze.length}>
          {(mehr.has('saetze') ? saetze : saetze.slice(0, SAETZE)).map((s) => {
            const b = d.kontext!(s, id, lage), sha = inhalt.tonVon(s.id)?.sha256;
            if (beispiel === s.id) return <EigenesBeispiel key={s.id} lager={lager} e={e} k={s} zu={() => setBeispiel('')} />;
            return <div key={s.id} class="esatz"><div><p class="satz2 rb" lang={b.lang}><Satz segmente={b.segmente} zielklasse={k.klasse} /></p>{b.text && <p class="de">{b.text}</p>}{s.eigen && !imLernen && <p class="eselbst">Von dir <button type="button" class="link" onClick={() => setBeispiel(s.id)}>Ändern</button><button type="button" class="link" onClick={() => loescheBeispiel(s.id)}>Löschen</button></p>}</div>{sha && <TonKnopf name="Satz anhören" spiele={() => void spiele(sha)} />}</div>;
          })}
          {saetze.length > SAETZE && !mehr.has('saetze') && <button type="button" class="link" onClick={() => klappe('saetze')}>Noch {saetze.length - SAETZE} zeigen</button>}
        </Teil>
      )}
      {z && !imLernen && formFuer(inhalt, e.art)?.beispiel && (beispiel === 'neu' ? <div class="eteil"><h3>Eigenes Beispiel</h3><EigenesBeispiel lager={lager} e={e} zu={() => setBeispiel('')} /></div>
        : <p class="ebneu"><button type="button" class="kn" onClick={() => setBeispiel('neu')}><Bildchen n="plus" g={15} />Eigenes Beispiel</button></p>)}
      {z && <Bearbeiten key={id} lager={lager} e={e} melde={(text, zurueck) => setGetan({ text, zurueck: () => { zurueck(); setGetan(null); } })} />}
      {!e.eigen && <div class="eteil">
        <div role="status">{melden === 'getan' && <p>Danke, der Fehler ist gemeldet.</p>}</div>
        {melden !== 'getan' && meldungen.length > 0 && <p class="egemeldet">Von dir gemeldet: {meldungen.map((m) => `${m.grund} (${datum(m.tag)})`).join(', ')}</p>}
        {melden !== 'auf' ? <button type="button" class="kn" onClick={() => setMelden('auf')}><Bildchen n="fahne" g={15} />{melden === 'getan' ? 'Noch einen Fehler melden' : 'Fehler melden'}</button> : (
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
      </div>}
    </div>
  );
}
