import { sicht } from './bereiche.ts';
import { warSchwierig } from './statistik.ts';
import { suche, type Zustand, zustand } from './graph.ts';
import type { Inhalt } from './inhalt.ts';
import { kartenId, type Lernstand } from './lernstand.ts';
import { heuteDran } from './sitzung.ts';
import { tagPlus } from './tag.ts';
import type { Eintrag } from './types.ts';

export type Besonders = 'schwierig' | 'gemeldet' | 'geaendert' | 'eigen';
export interface Listenfilter {
  text?: string;
  art?: string;
  /** Lernbereich: Dann zählt nur, was dort gelernt wird. */
  bereich?: string;
  /** Eintrag mit der Rolle „Gruppe“ oder ein Eintrag, der selbst ein Thema ist. */
  gruppe?: string;
  zustand?: Zustand;
  besonders?: Besonders;
  /** Ohne Angabe Lernreihenfolge; bei einer Suche stehen die besten Treffer oben. */
  nach?: 'termin';
}
export interface Zeile {
  e: Eintrag;
  zustand: Zustand;
  /** Lerntag, an dem der Eintrag das nächste Mal drankommt. */
  faellig?: string;
}

/** Nächster Lerntag eines Eintrags: heute, wenn heute noch etwas ansteht, sonst der früheste Termin seiner Fähigkeiten. */
export function termin(inhalt: Inhalt, stand: Lernstand, e: Eintrag, lerntag: string, heute: ReadonlySet<string>): string | undefined {
  if (stand.ausgesetzt(e.id, undefined, lerntag)) return undefined;
  if (heute.has(e.id)) return lerntag;
  const t = inhalt.faehigkeiten(e).map((f) => stand.karten.get(kartenId(e.id, f.id))?.faellig).filter((t): t is string => !!t).sort()[0];
  // Verschoben oder heute schon beantwortet: vor morgen kommt es nicht wieder
  return t && t <= lerntag ? tagPlus(lerntag, 1) : t;
}

/** Lernreihenfolge, ein Lernbereich nach dem anderen: Gelernt werden sie ja auch getrennt. */
function jeBereich(inhalt: Inhalt): Eintrag[] {
  const b = (inhalt.fach.bereiche ?? []).map((x) => x.id), nr = (e: Eintrag) => b.indexOf(inhalt.bereichVon(e, inhalt.leitend(e)) ?? '');
  return b.length ? [...inhalt.reihe].sort((x, y) => nr(x) - nr(y)) : inhalt.reihe;
}

/** Themen, nach denen sich eine Auswahl eingrenzen lässt: Gruppen mit lernbaren Einträgen und Einträge der Arten, die selbst ein Thema sind. */
export function themen(inhalt: Inhalt, selbst: string[]): Eintrag[] {
  const lernbar = new Set(inhalt.reihe.map((e) => e.id)), gruppen = [...inhalt.eintraege.values()].filter((e) => !e.entfallen && inhalt.rolle(e.id) === 'gruppe' && inhalt.beziehungenVon(e.id).some((b) => b.nach === e.id && lernbar.has(b.von)));
  return [...gruppen.sort((a, b) => (a.titel ?? '').localeCompare(b.titel ?? '', 'de')), ...inhalt.reihe.filter((e) => selbst.includes(e.art))];
}

/** Lernbare Einträge nach Suche und Auswahl. */
export function liste(ganz: Inhalt, ganzerStand: Lernstand, lerntag: string, f: Listenfilter, gemeldet: ReadonlySet<string> = new Set()): Zeile[] {
  const { inhalt, stand } = sicht({ inhalt: ganz, stand: ganzerStand }, f.bereich);
  const lernbar = new Set(inhalt.reihe), basis = f.text?.trim() ? suche(inhalt, f.text, Infinity).filter((e) => lernbar.has(e)) : jeBereich(inhalt);
  const mitglieder = f.gruppe ? new Set(inhalt.beziehungenVon(f.gruppe).filter((b) => b.nach === f.gruppe && inhalt.rolle(f.gruppe!) === 'gruppe').map((b) => b.von)).add(f.gruppe) : undefined;
  const passt: Record<Besonders, (e: Eintrag) => boolean> = {
    schwierig: (e) => inhalt.faehigkeiten(e).some((x) => warSchwierig(stand.karten.get(kartenId(e.id, x.id)), lerntag)),
    gemeldet: (e) => gemeldet.has(e.id),
    eigen: (e) => !!e.eigen,
    geaendert: (e) => !!e.notiz || inhalt.faehigkeiten(e).some((x) => (inhalt.ueber.akzeptiert.get(kartenId(e.id, x.id))?.size ?? 0) > 0),
  };
  const aus: Zeile[] = [], heute = heuteDran({ inhalt, stand, lerntag });
  for (const e of basis) {
    if ((f.art && e.art !== f.art) || (mitglieder && !mitglieder.has(e.id)) || (f.besonders && !passt[f.besonders](e))) continue;
    const z = zustand(inhalt, stand, e, lerntag)!;
    if (!f.zustand || z === f.zustand) aus.push({ e, zustand: z, faellig: termin(inhalt, stand, e, lerntag, heute) });
  }
  return f.nach === 'termin' ? aus.sort((a, b) => ((a.faellig ?? '9') < (b.faellig ?? '9') ? -1 : (a.faellig ?? '9') > (b.faellig ?? '9') ? 1 : 0)) : aus;
}
