import type { Inhalt } from './inhalt.ts';
import type { Formfrage } from './modul.ts';
import { type Rundenfrage, rundenstand } from './pruefung.ts';
import { gezaehlteDauer, istFrei, kartenId, PAARFRAGEN, type Karte, type Lernstand, type Paar, type Schritt } from './lernstand.ts';
import { tageZwischen } from './tag.ts';
import type { Aufgabentyp, Eintrag, Faehigkeitsregel, Teil } from './types.ts';
import { mische, zufall } from './zufall.ts';

/** Schalter für unterwegs, gelten je Gerät. */
export interface Schalter {
  ohneTippen?: boolean;
  ohneTon?: boolean;
}

export interface Kontextstelle {
  eintrag: Eintrag;
  teil: Teil;
  luecke: boolean;
  /** Zahl der unbekannten Inhaltswörter außer dem Ziel; genau eines steht in `unbekannt`. */
  zahl: number;
  unbekannt?: Teil;
}

export interface Lernaufgabe { art: 'lernen'; zweck: Zweck; eintrag: Eintrag; faehigkeit: string; typ: Aufgabentyp; kontext?: Kontextstelle; angebot?: string[]; kacheln?: { loesung: string[]; angebot: string[] }; form?: Formfrage; runde?: { nr: number; von: number }; paar?: Paar; paarVon?: number }
export type Aufgabe = Lernaufgabe | { art: 'paarschau'; paar: Paar };

export type Zweck = 'einfuehrung' | 'pruefung' | 'uebung' | 'erste' | 'wiederholung' | 'nachfehler' | 'paar' | 'frei' | 'schleife';

export interface Lage {
  inhalt: Inhalt;
  stand: Lernstand;
  lerntag: string;
  schalter?: Schalter;
  /** Zeitziel dieses Fachs in Minuten und Fragen, siehe tagesziel.ts. */
  minuten: number;
  fragen: number;
}

/** Abstände in Aufgaben. */
const BIS_UEBUNG = 4, NACH_FEHLER = 4, BIS_FREI = 10, BIS_ANDERER_TYP = 5, IN_DER_RUNDE = 3, FAEHIGKEITEN_ABSTAND = 10, WIEDERHOLUNGEN_NACH_FEHLER = 2, TYP_IN_FOLGE = 3;
const VERSCHIEBEN_TAGE = 14, NAECHSTE_IN_REIHE = 30;

type Phase = 'einfuehrung' | 'pruefung' | 'uebung' | 'erste' | 'nachfehler' | 'frei' | 'runde' | 'fertig';

interface Faden {
  eintrag: string;
  faehigkeit: string;
  phase: Phase;
  /** Ab dieser Position im Lerntag kommt der nächste Schritt. */
  ab: number;
  fehler: number;
  /** Typ, der jetzt nicht noch einmal kommen soll. */
  meide?: string;
  /** Antworten der Runde von heute. */
  runde?: Rundenfrage[];
}

/** Was heute mit jeder Fähigkeit geschah und was noch folgt. */
export function faeden(inhalt: Inhalt, schritte: Schritt[]): Map<string, Faden> {
  const m = new Map<string, Faden>();
  schritte.forEach((s, i) => {
    if (s.typ === 'paarschau' || (s.typ === 'antwort' && s.daten.modus === 'paar')) return;
    const e = inhalt.eintrag(s.daten.eintrag);
    if (!e) return;
    const faehigkeit = s.typ === 'einfuehrung' ? inhalt.leitend(e) : s.daten.faehigkeit, id = kartenId(e.id, faehigkeit);
    // Ein neuer Kartensatz kann eine Fähigkeit abgeschafft haben.
    if (!inhalt.regel(e, faehigkeit)) return;
    const f: Faden = m.get(id) ?? { eintrag: e.id, faehigkeit, phase: 'uebung', ab: 0, fehler: 0 };
    m.set(id, f);
    f.meide = undefined;
    if (s.typ === 'einfuehrung') {
      Object.assign(f, s.daten.wahl === 'kenne' ? { phase: 'pruefung', ab: i + 1 } : { phase: 'uebung', ab: i + BIS_UEBUNG });
      return;
    }
    const a = s.daten, richtig = a.ergebnis === 'richtig';
    if (a.runde) {
      // Eine abgeschlossene Runde öffnet auch ein zweites Gerät nicht wieder.
      if (f.runde && rundenstand(f.runde).bewertung) return;
      f.runde = [...(f.runde ?? []), a.runde];
      const { bewertung } = rundenstand(f.runde);
      if (!bewertung) Object.assign(f, { phase: 'runde', ab: i + IN_DER_RUNDE });
      else if (bewertung > 1) f.phase = 'fertig';
      else { f.fehler++; Object.assign(f, { phase: 'nachfehler', ab: i + NACH_FEHLER }); }
      return;
    }
    const runde = f.runde && rundenstand(f.runde);
    if (runde && !runde.bewertung) {
      // Eine Rücknahme hat die Runde nachträglich geöffnet, erst ihre Fragen führen weiter.
      Object.assign(f, { phase: 'runde', ab: i + IN_DER_RUNDE });
    } else if (a.ergebnis === 'andere') {
      Object.assign(f, { phase: a.modus === 'pruefung' ? 'pruefung' : f.phase === 'erste' ? f.phase : 'frei', ab: i + BIS_ANDERER_TYP, meide: a.typ });
    } else if (a.modus === 'pruefung') {
      Object.assign(f, richtig ? { phase: 'fertig' } : { phase: 'einfuehrung', ab: i + 1 });
    } else if (!istFrei(a.grundart)) {
      // Nach einer fertigen Runde beginnt keine zweite, auch wenn ein anderes Gerät die Auswahlfrage nachreicht.
      if (runde && f.phase !== 'nachfehler') { if (f.phase !== 'fertig') f.phase = 'frei'; return; }
      Object.assign(f, f.phase === 'nachfehler' ? { phase: 'frei', ab: i + BIS_FREI } : { phase: 'erste', ab: i + BIS_UEBUNG });
    } else if (richtig) {
      f.phase = 'fertig';
    } else {
      f.fehler++;
      Object.assign(f, f.fehler > WIEDERHOLUNGEN_NACH_FEHLER ? { phase: 'fertig' } : { phase: 'nachfehler', ab: i + NACH_FEHLER });
    }
  });
  return m;
}

