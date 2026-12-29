import { FSRS, generatorParameters } from 'ts-fsrs';
import type { Inhalt, Ueberlagerung } from './inhalt.ts';
import { BEZUG, WERT } from './eigen.ts';
import { rundenstand } from './pruefung.ts';
import { leereSchleife, serie, zaehle } from './schleife.ts';
import { tageZwischen, tagPlus } from './tag.ts';
import type { AntwortDaten, Bewertung, Eintrag, Ereignis, Grundart } from './types.ts';

/** Gedächtnisstand einer Fähigkeit. */
export interface Karte {
  eintrag: string;
  faehigkeit: string;
  s: number;
  d: number;
  letzter: string;
  faellig: string;
  bewertungen: number;
  /** Letzte Aufgabentypen, neueste zuerst. */
  typen: string[];
  fehlerNachRichtig: number;
  warRichtig: boolean;
  schwierig: boolean;
  /** Letzter Lerntag, an dem die Fähigkeit als schwierig galt und wieder falsch war. */
  schwierigAm?: string;
  letzterFehlertyp?: string;
}

export interface Paar {
  schluessel: string;
  a: string;
  b: string;
  ereignisse: string[];
  aktivSeit?: string;
  beendet?: string;
  geschafft: string[];
}

/** Ein Schritt des Lerntags, in Reihenfolge. */
export type Schritt = Extract<Ereignis, { typ: 'antwort' | 'einfuehrung' | 'paarschau' }> & {
  /** Schleife: War etwas Fälliges gefragt? Nur das zählt zum Tag. */
  faellig?: boolean;
};

export interface Tagesdaten {
  schritte: Schritt[];
  mehr: number;
  /** Wie viele Schritte beim jeweiligen „Mehr lernen“ schon getan waren. */
  mehrNach: number[];
  /** Für welchen Lernbereich es jeweils galt. */
  mehrIn: (string | undefined)[];
}

export const kartenId = (eintrag: string, faehigkeit: string): string => `${eintrag}|${faehigkeit}`;
export const paarId = (a: string, b: string): string => (a < b ? `${a}~${b}` : `${b}~${a}`);
const DAUER_HOECHSTENS = 60_000;
export const gezaehlteDauer = (s: Schritt): number => Math.min(s.daten.dauerMs, DAUER_HOECHSTENS);

export const ordne = (a: Ereignis, b: Ereignis): number =>
  a.zeit < b.zeit ? -1 : a.zeit > b.zeit ? 1 : a.geraet === b.geraet ? a.nr - b.nr : a.geraet < b.geraet ? -1 : 1;

/** Gleiche ID zählt einmal; Reihenfolge unabhängig davon, wer zuerst abgleicht. */
export function vereinige(...listen: Ereignis[][]): Ereignis[] {
  const m = new Map<string, Ereignis>();
  for (const l of listen) for (const e of l) if (!m.has(e.id)) m.set(e.id, e);
  return [...m.values()].sort(ordne);
}

type Wirkung = Extract<Ereignis, { typ: 'korrektur' | 'rueckgaengig' }>;

function wirkungen(ereignisse: Ereignis[]): Map<string, Wirkung> {
  const m = new Map<string, Wirkung>();
  for (const e of ereignisse) {
    if (e.typ === 'rueckgaengig') m.set(e.daten.zu, e);
    // Zu einer Antwort gilt das späteste Ereignis.
    else if (e.typ === 'korrektur') m.set(e.daten.zu, e);
  }
  return m;
}

/** Wohin zusammengeführte eigene Einträge verweisen. */
function verweiseAus(ereignisse: Ereignis[], weg: Map<string, Wirkung>): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of ereignisse) if (e.typ === 'setze' && e.daten.bereich === 'eigen' && e.daten.feld === 'verweis' && weg.get(e.id)?.typ !== 'rueckgaengig') {
    if (typeof e.daten.wert === 'string') m.set(e.daten.id, e.daten.wert); else m.delete(e.daten.id);
  }
  return m;
}

