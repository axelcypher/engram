import { sicht } from './bereiche.ts';
import type { Inhalt } from './inhalt.ts';
import { kartenId } from './lernstand.ts';
import { liste, type Listenfilter } from './liste.ts';
import { baueAufgabe, heuteDran, type Kontextstelle, type Lage, type Lernaufgabe, plane } from './sitzung.ts';
import type { Aufgabentyp, Eintrag } from './types.ts';
import { mische, zufall } from './zufall.ts';

/** Was frei geübt wird. Freies Üben ändert nichts am Lernplan. */
export interface Uebungswahl {
  filter: Listenfilter;
  /** Aufgabentypen je Fähigkeit als `uebungsart`; ohne Angabe alle. */
  typen?: ReadonlySet<string>;
  /** Auch, was heute noch drankommt: Vorher geübt, sähe die Antwort dort zu gut aus. */
  mitHeute?: boolean;
  /** Auch, was noch nie dran war: neue Einträge und neue Fähigkeiten. */
  mitNeu?: boolean;
}

/** So oft kommt ein Eintrag höchstens in einer Runde vor. */
const JE_EINTRAG = 3;
/** Wo eine Art eigene Übungssätze hat, trägt ein Eintrag mehr Fragen, jede mit einem anderen Satz oder Wort. */
const JE_EINTRAG_MIT_SAETZEN = 10;

export const uebungsart = (faehigkeit: string, typ: string): string => `${faehigkeit}|${typ}`;

/** Alle Aufgabentypen eines Fachs, geordnet nach Fähigkeit. */
export function uebungsarten(inhalt: Inhalt): { faehigkeit: string; typen: string[] }[] {
  const je = new Map<string, Set<string>>();
  const gibt = new Set(inhalt.fach.arten.flatMap((a) => a.faehigkeiten.map((f) => `${a.art}|${f.id}`)));
  for (const r of inhalt.regeln.faehigkeiten) {
    if (!gibt.has(`${r.art}|${r.faehigkeit}`)) continue;
    const s = je.get(r.faehigkeit) ?? new Set<string>();
    for (const t of [...r.neu.uebung, r.neu.erste, ...r.stufen.flatMap((x) => x.typen)]) s.add(t);
    je.set(r.faehigkeit, s);
  }
  return [...je].map(([faehigkeit, typen]) => ({ faehigkeit, typen: [...typen] }));
}

export interface Uebungsstoff {
  eintraege: Eintrag[];
  /** Ohne das, was erst auf Wunsch dazukommt. */
  basis: number;
  /** Wie viele der gewählten heute noch dran sind und wie viele ganz oder in einer Richtung noch neu. */
  heute: number;
  neu: number;
}

/** War diese Fähigkeit schon dran? Eine neue vorweg zu üben, schönte ihre erste Bewertung. */
const geuebt = ({ inhalt, stand }: Lage, e: Eintrag, f: string): boolean => stand.karten.has(kartenId(e.id, f)) || (f === inhalt.leitend(e) && stand.eingefuehrt.has(e.id));

export function uebungsstoff(ganz: Lage, w: Uebungswahl, gemeldet?: ReadonlySet<string>): Uebungsstoff {
  const l = sicht(ganz, w.filter.bereich);
  const { inhalt, stand, lerntag } = l, dran = heuteDran(l), aus: Uebungsstoff = { eintraege: [], basis: 0, heute: 0, neu: 0 };
  for (const p of plane(l).paare) for (const id of [p.a, p.b]) if (stand.eingefuehrt.has(id)) dran.add(id);
  for (const { e } of liste(inhalt, stand, lerntag, w.filter, gemeldet)) {
    // Ausgesetztes nur, wenn ausdrücklich danach gefragt ist
    if (w.filter.zustand !== 'ausgesetzt' && stand.ausgesetzt(e.id, undefined, lerntag)) continue;
    const neu = !stand.eingefuehrt.has(e.id), heute = dran.has(e.id);
    if (inhalt.faehigkeiten(e).some((f) => !geuebt(l, e, f.id))) aus.neu++;
    if (heute) aus.heute++;
    if (!neu && !heute) aus.basis++;
    if ((!neu || w.mitNeu) && (!heute || w.mitHeute)) aus.eintraege.push(e);
  }
  return aus;
}

