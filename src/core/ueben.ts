import type { Inhalt } from './inhalt.ts';
import { kartenId } from './lernstand.ts';
import { liste, type Listenfilter } from './liste.ts';
import { baueAufgabe, heuteDran, type Lage, type Lernaufgabe } from './sitzung.ts';
import type { Eintrag } from './types.ts';
import { mische, zufall } from './zufall.ts';

/** Was frei geübt wird. Freies Üben ändert nichts am Lernplan. */
export interface Uebungswahl {
  filter: Listenfilter;
  /** Aufgabentypen je Fähigkeit als `uebungsart`; ohne Angabe alle. */
  typen?: ReadonlySet<string>;
  /** Auch, was heute noch drankommt: Vorher geübt, sähe die Antwort dort zu gut aus. */
  mitHeute?: boolean;
  /** Auch, was noch nicht eingeführt oder geöffnet ist. */
  mitNeu?: boolean;
}

export const uebungsart = (faehigkeit: string, typ: string): string => `${faehigkeit}|${typ}`;

/** Alle Aufgabentypen eines Fachs, geordnet nach Fähigkeit. */
export function uebungsarten(inhalt: Inhalt): { faehigkeit: string; typen: string[] }[] {
  const je = new Map<string, Set<string>>();
  for (const r of inhalt.regeln.faehigkeiten) {
    const s = je.get(r.faehigkeit) ?? new Set<string>();
    for (const t of [...r.neu.uebung, r.neu.erste, ...r.stufen.flatMap((x) => x.typen)]) s.add(t);
    je.set(r.faehigkeit, s);
  }
  return [...je].map(([faehigkeit, typen]) => ({ faehigkeit, typen: [...typen] }));
}

export interface Uebungsstoff {
  eintraege: Eintrag[];
  /** Wie viele der gewählten heute noch dran sind und wie viele noch neu. */
  heute: number;
  neu: number;
}

export function uebungsstoff(l: Lage, w: Uebungswahl, gemeldet?: ReadonlySet<string>): Uebungsstoff {
  const { inhalt, stand, lerntag } = l, dran = heuteDran(l), aus: Uebungsstoff = { eintraege: [], heute: 0, neu: 0 };
  for (const { e } of liste(inhalt, stand, lerntag, w.filter, gemeldet)) {
    // Ausgesetztes nur, wenn ausdrücklich danach gefragt ist
    if (w.filter.zustand !== 'ausgesetzt' && stand.ausgesetzt(e.id, undefined, lerntag)) continue;
    const neu = !stand.eingefuehrt.has(e.id), heute = dran.has(e.id);
    if (neu) aus.neu++;
    if (heute) aus.heute++;
    if ((!neu || w.mitNeu) && (!heute || w.mitHeute)) aus.eintraege.push(e);
  }
  return aus;
}

/** Aufgaben für eine Runde. Kein Eintrag kommt ein zweites Mal, bevor alle einmal dran waren. */
export function uebungsrunde(l: Lage, w: Uebungswahl, eintraege: readonly Eintrag[], anzahl: number, saat: string): Lernaufgabe[] {
  const { inhalt, stand, lerntag } = l, rnd = zufall(saat), aus: Lernaufgabe[] = [];
  const offen = mische(eintraege, rnd).map((e) => {
    const wege = inhalt.faehigkeiten(e).flatMap((f) => {
      const regel = inhalt.regel(e, f.id), auf = f.id === inhalt.leitend(e) || stand.gekonnt.has(e.id) || stand.karten.has(kartenId(e.id, f.id));
      if (!regel || (!auf && !w.mitNeu) || (w.filter.zustand !== 'ausgesetzt' && stand.ausgesetzt(e.id, f.id, lerntag))) return [];
      const alle = new Set([...regel.neu.uebung, regel.neu.erste, ...regel.stufen.flatMap((s) => s.typen)]);
      return [...alle].filter((t) => !w.typen || w.typen.has(uebungsart(f.id, t))).map((t) => ({ f: f.id, t, alle }));
    });
    return { e, wege: mische(wege, rnd), da: new Set<string>() };
  });
  for (let reihe = offen; reihe.length && aus.length < anzahl; reihe = reihe.filter((x) => x.wege.length)) {
    for (const x of reihe) {
      while (x.wege.length) {
        const { f, t, alle } = x.wege.pop()!, a = baueAufgabe(l, { art: 'lernen', zweck: 'frei', eintrag: x.e, faehigkeit: f }, t, rnd);
        // Der Ersatz für etwas Fehlendes darf nichts sein, was selbst zur Wahl stand
        const k = a && uebungsart(f, a.typ.id);
        if (!a || !k || x.da.has(k) || (a.typ.id !== t && a.typ.id !== inhalt.typ(t).ohneTippen && alle.has(a.typ.id))) continue;
        x.da.add(k);
        aus.push(a);
        break;
      }
      if (aus.length >= anzahl) break;
    }
  }
  return aus;
}

/** Dieselben Fragen noch einmal, neu gemischt. */
export function nochmal(l: Lage, aufgaben: readonly Lernaufgabe[], saat: string): Lernaufgabe[] {
  const rnd = zufall(saat);
  return mische(aufgaben, rnd).map((a) => baueAufgabe(l, { art: 'lernen', zweck: 'frei', eintrag: l.inhalt.eintrag(a.eintrag.id) ?? a.eintrag, faehigkeit: a.faehigkeit }, a.typ.id, rnd) ?? a);
}
