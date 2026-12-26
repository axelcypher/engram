import { type Lage, mengen, plane, wartende } from './sitzung.ts';
import type { Inhalt } from './inhalt.ts';
import type { Lernstand } from './lernstand.ts';
import { kartenId, PAARFRAGEN } from './lernstand.ts';

/** Median der eigenen Dauer je Aufgabentyp, sonst der Startwert. In Sekunden. */
export function dauer(inhalt: Inhalt, stand: Lernstand, typ: string): number {
  const d = stand.dauern.get(typ);
  if (!d || d.length < 5) return inhalt.typ(typ).sekunden;
  return [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)]! / 1000;
}

/** Geschätzte Minuten für alles, was heute noch ansteht. */
export function restminuten(l: Lage): number {
  const p = plane(l), d = (t: string) => dauer(l.inhalt, l.stand, t);
  let s = 0;
  const erste = (art: string, f: string) => { const r = l.inhalt.regeln.faehigkeiten.find((x) => x.art === art && x.faehigkeit === f); return r ? { uebung: d(r.neu.uebung[0] ?? r.neu.erste), erste: d(r.neu.erste), zeigen: r.neu.einfuehrung ? d(r.neu.einfuehrung) : 0 } : { uebung: 0, erste: 0, zeigen: 0 }; };
  for (const k of p.faellig) {
    const e = l.inhalt.eintrag(k.eintrag)!, stufen = l.inhalt.regel(e, k.faehigkeit)?.stufen ?? [];
    const typen = (stufen.find((x) => x.unterS === undefined || k.s < x.unterS) ?? stufen.at(-1))?.typen ?? [];
    s += typen.reduce((n, t) => n + d(t), 0) / Math.max(1, typen.length);
  }
  for (const e of p.neu) { const x = erste(e.art, l.inhalt.leitend(e)); s += x.zeigen + x.uebung + x.erste; }
  for (const w of p.neueFaehigkeiten) { const x = erste(w.eintrag.art, w.faehigkeit); s += x.uebung + x.erste; }
  for (const w of p.nachholen) s += erste(w.eintrag.art, w.faehigkeit).erste;
  for (const f of p.faeden) { const x = erste(l.inhalt.eintrag(f.eintrag)!.art, f.faehigkeit); s += f.phase === 'uebung' || f.phase === 'nachfehler' ? x.uebung + x.erste : x.erste; }
  s += p.paare.length * 40;
  return s / 60;
}

/** Zahl der Aufgaben, die heute noch kommen, wenn alles auf Anhieb stimmt. */
export function restaufgaben(l: Lage): number {
  const p = plane(l), offen = { einfuehrung: 3, uebung: 2, erste: 1, nachfehler: 2, frei: 1, pruefung: 1, fertig: 0 };
  let n = p.faellig.length + p.nachholen.length + p.neu.length * 3 + p.neueFaehigkeiten.length * 2;
  for (const f of p.faeden) if (!l.stand.ausgesetzt(f.eintrag, f.faehigkeit, l.lerntag)) n += offen[f.phase];
  for (const x of p.paare) {
    const fragen = l.stand.paarfragen(x.schluessel, l.lerntag), gezeigt = l.stand.tag(l.lerntag).schritte.some((s) => s.typ === 'paarschau' && s.daten.paar === x.schluessel);
    n += (fragen[0]?.paarVon ?? PAARFRAGEN) - fragen.length + (gezeigt ? 0 : 1);
  }
  return n;
}

export interface Fachziel {
  fach: string;
  /** Schätzung vom Beginn des Lerntags; bleibt den Tag über stehen. */
  geschaetzt: number;
  /** Eigenes Zeitziel als Nebenfach. */
  ziel: number;
  pausiert?: boolean;
}

/** Teilt das Tagesziel auf: Nebenfächer bekommen höchstens ihr Ziel, das Hauptfach den Rest, mindestens die Hälfte. */
export function teileAuf(tagesziel: number, fragen: number, hauptfach: string, faecher: Fachziel[], hauptMindestens = 0.5): Map<string, { minuten: number; fragen: number }> {
  const aktiv = faecher.filter((f) => !f.pausiert), aus = new Map<string, number>();
  let neben = 0;
  for (const f of aktiv) if (f.fach !== hauptfach) { const m = Math.min(f.ziel, f.geschaetzt); aus.set(f.fach, m); neben += m; }
  if (aktiv.some((f) => f.fach === hauptfach)) aus.set(hauptfach, Math.max(tagesziel - neben, tagesziel * hauptMindestens));
  const summe = [...aus.values()].reduce((a, b) => a + b, 0) || 1;
  return new Map([...aus].map(([f, m]) => [f, { minuten: m, fragen: Math.round((fragen * m) / summe) }]));
}

/** Wartende Fähigkeiten, für Anzeige und Umschaltung der Mengen. */
export const warteliste = (l: Lage): number => wartende(l).length;
export { kartenId, mengen };
