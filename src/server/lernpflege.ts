import { randomUUID } from 'node:crypto';
import { bereichsfeld } from '../core/bereiche.ts';
import { doppelte, type Eigenform, eigeneWerte, formFuer, fuehreEigenenZusammen, gruppenVon, kontextart, loescheEigenen, type Neu, setzeEigen, speichereBeispiel, speichereEigenen, stellenOhneEintrag, themenart, waehlbareFormen, type Werte, zusammenfuehrbar } from '../core/eigen.ts';
import { zustand } from '../core/graph.ts';
import { kartenId } from '../core/lernstand.ts';
import { gruppen } from '../core/schleife.ts';
import { fuehrtEin, heuteDran, paarbar } from '../core/sitzung.ts';
import { GRENZEN, MELDEGRUENDE } from '../core/startwerte.ts';
import { tagPlus } from '../core/tag.ts';
import { EIGEN, type Ereignis } from '../core/types.ts';
import { Agentenplan } from './agentenplan.ts';
import { Importfehler } from './bestand.ts';
import type { Db } from './db.ts';
import { eintragsstand, einstellungen, letzterSchritt, oeffneMit, pruefeBereich } from './lernansicht.ts';

const fehler = (...texte: string[]): never => { throw new Importfehler(texte); };

export interface Stellwerte {
  minuten_am_tag?: number;
  hauptfach?: string;
  fach?: string;
  bereich?: string;
  minuten?: number | null;
  neue_eintraege?: number | null;
  neue_faehigkeiten?: number | null;
  pausiert?: boolean;
  gruppe?: string;
}

/** Dieselben Regler mit denselben Grenzen wie auf der Seite „Einstellungen“. */
export async function stelleEin(db: Db, konto: string, wer: string, s: Stellwerte): Promise<object> {
  const p = await Agentenplan.oeffne(db, konto, s.fach), neu: Neu[] = [], hauptfach = s.hauptfach ?? p.kontowert<string>('hauptfach') ?? p.erstesFach();
  const setze = (bereich: 'konto' | 'fach', id: string, feld: string, wert: unknown) => neu.push({ typ: 'setze', daten: { bereich, id, feld, wert: wert ?? null } });
  const zahl = (name: string, n: number | null, [von, bis]: readonly [number, number]) => { if (n !== null && (n < von || n > bis)) fehler(`„${name}“ geht von ${von} bis ${bis}.`); return n; };
  if (s.minuten_am_tag !== undefined) setze('konto', 'konto', 'minutenTag', zahl('minuten_am_tag', s.minuten_am_tag, GRENZEN.minutenTag));
  if (s.hauptfach !== undefined) {
    if (!p.aktive.some((f) => f.id === s.hauptfach)) fehler(`Das Fach „${s.hauptfach}“ gibt es nicht.`);
    setze('konto', 'konto', 'hauptfach', s.hauptfach);
  }
  const { minuten, neue_eintraege, neue_faehigkeiten, pausiert, gruppe } = s;
  if ([minuten, neue_eintraege, neue_faehigkeiten, pausiert, gruppe, s.bereich].some((x) => x !== undefined)) {
    if (!s.fach) fehler('Dafür bitte „fach“ nennen.');
    const b = pruefeBereich(p, s.bereich), alle = p.bereiche(), kreis = p.kreis(), imKreis = !!b && b.id === kreis?.id, mehrere = p.aktive.length > 1, stelle = (feld: string, wert: unknown) => setze('fach', p.fach, b ? bereichsfeld(b, feld) : feld, wert);
    const mengen = neue_eintraege !== undefined || neue_faehigkeiten !== undefined;
    if (mengen && alle.length && !b) fehler(`Mengen gelten je Bereich, bitte „bereich“ nennen: ${p.planbereiche().map((x) => x.id).join(', ')}.`);
    if (mengen && imKreis) fehler(`Im Bereich „${b.id}“ bestimmst du mit den Lektionen selbst, wie viel Neues kommt.`);
    if (neue_eintraege !== undefined) {
      if (!fuehrtEin(p.lage(p.fach, b?.id).inhalt)) fehler('In diesem Bereich kommt nichts zum ersten Mal vor, hier gibt es nur „neue_faehigkeiten“.');
      stelle('neueEintraege', zahl('neue_eintraege', neue_eintraege, GRENZEN.neues));
    }
    if (neue_faehigkeiten !== undefined) stelle('neueFaehigkeiten', zahl('neue_faehigkeiten', neue_faehigkeiten, GRENZEN.neues));
    if (minuten !== undefined) {
      if (b ? b.haupt : !mehrere || p.fach === hauptfach) fehler(b ? 'Der Hauptbereich bekommt die Zeit, die die anderen übrig lassen.' : 'Das Hauptfach bekommt die Zeit, die die anderen übrig lassen. Es gilt „minuten_am_tag“.');
      stelle('minuten', zahl('minuten', minuten, GRENZEN.minuten));
    }
    if (pausiert !== undefined) {
      if (!b && !mehrere) fehler('Das einzige Fach lässt sich nicht pausieren, nur seine Bereiche.');
      stelle('pausiert', pausiert);
    }
    if (gruppe !== undefined) {
      if (!imKreis) fehler(kreis ? `„gruppe“ gibt es nur im Bereich „${kreis.id}“.` : '„gruppe“ gibt es in diesem Fach nicht.');
      const da = gruppen(p.inhalt());
      if (!da.includes(gruppe)) fehler(`Die Gruppe „${gruppe}“ gibt es nicht. Es gibt: ${da.join(', ')}.`);
      stelle('gruppe', gruppe);
    }
  }
  if (!neu.length) fehler('Es ist nichts angegeben, was sich einstellen ließe.');
  const es = await p.schreibe(wer, neu);
  return { ereignisse: es.map((e) => e.id), einstellungen: einstellungen(p) };
}

