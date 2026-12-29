import type { Inhalt } from './inhalt.ts';
import { kartenId, type Lernstand } from './lernstand.ts';
import type { Eintrag } from './types.ts';

/** Woher die Verbindungen einer Linienart kommen, wie sie heißen und aussehen. */
export interface Linienregel {
  id: string;
  name: string;
  /** Überschrift, unter der die Schalter zusammenstehen. */
  gruppe: string;
  /** Ein kurzer Satz, was die Linie bedeutet. */
  erklaerung?: string;
  /** Beziehungsart, oder `verwechslung` für die aktiven Paare des Kontos, oder `kontext` für Beispiele. */
  quelle: string;
  /** Nur Beziehungen, die von einem Eintrag dieser Art ausgehen. */
  vonArt?: string;
  /** Wie der andere Eintrag heißt, vom Anfang und vom Ende aus gesehen. */
  namen?: [string, string];
  /** Pfeile zeigen eine sinnvolle Reihenfolge, nie eine Sperre. */
  pfeil?: 'vor' | 'zurueck';
  an: boolean;
  /** Diese Linie sagt nur zusammen mit einer anderen etwas und schaltet sie mit ein. */
  mit?: string;
  muster?: 'voll' | 'strich' | 'punkt';
  /** Eine der vier Linienfarben. */
  farbe?: 1 | 2 | 3 | 4;
}

export interface Kante {
  art: Linienregel;
  /** Mit Pfeil führt die Kante von a nach b. */
  a: string;
  b: string;
  /** Steht a in der Beziehung am Anfang? */
  vonA: boolean;
}

export interface Graph {
  linien: Linienregel[];
  kanten: Kante[];
  je: Map<string, Kante[]>;
}

export const ZUSTAENDE = ['neu', 'arbeit', 'gekonnt', 'gefestigt', 'wackelt', 'ausgesetzt'] as const;
export type Zustand = (typeof ZUSTAENDE)[number];

const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Linienarten des Fachs. Was das Modul nicht nennt, kommt aus der Deklaration dazu und ist ohne Modul an, wenn es nur beschreibt. */
export function linienVon(inhalt: Inhalt): Linienregel[] {
  const regeln = inhalt.modul.linien ?? [], genannt = new Set(regeln.map((r) => r.quelle));
  const abseits = (id: string) => { const e = inhalt.eintrag(id); return !!e && inhalt.abseits(e); };
  const rest = inhalt.fach.beziehungsarten.filter((b) => !genannt.has(b.art)).flatMap((b): Linienregel[] => {
    const erste = inhalt.beziehungen.find((x) => x.art === b.art);
    if (erste && abseits(erste.von)) return [];
    return [{ id: b.art, name: gross(b.name), gruppe: 'Verbindungen', quelle: b.art, ...(b.gerichtet && !(erste && inhalt.rolle(erste.nach)) ? { pfeil: 'vor' as const, namen: [gross(b.name), `${gross(b.name)} (umgekehrt)`] as [string, string] } : {}), an: !regeln.length && b.wirkung === null && !(erste && inhalt.rolle(erste.nach)) }];
  });
  const paare: Linienregel[] = genannt.has('verwechslung') ? [] : [{ id: 'verwechslung', name: 'Verwechslung', gruppe: 'Verbindungen', quelle: 'verwechslung', an: true, farbe: 4, muster: 'strich' }];
  return [...regeln, ...rest, ...paare];
}