/** Dasselbe Ereignis, als hätte es den Eintrag im Kartensatz schon gegeben. */
function leiteUm(e: Ereignis, verweise: ReadonlyMap<string, string>): Ereignis {
  if (!verweise.size) return e;
  const um = (id: string) => verweise.get(id) ?? id, paar = (p: string) => { const [a, b] = String(p).split('~'); return b === undefined ? p : paarId(um(a!), um(b)); };
  switch (e.typ) {
    case 'einfuehrung': case 'akzeptiert': case 'meldung': return { ...e, daten: { ...e.daten, eintrag: um(e.daten.eintrag) } } as Ereignis;
    case 'antwort': return { ...e, daten: { ...e.daten, eintrag: um(e.daten.eintrag), angebot: e.daten.angebot?.map(um), verwechselt: e.daten.verwechselt && um(e.daten.verwechselt), paar: e.daten.paar && paar(e.daten.paar) } };
    case 'paarschau': return { ...e, daten: { ...e.daten, paar: paar(e.daten.paar) } };
    case 'verwechslung': return { ...e, daten: { ...e.daten, a: um(e.daten.a), b: um(e.daten.b) } };
    case 'setze': return e.daten.bereich === 'eintrag' ? { ...e, daten: { ...e.daten, id: um(e.daten.id) } } : e;
    default: return e;
  }
}

/** Eigene Einträge, Änderungen und Antworten aus dem Protokoll. Je Feld gilt die spätere Änderung. */
export function ueberlagerungAus(ereignisse: Ereignis[], fach: string): Ueberlagerung {
  const weg = wirkungen(ereignisse), verweise = verweiseAus(ereignisse, weg);
  const felder = new Map<string, Record<string, unknown>>(), eigene = new Map<string, Record<string, unknown>>(), akzeptiert: Ueberlagerung['akzeptiert'] = new Map();
  const nimm = (eintrag: string, faehigkeit: string, text: string, raus = false, kontext?: string) => {
    const k = kartenId(eintrag, faehigkeit), s = akzeptiert.get(k) ?? new Map<string, { text: string; kontext?: string }>();
    if (raus) { for (const [x, v] of s) if (v.text === text) s.delete(x); } else s.set(`${text}|${kontext ?? ''}`, { text, kontext });
    akzeptiert.set(k, s);
  };
  const antworten = new Map<string, AntwortDaten>();
  const entfernt = new Set<string>(), verwiesen = new Map<string, string>();
  for (const e of ereignisse) {
    if (weg.get(e.id)?.typ === 'rueckgaengig') continue;
    if (e.typ === 'antwort') antworten.set(e.id, e.daten);
    else if (e.typ === 'akzeptiert') {
      const k = `${kartenId(e.daten.eintrag, e.daten.faehigkeit)}|${e.daten.text}`;
      if (e.daten.weg) entfernt.add(k); else entfernt.delete(k);
      nimm(e.daten.eintrag, e.daten.faehigkeit, e.daten.text, e.daten.weg);
    } else if (e.typ === 'korrektur' && e.daten.akzeptiert && weg.get(e.daten.zu) === e) {
      const a = antworten.get(e.daten.zu);
      if (a) nimm(a.eintrag, a.faehigkeit, e.daten.akzeptiert, false, a.kontext);
    } else if (e.typ === 'setze' && (e.daten.bereich === 'eintrag' || e.daten.bereich === 'eigen')) {
      const z = e.daten.bereich === 'eigen' ? eigene : felder;
      z.set(e.daten.id, { ...z.get(e.daten.id), [e.daten.feld]: e.daten.wert });
      if (e.daten.bereich === 'eigen' && e.daten.feld === 'verweis' && typeof e.daten.wert === 'string') verwiesen.set(e.daten.id, e.daten.wert);
      // Nach dem Zusammenführen steht die Notiz am Ziel; wer sie dort ändert, hat auch die eigene vor sich
      if (e.daten.bereich === 'eintrag' && e.daten.feld === 'notiz') for (const [von, nach] of verwiesen) if (nach === e.daten.id) felder.set(von, { ...felder.get(von), notiz: null });
    }
  }
  const text = (x: unknown) => (typeof x === 'string' && x ? x : undefined);
  return {
    felder,
    akzeptiert,
    verweise,
    entfernt,
    eigene: [...eigene].flatMap(([id, f]) => {
      const art = text(f.art);
      if (f.fach !== fach || !art || f.geloescht) return [];
      const werte = Object.fromEntries(Object.entries(f).flatMap(([k, v]) => (k.startsWith(WERT) && typeof v === 'string' ? [[k.slice(WERT.length), v]] : [])));
      const bezug = Object.fromEntries(Object.entries(f).flatMap(([k, v]) => (k.startsWith(BEZUG) && Array.isArray(v) ? [[k.slice(BEZUG.length), v.filter((x): x is string => typeof x === 'string')]] : [])));
      return [{ id, art, werte, zu: text(f.zu), thema: text(f.thema), ...(Object.keys(bezug).length && { bezug }) }];
    }),
  };
}

