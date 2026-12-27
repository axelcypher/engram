import { inSchleife } from './bereiche.ts';
import type { Inhalt } from './inhalt.ts';
import { kartenId, type Lernstand, type Paar, PAARFRAGEN } from './lernstand.ts';
import { faellige, inUebung, type Lage, type Lernaufgabe } from './sitzung.ts';
import type { Pruefung } from './pruefung.ts';
import type { AntwortDaten, Aufgabentyp, Eintrag, Schleifenregel } from './types.ts';
import { mische, zufall } from './zufall.ts';

/**
 * Lernen in einer Schleife ohne Ende: Gefragt wird, was am wenigsten sitzt, und die nächste Lektion kommt, wenn die alte
 * sitzt. Wie beim Tagesplan folgt die nächste Aufgabe allein aus Protokoll und Inhalt.
 */

/** Was die Schleife über einen Eintrag weiß. Folgt aus dem Protokoll. */
export interface Serie {
  /** Richtige Antworten in Folge. */
  n: number;
  /** Gab es seit der Einführung schon einen Fehler? */
  fehler: boolean;
  /** Nummer der letzten Frage danach, 0 ohne. */
  zuletzt: number;
  /** Nummer der falschen Antwort, nach der er noch nicht wieder dran war. */
  falschBei?: number;
  gehoert: boolean;
}
export interface Schleifenstand {
  /** Zahl der Fragen bisher. */
  nr: number;
  je: Map<string, Serie>;
  /** Wann welches Wort zuletzt gezeigt wurde. */
  worte: Map<string, number>;
  /** Fragen seit dem letzten Wort. */
  seitWort: number;
}
export const leereSchleife = (): Schleifenstand => ({ nr: 0, je: new Map(), worte: new Map(), seitWort: 0 });
/** Eine Kopie, an der sich üben lässt, ohne den Lernstand zu berühren. */
export const abschrift = (s: Schleifenstand): Schleifenstand => ({ ...s, je: new Map(s.je), worte: new Map(s.worte) });
const LEER: Serie = { n: 0, fehler: false, zuletzt: 0, gehoert: false };
export const serie = (s: Schleifenstand, id: string): Serie => s.je.get(id) ?? LEER;

/** Schreibt den Stand mit einer Antwort fort und nennt die Einträge, nach denen sie gefragt hat. */
export function zaehle(s: Schleifenstand, a: AntwortDaten, r: Schleifenregel): { eintrag: string; richtig: boolean }[] {
  s.nr++;
  const setze = (id: string, w: Partial<Serie>) => s.je.set(id, { ...serie(s, id), ...w });
  if (a.typ === r.typen.hoeren) { setze(a.eintrag, { gehoert: true }); return []; }
  const wort = a.typ === r.typen.wort, gefragt = Array.isArray(a.einzeln) ? a.einzeln.filter((x) => typeof x?.eintrag === 'string') : (wort ? [] : [{ eintrag: a.eintrag, richtig: a.ergebnis === 'richtig' }]);
  if (wort) { s.worte.set(a.eintrag, s.nr); s.seitWort = 0; } else s.seitWort++;
  for (const { eintrag, richtig } of gefragt) {
    const alt = serie(s, eintrag);
    setze(eintrag, richtig ? { n: alt.n + 1, zuletzt: s.nr, falschBei: undefined } : { n: 0, fehler: true, zuletzt: s.nr, falschBei: s.nr });
  }
  return gefragt;
}

// --- Aufbau -----------------------------------------------------------------

interface Aufbau {
  lektionen: Eintrag[];
  lektionVon: Map<string, Eintrag>;
  /** Lesbare Wörter mit den Einträgen, aus denen sie bestehen. */
  worte: { wort: Eintrag; aus: string[]; lektion: string }[];
  nachTitel: Map<string, Eintrag>;
}
const aufbauten = new WeakMap<Eintrag[], Map<string, Aufbau>>();
const feld = <T>(e: Eintrag, name: string): T | undefined => e.fachdaten?.[name] as T | undefined;