/** Alle Verbindungen eines Fachs. Was von einem Beispiel ausgeht, gilt nur dort und gehört nicht in den Graphen. */
export function baueGraph(inhalt: Inhalt, stand: Lernstand): Graph {
  const linien = linienVon(inhalt), kanten: Kante[] = [], je = new Map<string, Kante[]>(), da = new Set<string>();
  const gibt = (id: string): Eintrag | undefined => { const e = inhalt.eintrag(id); return e && !e.entfallen && !inhalt.abseits(e) ? e : undefined; };
  const dazu = (art: Linienregel, von: string, nach: string) => {
    if (von === nach || !gibt(von) || !gibt(nach)) return;
    const k = art.pfeil ? `${art.id}|${von}|${nach}` : `${art.id}|${[von, nach].sort().join('|')}`;
    if (da.has(k)) return;
    da.add(k);
    const zurueck = art.pfeil === 'zurueck', kante: Kante = { art, a: zurueck ? nach : von, b: zurueck ? von : nach, vonA: !zurueck };
    kanten.push(kante);
    for (const id of [von, nach]) { const l = je.get(id); if (l) l.push(kante); else je.set(id, [kante]); }
  };
  const jeQuelle = new Map<string, Linienregel[]>();
  for (const l of linien) jeQuelle.set(l.quelle, [...(jeQuelle.get(l.quelle) ?? []), l]);
  for (const b of inhalt.beziehungen) {
    if (inhalt.rolle(b.von) === 'kontext') continue;
    const art = inhalt.eintrag(b.von)?.art, l = jeQuelle.get(b.art)?.find((x) => !x.vonArt || x.vonArt === art);
    if (l) dazu(l, b.von, b.nach);
  }
  for (const l of jeQuelle.get('verwechslung') ?? []) for (const p of stand.paare.values()) if (p.aktivSeit && !p.beendet) dazu(l, p.a, p.b);
  for (const l of jeQuelle.get('kontext') ?? []) for (const e of inhalt.eintraege.values()) {
    if (inhalt.rolle(e.id) === 'kontext') for (const t of e.teile ?? []) if (t.haupt && t.eintrag) dazu(l, t.eintrag, e.id);
  }
  return { linien, kanten, je };
}

/** Lernstand eines Eintrags für die Anzeige. Themen, Sätze und Angaben zum Nachschlagen haben keinen. */
export function zustand(inhalt: Inhalt, stand: Lernstand, e: Eintrag, lerntag: string): Zustand | undefined {
  const leit = inhalt.leitend(e);
  if (!leit) return inhalt.modul.verstanden?.includes(e.art) ? 'gekonnt' : undefined;
  if (stand.ausgesetzt(e.id, undefined, lerntag)) return 'ausgesetzt';
  const f = inhalt.gezeigt(e);
  if (f !== leit) {
    const k = stand.karten.get(kartenId(e.id, f));
    return !k ? 'neu' : !stand.weitere.get(kartenId(e.id, f))?.gekonnt ? 'arbeit' : k.s >= inhalt.start.gefestigtAbS ? 'gefestigt' : k.s < inhalt.start.gekonntAbS ? 'wackelt' : 'gekonnt';
  }
  if (!stand.eingefuehrt.has(e.id)) return 'neu';
  if (!stand.gekonnt.has(e.id)) return 'arbeit';
  const s = stand.karten.get(kartenId(e.id, leit))?.s ?? 0;
  return s >= inhalt.start.gefestigtAbS ? 'gefestigt' : s < inhalt.start.gekonntAbS ? 'wackelt' : 'gekonnt';
}

export interface Filter {
  /** Eingeschaltete Linienarten. */
  linien: ReadonlySet<string>;
  art?: string;
  /** Eintrag mit der Rolle „Gruppe“. */
  gruppe?: string;
  zustand?: Zustand;
  /** Auch Einträge ohne sichtbare Verbindung. */
  einzelne?: boolean;
}

export interface Sichtbar {
  knoten: string[];
  kanten: Kante[];
}

/** Einträge, die im Graphen für sich stehen: alles Lernbare und, was schon verstanden ist. */
export const knoten = (inhalt: Inhalt): Eintrag[] => {
  const v = inhalt.modul.verstanden;
  return v?.length ? [...inhalt.reihe, ...[...inhalt.eintraege.values()].filter((e) => !e.entfallen && v.includes(e.art))] : inhalt.reihe;
};

