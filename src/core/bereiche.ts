import type { Inhalt } from './inhalt.ts';
import type { Lernstand, Schritt, Tagesdaten } from './lernstand.ts';
import type { Lage } from './sitzung.ts';
import type { BereichDeklaration, Startwerte } from './types.ts';

/** Lernbereiche eines Fachs. Eine leere Liste heißt: Es wird als Ganzes gelernt. */
export const bereicheVon = (inhalt: Inhalt): BereichDeklaration[] => inhalt.fach.bereiche ?? [];

/** Einstellungen am Fach, die jeder Bereich für sich hat. Beim Hauptbereich gelten dafür die des Fachs. */
const JE_BEREICH = ['neueEintraege', 'neueFaehigkeiten'];
export const bereichsfeld = (b: BereichDeklaration, feld: string): string => (b.haupt && JE_BEREICH.includes(feld.split('.')[0]!) ? feld : `${b.id}.${feld}`);

function startwerte(s: Startwerte, b: BereichDeklaration): Startwerte {
  const neueEintraege = b.neueEintraege ?? s.neueEintraege, neueFaehigkeiten = b.neueFaehigkeiten ?? s.neueFaehigkeiten, w = b.langeWarteliste;
  // Eigene Mengen gelten immer, solange der Bereich für lange Wartelisten nichts anderes nennt
  const eigene = b.neueEintraege !== undefined || b.neueFaehigkeiten !== undefined;
  return {
    ...s, neueEintraege, neueFaehigkeiten,
    langeWarteliste: w ? { ab: w.ab, neueEintraege: w.neueEintraege ?? neueEintraege, neueFaehigkeiten: w.neueFaehigkeiten ?? neueFaehigkeiten } : eigene ? { ab: Infinity, neueEintraege, neueFaehigkeiten } : s.langeWarteliste,
    mehrEintraege: b.mehr ?? (b.haupt ? s.mehrEintraege : Math.min(s.mehrEintraege, Math.max(1, neueEintraege, neueFaehigkeiten))),
  };
}

/** Wird in diesem Bereich in einer Schleife gelernt statt nach Tagesplan? Dann ihre Regel. */
export const inSchleife = (inhalt: Inhalt, b: BereichDeklaration | undefined = inhalt.bereich) => (inhalt.schleife && b?.umfasst.some((u) => u.art === inhalt.schleife!.art) ? inhalt.schleife : undefined);

const inhalte = new WeakMap<Inhalt, Map<string, Inhalt>>(), staende = new WeakMap<Lernstand, Map<string, Lernstand>>();
function merke<K extends object, V>(m: WeakMap<K, Map<string, V>>, k: K, id: string, baue: () => V): V {
  let je = m.get(k);
  if (!je) m.set(k, (je = new Map()));
  let v = je.get(id);
  if (!v) je.set(id, (v = baue()));
  return v;
}

/** Derselbe Inhalt, aber gelernt wird nur, was zum Bereich gehört. Nachschlagen lässt sich weiter alles. */
const inhaltIn = (inhalt: Inhalt, b: BereichDeklaration): Inhalt => merke(inhalte, inhalt, b.id, () => {
  const kreis = inSchleife(inhalt, b);
  const faehigkeiten: Inhalt['faehigkeiten'] = (e) => inhalt.faehigkeiten(e).filter((f) => inhalt.bereichVon(e, f.id) === b.id);
  return Object.assign(Object.create(inhalt) as Inhalt, {
    bereich: b,
    start: startwerte(inhalt.start, b),
    // Die Obergrenze je Art hält sie im Gemisch zurück. Steht eine Art für sich, gilt die Menge des Bereichs.
    regeln: { ...inhalt.regeln, hoechstensNeu: new Set(b.umfasst.map((u) => u.art)).size > 1 ? inhalt.regeln.hoechstensNeu : undefined, faehigkeiten: [...inhalt.regeln.faehigkeiten, ...(kreis ? [inhalt.regelAuch({ id: '', art: kreis.art }, kreis.faehigkeit)!] : [])].filter((r) => b.umfasst.some((u) => u.art === r.art && u.faehigkeiten.includes(r.faehigkeit))) },
    reihe: (kreis ? inhalt.schleifenreihe : inhalt.reihe).filter((e) => faehigkeiten(e).length > 0),
    faehigkeiten,
    regel: ((e, f) => (inhalt.bereichVon(e, f) === b.id ? inhalt.regelAuch(e, f) : undefined)) as Inhalt['regel'],
    gezeigt: ((e) => { const alle = faehigkeiten(e), leit = inhalt.leitend(e); return alle.some((f) => f.id === leit) ? leit : (alle[0]?.id ?? leit); }) as Inhalt['gezeigt'],
  });
});