/** Lernstand eines Kontos in einem Fach, vollständig aus dem Protokoll berechnet. */
export class Lernstand {
  readonly karten = new Map<string, Karte>();
  readonly eingefuehrt = new Map<string, string>();
  /** „Kenne ich schon“ ohne bestandene Prüfung: Sie steht noch aus, oder es fehlt nach ihr die richtige Einführung. */
  readonly ungeprueft = new Map<string, 'pruefung' | 'einfuehrung'>();
  /** Lerntag, an dem der Eintrag erstmals gekonnt war, mit laufender Nummer für die Reihenfolge. */
  readonly gekonnt = new Map<string, { tag: string; nr: number }>();
  /** Wann ein Eintrag gefestigt war und wann nicht mehr, in Reihenfolge. */
  readonly festVerlauf: { tag: string; eintrag: string; fest: boolean }[] = [];
  /** Dasselbe für Fähigkeiten, die nicht leiten: erste Bewertung, erstmals sicher und wann gefestigt. */
  readonly weitere = new Map<string, { seit: string; gekonnt?: string; fest: { tag: string; fest: boolean }[] }>();
  /** Zählt mit jedem Ereignis weiter, daran erkennen Sichten, dass sie veraltet sind. */
  version = 0;
  readonly kontexte = new Map<string, string>();
  /** Die letzten Kontexte freier Antworten je Fähigkeit, Neuestes zuletzt. */
  readonly kontextfolge = new Map<string, { kontext: string; richtig: boolean }[]>();
  readonly paare = new Map<string, Paar>();
  readonly tage = new Map<string, Tagesdaten>();
  readonly einstellungen = new Map<string, Record<string, unknown>>();
  /** Zeit mit freiem Üben je Lerntag. Mehr merkt sich der Lernstand davon nicht. */
  readonly freiMs = new Map<string, number>();
  /** Dauer je Aufgabentyp in ms, für die Schätzung. */
  readonly dauern = new Map<string, number[]>();
  /** Serien der Einträge, die in einer Schleife gelernt werden. */
  readonly schleife = leereSchleife();
  readonly inhalt: Inhalt;
  private readonly fsrs: FSRS;
  /** Gab es je ein ausgesetztes Thema? Spart sonst das Nachsehen bei jedem Eintrag. */
  private themenAusgesetzt = false;

  constructor(inhalt: Inhalt, ereignisse: Ereignis[] = []) {
    this.inhalt = inhalt;
    this.fsrs = new FSRS(generatorParameters({ request_retention: inhalt.start.erinnerung, enable_fuzz: false, enable_short_term: false }));
    const w = wirkungen(ereignisse);
    for (const e of ereignisse) this.anwenden(e, w.get(e.id));
  }

  tag = (lerntag: string): Readonly<Tagesdaten> => this.tage.get(lerntag) ?? { schritte: [], mehr: 0, mehrNach: [], mehrIn: [] };