const andere = (k: Kante, id: string) => (k.a === id ? k.b : k.a);

/** Der ganze Graph nach Filter. Kanji, Themen und Sätze erscheinen nur neben einem Eintrag, der zu sehen ist. */
export function ganzer(g: Graph, inhalt: Inhalt, f: Filter, zustaende: ReadonlyMap<string, Zustand>): Sichtbar {
  const mitglieder = f.gruppe ? new Set((inhalt.beziehungenVon(f.gruppe)).filter((b) => b.nach === f.gruppe).map((b) => b.von)) : undefined;
  const basis = new Set(knoten(inhalt).filter((e) => (!f.art || e.art === f.art) && (!mitglieder || mitglieder.has(e.id)) && (!f.zustand || zustaende.get(e.id) === f.zustand)).map((e) => e.id));
  const dabei = new Set(basis), kanten: Kante[] = [], nachschlagen: Kante[] = [];
  for (const k of g.kanten) {
    if (!f.linien.has(k.art.id)) continue;
    if (basis.has(k.a) && basis.has(k.b)) kanten.push(k);
    else if (inhalt.rolle(k.a) && inhalt.rolle(k.b)) nachschlagen.push(k);
    else {
      const [innen, aussen] = basis.has(k.a) ? [k.a, k.b] : [k.b, k.a];
      if (basis.has(innen) && inhalt.rolle(aussen)) { dabei.add(aussen); kanten.push(k); }
    }
  }
  for (const k of nachschlagen) if (dabei.has(k.a) || dabei.has(k.b)) { dabei.add(k.a); dabei.add(k.b); kanten.push(k); }
  const verbunden = new Set(kanten.flatMap((k) => [k.a, k.b])), alle = f.einzelne || f.art || f.gruppe || f.zustand;
  return { knoten: [...dabei].filter((id) => alle || verbunden.has(id)), kanten };
}

const NACHBARN = 6;
/**
 * Linien für die Umgebung: die eingeschalteten und, solange nur wenig am Eintrag hängt, der Reihe nach weitere,
 * außer Beispielen. `weg` nennt Linien, die hier ausdrücklich nicht dazukommen sollen.
 */
export function linienUm(g: Graph, mitte: string, linien: ReadonlySet<string>, weg?: ReadonlySet<string>): ReadonlySet<string> {
  const je = g.je.get(mitte) ?? [], aus = new Set(linien);
  const nachbarn = () => new Set(je.filter((k) => aus.has(k.art.id)).map((k) => andere(k, mitte))).size;
  for (const l of g.linien) {
    if (nachbarn() >= NACHBARN) break;
    if (l.quelle !== 'kontext' && !weg?.has(l.id) && je.some((k) => k.art === l)) { aus.add(l.id); if (l.mit) aus.add(l.mit); }
  }
  return aus.size === linien.size ? linien : aus;
}

const JE_KNOTEN = 10, HOECHSTENS = 70;
/**
 * Ausschnitt um einen Eintrag: alles, was direkt daran hängt, und dessen Nachbarn. Über Themen und andere
 * Sammelknoten geht es nicht weiter, sonst käme ein ganzes Thema mit. Ab `ziel` Knoten kommen keine Nachbarn der Nachbarn mehr dazu.
 */
export function ausschnitt(g: Graph, inhalt: Inhalt, mitte: string, linien: ReadonlySet<string>, ziel = HOECHSTENS): Sichtbar {
  const dabei = new Set([mitte]), von = (id: string) => (g.je.get(id) ?? []).filter((k) => linien.has(k.art.id));
  const erste = von(mitte).map((k) => andere(k, mitte));
  for (const id of erste.slice(0, HOECHSTENS)) dabei.add(id);
  for (const id of new Set(erste)) {
    if (inhalt.rolle(id) === 'gruppe' || inhalt.rolle(id) === 'kontext') continue;
    for (const k of von(id).slice(0, JE_KNOTEN)) { if (dabei.size >= ziel) break; if (inhalt.rolle(andere(k, id)) !== 'kontext') dabei.add(andere(k, id)); }
  }
  const kanten = [...new Set([...dabei].flatMap(von))].filter((k) => dabei.has(k.a) && dabei.has(k.b));
  return { knoten: [...dabei], kanten };
}