/** Wird diese Fähigkeit an dem Lerntag überhaupt wiederholt, sobald sie fällig ist? */
export function wirdWiederholt({ inhalt, stand }: Pick<Lage, 'inhalt' | 'stand'>, k: Karte, lerntag: string): boolean {
  const e = inhalt.eintrag(k.eintrag);
  return !!e && !e.entfallen && !!inhalt.regel(e, k.faehigkeit) && !e.ohne?.includes(k.faehigkeit) && !stand.ausgesetzt(k.eintrag, k.faehigkeit, lerntag);
}

/** Fällige, nicht ausgesetzte Fähigkeiten ohne die, die heute schon dran waren. */
export function faellige({ inhalt, stand, lerntag }: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>): Karte[] {
  return [...stand.karten.values()]
    .filter((k) => k.faellig <= lerntag && k.letzter < lerntag && wirdWiederholt({ inhalt, stand }, k, lerntag) && !stand.verschoben(k.eintrag, lerntag))
    .map((k) => ({ k, r: stand.erinnerung(k, lerntag) }))
    .sort((a, b) => b.r - a.r || (a.k.eintrag < b.k.eintrag ? -1 : 1))
    .map((x) => x.k);
}

/** Pause von mindestens 7 Tagen, deren Rückstand noch nicht abgebaut ist. */
export function inPause({ stand, inhalt, lerntag }: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>, offen: Karte[]): boolean {
  const tage = [...stand.tage].filter(([, t]) => t.schritte.length).map(([d]) => d).filter((d) => d < lerntag).sort();
  tage.push(lerntag);
  for (let i = tage.length - 1; i > 0; i--) {
    if (tageZwischen(tage[i - 1]!, tage[i]!) >= inhalt.start.pauseAbTagen) return offen.some((k) => k.letzter < tage[i]! && k.faellig <= tage[i]!);
  }
  return false;
}

/** Geöffnete Fähigkeiten ohne erste Bewertung, in der Reihenfolge, in der ihre Einträge gekonnt wurden. */
export function wartende({ inhalt, stand, lerntag }: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>): { eintrag: Eintrag; faehigkeit: string }[] {
  const gruppen = new Map<string, { eintrag: Eintrag; faehigkeit: string }[]>();
  for (const [id] of [...stand.gekonnt].sort((a, b) => a[1].nr - b[1].nr)) {
    const e = inhalt.eintrag(id);
    if (!e || e.entfallen) continue;
    for (const f of inhalt.faehigkeiten(e)) {
      if (inhalt.regel(e, f.id)?.oeffnet !== 'gekonnt' || stand.karten.has(kartenId(id, f.id)) || stand.ausgesetzt(id, f.id, lerntag)) continue;
      const l = gruppen.get(f.id) ?? [];
      l.push({ eintrag: e, faehigkeit: f.id });
      gruppen.set(f.id, l);
    }
  }
  // Fähigkeiten abwechselnd
  const listen = [...gruppen.values()], aus: { eintrag: Eintrag; faehigkeit: string }[] = [];
  for (let i = 0; listen.some((l) => i < l.length); i++) for (const l of listen) if (l[i]) aus.push(l[i]!);
  return aus;
}

/** Noch nicht eingeführte Einträge: vorgezogene, eigene, dann die Lernreihenfolge. */
export function neueEintraege({ inhalt, stand, lerntag }: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>, hoechstens: number, schonNeu: Eintrag[]): Eintrag[] {
  const vorgezogen = (e: Eintrag): string => {
    const direkt = stand.einstellung<string>('eintrag', e.id, 'vorgezogen');
    const themen = inhalt.beziehungenVon(e.id).filter((b) => b.von === e.id && inhalt.rolle(b.nach) === 'gruppe').map((b) => stand.einstellung<string>('eintrag', b.nach, 'vorgezogen'));
    return [direkt, ...themen].filter((x): x is string => typeof x === 'string').sort().at(-1) ?? '';
  };
  const wartet = (e: Eintrag) => [...inhalt.verwechselbar(e.id)].some((id) => {
    const seit = stand.eingefuehrt.get(id);
    return seit && !stand.gekonnt.has(id) && tageZwischen(seit, lerntag) < VERSCHIEBEN_TAGE;
  });
  // In einem Lernbereich ohne die leitende Fähigkeit wird nichts eingeführt
  const offen = inhalt.reihe.filter((e) => !stand.eingefuehrt.has(e.id) && inhalt.regel(e, inhalt.leitend(e)) && !stand.ausgesetzt(e.id, undefined, lerntag) && !stand.verschoben(e.id, lerntag));
  const mit = offen.map((e) => ({ e, v: vorgezogen(e) }));
  const reihe = [...mit.filter((x) => x.v).sort((a, b) => (a.v > b.v ? -1 : a.v < b.v ? 1 : 0)), ...mit.filter((x) => !x.v)].map((x) => x.e);
  const jeArt = new Map<string, number>();
  for (const e of schonNeu) jeArt.set(e.art, (jeArt.get(e.art) ?? 0) + 1);
  const aus: Eintrag[] = [];
  const nimm = (e: Eintrag) => {
    if (aus.length >= hoechstens || aus.includes(e)) return;
    const n = jeArt.get(e.art) ?? 0;
    if (n >= (inhalt.regeln.hoechstensNeu?.[e.art] ?? Infinity)) return;
    jeArt.set(e.art, n + 1);
    aus.push(e);
  };
  for (const e of reihe) { if (aus.length >= hoechstens) break; if (!wartet(e)) nimm(e); }
  for (const e of reihe) { if (aus.length >= hoechstens) break; nimm(e); }
  return aus;
}