export interface Eintragswunsch {
  notiz?: string | null;
  aussetzen?: boolean | number;
  als_naechstes?: boolean;
  auf_morgen?: boolean;
  kenne_ich_schon?: boolean;
  antwort_ergaenzen?: { richtung: string; text: string };
  antwort_entfernen?: { richtung: string; text: string };
  verwechsle_mit?: string;
  fehler_melden?: { grund: string; text?: string };
}

/** Was die Seite eines Eintrags anbietet. Gilt nur für dieses Konto, der Kartensatz bleibt, wie er ist. */
export async function bearbeite(db: Db, konto: string, wer: string, id: string, w: Eintragswunsch): Promise<object> {
  const p = await oeffneMit(db, konto, id), l = p.lage(), { inhalt, stand, lerntag } = l, e = inhalt.eintrag(id)!, z = zustand(inhalt, stand, e, lerntag), gruppe = inhalt.rolle(id) === 'gruppe', neu: Neu[] = [];
  const setze = (feld: string, wert: unknown) => neu.push({ typ: 'setze', daten: { bereich: 'eintrag', id, feld, wert } });
  const lernbar = () => { if (!z) fehler('Das geht nur bei Einträgen, die abgefragt werden.'); };
  if (w.notiz !== undefined) { lernbar(); setze('notiz', w.notiz?.trim() || null); }
  if (w.aussetzen !== undefined) { if (!gruppe) lernbar(); setze('ausgesetzt', typeof w.aussetzen === 'number' ? tagPlus(lerntag, w.aussetzen) : w.aussetzen); }
  if (w.als_naechstes !== undefined) {
    const offen = gruppe ? inhalt.beziehungenVon(id).some((b) => b.nach === id && !inhalt.rolle(b.von) && !stand.eingefuehrt.has(b.von)) : z === 'neu';
    if (w.als_naechstes && !offen) fehler('Das geht nur, solange noch etwas daran neu ist.');
    setze('vorgezogen', w.als_naechstes ? new Date().toISOString() : null);
  }
  if (w.auf_morgen !== undefined) {
    if (w.auf_morgen && !heuteDran(l).has(id)) fehler('Der Eintrag ist heute nicht dran.');
    setze('verschoben', w.auf_morgen ? lerntag : null);
  }
  if (w.kenne_ich_schon) {
    if (z !== 'neu') fehler('Das geht nur bei neuen Einträgen.');
    neu.push({ typ: 'einfuehrung', daten: { fach: p.fach, eintrag: id, wahl: 'kenne', dauerMs: 0 } });
  }
  const getippt = inhalt.faehigkeiten(e).filter((f) => inhalt.regel(e, f.id)?.stufen.some((s) => s.typen.some((t) => ['tippen', 'luecke'].includes(inhalt.hatTyp(t)?.art ?? '')))).map((f) => f.id);
  if (w.antwort_ergaenzen) {
    const { richtung, text } = w.antwort_ergaenzen;
    if (!getippt.includes(richtung)) fehler(getippt.length ? `Eigene Antworten gibt es nur für: ${getippt.join(', ')}.` : 'Hier wird keine Antwort getippt.');
    neu.push({ typ: 'akzeptiert', daten: { eintrag: id, faehigkeit: richtung, text } });
  }
  if (w.antwort_entfernen) {
    const { richtung, text } = w.antwort_entfernen;
    if (![...(inhalt.ueber.akzeptiert.get(kartenId(id, richtung))?.values() ?? [])].some((x) => x.text === text)) fehler('Diese eigene Antwort gibt es nicht. „eintrag_lernstand“ zeigt sie.');
    neu.push({ typ: 'akzeptiert', daten: { eintrag: id, faehigkeit: richtung, text, weg: true } });
  }
  if (w.verwechsle_mit !== undefined) {
    const x = inhalt.eintrag(w.verwechsle_mit);
    if (!z || !x || x.id === id || !inhalt.leitend(x) || !paarbar(inhalt, e, x)) fehler('Diese beiden lassen sich nicht vergleichen.');
    neu.push({ typ: 'verwechslung', daten: { fach: p.fach, a: id, b: x!.id } });
  }
  if (w.fehler_melden) {
    if (e.eigen) fehler('Ein eigener Eintrag lässt sich selbst ändern, siehe „eigener_eintrag“.');
    const { grund, text } = w.fehler_melden;
    if (!MELDEGRUENDE.includes(grund)) fehler(`Gründe: ${MELDEGRUENDE.join(', ')}.`);
    neu.push({ typ: 'meldung', daten: { eintrag: id, grund, ...(text?.trim() && { text: text.trim() }) } });
  }
  if (!neu.length) fehler('Es ist nichts angegeben, was sich ändern ließe.');
  const es = await p.schreibe(wer, neu);
  return { ereignisse: es.map((x) => ({ id: x.id, typ: x.typ })), eintrag: eintragsstand(p, id) };
}