/** Gruppen in der Reihenfolge ihrer Lektionen. */
export const gruppen = (inhalt: Inhalt): string[] => [...new Set(inhalt.schleifenreihe.map((e) => feld<string>(e, inhalt.schleife!.gruppe) ?? ''))];
export const gruppeVon = (inhalt: Inhalt, e: Eintrag): string => feld<string>(e, inhalt.schleife!.gruppe) ?? '';
export const nurImWort = (inhalt: Inhalt, e: Eintrag): boolean => !!feld(e, inhalt.schleife!.nurImWort);

/** Lektionen, Einträge und Wörter einer Gruppe. Entfallenes fehlt. */
export function aufbau(inhalt: Inhalt, gruppe: string): Aufbau {
  let je = aufbauten.get(inhalt.schleifenreihe);
  if (!je) aufbauten.set(inhalt.schleifenreihe, (je = new Map()));
  let a = je.get(gruppe);
  if (a) return a;
  const r = inhalt.schleife!, nachTitel = new Map(inhalt.schleifenreihe.filter((e) => gruppeVon(inhalt, e) === gruppe).map((e) => [e.titel ?? '', e]));
  const lektionen = [...inhalt.eintraege.values()].filter((e) => e.art === r.lektionsart && !e.entfallen && gruppeVon(inhalt, e) === gruppe).sort((x, y) => (x.position ?? 1e9) - (y.position ?? 1e9));
  a = { lektionen, lektionVon: new Map(), worte: [], nachTitel };
  for (const l of lektionen) {
    for (const id of feld<string[]>(l, r.mitglieder) ?? []) a.lektionVon.set(id, l);
    for (const id of feld<string[]>(l, r.woerter) ?? []) {
      const wort = inhalt.eintrag(id), aus = wort && !wort.entfallen ? inhalt.modul.schleife?.zerlege(wort, nachTitel) : undefined;
      if (wort && aus?.length) a.worte.push({ wort, aus, lektion: l.id });
    }
  }
  je.set(gruppe, a);
  return a;
}

/** Der Aufbau der Gruppe, zu der dieses Wort gehört. */
export const aufbauMit = (inhalt: Inhalt, wort: Eintrag): Aufbau => aufbau(inhalt, gruppen(inhalt).find((g) => aufbau(inhalt, g).worte.some((x) => x.wort.id === wort.id)) ?? '');

/** Einträge einer Lektion in ihrer Reihenfolge, ohne entfallene. */
export const mitglieder = (inhalt: Inhalt, lektion: Eintrag): Eintrag[] =>
  (feld<string[]>(lektion, inhalt.schleife!.mitglieder) ?? []).flatMap((id) => { const e = inhalt.eintrag(id); return e && !e.entfallen ? [e] : []; });

/** Klingen beide gleich? Dann ist beim Lesen keiner die falsche Antwort des anderen. */
export const gleicherLaut = (inhalt: Inhalt, a: Eintrag, b: Eintrag): boolean => { const f = inhalt.schleife!.faehigkeit; return inhalt.loesung(a, f)[0] === inhalt.loesung(b, f)[0]; };

// --- Stand --------------------------------------------------------------------

export type Schleifenzustand = 'neu' | 'arbeit' | 'sitzt' | 'gekonnt';
export function schleifenzustand(inhalt: Inhalt, stand: Lernstand, id: string): Schleifenzustand {
  if (!stand.eingefuehrt.has(id)) return 'neu';
  return serie(stand.schleife, id).n < inhalt.schleife!.sitztAb ? 'arbeit' : stand.gekonnt.has(id) ? 'gekonnt' : 'sitzt';
}

