import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { baueBeispiel, doppelte, type Eigenfeld, type Eigenform, eigenformen, formFuer, fuehreEigenenZusammen, kontextart, LEER, type Neu, stellenOhneEintrag, themenart, WERT, type Werte } from '../core/eigen.ts';
import type { Inhalt } from '../core/inhalt.ts';
import { EIGEN, type Eintrag, ZUORDNUNG } from '../core/types.ts';
import { darstellungFuer } from '../subjects/darstellungen.ts';
import type { Lager } from './lager.ts';
import { Bildchen, mehrzahl } from './teile.tsx';

/** Steht in der Adresse anstelle einer ID, wenn das Formular für einen neuen Eintrag offen ist. */
export const NEU = 'neu';
/** Angefangenes überlebt Neuladen und einen Blick auf einen anderen Eintrag. `start` ist der Stand beim Öffnen. */
interface Entwurf { start: Werte; w: Werte; gesucht?: string }
const ablage = (k: string) => `engram-eigen|${k}`;
const liesEntwurf = (k: string): Entwurf | undefined => { try { return JSON.parse(sessionStorage.getItem(ablage(k)) ?? 'null') as Entwurf ?? undefined; } catch { return undefined; } };
const merkeEntwurf = (k: string, e?: Entwurf) => { try { if (e) sessionStorage.setItem(ablage(k), JSON.stringify(e)); else sessionStorage.removeItem(ablage(k)); } catch { /* nur bis zum Schließen */ } };

const neueId = () => EIGEN + crypto.randomUUID();
const setze = (id: string, felder: object): Neu[] => Object.entries(felder).map(([feld, wert]) => ({ typ: 'setze', daten: { bereich: 'eigen', id, feld, wert } }));
/** Nur was seit dem Öffnen geändert wurde, damit ein anderes Gerät inzwischen andere Felder ändern konnte. */
const geaendert = (start: Werte, w: Werte, felder: string[]) => Object.fromEntries(felder.filter((k) => (w[k] ?? '').trim() !== (start[k] ?? '')).map((k) => [WERT + k, (w[k] ?? '').trim()]));
const rohVon = (i: Inhalt, id: string) => i.ueber.eigene.find((x) => x.id === id);
const gruppenVon = (i: Inhalt) => [...i.eintraege.values()].filter((e) => !e.entfallen && i.rolle(e.id) === 'gruppe').sort((a, b) => (a.titel ?? '').localeCompare(b.titel ?? '', 'de'));
/** Esc schließt, was offen ist; der Entwurf bleibt. Während einer Eingabe mit Vorschlägen gehört die Taste dorthin. */
const beiEsc = (zu: () => void) => (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); zu(); } };