  private oeffne(lerntag: string): Tagesdaten {
    let t = this.tage.get(lerntag);
    if (!t) this.tage.set(lerntag, (t = { schritte: [], mehr: 0, mehrNach: [], mehrIn: [] }));
    return t;
  }

  /** Hängt ein neues, spätestes Ereignis an. Korrekturen und „Rückgängig“ brauchen eine Neuberechnung. */
  anwenden(roh: Ereignis, wirkung?: Wirkung): void {
    if (wirkung?.typ === 'rueckgaengig') return;
    this.version++;
    const e = leiteUm(roh, this.inhalt.verweise);
    const fach = this.inhalt.fach.id;
    if (e.typ === 'setze') {
      const k = `${e.daten.bereich}|${e.daten.id}`;
      this.einstellungen.set(k, { ...this.einstellungen.get(k), [e.daten.feld]: e.daten.wert });
      if (e.daten.bereich === 'eintrag' && e.daten.feld === 'ausgesetzt' && this.inhalt.rolle(e.daten.id) === 'gruppe') this.themenAusgesetzt = true;
      return;
    }
    if (e.typ === 'verwechslung') {
      if (e.daten.fach === fach) this.verwechsle(e.daten.a, e.daten.b, e.lerntag, true);
      return;
    }
    if (e.typ === 'mehr') {
      if (e.daten.fach !== fach) return;
      const t = this.oeffne(e.lerntag);
      t.mehr++;
      t.mehrNach.push(t.schritte.length);
      t.mehrIn.push(e.daten.bereich);
      return;
    }
    if (e.typ !== 'einfuehrung' && e.typ !== 'antwort' && e.typ !== 'paarschau') return;
    if (e.daten.fach !== fach) return;
    if (e.typ === 'antwort' && e.daten.modus === 'frei') { this.freiMs.set(e.lerntag, (this.freiMs.get(e.lerntag) ?? 0) + gezaehlteDauer(e)); return; }

    let schritt: Schritt = e;
    if (e.typ === 'antwort' && wirkung?.typ === 'korrektur') {
      const richtig = wirkung.daten.ergebnis === 'richtig', a = e.daten;
      // Falsch bei „Kenne ich schon“ führt zur normalen Einführung, ohne Bewertung.
      const bewertung = a.modus === 'pruefung' ? (richtig ? 4 : undefined) : a.modus === 'lernen' && istFrei(a.grundart) ? (richtig ? 3 : 1) : undefined;
      schritt = { ...e, daten: { ...a, ergebnis: wirkung.daten.ergebnis, verwechselt: richtig ? undefined : a.verwechselt, bewertung, ...(a.runde && { runde: { ...a.runde, wertung: bewertung } }) } };
    }
    // Berichtigt wird die einzelne Frage, die Bewertung der Runde folgt daraus.
    if (schritt.typ === 'antwort' && schritt.daten.runde) schritt = { ...schritt, daten: { ...schritt.daten, bewertung: this.runde(schritt.daten, e.lerntag) } };
    // Solange die Runde offen ist, zählt keine einzelne Antwort an ihrer Stelle.
    else if (schritt.typ === 'antwort' && schritt.daten.modus === 'lernen' && schritt.daten.bewertung) {
      const bisher = this.rundenfragen(schritt.daten, e.lerntag);
      if (bisher.length && !rundenstand(bisher).bewertung) schritt = { ...schritt, daten: { ...schritt.daten, bewertung: undefined } };
    }
    if (schritt.typ === 'antwort' && schritt.daten.modus === 'schleife') {
      const { bewertung, faellig } = this.inSchleife(schritt.daten, e.lerntag);
      this.oeffne(e.lerntag).schritte.push({ ...schritt, faellig, daten: { ...schritt.daten, bewertung } });
      return;
    }
    this.oeffne(e.lerntag).schritte.push(schritt);
    if (schritt.typ === 'einfuehrung') {
      if (!this.eingefuehrt.has(schritt.daten.eintrag)) this.eingefuehrt.set(schritt.daten.eintrag, e.lerntag);
      if (schritt.daten.wahl === 'kenne') this.ungeprueft.set(schritt.daten.eintrag, 'pruefung'); else this.ungeprueft.delete(schritt.daten.eintrag);
      if (schritt.daten.kontext) this.kontexte.set(schritt.daten.kontext, e.lerntag);
      return;
    }
    if (schritt.typ === 'paarschau') return;
    this.antwort(schritt.daten, e.lerntag);
  }