/** Einträge, die eine Lektion noch offen halten. Hat einer einmal gesessen, öffnet ein späterer Fehler sie nicht wieder. */
export function offenIn(l: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>, lektion: Eintrag): Eintrag[] {
  const { inhalt, stand, lerntag } = l, { worte } = aufbau(inhalt, gruppeVon(inhalt, lektion)), alle = mitglieder(inhalt, lektion), hier = new Set(alle.map((e) => e.id));
  const lesbar = (id: string) => stand.eingefuehrt.has(id) || (hier.has(id) && !stand.ausgesetzt(id, undefined, lerntag));
  return alle.filter((e) => !stand.karten.has(kartenId(e.id, inhalt.schleife!.faehigkeit)) && !stand.ausgesetzt(e.id, undefined, lerntag)
    // Ohne ein Wort, das ihn enthält, gäbe es keine Frage danach
    && (!nurImWort(inhalt, e) || worte.some((w) => w.aus.includes(e.id) && w.aus.every(lesbar))));
}
/** Die Lektion, mit der es weitergeht. Ohne eine sitzt schon alles. */
export const naechsteLektion = (l: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>, gruppe: string): Eintrag | undefined => aufbau(l.inhalt, gruppe).lektionen.find((x) => offenIn(l, x).length > 0);

/** Fällige Wiederholungen einer Gruppe. `l` ist die Sicht auf den Bereich. */
export const faelligIn = (l: Lage, gruppe: string) => faellige(l).filter((k) => gruppeVon(l.inhalt, l.inhalt.eintrag(k.eintrag)!) === gruppe);

/** Sitzt schon alles, womit man anfängt? Bis dahin steht der Bereich auf „Heute“ oben. */
export function grundlageSitzt(l: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>): boolean {
  const r = l.inhalt.schleife!, erste = gruppen(l.inhalt)[0];
  return erste === undefined || aufbau(l.inhalt, erste).lektionen.every((x) => feld(x, r.abschnitt) !== r.grundlage || !offenIn(l, x).length);
}

/** Was die Einstufung fragt: alles noch nicht Eingeführte, erst die Grundlage, dann der Rest. Mit `lektion` nur diese. */
export function einstufung(l: Pick<Lage, 'inhalt' | 'stand' | 'lerntag'>, gruppe: string, lektion?: string): { grundlage: Eintrag[]; rest: Eintrag[] } {
  const { inhalt, stand, lerntag } = l, r = inhalt.schleife!, aus = { grundlage: [] as Eintrag[], rest: [] as Eintrag[] };
  for (const x of aufbau(inhalt, gruppe).lektionen) if (!lektion || x.id === lektion) {
    aus[lektion || feld(x, r.abschnitt) === r.grundlage ? 'grundlage' : 'rest'].push(...mitglieder(inhalt, x).filter((e) => !stand.eingefuehrt.has(e.id) && !nurImWort(inhalt, e) && !stand.ausgesetzt(e.id, undefined, lerntag)));
  }
  return aus;
}

// --- Die nächste Aufgabe --------------------------------------------------------

/** `fuer`: Eintrag, der sich allein nicht fragen lässt und deshalb mit diesem Wort gefragt wird. */
export interface Wortaufgabe { art: 'wort'; wort: Eintrag; typ: Aufgabentyp; fuer?: string }
export type Schleifenaufgabe = Lernaufgabe | Wortaufgabe
  | { art: 'paarschau'; paar: Paar }
  /** Erklärung, bevor die ersten neuen Einträge einer Lektion kommen. */
  | { art: 'lektion'; lektion: Eintrag }
  | { art: 'geschafft'; lektion: Eintrag; naechste?: Eintrag };

export interface Schleifenwahl {
  gruppe: string;
  /** Lektion, an der gerade gelernt wird. Sitzt sie, kommt der Abschluss. */
  lektion?: string;
  /** Lektionen, deren Erklärung in dieser Sitzung schon zu sehen war. */
  erklaert?: ReadonlySet<string>;
  /** Nur üben, auch was schon sitzt: eine Lektion, alles oder nur Wörter. */
  nur?: { lektion?: string; woerter?: boolean };
}

const KOMMT_WIEDER = 2, WENIGE = 3;