function Feld({ f, w, fehler, vorschau, setzeWert }: { f: Eigenfeld; w: Werte; fehler?: string; vorschau?: string; setzeWert: (s: string) => void }) {
  const id = `ef-${f.id}`, hinweise = [f.hinweis && `${id}-h`, fehler && `${id}-f`].filter(Boolean).join(' ') || undefined;
  return (
    <div class="efeld">
      <label for={id}>{f.name}{!f.pflicht && <span class="frei">freiwillig</span>}</label>
      {f.werte ? <select id={id} value={w[f.id] ?? ''} onChange={(e) => setzeWert(e.currentTarget.value)}><option value="">keine Angabe</option>{f.werte.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        : <input id={id} lang={f.lang} value={w[f.id] ?? ''} maxLength={300} autocomplete="off" autocapitalize="off" spellcheck={false} aria-required={f.pflicht} aria-invalid={!!fehler} aria-describedby={hinweise} onInput={(e) => setzeWert(e.currentTarget.value)} />}
      {vorschau && <p class="evor" lang={f.lang}>{vorschau}</p>}
      {fehler && <p class="efehler" id={`${id}-f`}>{fehler}</p>}
      {f.hinweis && <small id={`${id}-h`}>{f.hinweis}</small>}
    </div>
  );
}

const beispielfelder = (erklaerung: string, lang?: string): Eigenfeld[] => [
  { id: 'b-text', name: 'Satz', lang, pflicht: true },
  { id: 'b-ziel', name: 'So steht es im Satz', lang, pflicht: true, hinweis: 'Dieser Teil wird markiert und beim Üben als Lücke abgefragt.' },
  { id: 'b-uebersetzung', name: erklaerung, pflicht: true },
];
const BEISPIEL = ['text', 'ziel', 'lesung', 'uebersetzung'];
const beispielWerte = (w: Werte): Werte => Object.fromEntries(BEISPIEL.map((k) => [k, w[`b-${k}`] ?? '']));
const mitB = (f: Record<string, string>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [`b-${k}`, v]));
/** Findet den Eintrag beim Tippen des Satzes, bis jemand die Stelle selbst angibt. */
const mitZiel = (w: Werte, neu: Werte, finde: (text: string) => string | undefined): Werte => {
  const x = { ...w, ...neu };
  if ('b-ziel' in neu) return { ...x, 'b-selbst': neu['b-ziel'] ? '1' : '' };
  return x['b-selbst'] ? x : { ...x, 'b-ziel': (x['b-text'] && finde(x['b-text'])) || '' };
};
function Beispielfelder({ w, fehler, aendere, lang, erklaerung }: { w: Werte; fehler: Record<string, string>; aendere: (w: Werte) => void; lang?: string; erklaerung: string }) {
  const felder = beispielfelder(erklaerung, lang);
  if (w['b-lesung'] || fehler['b-lesung']) felder.splice(2, 0, { id: 'b-lesung', name: 'Lesung dieser Stelle', lang, pflicht: true });
  return <>{felder.map((f) => <Feld key={f.id} f={f} w={w} fehler={fehler[f.id]} setzeWert={(s) => aendere({ [f.id]: s })} />)}</>;
}
/** Springt zum ersten Feld mit Fehler. */
const zumFehler = (form: HTMLElement | null) => requestAnimationFrame(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

/** Für die Suche nach Doppelten zählt schon, was bis jetzt dasteht. */
const bisher = (form: Eigenform, w: Werte, id: string): Eintrag | undefined => {
  const g = form.baue({ ...Object.fromEntries(form.felder.filter((f) => f.pflicht).map((f) => [f.id, LEER])), ...Object.fromEntries(Object.entries(w).filter(([, v]) => v.trim())) });
  return g.wert && { ...g.wert, id, art: form.art };
};

/** Formular für einen eigenen Eintrag, neu oder zum Ändern. */
export function EigenerEintrag({ lager, e, text, fertig, abbrechen, oeffne }: { lager: Lager; e?: Eintrag; text?: string; fertig: (id: string) => void; abbrechen: () => void; oeffne: (id: string) => void }) {
  const lage = lager.lage(), { inhalt } = lage, fach = inhalt.fach.id, d = darstellungFuer(fach), formen = eigenformen(inhalt), schluessel = `${lager.konto?.id}|${fach}|${e?.id ?? NEU}`;
  const [anfang] = useState((): Entwurf => {
    const roh = e && rohVon(inhalt, e.id), alt = liesEntwurf(schluessel), start: Werte = roh ? { ...roh.werte, thema: roh.thema ?? '' } : {};
    // Wer nach etwas anderem gesucht hat, fängt damit neu an
    return alt && (!text || alt.gesucht === text) ? alt : { gesucht: text, start, w: roh ? start : text ? (formen[0]!.vorbelegt?.(text.trim()) ?? {}) : {} };
  });
  const [w, setW] = useState<Werte>(anfang.w), start = anfang.start;
  const [fehler, setFehler] = useState<Record<string, string>>({}), [zuordnen, setZuordnen] = useState<ReadonlySet<string>>(new Set());
  const form = formen.find((f) => f.art === (e?.art ?? w.art)) ?? formen[0]!, ref = useRef<HTMLFormElement>(null), laeuft = useRef(false);
  const [id] = useState(() => e?.id ?? neueId());
  const lang = form.felder.find((f) => f.lang)?.lang, gruppen = useMemo(() => gruppenVon(inhalt), [inhalt]);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('input, select')?.focus({ preventScroll: true }); }, []);
  const vorlaeufig = useMemo(() => bisher(form, w, id), [w, form, id]);
  const da = useMemo(() => (vorlaeufig ? doppelte(inhalt, form, vorlaeufig).slice(0, 5) : []), [vorlaeufig, inhalt]);
  const stellen = useMemo(() => (vorlaeufig ? stellenOhneEintrag(inhalt, form, vorlaeufig).slice(0, 5) : []), [vorlaeufig, inhalt]);
  const aendere = (neu: Werte) => {
    const x = mitZiel(w, neu, (s) => { const v = bisher(form, { ...w, ...neu }, id); return v && form.findeIn?.(v, s); });
    merkeEntwurf(schluessel, { ...anfang, w: x });
    setW(x);
    if (Object.keys(fehler).length) setFehler(Object.fromEntries(Object.entries(fehler).filter(([k]) => !(k in neu) && !(k === 'b-ziel' && 'b-text' in neu))));
  };
  const weg = () => { merkeEntwurf(schluessel); abbrechen(); };
  const speichere = async () => {
    if (laeuft.current) return;
    const g = form.baue(w), b = !e && form.beispiel && (w['b-text'] || w['b-uebersetzung'])?.trim() ? beispielWerte(w) : undefined;
    const bf = b && g.wert ? baueBeispiel(form, { ...g.wert, id, art: form.art }, b).fehler : undefined;
    if (!g.wert || bf) { setFehler({ ...g.fehler, ...(bf && mitB(bf)) }); return zumFehler(ref.current); }
    laeuft.current = true;
    const neu = setze(id, { ...(!e && { fach, art: form.art }), ...geaendert(start, w, form.felder.map((f) => f.id)), ...((w.thema ?? '') !== (start.thema ?? '') && { thema: w.thema }) });
    if (!e && w.notiz?.trim()) neu.push({ typ: 'setze', daten: { bereich: 'eintrag', id, feld: 'notiz', wert: w.notiz.trim() } });
    if (b) neu.push(...setze(neueId(), { fach, art: kontextart(inhalt.fach), zu: id, ...geaendert({}, b, BEISPIEL) }));
    for (const s of stellen) if (zuordnen.has(s.kontext.id)) neu.push({ typ: 'setze', daten: { bereich: 'eintrag', id: s.kontext.id, feld: ZUORDNUNG + s.text, wert: id } });
    if (neu.length) await lager.schreibeAlle(neu);
    merkeEntwurf(schluessel);
    fertig(id);
  };
  const gleich = da.some((x) => x.gleich);
  return (
    <form class="eigen" ref={ref} noValidate onKeyDown={beiEsc(abbrechen)} onSubmit={(ev) => { ev.preventDefault(); void speichere(); }}>
      <div class="ekopf">
        <div><h2 class="etitel lang">{e ? `${e.titel} ändern` : formen.length > 1 ? 'Eigener Eintrag' : `Eigenes ${form.name}`}</h2></div>
        <div class="knoepfe2"><button type="button" class="zu" onClick={abbrechen} aria-label="Schließen" title="Schließen"><Bildchen n="zu" g={17} /></button></div>
      </div>
      {!e && <p class="ehin">Gilt nur für dich und bleibt bei neuen Kartensätzen erhalten. Sobald wieder Neues an der Reihe ist, kommt es zuerst.</p>}
      {!e && formen.length > 1 && <div class="efeld"><label for="ef-art">Art</label><select id="ef-art" value={form.art} onChange={(ev) => aendere({ art: ev.currentTarget.value })}>{formen.map((f) => <option key={f.art} value={f.art}>{f.name}</option>)}</select></div>}
      {form.felder.map((f) => <Feld key={f.id} f={f} w={w} fehler={fehler[f.id]} vorschau={form.vorschau?.(f.id, w)} setzeWert={(s) => aendere({ [f.id]: s })} />)}
      <div aria-live="polite">{da.length > 0 && (
        <div class="edoppelt">
          <p>{gleich ? 'Das gibt es schon:' : 'Ähnlich ist schon da:'}</p>
          <ul class="everw">{da.map(({ e: x }) => { const k = d.kurz(x.id, lage); return <li key={x.id}><button type="button" class={k.klasse} onClick={() => oeffne(x.id)}><span class="chip" lang={k.lang}>{k.titel}</span><span>{k.neben && `${k.neben} · `}{k.text}</span></button></li>; })}</ul>
        </div>
      )}</div>
      {gruppen.length > 0 && themenart(inhalt) && <div class="efeld"><label for="ef-thema">Thema<span class="frei">freiwillig</span></label><select id="ef-thema" value={w.thema ?? ''} onChange={(ev) => aendere({ thema: ev.currentTarget.value })}><option value="">kein Thema</option>{gruppen.map((g) => <option key={g.id} value={g.id}>{g.titel}</option>)}</select></div>}
      {!e && <div class="efeld"><label for="ef-notiz">Notiz<span class="frei">freiwillig</span></label><textarea id="ef-notiz" rows={2} maxLength={1000} value={w.notiz ?? ''} aria-describedby="ef-notiz-h" onInput={(ev) => aendere({ notiz: ev.currentTarget.value })} /><small id="ef-notiz-h">Erscheint beim Lernen nach der Antwort.</small></div>}
      {!e && form.beispiel && (
        <details class="eteil" open={!!w['b-text'] || Object.keys(fehler).some((k) => k.startsWith('b-'))}>
          <summary>Beispiel dazu<span class="frei">freiwillig</span><Bildchen n="auf" g={15} /></summary>
          <Beispielfelder w={w} fehler={fehler} aendere={aendere} lang={lang} erklaerung={form.beispiel} />
        </details>
      )}
      {stellen.length > 0 && (
        <fieldset class="estellen">
          <legend>Kommt es hier vor?</legend>
          <p class="ehin">In diesen Beispielen gehört die markierte Stelle noch zu keinem Eintrag. Mit Haken gehört sie zu deinem.</p>
          {stellen.map((s) => {
            const [vor, ...nach] = (s.kontext.teile ?? []).map((t) => t.text).join('').split(s.text);
            return <label key={s.kontext.id}><input type="checkbox" checked={zuordnen.has(s.kontext.id)} onChange={() => { const x = new Set(zuordnen); if (!x.delete(s.kontext.id)) x.add(s.kontext.id); setZuordnen(x); }} /><span lang={lang}>{vor}<mark>{s.text}</mark>{nach.join(s.text)}<small lang="de">{s.kontext.bedeutungen?.[0]?.texte.join(', ')}</small></span></label>;
          })}
        </fieldset>
      )}
      <div class="eknoepfe"><button type="submit" class="go">{e ? 'Speichern' : 'Anlegen'}</button><button type="button" class="link" onClick={weg}>{e ? 'Abbrechen' : 'Verwerfen'}</button></div>
    </form>
  );
}