/** Aufgaben für eine Runde. Kein Eintrag kommt ein zweites Mal, bevor alle einmal dran waren. */
export function uebungsrunde(ganz: Lage, w: Uebungswahl, eintraege: readonly Eintrag[], anzahl: number, saat: string): Lernaufgabe[] {
  const l = sicht(ganz, w.filter.bereich);
  const { inhalt, stand, lerntag } = l, rnd = zufall(saat), aus: Lernaufgabe[] = [];
  const offen = mische(eintraege, rnd).map((e) => {
    const wege = inhalt.faehigkeiten(e).flatMap((f) => {
      const regel = inhalt.regel(e, f.id);
      if (!regel || (!w.mitNeu && !geuebt(l, e, f.id)) || (w.filter.zustand !== 'ausgesetzt' && stand.ausgesetzt(e.id, f.id, lerntag))) return [];
      const alle = new Set([...regel.neu.uebung, regel.neu.erste, ...regel.stufen.flatMap((s) => s.typen)]);
      return [...alle].filter((t) => !w.typen || w.typen.has(uebungsart(f.id, t))).map((t) => ({ f: f.id, t, alle }));
    });
    const viele = !!inhalt.regeln.ohneKontextgrenze?.includes(e.art);
    return { e, viele, wege: viele ? Array.from({ length: JE_EINTRAG_MIT_SAETZEN }, () => mische(wege, rnd)).flat() : mische(wege, rnd), da: new Set<string>() };
  });
  for (let reihe = offen; reihe.length && aus.length < anzahl; reihe = reihe.filter((x) => x.wege.length && x.da.size < (x.viele ? JE_EINTRAG_MIT_SAETZEN : JE_EINTRAG))) {
    for (const x of reihe) {
      while (x.wege.length) {
        const { f, t, alle } = x.wege.pop()!, a = baueAufgabe(l, { art: 'lernen', zweck: 'frei', eintrag: x.e, faehigkeit: f }, t, rnd);
        // Der Ersatz für etwas Fehlendes darf nichts sein, was selbst zur Wahl stand
        const k = a && uebungsart(f, a.typ.id) + (x.viele ? `|${a.form?.wort ?? a.kontext?.eintrag.id ?? ''}` : '');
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

/** Eine Frage ohne die Inhalte selbst, damit die Runde ein Neuladen und einen neuen Kartensatz übersteht. */
export interface Merkfrage {
  eintrag: string;
  faehigkeit: string;
  typ: string;
  kontext?: { eintrag: string; teil: number; unbekannt: number; luecke: boolean; zahl: number };
  angebot?: string[];
  kacheln?: Lernaufgabe['kacheln'];
  form?: Lernaufgabe['form'];
}

export function verpacke(a: Lernaufgabe): Merkfrage {
  const k = a.kontext, stelle = (t?: Kontextstelle['teil']) => (t ? (k!.eintrag.teile ?? []).indexOf(t) : -1);
  return {
    eintrag: a.eintrag.id, faehigkeit: a.faehigkeit, typ: a.typ.id, angebot: a.angebot, kacheln: a.kacheln, form: a.form,
    kontext: k && { eintrag: k.eintrag.id, teil: stelle(k.teil), unbekannt: stelle(k.unbekannt), luecke: k.luecke, zahl: k.zahl },
  };
}

/** Nichts, wenn es den Eintrag, den Satz oder den Aufgabentyp so nicht mehr gibt. */
export function entpacke(inhalt: Inhalt, m: Merkfrage): Lernaufgabe | undefined {
  const da = (id: string) => { const e = inhalt.eintrag(id); return e && !e.entfallen ? e : undefined; };
  const eintrag = da(m.eintrag), typ: Aufgabentyp | undefined = inhalt.hatTyp(m.typ);
  if (!eintrag || !typ || !inhalt.regel(eintrag, m.faehigkeit)) return undefined;
  const a: Lernaufgabe = { art: 'lernen', zweck: 'frei', eintrag, faehigkeit: m.faehigkeit, typ };
  if (m.kontext) {
    const k = da(m.kontext.eintrag), teil = k?.teile?.[m.kontext.teil];
    if (!k || !teil || teil.eintrag !== eintrag.id) return undefined;
    a.kontext = { eintrag: k, teil, luecke: m.kontext.luecke, zahl: m.kontext.zahl, unbekannt: k.teile?.[m.kontext.unbekannt] };
  }
  if (m.angebot) {
    // Neben den Einträgen stehen bei manchen Typen mitgelieferte Texte
    if (!typ.braucht?.includes('falscheTexte') && !m.angebot.every(da)) return undefined;
    a.angebot = m.angebot;
  }
  if (m.form) { if (!da(m.form.wort)) return undefined; a.form = m.form; }
  if (m.kacheln) a.kacheln = m.kacheln;
  return a;
}