/** Heute eingeführt. Was schon bekannt war, zählt nicht: Es verbraucht nichts von der Tagesmenge. */
function heuteEingefuehrt({ inhalt, stand, lerntag }: Lage): { alle: Eintrag[]; neu: Eintrag[] } {
  const gewusst = new Set(stand.tag(lerntag).schritte.flatMap((x) => (x.typ === 'antwort' && x.daten.modus === 'pruefung' && x.daten.ergebnis === 'richtig' ? [x.daten.eintrag] : [])));
  const alle = [...stand.eingefuehrt].filter(([, t]) => t === lerntag).map(([id]) => inhalt.eintrag(id)).filter((e): e is Eintrag => !!e && !!inhalt.regel(e, inhalt.leitend(e)));
  return { alle, neu: alle.filter((e) => !gewusst.has(e.id)) };
}

/** Gibt es noch Neues, das „mehr lernen“ bringen könnte? */
export function mehrNeues(l: Lage): boolean {
  const { inhalt, stand, lerntag } = l;
  if (neueEintraege(l, 1, heuteEingefuehrt(l).neu).length) return true;
  if (fuehrtEin(inhalt)) return false;
  const f = faeden(inhalt, stand.tag(lerntag).schritte);
  return wartende(l).some((w) => stand.gekonnt.get(w.eintrag.id)!.tag < lerntag && !f.has(kartenId(w.eintrag.id, w.faehigkeit)));
}

/** Kommt hier etwas zum ersten Mal vor? Ein Lernbereich ohne leitende Fähigkeit setzt nur fort, was ein anderer eingeführt hat. */
export const fuehrtEin = (inhalt: Inhalt): boolean => !inhalt.bereich || inhalt.reihe.some((e) => inhalt.regel(e, inhalt.leitend(e)));

/** Tagesmengen für Neues, mit Umschaltung bei langer Warteliste und eigenen Einstellungen. */
export function mengen({ inhalt, stand, lerntag }: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>, warten: number): { eintraege: number; faehigkeiten: number } {
  const s = inhalt.start, fach = inhalt.fach.id, w = (feld: string) => {
    const heute = stand.einstellung<{ tag: string; wert: number }>('fach', fach, `${feld}.heute`);
    return heute?.tag === lerntag ? heute.wert : stand.einstellung<number>('fach', fach, feld);
  };
  const lang = warten > s.langeWarteliste.ab, mehr = stand.tag(lerntag).mehr * s.mehrEintraege;
  // Wo nichts eingeführt wird, bringt „mehr lernen“ neue Fähigkeiten
  const ein = fuehrtEin(inhalt);
  return {
    eintraege: (w('neueEintraege') ?? (lang ? s.langeWarteliste.neueEintraege : s.neueEintraege)) + (ein ? mehr : 0),
    faehigkeiten: (w('neueFaehigkeiten') ?? (lang ? s.langeWarteliste.neueFaehigkeiten : s.neueFaehigkeiten)) + (ein ? 0 : mehr),
  };
}

/** Was heute an Neuem schon begonnen wurde und wie viel davon vorgesehen ist. */
export interface Mischung {
  eintraege: number;
  faehigkeiten: number;
  menge: { eintraege: number; faehigkeiten: number };
}

/** Neues kommt im Verhältnis der Tagesmengen, damit auch an kurzen Tagen von beidem etwas drankommt. Bei Gleichstand zuerst ein Eintrag. */
export const eintragZuerst = (m: Mischung): boolean => (m.eintraege + 0.5) * m.menge.faehigkeiten <= (m.faehigkeiten + 0.5) * m.menge.eintraege;

export interface Plan {
  faellig: Karte[];
  /** So viele wären es ohne Zeitziel. */
  alleFaelligen: number;
  /** Eingeführt, aber noch ohne erste Bewertung, von früheren Tagen. */
  nachholen: { eintrag: Eintrag; faehigkeit: string }[];
  neu: Eintrag[];
  neueFaehigkeiten: { eintrag: Eintrag; faehigkeit: string }[];
  mischung: Mischung;
  paare: Paar[];
  /** Paare, die heute dran wären, aber nicht mehr ins Tagesziel passen. */
  paareBleiben: number;
  /** Neues, für das keine Zeit mehr ist. */
  neuesBleibt: number;
  faeden: Faden[];
  pause: boolean;
  zeitVorbei: boolean;
}

/** Verbrauchte Zeit und Fragen und ihre Grenzen. „Mehr lernen“ gibt ab dem Antippen 5 Minuten dazu, auch wenn das Ziel längst überschritten ist. */
export function rahmen({ stand, lerntag, minuten, fragen }: Pick<Lage, 'stand' | 'lerntag' | 'minuten' | 'fragen'>): { minuten: number; bis: number; fragen: number; fragenBis: number } {
  const tag = stand.tag(lerntag), bisher = (n: number) => {
    const s = tag.schritte.slice(0, n);
    return { minuten: s.reduce((m, x) => m + gezaehlteDauer(x), 0) / 60_000, fragen: s.filter((x) => x.typ === 'antwort').length };
  };
  let bis = minuten, fragenBis = fragen;
  for (const n of tag.mehrNach) { const b = bisher(n); bis = Math.max(bis, b.minuten) + 5; fragenBis = Math.max(fragenBis, b.fragen) + 25; }
  return { ...bisher(tag.schritte.length), bis, fragenBis };
}