/** `l` ist die Sicht auf den Bereich. `schleife`: anderer Stand als der aus dem Protokoll, fürs freie Üben. */
export function naechsteInSchleife(l: Lage, w: Schleifenwahl, s: Schleifenstand = l.stand.schleife, zuletzt?: string): Schleifenaufgabe | null {
  const { inhalt, stand, lerntag } = l, r = inSchleife(inhalt);
  if (!r) return null;
  const { worte, lektionVon } = aufbau(inhalt, w.gruppe), schritte = stand.tag(lerntag).schritte, letzter = schritte.at(-1), rnd = zufall(lerntag, s.nr, schritte.length, w.gruppe);
  const letzterEintrag = zuletzt ?? (letzter && letzter.typ !== 'paarschau' ? letzter.daten.eintrag : undefined);
  const frei = (id: string) => stand.eingefuehrt.has(id) && !stand.ausgesetzt(id, undefined, lerntag);
  const zeichen = inhalt.schleifenreihe.filter((e) => gruppeVon(inhalt, e) === w.gruppe && frei(e.id));
  const lesbar = worte.filter((x) => x.aus.every((id) => stand.eingefuehrt.has(id)));

  /** Wort mit diesem Eintrag oder irgendeins: aus der Lektion zuerst, dann das am längsten nicht gezeigte. */
  const wort = (mit?: string, lektion?: string): Wortaufgabe | null => {
    const passt = mische(lesbar.filter((x) => (!mit || x.aus.includes(mit)) && (!w.nur?.lektion || !!mit || x.lektion === w.nur.lektion)), rnd);
    const wann = (x: (typeof worte)[number]) => s.worte.get(x.wort.id) ?? 0;
    passt.sort((a, b) => Number(b.lektion === lektion) - Number(a.lektion === lektion) || wann(a) - wann(b));
    const x = passt.find((y) => y.wort.id !== letzterEintrag) ?? passt[0];
    return x ? { art: 'wort', wort: x.wort, typ: tippbar(l, r.typen.wort), ...(mit && { fuer: mit }) } : null;
  };
  const frage = (e: Eintrag): Schleifenaufgabe | null => (nurImWort(inhalt, e) ? wort(e.id, lektionVon.get(e.id)?.id) : { art: 'lernen', zweck: 'schleife', eintrag: e, faehigkeit: r.faehigkeit, typ: tippbar(l, r.typen.tippen) });
  /** Was falsch war, kommt nach zwei oder drei anderen Fragen wieder. */
  const reif = (e: Eintrag) => { const x = serie(s, e.id); return x.falschBei === undefined || s.nr - x.falschBei >= KOMMT_WIEDER + Math.floor(zufall(e.id, x.falschBei)() * 2); };
  /** Zufällig eins von denen, die am wenigsten sitzen. */
  const waehle = (aus: Eintrag[]): Schleifenaufgabe | null => {
    const moeglich = aus.filter((e) => !nurImWort(inhalt, e) || lesbar.some((x) => x.aus.includes(e.id)));
    const andere = moeglich.filter((e) => e.id !== letzterEintrag), dran = andere.filter(reif);
    const liste = dran.length ? dran : andere.length ? andere : moeglich;
    const unsicher = [...liste].sort((a, b) => serie(s, a.id).n - serie(s, b.id).n || serie(s, a.id).zuletzt - serie(s, b.id).zuletzt).slice(0, r.auswahl);
    // Fehlen nur noch wenige, kommen sie öfter dran als das, was schon sitzt
    const fehlt = unsicher.filter((e) => serie(s, e.id).n < r.sitztAb), e = mische(fehlt.length && fehlt.length < WENIGE && rnd() < 2 / 3 ? fehlt : unsicher, rnd)[0];
    return e ? frage(e) : null;
  };
  const zurueck = (aus: Eintrag[]) => aus.filter((e) => serie(s, e.id).falschBei !== undefined && reif(e) && e.id !== letzterEintrag).sort((a, b) => serie(s, a.id).falschBei! - serie(s, b.id).falschBei!);
  const wortDran = s.seitWort >= r.wortNach;

  if (w.nur) {
    if (w.nur.woerter) return wort();
    const hier = w.nur.lektion ? zeichen.filter((e) => lektionVon.get(e.id)?.id === w.nur!.lektion) : zeichen;
    for (const e of zurueck(hier)) { const a = frage(e); if (a) return a; }
    return (wortDran ? wort() : null) ?? waehle(hier) ?? wort();
  }

  // 1. Angefangene Paarübung zu Ende bringen
  const paare = [...stand.paare.values()].filter((p) => gruppeVon(inhalt, inhalt.eintrag(p.a) ?? { id: '', art: '' }) === w.gruppe && inUebung(l, p));
  const gestellt = (p: Paar) => stand.paarfragen(p.schluessel, lerntag), gezeigt = new Set(schritte.flatMap((x) => (x.typ === 'paarschau' ? [x.daten.paar] : [])));
  const laufend = paare.find((p) => gezeigt.has(p.schluessel) && gestellt(p).length < PAARFRAGEN);
  if (laufend) return paarfrage(l, r, laufend, gestellt(laufend).length);
  // 2. Alles in der Lektion sitzt
  const lektion = w.lektion ? inhalt.eintrag(w.lektion) : undefined, offen = lektion ? offenIn(l, lektion) : [];
  if (lektion && !offen.length) return { art: 'geschafft', lektion, naechste: naechsteLektion(l, w.gruppe) };
  // 3. Was eben falsch war
  for (const e of zurueck(zeichen)) { const a = frage(e); if (a) return a; }
  // 4. Fällige Wiederholungen
  const faellig = faelligIn(l, w.gruppe).map((k) => inhalt.eintrag(k.eintrag)!);
  for (const e of [...faellig.filter((x) => x.id !== letzterEintrag), ...faellig]) { const a = frage(e); if (a) return a; }
  // 5. Verwechslungspaare
  const paar = gezeigt.size < inhalt.start.paareTag ? paare.find((p) => !gezeigt.has(p.schluessel)) : undefined;
  if (paar) return { art: 'paarschau', paar };
  // 6. Neues der Lektion, höchstens so viel auf einmal; dann jedes einmal nach Gehör
  if (lektion) {
    const inArbeit = offen.filter((e) => stand.eingefuehrt.has(e.id)), neu = offen.filter((e) => !stand.eingefuehrt.has(e.id));
    const unberuehrt = inArbeit.every((e) => { const x = serie(s, e.id); return !x.zuletzt && !x.gehoert; });
    if (neu[0] && inArbeit.length < r.neuAufEinmal && unberuehrt) {
      return inArbeit.length || w.erklaert?.has(lektion.id) ? { art: 'lernen', zweck: 'einfuehrung', eintrag: neu[0], faehigkeit: r.faehigkeit, typ: inhalt.typ(r.typen.zeigen) } : { art: 'lektion', lektion };
    }
    if (!l.schalter?.ohneTon) {
      const h = mische(inArbeit.filter((e) => { const x = serie(s, e.id); return !x.gehoert && !x.zuletzt && inhalt.tonVon(e.id); }), zufall(lerntag, lektion.id)).filter((e, _, alle) => alle.length === 1 || e.id !== letzterEintrag)[0];
      const a = h && hoerfrage(l, r, h);
      if (a) return a;
    }
  }
  // 7. Die Schleife
  return (wortDran ? wort(undefined, lektion?.id) : null) ?? waehle(zeichen) ?? wort(undefined, lektion?.id);
}