  /**
   * Eine Antwort in der Schleife. Bewertet wird, was zum ersten Mal sitzt, und bei Fälligem die erste Antwort des Tages.
   * Das Ergebnis ist die Bewertung des gefragten Eintrags; bei einem Wort haben sie nur die Einträge darin.
   */
  private inSchleife(a: AntwortDaten, tag: string): { bewertung?: Bewertung; faellig: boolean } {
    const r = this.inhalt.schleife;
    this.merkeDauer(a);
    if (!r) return { faellig: false };
    let eigene: Bewertung | undefined, faellig = false;
    // Ein Wort könnte man erraten haben: Es bewertet nur, was sich allein nicht fragen lässt
    const zaehlt = (id: string) => a.typ !== r.typen.wort || !!this.inhalt.eintrag(id)?.fachdaten?.[r.nurImWort];
    for (const { eintrag, richtig } of zaehle(this.schleife, a, r)) {
      const k = this.karten.get(kartenId(eintrag, r.faehigkeit)), s = serie(this.schleife, eintrag);
      const bewertung: Bewertung | undefined = k ? (k.faellig <= tag && k.letzter < tag ? (richtig ? 3 : 1) : undefined) : s.n >= r.sitztAb ? (s.fehler ? 2 : 3) : undefined;
      if (bewertung && zaehlt(eintrag)) this.antwort({ ...a, eintrag, faehigkeit: r.faehigkeit, bewertung, verwechselt: undefined }, tag, true);
      if (bewertung && k && zaehlt(eintrag)) faellig = true;
      if (eintrag === a.eintrag) eigene = bewertung;
    }
    // Beim Hören darf man raten, das ist noch keine Verwechslung
    if (a.verwechselt && a.typ !== r.typen.hoeren) this.verwechsle(a.eintrag, a.verwechselt, tag, false);
    return { bewertung: eigene, faellig };
  }

  private merkeDauer(a: AntwortDaten): void {
    const liste = this.dauern.get(a.typ) ?? [];
    liste.push(Math.min(a.dauerMs, DAUER_HOECHSTENS));
    if (liste.length > 50) liste.shift();
    this.dauern.set(a.typ, liste);
  }

  /** Bewertet wird mit der Antwort, die eine Runde vollständig macht. Sie zählt nur, wenn alle am selben Lerntag beantwortet sind. */
  private runde(a: AntwortDaten, tag: string): Bewertung | undefined {
    const bisher = this.rundenfragen(a, tag);
    return rundenstand(bisher).bewertung ? undefined : rundenstand([...bisher, a.runde!]).bewertung;
  }
  private rundenfragen({ eintrag, faehigkeit }: AntwortDaten, tag: string) {
    return this.tag(tag).schritte.flatMap((s) => (s.typ === 'antwort' && s.daten.runde && s.daten.eintrag === eintrag && s.daten.faehigkeit === faehigkeit ? [s.daten.runde] : []));
  }