/** Wird dieses Verwechslungspaar zurzeit nebeneinander geübt? */
export function inUebung({ inhalt, stand, lerntag }: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>, p: Paar): boolean {
  const uebbar = (id: string) => { const e = inhalt.eintrag(id); return !!e && !e.entfallen && !!inhalt.regel(e, inhalt.leitend(e)) && !stand.ausgesetzt(id, inhalt.leitend(e), lerntag); };
  return !!p.aktivSeit && !p.beendet && uebbar(p.a) && uebbar(p.b) && (stand.eingefuehrt.has(p.a) || stand.eingefuehrt.has(p.b)) && paarbar(inhalt, inhalt.eintrag(p.a)!, inhalt.eintrag(p.b)!);
}

/** Was heute noch ansteht. */
export function plane(l: Lage): Plan {
  const { inhalt, stand, lerntag } = l, s = inhalt.start, tag = stand.tag(lerntag);
  const f = faeden(inhalt, tag.schritte), nurHeute = [...f.values()].filter((x) => x.phase !== 'fertig');
  const { minuten, bis, fragen, fragenBis } = rahmen(l);
  // Eine angefangene Runde läuft als Faden weiter
  const alle = faellige(l).filter((k) => f.get(kartenId(k.eintrag, k.faehigkeit))?.phase !== 'runde'), pause = inPause(l, alle);
  const wiederholt = tag.schritte.filter((x) => x.typ === 'antwort' && x.daten.modus === 'lernen' && istFrei(x.daten.grundart)).length;
  const zeitVorbei = minuten >= bis || fragen >= fragenBis;
  const faellig = zeitVorbei ? [] : pause ? alle.slice(0, Math.max(0, s.pauseWiederholungen + tag.mehr * 20 - wiederholt)) : alle;

  const nachholen: Plan['nachholen'] = [];
  for (const [id, seit] of stand.eingefuehrt) {
    const e = inhalt.eintrag(id);
    if (!e || e.entfallen || seit >= lerntag) continue;
    const leit = inhalt.leitend(e);
    if (inhalt.regel(e, leit) && !stand.karten.has(kartenId(id, leit)) && !f.has(kartenId(id, leit)) && !stand.ausgesetzt(id, leit, lerntag) && !stand.verschoben(id, lerntag)) nachholen.push({ eintrag: e, faehigkeit: leit });
  }

  const warten = wartende(l), menge = mengen(l, warten.length);
  const { alle: eingefuehrtHeute, neu: heuteNeu } = heuteEingefuehrt(l);
  const heuteOffen = [...f.values()].filter((x) => {
    const e = inhalt.eintrag(x.eintrag)!, k = stand.karten.get(kartenId(x.eintrag, x.faehigkeit));
    return x.faehigkeit !== inhalt.leitend(e) && (!k || (k.bewertungen === 1 && k.letzter === lerntag));
  });
  const neuErlaubt = !zeitVorbei && (tag.mehr > 0 || minuten <= l.minuten * s.neuesBis);
  const neuDran = pause ? [] : neueEintraege(l, Math.max(0, menge.eintraege - heuteNeu.length), heuteNeu);
  const faehigkeitenDran = pause ? [] : warten.filter((w) => !f.has(kartenId(w.eintrag.id, w.faehigkeit)) && stand.gekonnt.get(w.eintrag.id)!.tag < lerntag).slice(0, Math.max(0, menge.faehigkeiten - heuteOffen.length));
  const neu = neuErlaubt ? neuDran : [], neueFaehigkeiten = neuErlaubt ? faehigkeitenDran : [];

  const begonnen = new Set(tag.schritte.flatMap((x) => (x.typ === 'paarschau' || (x.typ === 'antwort' && x.daten.modus === 'paar') ? [x.daten.paar!] : [])));
  const paare = [...stand.paare.values()]
    .filter((p) => inUebung(l, p))
    .filter((p) => { const q = stand.paarfragen(p.schluessel, lerntag); return !begonnen.has(p.schluessel) || q.length < (q[0]?.paarVon ?? PAARFRAGEN); })
    .sort((a, b) => Number(begonnen.has(b.schluessel)) - Number(begonnen.has(a.schluessel)) || (a.aktivSeit! < b.aktivSeit! ? -1 : 1));
  const plaetze = s.paareTag - begonnen.size;
  const angefangen = paare.filter((p) => begonnen.has(p.schluessel)), weitere = paare.filter((p) => !begonnen.has(p.schluessel)).slice(0, Math.max(0, plaetze));

  return {
    neuesBleibt: neuErlaubt ? 0 : neuDran.length + faehigkeitenDran.length, faellig, nachholen, neu, neueFaehigkeiten, mischung: { eintraege: eingefuehrtHeute.length, faehigkeiten: heuteOffen.length, menge }, paare: zeitVorbei ? angefangen : [...angefangen, ...weitere], paareBleiben: zeitVorbei ? weitere.length : 0, alleFaelligen: alle.length, faeden: nurHeute, pause, zeitVorbei,
  };
}

