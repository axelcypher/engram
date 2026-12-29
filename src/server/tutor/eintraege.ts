import { type Neu, setzeEigen, WERT, BEZUG } from '../../core/eigen.ts';
import { suche, zustand } from '../../core/graph.ts';
import type { Bekannt, Fundstelle, Tutorstand } from '../../core/tutor.ts';
import { EIGEN, type Eintrag } from '../../core/types.ts';
import { WISSEN } from '../../subjects/wissen/index.ts';
import type { Agentenplan } from '../agentenplan.ts';

const HOECHSTENS = 25;
const FUELL = new Set('aber alle allem allen aller alles also andere auch beim bitte dann dass dein deine denn dessen diese diesem diesen dieser dieses doch durch eine einem einen einer eines etwas funktioniert geht gibt haben hatte ihre immer jede jeder kann kein keine mehr mich muss nach nicht noch oder ohne sein sich sind über unter viel vom wann warum was welche welcher wenn werden wie wieder wieso wird wirklich wissen woher wohl worin zum zur zwischen'.split(' '));
const vergleichbar = (s: string) => s.normalize('NFKC').toLowerCase();
const text = (e: Eintrag) => (e.bedeutungen ?? []).flatMap((b) => b.texte).join(', ');

/** Einträge aus allen Fächern, die zu einem Text passen: je mehr seiner Wörter darin stehen, desto weiter vorn. */
export function passende(p: Agentenplan, worte: string): { fach: string; e: Eintrag }[] {
  const stamm = [...new Set(vergleichbar(worte).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && !FUELL.has(w)).map((w) => (w.length > 6 ? w.slice(0, -2) : w)))].slice(0, 40), punkte = new Map<string, { fach: string; e: Eintrag; n: number }>();
  for (const { id: fach } of p.aktive) for (const w of stamm) for (const e of suche(p.inhalt(fach), w, 60)) {
    if (p.inhalt(fach).rolle(e.id) === 'gruppe' || e.art === 'karte') continue;
    const x = punkte.get(e.id) ?? { fach, e, n: 0 };
    x.n += vergleichbar(e.titel ?? '').includes(w) ? 2 : 1;
    punkte.set(e.id, x);
  }
  return [...punkte.values()].sort((a, b) => b.n - a.n || (a.e.id < b.e.id ? -1 : 1)).slice(0, HOECHSTENS);
}

export const alsFundstellen = (x: { e: Eintrag }[]): Fundstelle[] => x.map(({ e }) => ({ id: e.id, name: e.titel ?? '', text: text(e) }));
/** Nur ein Hinweis für die Fragen: Karten zu können heißt noch nicht, die Sache zu verstehen. */
export function alsBekannt(p: Agentenplan, x: { fach: string; e: Eintrag }[]): Bekannt[] {
  return x.map(({ fach, e }) => { const l = p.lage(fach), z = zustand(l.inhalt, l.stand, e, l.lerntag); return { name: e.titel ?? '', stand: z === 'gekonnt' || z === 'gefestigt' ? 'gekonnt' : z === 'arbeit' || z === 'wackelt' ? 'im Lernen' : 'neu' }; });
}

const alsWerte = (w: Record<string, string>) => Object.fromEntries(Object.entries(w).filter(([, v]) => v).map(([k, v]) => [WERT + k, v]));

/**
 * Was aus einem Thema im Fach „Wissen“ steht: das Thema, jeder Schritt, der sitzt, und die angenommenen Karten.
 * Schon Geschriebenes kommt nicht noch einmal, auch nicht, wenn die Person es gelöscht hat.
 */
export function neueEintraege(p: Agentenplan, s: Tutorstand): Neu[] {
  const da = new Set(p.protokoll.flatMap((e) => (e.typ === 'setze' && e.daten.bereich === 'eigen' ? [e.daten.id] : []))), aus: Neu[] = [], inhalt = p.inhalt(WISSEN);
  const eigen = (id: string) => EIGEN + id, thema = eigen(s.thema);
  /** Ein Schritt, den es als Eintrag im Fach schon gibt, ist dieser Eintrag. */
  const knoten = (id: string): string => { const x = s.weg.find((y) => y.id === id)!; return x.eintrag && inhalt.eintrag(x.eintrag)?.art === 'aussage' ? x.eintrag : eigen(x.knoten); };
  const lege = (id: string, art: string, werte: Record<string, string>, mehr: object = {}) => { if (!da.has(id)) aus.push(...setzeEigen(id, { fach: WISSEN, art, ...alsWerte(werte), ...mehr })); };

  // Wer etwas nur überspringt, kann das zurücknehmen. In den Graphen kommt es deshalb erst am Ende.
  const dabei = s.weg.filter((x) => x.stand === 'sitzt' || (x.stand === 'kannte' && (s.phase === 'abschluss' || s.phase === 'fertig')));
  if (dabei.length) lege(thema, 'thema', { name: s.titel ?? s.ziel, ziel: s.ziel });
  for (const x of dabei) {
    const id = knoten(x.id), grundlagen = x.baut_auf.map(knoten);
    if (id !== eigen(x.knoten)) {
      const vorher = p.inhalt(WISSEN).ueber.eigene.find((y) => y.id === id)?.bezug?.baut_auf ?? [], alle = [...new Set([...vorher, ...grundlagen])].filter((y) => y !== id);
      if (alle.length > vorher.length) aus.push(...setzeEigen(id, { [`${BEZUG}baut_auf`]: alle }));
      continue;
    }
    const fremd = x.eintrag ? p.aktive.map((f) => p.inhalt(f.id).eintrag(x.eintrag!)).find(Boolean) : undefined;
    lege(id, 'aussage', { name: x.name, aussage: x.aussage, geltung: x.geltung ?? '', entspricht: fremd?.titel ?? '' }, { thema, ...(grundlagen.length && { [`${BEZUG}baut_auf`]: grundlagen }) });
  }
  for (const b of s.behalten) {
    const id = eigen(b.id), k = s.abschluss!.karten[b.karte]!;
    if (da.has(id)) continue;
    lege(id, 'karte', { frage: k.frage, antwort: k.antwort, kernpunkt: k.kernpunkt }, { thema, [`${BEZUG}gehoert_zu`]: [knoten(k.schritt)] });
    // Eben verstanden: heute keine Frage mehr dazu, ab morgen kommt sie frei.
    aus.push({ typ: 'einfuehrung', daten: { fach: WISSEN, eintrag: id, wahl: 'weiter', dauerMs: 0 } }, { typ: 'setze', daten: { bereich: 'eintrag', id, feld: 'verschoben', wert: p.lerntag } });
  }
  return aus;
}