export interface Eigenwunsch {
  aktion: 'formular' | 'anlegen' | 'aendern' | 'loeschen' | 'wiederherstellen' | 'zusammenfuehren';
  fach?: string;
  id?: string;
  art?: string;
  zu?: string;
  werte?: Werte;
  beispiel?: Werte;
  zuordnen?: string[];
  bestaetigt?: boolean;
}

const istEigen = (id = ''): boolean => id.startsWith(EIGEN);

export async function eigenes(db: Db, konto: string, wer: string, w: Eigenwunsch): Promise<object> {
  if (w.aktion === 'formular' || (w.aktion === 'anlegen' && !w.zu)) {
    if (!w.fach) fehler('Bitte „fach“ nennen.');
    const p = await Agentenplan.oeffne(db, konto, w.fach), inhalt = p.inhalt(), formen = waehlbareFormen(inhalt);
    if (w.aktion === 'formular') {
      return {
        arten: formen.map((f) => ({ art: f.art, name: f.name, felder: f.felder.map((x) => ({ id: x.id, name: x.name, pflicht: !!x.pflicht, hinweis: x.hinweis, werte: x.werte && Object.fromEntries(x.werte) })), beispiel: !!f.beispiel })),
        beispielfelder: { text: 'der ganze Satz', ziel: 'der Eintrag, wie er darin steht', lesung: 'Lesung dieser Stelle, nur wenn danach gefragt wird', uebersetzung: 'was er heißt' },
        ...(themenart(inhalt) && { themen: gruppenVon(inhalt).map((g) => ({ id: g.id, titel: g.titel })) }),
      };
    }
    const form = w.art ? formFuer(inhalt, w.art) : formen.length === 1 ? formen[0] : undefined;
    if (!form) return fehler(`Bitte „art“ nennen: ${formen.map((f) => f.art).join(', ')}.`);
    if (w.beispiel && !form.beispiel) fehler('Zu dieser Art gibt es keine eigenen Beispiele.');
    const id = EIGEN + randomUUID(), felder = pruefeWerte(p, form.felder, w.werte, true), g = form.baue(felder), vorlaeufig = g.wert && { ...g.wert, id, art: form.art };
    const da = vorlaeufig ? doppelte(inhalt, form, vorlaeufig).slice(0, 5) : [], stellen = vorlaeufig ? stellenOhneEintrag(inhalt, form, vorlaeufig) : [], gleich = da.find((x) => x.gleich);
    if (gleich && !w.bestaetigt) return { angelegt: false, gibt_es_schon: { id: gleich.e.id, titel: gleich.e.titel }, text: 'Diesen Eintrag gibt es schon. Trotzdem anlegen geht mit „bestaetigt“: true.' };
    const fremd = (w.zuordnen ?? []).filter((x) => !stellen.some((s) => s.kontext.id === x));
    if (fremd.length) fehler(`An diesen Stellen fehlt kein Eintrag: ${fremd.join(', ')}.`);
    const neu = nimm(speichereEigenen(inhalt, form, { id, neu: true, start: {}, w: felder, beispiel: w.beispiel && { id: EIGEN + randomUUID(), w: w.beispiel }, stellen: stellen.filter((s) => w.zuordnen?.includes(s.kontext.id)) }));
    await p.schreibe(wer, neu);
    const offen = stellen.filter((s) => !w.zuordnen?.includes(s.kontext.id)).slice(0, 5);
    return { angelegt: true, eintrag: eintragsstand(p, id), ...(da.length && { aehnlich: da.map((x) => ({ id: x.e.id, titel: x.e.titel })) }), ...(offen.length && { kommt_auch_vor_in: offen.map((s) => ({ id: s.kontext.id, stelle: s.text, text: (s.kontext.teile ?? []).map((t) => t.text).join('') })), text: 'Diese Stellen gehören noch zu keinem Eintrag. Mit „aendern“ und „zuordnen“ gehören sie zu diesem.' }) };
  }

  if (w.aktion === 'anlegen') {
    const p = await oeffneMit(db, konto, w.zu!), inhalt = p.inhalt(), e = inhalt.eintrag(w.zu!)!;
    if (!formFuer(inhalt, e.art)?.beispiel) fehler('Zu diesem Eintrag gibt es keine eigenen Beispiele.');
    const [x] = await p.schreibe(wer, nimm(speichereBeispiel(inhalt, e, { id: EIGEN + randomUUID(), neu: true, start: {}, w: w.beispiel ?? {} }), 'beispiel'));
    return { angelegt: true, beispiel: (x as Extract<Ereignis, { typ: 'setze' }>).daten.id, eintrag: eintragsstand(p, e.id) };
  }

  const id = w.id ?? fehler('Bitte „id“ nennen.');
  if (!istEigen(id)) fehler('Das ist kein eigener Eintrag. Den Kartensatz ändert „aendere“.');
  if (w.aktion === 'wiederherstellen') {
    const p = await Agentenplan.oeffne(db, konto), letztes = p.protokoll.filter((e) => e.typ === 'setze' && e.daten.bereich === 'eigen' && e.daten.id === id && e.daten.feld === 'geloescht').at(-1);
    if (letztes?.typ !== 'setze' || letztes.daten.wert !== true) return fehler('Das ist nicht gelöscht.');
    // Beispiele, die mit ihm verschwanden: im selben Augenblick und am selben Gerät gelöscht, und sie nennen ihn
    const nennt = (x: string) => p.protokoll.some((e) => e.typ === 'setze' && e.daten.bereich === 'eigen' && e.daten.id === x && e.daten.feld === 'zu' && e.daten.wert === id);
    const mit = p.protokoll.flatMap((e) => (e.typ === 'setze' && e.daten.bereich === 'eigen' && e.daten.feld === 'geloescht' && e.daten.wert === true && e.geraet === letztes.geraet && Math.abs(Date.parse(e.zeit) - Date.parse(letztes.zeit)) < 1000 && nennt(e.daten.id) ? [e.daten.id] : []));
    await p.schreibe(wer, [...new Set([id, ...mit])].flatMap((x) => setzeEigen(x, { geloescht: false })));
    return { wiederhergestellt: [...new Set([id, ...mit])] };
  }
  const p = await oeffneMit(db, konto, id), inhalt = p.inhalt(), e = inhalt.eintrag(id)!, istBeispiel = e.art === kontextart(inhalt.fach) && inhalt.rolle(id) === 'kontext';
  if (!e.eigen) fehler('Dieser Eintrag ist schon mit dem Kartensatz zusammengeführt.');
  if (w.aktion === 'loeschen') {
    const beispiele = istBeispiel ? [] : inhalt.kontexteVon(id).filter((k) => k.eigen).map((k) => k.id);
    if (!w.bestaetigt) return { geloescht: false, wuerde_loeschen: { id, titel: e.titel ?? (e.teile ?? []).map((t) => t.text).join(''), eigene_beispiele: beispiele.length }, text: 'Noch nichts gelöscht. Mit „bestaetigt“: true wird es nicht mehr abgefragt; „wiederherstellen“ holt es zurück.' };
    await p.schreibe(wer, istBeispiel ? setzeEigen(id, { geloescht: true }) : loescheEigenen(inhalt, e));
    return { geloescht: [id, ...beispiele], text: '„wiederherstellen“ holt es zurück.' };
  }
  if (w.aktion === 'zusammenfuehren') {
    const ziel = zusammenfuehrbar(inhalt).find((x) => x.eigen.id === id)?.ziel;
    if (!ziel) return fehler('Dazu gibt es keinen gleichen Eintrag im Kartensatz.');
    if (!w.bestaetigt) return { zusammengefuehrt: false, ziel: { id: ziel.id, titel: ziel.titel }, text: 'Noch nichts geändert. Mit „bestaetigt“: true gehen Lernstand, Notiz, Beispiele und eigene Antworten auf diesen Eintrag über. Das lässt sich nicht zurücknehmen.' };
    await p.schreibe(wer, fuehreEigenenZusammen(e, ziel));
    return { zusammengefuehrt: true, eintrag: eintragsstand(p, ziel.id) };
  }
  const start = eigeneWerte(inhalt, id);
  if (istBeispiel) {
    if (w.werte) fehler('Das ist ein Beispiel, seine Felder gehören in „beispiel“.');
    const zu = inhalt.eintrag((e.teile ?? []).find((t) => t.haupt)?.eintrag ?? '') ?? fehler('Den Eintrag zu diesem Beispiel gibt es nicht mehr.');
    const neu = nimm(speichereBeispiel(inhalt, zu, { id, neu: false, start, w: { ...start, ...w.beispiel } }), 'beispiel');
    if (!neu.length) fehler('Es ist nichts anders.');
    await p.schreibe(wer, neu);
    return { eintrag: eintragsstand(p, zu.id) };
  }
  if (w.beispiel) fehler('Ein Beispiel dazu kommt mit „anlegen“ und „zu“.');
  const form = formFuer(inhalt, e.art)!, stellen = stellenOhneEintrag(inhalt, form, e).filter((s) => w.zuordnen?.includes(s.kontext.id));
  if (stellen.length < (w.zuordnen?.length ?? 0)) fehler('An einer der Stellen aus „zuordnen“ fehlt kein Eintrag.');
  const neu = nimm(speichereEigenen(inhalt, form, { id, neu: false, start, w: { ...start, ...pruefeWerte(p, form.felder, w.werte) }, stellen }));
  if (!neu.length) fehler('Es ist nichts anders.');
  await p.schreibe(wer, neu);
  return { eintrag: eintragsstand(p, id) };
}