/** Die nächste Aufgabe folgt allein aus Protokoll und Inhalt; deshalb geht eine Sitzung auf jedem Gerät weiter. */
export function naechsteAufgabe(l: Lage): Aufgabe | null {
  const { inhalt, stand, lerntag } = l, schritte = stand.tag(lerntag).schritte, pos = schritte.length;
  const p = plane(l);
  const letzte = schritte.at(-1), letzterEintrag = letzte && letzte.typ !== 'paarschau' ? letzte.daten.eintrag : undefined;
  const nah = new Set(schritte.slice(-FAEHIGKEITEN_ABSTAND).flatMap((x) => (x.typ === 'paarschau' ? [] : [x.daten.eintrag])));
  const nachAb = (a: Faden, b: Faden) => a.ab - b.ab;
  const eintrag = (id: string) => inhalt.eintrag(id)!;
  const ausFaden = (f: Faden): Aufgabe | null => {
    const e = eintrag(f.eintrag);
    if (f.phase === 'einfuehrung') return einfuehrung(l, e);
    const zweck: Zweck = f.phase === 'frei' ? 'nachfehler' : (f.phase as Zweck);
    if (f.phase === 'runde') return aufgabe(l, e, f.faehigkeit, 'wiederholung', false, undefined, undefined, { nr: rundenstand(f.runde!).naechste!, ohneWertung: f.runde!.filter((x) => !x.wertung).length });
    return aufgabe(l, e, f.faehigkeit, zweck, f.phase === 'uebung' || f.phase === 'nachfehler', f.meide);
  };
  const gestoppt = (f: Faden) => stand.ausgesetzt(f.eintrag, f.faehigkeit, lerntag) || stand.verschoben(f.eintrag, lerntag);
  const offen = p.faeden.filter((f) => !gestoppt(f)).sort(nachAb);
  const andere = <T,>(liste: T[], id: (x: T) => string): T | undefined => liste.find((x) => id(x) !== letzterEintrag);

  // 1. Freie Prüfung nach „Kenne ich schon“ und Einführung nach einer falschen
  const sofort = offen.find((f) => f.phase === 'pruefung' && f.ab <= pos) ?? offen.find((f) => f.phase === 'einfuehrung');
  if (sofort) return ausFaden(sofort);
  // 2. Erste Bewertung von früheren Tagen nachholen
  const nach = andere(p.nachholen, (x) => x.eintrag.id) ?? p.nachholen[0];
  if (nach) {
    const offen = stand.ungeprueft.get(nach.eintrag.id);
    return offen === 'einfuehrung' ? einfuehrung(l, nach.eintrag) : aufgabe(l, nach.eintrag, nach.faehigkeit, offen ?? 'erste', false);
  }
  // 3. Angefangene Paarübung zu Ende bringen
  const laufend = p.paare.find((x) => stand.paarfragen(x.schluessel, lerntag).length || (letzte?.typ === 'paarschau' && letzte.daten.paar === x.schluessel));
  if (laufend) return paaraufgabe(l, laufend);
  // 4. Was nach einem Fehler oder einer Einführung wieder dran ist
  const bereit = andere(offen.filter((f) => f.phase !== 'erste' && f.ab <= pos), (f) => f.eintrag);
  if (bereit) return ausFaden(bereit);
  // 5. Fällige Wiederholungen
  const k = p.faellig.find((x) => !nah.has(x.eintrag)) ?? andere(p.faellig, (x) => x.eintrag) ?? p.faellig[0];
  if (k) return aufgabe(l, eintrag(k.eintrag), k.faehigkeit, 'wiederholung', false);
  // 6. Neues: Einträge und geöffnete Fähigkeiten gemischt
  const faehigkeitDran = p.neueFaehigkeiten.find((x) => !nah.has(x.eintrag.id)) ?? p.neueFaehigkeiten[0];
  const e = p.neu[0];
  if (e && (!faehigkeitDran || eintragZuerst(p.mischung))) return einfuehrung(l, e);
  if (faehigkeitDran) return aufgabe(l, faehigkeitDran.eintrag, faehigkeitDran.faehigkeit, 'uebung', true);
  // 7. Ausstehende Übung zu Neuem, Abstände werden kürzer
  const uebung = offen.filter((f) => f.phase === 'uebung');
  const u = andere(uebung, (f) => f.eintrag);
  if (u) return ausFaden(u);
  // 8. Verwechslungspaare
  if (p.paare[0]) return paaraufgabe(l, p.paare[0]);
  // 9. Erste freie Antworten, dann der Rest
  const erste = offen.filter((f) => f.phase === 'erste');
  const rest = andere(erste, (f) => f.eintrag) ?? andere(offen, (f) => f.eintrag) ?? offen[0];
  return rest ? ausFaden(rest) : null;
}

function einfuehrung(l: Lage, e: Eintrag): Aufgabe {
  const faehigkeit = l.inhalt.leitend(e), typ = l.inhalt.typ(l.inhalt.regel(e, faehigkeit)!.neu.einfuehrung!);
  // Wo Kontexte knapp und zum Üben da sind, verbraucht die Einführung keinen.
  return { art: 'lernen', zweck: 'einfuehrung', eintrag: e, faehigkeit, typ, kontext: ohneGrenze(l.inhalt, e) ? undefined : beispiel(l, e) };
}

const ohneGrenze = (inhalt: Inhalt, e: Eintrag): boolean => !!inhalt.regeln.ohneKontextgrenze?.includes(e.art);

/** Beispiel zur Einführung: am besten eines, in dem nur der neue Eintrag unbekannt ist. */
export function beispiel(l: Lage, e: Eintrag): Kontextstelle | undefined {
  const alle = l.inhalt.kontexteVon(e.id).map((k) => stelle(l, k, e, false)).filter((x): x is Kontextstelle => !!x);
  alle.sort((a, b) => a.zahl - b.zahl || Number(b.teil.haupt ?? false) - Number(a.teil.haupt ?? false));
  return alle[0];
}