/** Mit „Ohne Tippen“ der Typ zum Aufdecken. */
export function tippbar(l: Lage, id: string): Aufgabentyp {
  const t = l.inhalt.typ(id);
  return l.schalter?.ohneTippen && t.ohneTippen ? { ...t, art: 'aufdecken' } : t;
}

/** Ton und vier Einträge derselben Gruppe: erst ähnliche, die schon bekannt sind, dann die der Lektion. Nie einer mit gleichem Laut. */
function hoerfrage(l: Lage, r: Schleifenregel, e: Eintrag, nur?: string[]): Lernaufgabe | undefined {
  const { inhalt, stand } = l, rnd = zufall(l.lerntag, stand.schleife.nr, e.id), basis = { art: 'lernen', zweck: 'schleife', eintrag: e, faehigkeit: r.faehigkeit, typ: inhalt.typ(r.typen.hoeren) } as const;
  if (nur) return { ...basis, angebot: mische(nur, rnd) };
  const gruppe = gruppeVon(inhalt, e), { lektionVon } = aufbau(inhalt, gruppe), nahe = inhalt.verwechselbar(e.id), lektion = lektionVon.get(e.id);
  const rang = (x: Eintrag) => { const da = stand.eingefuehrt.has(x.id); return nahe.has(x.id) && da ? 0 : lektionVon.get(x.id) === lektion ? 1 : da ? 2 : nahe.has(x.id) ? 3 : 4; };
  const moeglich = mische(inhalt.schleifenreihe.filter((x) => x.id !== e.id && gruppeVon(inhalt, x) === gruppe && !nurImWort(inhalt, x) && !gleicherLaut(inhalt, x, e)), rnd).sort((a, b) => rang(a) - rang(b));
  const falsch: Eintrag[] = [];
  for (const x of moeglich) if (falsch.length < 3 && !falsch.some((y) => gleicherLaut(inhalt, x, y))) falsch.push(x);
  return falsch.length ? { ...basis, angebot: mische([e.id, ...falsch.map((x) => x.id)], rnd) } : undefined;
}