function pruefeWerte(p: Agentenplan, felder: Eigenform['felder'], w: Werte = {}, neu = false): Werte {
  const inhalt = p.inhalt(), alle = [...felder.map((f) => f.id), 'thema', ...(neu ? ['notiz'] : [])], fremd = Object.keys(w).filter((k) => !alle.includes(k));
  if (!neu && 'notiz' in w) fehler('Die Notiz ändert „bearbeite_eintrag“.');
  if (fremd.length) fehler(`Unbekannte Felder: ${fremd.join(', ')}. Es gibt: ${alle.join(', ')}.`);
  for (const f of felder) if (f.werte && w[f.id] && !new Map(f.werte).has(w[f.id]!)) fehler(`werte.${f.id}: „${w[f.id]}“ gibt es nicht. Es gibt: ${[...new Map(f.werte).keys()].join(', ')}.`);
  if (w.thema && !gruppenVon(inhalt).some((g) => g.id === w.thema)) fehler(`Das Thema „${w.thema}“ gibt es nicht. „formular“ nennt alle.`);
  return w;
}
function nimm(g: ReturnType<typeof speichereEigenen>, was = 'werte'): Neu[] {
  if (g.wert) return g.wert;
  return fehler(...Object.entries(g.fehler ?? {}).map(([k, v]) => `${was}.${k}: ${v}`), ...Object.entries(g.beispielfehler ?? {}).map(([k, v]) => `beispiel.${k}: ${v}`));
}