export interface Verwandtschaft {
  name: string;
  linie: Linienregel;
  ids: string[];
}

/** Alles, was an einem Eintrag hängt, nach Art und Richtung geordnet, unabhängig von den Schaltern. */
export function verwandtschaft(g: Graph, id: string): Verwandtschaft[] {
  const aus = new Map<string, Verwandtschaft>(), rang = new Map(g.linien.map((l, i) => [l.id, i]));
  for (const k of g.je.get(id) ?? []) {
    if (k.art.quelle === 'kontext') continue;
    const amAnfang = (k.a === id) === k.vonA, name = k.art.namen?.[amAnfang ? 0 : 1] ?? k.art.name, s = `${k.art.id}|${name}`;
    const v = aus.get(s) ?? { name, linie: k.art, ids: [] };
    if (!v.ids.includes(andere(k, id))) v.ids.push(andere(k, id));
    aus.set(s, v);
  }
  return [...aus.values()].sort((a, b) => rang.get(a.linie.id)! - rang.get(b.linie.id)!);
}

/** Womit der Graph auf einem kleinen Bildschirm beginnt: das zuletzt Eingeführte mit einer Verbindung, sonst das Nächste. */
export function einstieg(g: Graph, inhalt: Inhalt, stand: Lernstand, linien: ReadonlySet<string>): string | undefined {
  const hat = (id: string) => (g.je.get(id) ?? []).some((k) => linien.has(k.art.id));
  return [...stand.eingefuehrt.keys()].reverse().find((id) => { const e = inhalt.eintrag(id); return e && !e.entfallen && !inhalt.abseits(e) && hat(id); }) ?? knoten(inhalt).find((e) => hat(e.id))?.id ?? knoten(inhalt)[0]?.id;
}

const vergleichbar = (s: string) => s.normalize('NFKC').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
/** Suche in Titel, Bedeutungen und den Suchtexten des Fachs. Genaue Treffer zuerst, Beispiele gar nicht. */
export function suche(inhalt: Inhalt, text: string, grenze = 12): Eintrag[] {
  const q = vergleichbar(text.trim());
  if (!q) return [];
  const woerter = q.split(/\s+/), q2 = inhalt.modul.suchfrage?.(q) ?? [], treffer: { e: Eintrag; p: number }[] = [];
  for (const e of inhalt.eintraege.values()) {
    if (e.entfallen || inhalt.rolle(e.id) === 'kontext' || inhalt.abseits(e)) continue;
    let p = Infinity;
    const texte = [e.titel ?? '', ...(e.bedeutungen ?? []).flatMap((b) => b.texte), ...(inhalt.modul.suchtexte?.(e) ?? [])].map(vergleichbar);
    for (const v of texte) {
      p = Math.min(p, v === q ? 0 : v.startsWith(q) ? 1 : v.includes(q) ? 2 : q2.includes(v) ? 0.2 : q2.some((x) => v.startsWith(x)) ? 2.2 : Infinity);
    }
    // Mehrere Wörter dürfen in verschiedenen Bedeutungen stehen
    if (p === Infinity && woerter.length > 1 && woerter.every((w) => texte.some((v) => v.includes(w)))) p = 3;
    if (p < Infinity) treffer.push({ e, p: p + (inhalt.rolle(e.id) ? 0.5 : 0) });
  }
  return treffer.sort((a, b) => a.p - b.p || (a.e.position ?? 1e9) - (b.e.position ?? 1e9)).slice(0, grenze).map((t) => t.e);
}