function stelle(l: Lage, k: Eintrag, ziel: Eintrag, luecke: boolean): Kontextstelle | undefined {
  const teile = k.teile ?? [];
  const teil = teile.find((t) => t.eintrag === ziel.id && t.haupt && (!luecke || t.luecke)) ?? teile.find((t) => t.eintrag === ziel.id && (!luecke || t.luecke));
  if (!teil) return undefined;
  const unbekannt = new Map<string, Teil>();
  teile.forEach((t, i) => {
    if (t.inhaltswort && t.eintrag !== ziel.id && !(t.eintrag && l.stand.gekonnt.has(t.eintrag))) unbekannt.set(t.eintrag ?? `ohne:${t.text}:${i}`, t);
  });
  return { eintrag: k, teil, luecke, zahl: unbekannt.size, unbekannt: unbekannt.size === 1 ? [...unbekannt.values()][0] : undefined };
}

/** Kontextwahl: erlaubt nach der Regel des Fachs, dann nicht kürzlich gezeigt, dafür ausgesucht, am längsten her. Mit `rnd` irgendein erlaubter. */
export function waehleKontext(l: Lage, e: Eintrag, luecke: boolean, rnd?: () => number, braucht?: string): Kontextstelle | undefined {
  const { inhalt, stand, lerntag } = l, frei = ohneGrenze(inhalt, e);
  const hoechstens = frei ? Infinity : stand.gekonnt.has(e.id) ? (inhalt.fach.kontextregel?.hoechstensUnbekannt ?? 0) : (inhalt.regeln.unbekanntVorGekonnt ?? 0);
  const heute = new Map(stand.tag(lerntag).schritte.flatMap((x, i) => (x.typ !== 'paarschau' && x.daten.kontext ? [[x.daten.kontext, i] as const] : [])));
  const naechste = new Set(inhalt.reihe.filter((x) => !stand.eingefuehrt.has(x.id)).slice(0, NAECHSTE_IN_REIHE).map((x) => x.id));
  const bewertet = inhalt.kontexteVon(e.id)
    .filter((k) => (rnd || frei || !heute.has(k.id)) && (!braucht || dreiTexte(k, braucht)))
    .map((k) => stelle(l, k, e, luecke))
    .filter((x): x is Kontextstelle => !!x && (x.eintrag.eigen || x.zahl <= hoechstens))
    .map((x) => {
      const zuletzt = stand.kontexte.get(x.eintrag.id), u = x.unbekannt?.eintrag;
      return { x, frisch: !zuletzt || tageZwischen(zuletzt, lerntag) >= inhalt.start.kontextRuheTage, zuletzt: zuletzt ?? '', nuetzlich: !x.unbekannt || (!!u && (stand.eingefuehrt.has(u) || naechste.has(u))) };
    });
  if (rnd) return mische(bewertet, rnd)[0]?.x;
  // Heute schon Gezeigtes kommt nur noch einmal, wenn es nichts anderes gibt. Dazu zählen am ersten Tag die Beispiele der Einführung.
  const gelesen = stand.eingefuehrt.get(e.id) === lerntag ? inhalt.modul.inEinfuehrung?.(e, inhalt) : undefined;
  const schon = (k: Kontextstelle) => heute.get(k.eintrag.id) ?? (gelesen?.has(k.eintrag.id) ? -1 : -2);
  bewertet.sort((a, b) => schon(a.x) - schon(b.x) || Number(b.frisch) - Number(a.frisch) || Number(b.x.teil.haupt ?? false) - Number(a.x.teil.haupt ?? false) || (frei ? a.x.zahl - b.x.zahl : 0) || Number(b.nuetzlich) - Number(a.nuetzlich)
    || (a.zuletzt < b.zuletzt ? -1 : a.zuletzt > b.zuletzt ? 1 : a.x.eintrag.id < b.x.eintrag.id ? -1 : 1));
  return bewertet[0]?.x;
}

const dreiTexte = (k: Eintrag, feld: string): string[] | undefined => { const t = k.fachdaten?.[feld]; return Array.isArray(t) && t.length >= 3 ? (t as string[]).slice(0, 3) : undefined; };

/** Richtige Antwort neben mitgelieferten falschen: die Lücke oder die Übersetzung des Kontexts, sonst die des Eintrags. */
export const auswahltext = (inhalt: Inhalt, a: Pick<Lernaufgabe, 'eintrag' | 'faehigkeit' | 'typ' | 'kontext'>): string | undefined =>
  a.typ.falscheAus && a.kontext ? (a.typ.luecke ? a.kontext.teil.text : a.kontext.eintrag.bedeutungen?.[0]?.texte[0]) : inhalt.loesung(a.eintrag, a.faehigkeit)[0];

function typenFuer(regel: Faehigkeitsregel, s: number): string[] {
  return (regel.stufen.find((x) => x.unterS === undefined || s < x.unterS) ?? regel.stufen.at(-1)!).typen;
}