/** „Rückgängig“: der letzte Schritt des Tages, oder gezielt eine der Angaben, die sich in der App gleich zurücknehmen lassen. */
export async function nimmSchrittZurueck(db: Db, konto: string, wer: string, w: { fach: string; bereich?: string; ereignis?: string; bestaetigt: boolean }): Promise<object> {
  const p = await Agentenplan.oeffne(db, konto, w.fach);
  pruefeBereich(p, w.bereich);
  const letzter = letzterSchritt(p, w.bereich), zeige = (e: Ereignis) => ({ ereignis: e.id, zeit: e.zeit, typ: e.typ, daten: e.daten }), e = w.ereignis ? p.protokoll.find((x) => x.id === w.ereignis) : letzter;
  if (!e) return fehler(w.ereignis ? 'Dieses Ereignis gibt es nicht.' : 'Heute gibt es hier noch keinen Schritt.');
  const weg = p.protokoll.some((x) => x.typ === 'rueckgaengig' && x.daten.zu === e.id), geht = e.id === letzter?.id || e.typ === 'verwechslung' || (e.typ === 'einfuehrung' && e.daten.wahl === 'kenne') || (e.typ === 'antwort' && e.daten.modus === 'frei' && e.lerntag === p.lerntag);
  if (weg) fehler('Das ist schon zurückgenommen.');
  if (!geht) fehler('Zurücknehmen lässt sich nur der letzte Schritt von heute, freies Üben von heute, „kenne ich schon“ und eine Verwechslung. Ältere Schritte der Reihe nach.');
  if (!w.bestaetigt || !w.ereignis) return { zurueckgenommen: false, wuerde_zuruecknehmen: zeige(e), text: 'Noch nichts geändert. Zum Zurücknehmen „ereignis“ und „bestaetigt“: true angeben.' };
  await p.schreibe(wer, [{ typ: 'rueckgaengig', daten: { zu: e.id } }]);
  const davor = letzterSchritt(p, w.bereich);
  return { zurueckgenommen: zeige(e), ...(davor && { davor: zeige(davor) }) };
}