/** Zu welchem Bereich ein Schritt zählt. Ein Paar gehört dorthin, wo seine Einträge gelernt werden; Unbekanntes zum Hauptbereich. */
export function bereichDes(inhalt: Inhalt, s: Schritt): string | undefined {
  // Ein ganzes Wort in der Schleife übt die Einträge darin, nicht die Vokabel
  if (s.typ === 'antwort' && (s.daten.modus === 'schleife' || s.daten.typ === inhalt.schleife?.typen.wort)) return bereicheVon(inhalt).find((b) => inSchleife(inhalt, b))?.id;
  const paar = s.typ === 'paarschau' || (s.typ === 'antwort' && s.daten.modus === 'paar');
  const e = inhalt.eintrag(paar ? (s.daten as { paar?: string }).paar?.split('~')[0] ?? '' : (s.daten as { eintrag: string }).eintrag);
  return (e && inhalt.bereichVon(e, s.typ === 'antwort' && !paar ? s.daten.faehigkeit : inhalt.leitend(e))) ?? bereicheVon(inhalt).find((b) => b.haupt)?.id;
}

const LEER: Tagesdaten = { schritte: [], mehr: 0, mehrNach: [], mehrIn: [] };

/** Derselbe Lernstand mit nur den Schritten des Bereichs. Gedächtnisstand und „gekonnt“ gelten fürs ganze Fach. */
const standIn = (stand: Lernstand, inhalt: Inhalt, b: BereichDeklaration): Lernstand => merke(staende, stand, b.id, () => {
  let version = -1, tage = new Map<string, Tagesdaten>();
  const bekannt = new Set(bereicheVon(inhalt).map((x) => x.id));
  const je = new Map<string, { von: number; mehr: number; aus: Tagesdaten }>();
  const frisch = () => {
    if (version === stand.version) return tage;
    version = stand.version;
    tage = new Map();
    for (const [tag, t] of stand.tage) {
      let x = je.get(tag);
      // Ein vergangener Tag ändert sich nicht mehr
      if (!x || x.von !== t.schritte.length || x.mehr !== t.mehr) {
        const eigene = t.schritte.map((s) => bereichDes(inhalt, s) === b.id), mehrNach: number[] = [];
        t.mehrIn.forEach((id, i) => { if (id && bekannt.has(id) ? id === b.id : b.haupt) mehrNach.push(eigene.slice(0, t.mehrNach[i]).filter(Boolean).length); });
        je.set(tag, (x = { von: t.schritte.length, mehr: t.mehr, aus: { schritte: t.schritte.filter((_, i) => eigene[i]), mehr: mehrNach.length, mehrNach, mehrIn: mehrNach.map(() => b.id) } }));
      }
      if (x.aus.schritte.length || x.aus.mehr) tage.set(tag, x.aus);
    }
    return tage;
  };
  const fach = inhalt.fach.id;
  return Object.defineProperties(Object.create(stand) as Lernstand, {
    version: { get: () => stand.version },
    tage: { get: frisch },
    tag: { value: (tag: string) => frisch().get(tag) ?? LEER },
    einstellung: { value: (bereich: 'eintrag' | 'fach' | 'konto', id: string, feld: string) => stand.einstellung(bereich, id, bereich === 'fach' && id === fach ? bereichsfeld(b, feld) : feld) },
  });
});

/** Die Lage, wie sie eine Sitzung oder Auswertung nur dieses Bereichs sieht. Ohne passenden Bereich die ganze. */
export function sicht<L extends Pick<Lage, 'inhalt' | 'stand'>>(l: L, bereich?: string): L {
  const b = bereich ? bereicheVon(l.inhalt).find((x) => x.id === bereich) : undefined;
  return b ? { ...l, inhalt: inhaltIn(l.inhalt, b), stand: standIn(l.stand, l.inhalt, b) } : l;
}