/** Eigenes Beispiel zu irgendeinem Eintrag, neu oder zum Ändern. */
export function EigenesBeispiel({ lager, e, k, zu }: { lager: Lager; e: Eintrag; k?: Eintrag; zu: () => void }) {
  const { inhalt } = lager.lage(), form = formFuer(inhalt, e.art), ref = useRef<HTMLFormElement>(null), laeuft = useRef(false);
  const [start] = useState((): Werte => (k && rohVon(inhalt, k.id)?.werte) ?? {}), [w, setW] = useState<Werte>(() => ({ ...mitB(start), ...(k && { 'b-selbst': '1' }) }));
  const [fehler, setFehler] = useState<Record<string, string>>({});
  useLayoutEffect(() => { ref.current?.querySelector<HTMLElement>('input')?.focus(); }, []);
  return (
    <form class="eigen" ref={ref} noValidate onKeyDown={beiEsc(zu)} onSubmit={(ev) => {
      ev.preventDefault();
      if (laeuft.current) return;
      const b = beispielWerte(w), f = baueBeispiel(form, e, b).fehler;
      if (f) { setFehler(mitB(f)); return zumFehler(ref.current); }
      laeuft.current = true;
      const neu = setze(k?.id ?? neueId(), { ...(!k && { fach: inhalt.fach.id, art: kontextart(inhalt.fach), zu: e.id }), ...geaendert(start, b, BEISPIEL) });
      if (neu.length) void lager.schreibeAlle(neu);
      zu();
    }}>
      <Beispielfelder w={w} fehler={fehler} aendere={(neu) => { setW(mitZiel(w, neu, (s) => form?.findeIn?.(e, s))); setFehler({}); }} lang={form?.felder.find((f) => f.lang)?.lang} erklaerung={form?.beispiel ?? ''} />
      <div class="eknoepfe"><button type="submit" class="go">Speichern</button><button type="button" class="link" onClick={zu}>Abbrechen</button></div>
    </form>
  );
}