/** Baut eine Aufgabe; fehlt etwas, was der Typ braucht, kommt sein Ersatztyp. */
export function aufgabe(l: Lage, e: Eintrag, faehigkeit: string, zweck: Zweck, uebung: boolean, meide?: string, nurTypen?: string[], weiter?: { nr: number; ohneWertung: number }): Aufgabe {
  const { inhalt, stand, lerntag } = l, regel = inhalt.regel(e, faehigkeit)!, karte = stand.karten.get(kartenId(e.id, faehigkeit));
  const schritte = stand.tag(lerntag).schritte;
  const von = !uebung && !nurTypen && (zweck === 'erste' || zweck === 'wiederholung') ? regel.runde : undefined;
  if (von) {
    // Die Mischung steht für den Tag fest. Blieb eine Frage ohne Wertung, kommt sie als der nächste Typ.
    const i = (weiter?.nr ?? 1) - 1, runde = { nr: i + 1, von }, mix = mische(typenFuer(regel, karte?.s ?? 0), zufall(lerntag, e.id, faehigkeit)), rnd = zufall(lerntag, schritte.length, e.id, faehigkeit);
    const a = baueAufgabe(l, { art: 'lernen', zweck, eintrag: e, faehigkeit, runde }, mix[(i + (weiter?.ohneWertung ?? 0)) % mix.length]!, rnd);
    if (a) return a;
  }
  const verlauf = [...schritte].reverse().flatMap((x) => (x.typ === 'antwort' && x.daten.eintrag === e.id && x.daten.faehigkeit === faehigkeit ? [x.daten.typ] : []));
  const typen = nurTypen ?? (uebung ? regel.neu.uebung : zweck === 'erste' || zweck === 'pruefung' ? [regel.neu.erste] : typenFuer(regel, karte?.s ?? 0));
  const frueher = uebung ? verlauf : [...verlauf.filter((t) => typen.includes(t)), ...(karte?.typen ?? [])];
  const rnd = zufall(lerntag, schritte.length, e.id, faehigkeit);

  // Am längsten nicht dran; mehrfach genannte Typen kommen entsprechend öfter.
  const fenster = frueher.slice(0, Math.max(0, typen.length - 1));
  const rang = (t: string) => { const i = frueher.indexOf(t); return i < 0 ? Infinity : i; };
  let reihe = [...new Set(typen)].sort((a, b) => {
    const frei = (t: string) => Number(fenster.filter((x) => x === t).length < typen.filter((x) => x === t).length);
    return frei(b) - frei(a) || (rang(a) === rang(b) ? 0 : rang(b) - rang(a));
  });
  if (uebung && reihe.every((t) => !frueher.includes(t))) reihe = mische(reihe, rnd);
  const inFolge = schritte.slice(-TYP_IN_FOLGE), voll = inFolge.length === TYP_IN_FOLGE && inFolge.every((x) => x.typ === 'antwort' && x.daten.typ === (inFolge[0] as { daten: { typ?: string } }).daten.typ);
  const zuVermeiden = [meide, voll ? (inFolge[0] as { daten: { typ?: string } }).daten.typ : undefined, karte?.schwierig ? karte.letzterFehlertyp : undefined].filter((x) => x);
  reihe.sort((a, b) => Number(zuVermeiden.includes(a)) - Number(zuVermeiden.includes(b)));
  if (meide && reihe.every((t) => t === meide)) {
    const ausweich = [...new Set(regel.stufen.flatMap((s) => s.typen))].filter((t) => t !== meide && istFrei(inhalt.typ(t).art));
    reihe = [...ausweich, ...reihe];
  }

  // Bei nur einem Kontext wechseln sich Kontext und Einzelaufgabe ab.
  const abwechseln = !!frueher[0] && inhalt.kontexteVon(e.id).length === 1 && !!inhalt.hatTyp(frueher[0])?.braucht?.includes('kontext');
  const baue = (id: string) => baueAufgabe(l, { art: 'lernen', zweck, eintrag: e, faehigkeit }, id, rnd, { abwechseln });
  for (const id of reihe) { const a = baue(id); if (a) return a; }
  // Eine Wiederholung fällt nie aus: zuletzt die einfachste freie Antwort.
  const notfalls = [regel.neu.erste, ...inhalt.regeln.typen.filter((t) => t.art === 'aufdecken').map((t) => t.id)];
  for (const id of notfalls) { const a = baue(id); if (a) return a; }
  return { art: 'lernen', zweck, eintrag: e, faehigkeit, typ: { id: regel.neu.erste, art: 'tippen', sekunden: 12 } };
}

/** Eine Aufgabe dieses Typs; fehlt etwas, was er braucht, eine seines Ersatztyps. */
export function baueAufgabe(l: Lage, basis: Omit<Lernaufgabe, 'typ'>, typId: string, rnd: () => number, o: { abwechseln?: boolean; gesehen?: Set<string> } = {}): Lernaufgabe | null {
  const { inhalt, stand } = l, { eintrag: e, faehigkeit } = basis, frei = basis.zweck === 'frei', gesehen = o.gesehen ?? new Set<string>();
  if (gesehen.has(typId)) return null;
  gesehen.add(typId);
  let typ = inhalt.typ(typId);
  if (l.schalter?.ohneTippen && typ.ohneTippen) typ = inhalt.typ(typ.ohneTippen);
  const a: Lernaufgabe = { ...basis, typ }, braucht = typ.braucht ?? [], s = stand.karten.get(kartenId(e.id, faehigkeit))?.s ?? 0;
  let fehlt = braucht.includes('ton') && (!!l.schalter?.ohneTon || !inhalt.tonVon(e.id));
  if (!fehlt && braucht.includes('kontext')) {
    a.kontext = waehleKontext(l, e, typ.art === 'luecke' || !!typ.luecke, frei ? rnd : undefined, typ.falscheAus);
    fehlt = !a.kontext || (!!typ.ersatz && !!o.abwechseln);
  }
  if (!fehlt && braucht.includes('kacheln')) { a.kacheln = inhalt.modul.kacheln?.(e, faehigkeit, rnd) ?? undefined; fehlt = !a.kacheln; }
  if (!fehlt && braucht.includes('form')) { a.form = inhalt.modul.form?.(e, { inhalt, gekonnt: (id) => stand.gekonnt.has(id), bisher: stand.kontextfolge.get(kartenId(e.id, faehigkeit)) ?? [] }, rnd) ?? undefined; fehlt = !a.form; }
  if (!fehlt && typ.art === 'auswahl') { a.angebot = angebot(l, a, rnd, s) ?? undefined; fehlt = !a.angebot; }
  if (!fehlt) return a;
  return typ.ersatz ? baueAufgabe(l, basis, typ.ersatz, rnd, { ...o, gesehen }) : null;
}