/** Vier Fragen zu zwei Einträgen: je einmal tippen und einmal nach Gehör, gemischt. */
function paarfrage(l: Lage, r: Schleifenregel, p: Paar, nr: number): Schleifenaufgabe {
  const { inhalt } = l, liste = mische([p.a, p.b].flatMap((id) => [{ id, hoeren: false }, { id, hoeren: true }]), zufall(l.lerntag, p.schluessel)), x = liste[nr]!, e = inhalt.eintrag(x.id)!;
  const a = x.hoeren && !l.schalter?.ohneTon && inhalt.tonVon(e.id) ? hoerfrage(l, r, e, [p.a, p.b])! : { art: 'lernen', eintrag: e, faehigkeit: r.faehigkeit, typ: tippbar(l, r.typen.tippen) } as const;
  return { ...a, zweck: 'paar', paar: p, paarVon: PAARFRAGEN };
}

/** Prüft eine getippte Lesung. Bei einem Wort steht dabei, woran es lag. */
export const pruefeInSchleife = (l: Lage, a: Lernaufgabe | Wortaufgabe, eingabe: string): Pruefung & { abweichend?: string[]; stellen?: number[] } => {
  const { inhalt, stand } = l;
  if (a.art === 'wort') return inhalt.modul.schleife!.pruefeWort(eingabe, a.wort, aufbauMit(inhalt, a.wort).nachTitel);
  return inhalt.pruefregel(a.eintrag, a.faehigkeit).pruefe(eingabe, inhalt.soll(a.eintrag, a.faehigkeit, (id) => (stand.eingefuehrt.has(id) ? 0 : 1)));
};

/** Ergebnis eines ganzen Worts: Richtig zählt nur für das, was sich allein nicht fragen lässt, falsch für das, woran es lag. */
export function wortantwort(inhalt: Inhalt, a: Wortaufgabe, w: { eingabe: string; richtig: boolean; leer?: boolean; abweichend: string[]; dauerMs: number }): AntwortDaten {
  const r = inhalt.schleife!, gruppe = gruppen(inhalt).find((g) => aufbau(inhalt, g).worte.some((x) => x.wort.id === a.wort.id)), aus = gruppe === undefined ? [] : aufbau(inhalt, gruppe).worte.find((x) => x.wort.id === a.wort.id)!.aus;
  const nurHier = [...new Set(aus)].filter((id) => nurImWort(inhalt, inhalt.eintrag(id)!));
  // „Weiß nicht“ gilt für alles, was nur dieses Wort fragen kann, ein Fehler immer für das, wonach gefragt war
  const falsch = new Set([...w.abweichend, ...(w.leer ? nurHier : []), ...(a.fuer ? [a.fuer] : [])]);
  const einzeln = w.richtig ? nurHier.map((eintrag) => ({ eintrag, richtig: true })) : [...falsch].map((eintrag) => ({ eintrag, richtig: false }));
  return { fach: inhalt.fach.id, eintrag: a.wort.id, faehigkeit: r.faehigkeit, typ: a.typ.id, grundart: a.typ.art, eingaben: [w.eingabe], ergebnis: w.richtig ? 'richtig' : w.leer ? 'leer' : 'falsch', modus: 'schleife', einzeln, dauerMs: Math.round(w.dauerMs) };
}