/** Ändern, Löschen und Zusammenführen auf der Seite eines eigenen Eintrags. */
export function EigeneKnoepfe({ lager, e, ziel, aendern, oeffne, geloescht }: { lager: Lager; e: Eintrag; ziel?: Eintrag; aendern: () => void; oeffne: (id: string) => void; geloescht: () => void }) {
  const [frage, setFrage] = useState(false), { inhalt } = lager.lage(), beispiele = inhalt.kontexteVon(e.id).filter((k) => k.eigen), knopf = useRef<HTMLButtonElement>(null), bewegt = useRef(false);
  useEffect(() => { if (bewegt.current) knopf.current?.focus(); }, [frage]);
  const frageUm = (x: boolean) => { bewegt.current = true; setFrage(x); };
  const loesche = async () => { await lager.schreibeAlle([e, ...beispiele].flatMap((x) => setze(x.id, { geloescht: true }))); geloescht(); };
  return (
    <div class="eeigen">
      {ziel && <div class="ezusammen"><p><strong>{e.titel}</strong> steht jetzt auch im Kartensatz. Beim Zusammenführen bleiben Lernstand, Notiz, Beispiele und deine Antworten erhalten.</p><button type="button" class="kn" onClick={() => void lager.schreibeAlle(fuehreEigenenZusammen(e, ziel)).then(() => oeffne(ziel.id))}><Bildchen n="paar" g={15} />Zusammenführen</button></div>}
      {!frage ? <p class="eselbst"><button type="button" class="link" onClick={aendern}>Ändern</button><button type="button" class="link" ref={knopf} onClick={() => frageUm(true)}>Löschen</button></p> : (
        <div class="efrage" role="group" aria-label="Löschen bestätigen">
          <p>{e.titel} löschen{beispiele.length > 0 && ` samt ${beispiele.length} ${mehrzahl(beispiele.length, ['eigenem Beispiel', 'eigenen Beispielen'])}`}? Es wird dann nicht mehr abgefragt.</p>
          <div class="etun"><button type="button" class="go" ref={knopf} onClick={() => void loesche()}>Löschen</button><button type="button" class="link" onClick={() => frageUm(false)}>Behalten</button></div>
        </div>
      )}
    </div>
  );
}