  private antwort(a: AntwortDaten, tag: string, ausSchleife = false): void {
    const r = this.inhalt.schleife;
    if (!ausSchleife) this.merkeDauer(a);
    // Einstufung: Was richtig war, sitzt; was falsch war, bleibt neu
    if (r && a.modus === 'pruefung' && this.inhalt.eintrag(a.eintrag)?.art === r.art) {
      if (!a.bewertung) return;
      this.schleife.je.set(a.eintrag, { ...serie(this.schleife, a.eintrag), n: r.sitztAb, gehoert: true });
    }
    if (a.kontext) this.kontexte.set(a.kontext, tag);
    if (a.kontext && a.modus === 'lernen' && istFrei(a.grundart) && a.ergebnis !== 'andere') { const id = kartenId(a.eintrag, a.faehigkeit); this.kontextfolge.set(id, [...(this.kontextfolge.get(id) ?? []), { kontext: a.kontext, richtig: a.ergebnis === 'richtig' }].slice(-20)); }
    if (a.modus === 'paar') {
      if (a.paar) this.paarantwort(a.paar, tag);
      return;
    }
    if (a.modus === 'pruefung' && a.ergebnis !== 'andere') { if (a.bewertung) this.ungeprueft.delete(a.eintrag); else this.ungeprueft.set(a.eintrag, 'einfuehrung'); }
    if (a.verwechselt) this.verwechsle(a.eintrag, a.verwechselt, tag, false);
    if (!a.bewertung) return;

    const id = kartenId(a.eintrag, a.faehigkeit), alt = this.karten.get(id);
    // Nur die erste bewertete Antwort je Fähigkeit und Lerntag zählt.
    if (alt && tageZwischen(alt.letzter, tag) <= 0) return;
    this.karten.set(id, this.bewerte(alt, a, tag));
    const e = this.inhalt.eintrag(a.eintrag);
    if (!this.eingefuehrt.has(a.eintrag)) this.eingefuehrt.set(a.eintrag, tag);
    const ab = this.inhalt.start.gefestigtAbS, fest = this.karten.get(id)!.s >= ab;
    if (e && a.faehigkeit === this.inhalt.leitend(e) && fest !== (!!alt && alt.s >= ab)) this.festVerlauf.push({ tag, eintrag: e.id, fest });
    if (e && a.faehigkeit !== this.inhalt.leitend(e)) {
      const w = this.weitere.get(id) ?? { seit: tag, fest: [] }, s = this.karten.get(id)!.s;
      if (!w.gekonnt && s >= this.inhalt.start.gekonntAbS) w.gekonnt = tag;
      if (fest !== (!!alt && alt.s >= ab)) w.fest.push({ tag, fest });
      this.weitere.set(id, w);
    }
    if (e && a.faehigkeit === this.inhalt.leitend(e) && !this.gekonnt.has(e.id) && this.karten.get(id)!.s >= this.inhalt.start.gekonntAbS) {
      this.gekonnt.set(e.id, { tag, nr: this.gekonnt.size });
    }
  }

  private bewerte(alt: Karte | undefined, a: AntwortDaten, tag: string): Karte {
    const b = a.bewertung as Bewertung;
    const neu = this.fsrs.next_state(alt ? { stability: alt.s, difficulty: alt.d } : null, alt ? tageZwischen(alt.letzter, tag) : 0, b);
    const abstand = Math.max(1, Math.round(this.fsrs.next_interval(neu.stability, 0)));
    const k: Karte = {
      eintrag: a.eintrag, faehigkeit: a.faehigkeit, s: neu.stability, d: neu.difficulty, letzter: tag, faellig: tagPlus(tag, abstand),
      bewertungen: (alt?.bewertungen ?? 0) + 1, typen: [a.typ, ...(alt?.typen ?? [])].slice(0, 6),
      fehlerNachRichtig: alt?.fehlerNachRichtig ?? 0, warRichtig: (alt?.warRichtig ?? false) || b > 1, schwierig: alt?.schwierig ?? false, schwierigAm: alt?.schwierigAm, letzterFehlertyp: alt?.letzterFehlertyp,
    };
    if (b === 1) {
      k.letzterFehlertyp = a.typ;
      if (alt?.warRichtig) {
        k.fehlerNachRichtig++;
        const { schwierigAb, schwierigDanach } = this.inhalt.start, n = k.fehlerNachRichtig - schwierigAb;
        if (n >= 0 && n % schwierigDanach === 0) k.schwierig = true;
        if (k.schwierig) k.schwierigAm = tag;
      }
    } else k.schwierig = false;
    return k;
  }