/** Vier Antworten in gemischter Reihenfolge: Eintrag-IDs, bei mitgelieferten falschen Antworten Texte. */
function angebot(l: Lage, a: Lernaufgabe, rnd: () => number, s: number): string[] | null {
  const { eintrag: e, faehigkeit, typ } = a;
  if (typ.braucht?.includes('falscheTexte')) {
    const texte = typ.falscheAus ? a.kontext && dreiTexte(a.kontext.eintrag, typ.falscheAus) : dreiTexte(e, 'falscheAntworten'), richtig = auswahltext(l.inhalt, a);
    return texte && richtig ? mische([richtig, ...texte], rnd) : null;
  }
  const partner = [...l.stand.paare.values()].filter((p) => p.aktivSeit && !p.beendet && (p.a === e.id || p.b === e.id)).map((p) => (p.a === e.id ? p.b : p.a));
  const falsch = l.inhalt.falscheAntworten(e, faehigkeit, { eingefuehrt: (id) => l.stand.eingefuehrt.has(id), partner, aehnlichErlaubt: s >= 3, rnd });
  return falsch.length ? mische([e.id, ...falsch.map((x) => x.id)], rnd) : null;
}

/** Fragen, in denen genau diese beiden als Antworten stehen können und nur eine davon stimmt. */
const paarrichtungen = (inhalt: Inhalt, e: Eintrag, o: Eintrag) => inhalt.faehigkeiten(e).flatMap((f) => {
  const id = inhalt.regel(e, f.id)?.neu.uebung.find((t) => inhalt.typ(t).art === 'auswahl' && !inhalt.typ(t).braucht?.includes('falscheTexte'));
  return id && inhalt.faehigkeiten(o).some((x) => x.id === f.id) && !inhalt.gemeinsameAntwort(e, o, f.id) && !inhalt.gleicheFrage(e, o, f.id) ? [{ f: f.id, t: inhalt.typ(id) }] : [];
}).slice(0, 2);

/** Lassen sich die beiden im Vergleich üben? Nicht bei gleicher Antwort, gesperrter Beziehung oder ohne passende Auswahlfrage. */
export const paarbar = (inhalt: Inhalt, a: Eintrag, b: Eintrag): boolean =>
  a.id !== b.id && inhalt.bereichVon(a, inhalt.leitend(a)) === inhalt.bereichVon(b, inhalt.leitend(b)) && !inhalt.sperrt(a.id, b.id) && paarrichtungen(inhalt, a, b).length > 0 && paarrichtungen(inhalt, b, a).length > 0;

/** Einträge, die heute noch etwas zu tun geben: fällig, nachzuholen oder angefangen. */
export function heuteDran(l: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>): Set<string> {
  const { inhalt, stand, lerntag } = l, aus = new Set(faellige(l).map((k) => k.eintrag));
  const frei = (id: string, f: string) => !stand.ausgesetzt(id, f, lerntag) && !stand.verschoben(id, lerntag);
  const f = faeden(inhalt, stand.tag(lerntag).schritte);
  for (const x of f.values()) if (x.phase !== 'fertig' && frei(x.eintrag, x.faehigkeit)) aus.add(x.eintrag);
  for (const [id, seit] of stand.eingefuehrt) {
    const e = inhalt.eintrag(id), leit = e && inhalt.leitend(e);
    if (e && leit && !e.entfallen && seit < lerntag && inhalt.regel(e, leit) && !stand.karten.has(kartenId(id, leit)) && !f.has(kartenId(id, leit)) && frei(id, leit)) aus.add(id);
  }
  return aus;
}

/** Paarübung: Gegenüberstellung, vier Fragen in gemischter Reihenfolge, wenn möglich eine Lücke. */
function paaraufgabe(l: Lage, p: Paar): Aufgabe {
  const { inhalt, stand, lerntag } = l, fragen = stand.paarfragen(p.schluessel, lerntag);
  const gezeigt = stand.tag(lerntag).schritte.some((x) => x.typ === 'paarschau' && x.daten.paar === p.schluessel);
  if (!gezeigt) return { art: 'paarschau', paar: p };
  const beide = [inhalt.eintrag(p.a)!, inhalt.eintrag(p.b)!] as const;
  const luecke = beide.flatMap((e) => {
    const t = inhalt.regeln.typen.find((x) => x.art === 'luecke'), f = inhalt.faehigkeiten(e).find((x) => inhalt.regel(e, x.id)?.stufen.some((s) => s.typen.includes(t?.id ?? '')));
    const k = t && f && !l.schalter?.ohneTippen ? waehleKontext(l, e, true) : undefined;
    return k && !inhalt.sperrt(k.eintrag.id, e.id === p.a ? p.b : p.a) ? [{ e, f: f!.id, t: t!, k }] : [];
  })[0];
  const von = fragen[0]?.paarVon ?? PAARFRAGEN + (luecke ? 1 : 0);
  if (fragen.length >= PAARFRAGEN && luecke) return { art: 'lernen', zweck: 'paar', eintrag: luecke.e, faehigkeit: luecke.f, typ: luecke.t, kontext: luecke.k, paar: p, paarVon: von };

  const liste = mische(beide.flatMap((e) => { const r = paarrichtungen(inhalt, e, e === beide[0] ? beide[1] : beide[0]); return [0, 1].map((i) => ({ e, r: r[i % r.length]! })); }), zufall(lerntag, p.schluessel));
  const q = liste[Math.min(fragen.length, liste.length - 1)]!;
  return { art: 'lernen', zweck: 'paar', eintrag: q.e, faehigkeit: q.r.f, typ: q.r.t, angebot: mische([p.a, p.b], zufall(lerntag, p.schluessel, fragen.length)), paar: p, paarVon: von };
}