  /** Erinnerungswahrscheinlichkeit am Lerntag. */
  erinnerung = (k: Karte, tag: string): number => this.fsrs.forgetting_curve(Math.max(0, tageZwischen(k.letzter, tag)), k.s);

  private verwechsle(a: string, b: string, tag: string, sofort: boolean): void {
    if (a === b) return;
    const id = paarId(a, b);
    let p = this.paare.get(id);
    if (!p) this.paare.set(id, (p = { schluessel: id, a: a < b ? a : b, b: a < b ? b : a, ereignisse: [], geschafft: [] }));
    p.ereignisse.push(tag);
    if (p.aktivSeit && !p.beendet) return;
    const { ereignisse, tage } = this.inhalt.start.verwechslungAb;
    if (sofort || p.beendet || p.ereignisse.filter((t) => tageZwischen(t, tag) < tage).length >= ereignisse) {
      p.aktivSeit = tag;
      p.beendet = undefined;
      p.geschafft = [];
    }
  }

  private paarantwort(id: string, tag: string): void {
    const p = this.paare.get(id);
    if (!p || p.beendet || p.geschafft.includes(tag)) return;
    const fragen = this.paarfragen(id, tag);
    if (fragen.length >= (fragen[0]?.paarVon ?? PAARFRAGEN) && fragen.every((f) => f.ergebnis === 'richtig')) {
      p.geschafft.push(tag);
      if (p.geschafft.length >= this.inhalt.start.verwechslungGeschaffteTage) p.beendet = tag;
    }
  }

  paarfragen = (id: string, tag: string): AntwortDaten[] =>
    this.tag(tag).schritte.flatMap((s) => (s.typ === 'antwort' && s.daten.modus === 'paar' && s.daten.paar === id ? [s.daten] : []));

  einstellung<T>(bereich: 'eintrag' | 'fach' | 'konto', id: string, feld: string): T | undefined {
    return this.einstellungen.get(`${bereich}|${id}`)?.[feld] as T | undefined;
  }

  /** Das ausgesetzte Thema, zu dem der Eintrag gehört. */
  ausgesetztesThema = (eintrag: string, tag: string): string | undefined =>
    this.themenAusgesetzt ? this.inhalt.beziehungenVon(eintrag).find((b) => b.von === eintrag && this.inhalt.rolle(b.nach) === 'gruppe' && giltAusgesetzt(this.einstellung('eintrag', b.nach, 'ausgesetzt'), tag))?.nach : undefined;

  /** `true` oder ein Datum, bis zu dem ausgesetzt ist, am Eintrag selbst oder an seinem Thema. */
  ausgesetzt(eintrag: string, faehigkeit: string | undefined, tag: string): boolean {
    return giltAusgesetzt(this.einstellung('eintrag', eintrag, 'ausgesetzt'), tag) || (faehigkeit !== undefined && giltAusgesetzt(this.einstellung('eintrag', eintrag, `ausgesetzt.${faehigkeit}`), tag)) || this.ausgesetztesThema(eintrag, tag) !== undefined;
  }

  /** „Auf morgen verschieben“: nur für diesen Lerntag weg, der Termin bleibt. */
  verschoben = (eintrag: string, tag: string): boolean => this.einstellung('eintrag', eintrag, 'verschoben') === tag;

  /** Geöffnet ist eine Fähigkeit, wenn der Eintrag gekonnt ist oder sie schon eine bewertete Antwort hat. */
  offen = (eintrag: string, faehigkeit: string): boolean => this.gekonnt.has(eintrag) || this.karten.has(kartenId(eintrag, faehigkeit));
}

const giltAusgesetzt = (w: unknown, tag: string): boolean => w === true || (typeof w === 'string' && w > tag);

export const PAARFRAGEN = 4;

/** Freie Antworten werden bewertet, Auswahl und Kacheln sind Übung. */
export const istFrei = (g: Grundart): boolean => g === 'tippen' || g === 'luecke' || g === 'aufdecken';
