import type { Darstellung } from '../../core/bild.ts';
import type { Eintrag } from '../../core/types.ts';

const text = (e?: Eintrag) => (e?.bedeutungen ?? []).flatMap((b) => b.texte).join(' ');
const fd = (e?: Eintrag) => (e?.fachdaten ?? {}) as { kernpunkt?: string; geltung?: string; entspricht?: string };
const NAMEN: Record<string, string> = { karte: 'Karte', aussage: 'Schritt', thema: 'Thema' };
const KLASSEN: Record<string, string> = { karte: 'a-wort', aussage: 'a-gram', thema: 'a-thema' };

export const darstellung: Darstellung = {
  einheit: ['Karte', 'Karten'],
  erstmals: {},
  faehigkeiten: { beantworten: 'Beantworten' },
  typen: { FRAGE: 'Selbst beantworten' },
  arten: { karte: 'Karten', aussage: 'Schritte' },
  angaben: (id, l) => {
    const e = l.inhalt.eintrag(id), d = fd(e);
    return { marken: e ? [NAMEN[e.art] ?? 'Eintrag', ...(d.geltung === 'faustregel' ? ['Faustregel'] : [])] : [], erlaeuterungen: d.entspricht ? [{ label: 'Kennst du aus', text: d.entspricht }] : [] };
  },
  kontext: (k) => ({ segmente: [], text: text(k) }),
  bild: (a, { lage, phase }) => {
    const e = a.eintrag, neu = a.typ.art === 'einfuehrung', b = lage.inhalt.beziehungenVon(e.id).find((x) => x.art === 'gehoert_zu' && x.von === e.id), zu = b && lage.inhalt.eintrag(b.nach);
    return {
      klasse: 'a-wort', zielklasse: 'a-wort', label: neu ? 'Neue Karte' : 'Aus dem Kopf', frage: { art: 'text', zeichen: [{ text: e.titel ?? '' }], klein: true }, ton: [],
      antwort: { text: text(e), kern: phase === 'fertig' ? fd(e).kernpunkt : undefined }, selbst: fd(e).kernpunkt ? 'Hattest du den markierten Punkt?' : 'Hattest du das?',
      erlaeuterungen: phase === 'fertig' && zu ? [{ label: zu.titel ?? '', text: text(zu) }] : [], marken: [], verwandt: [],
    };
  },
  option: (id, _a, l) => ({ text: text(l.inhalt.eintrag(id)) }),
  kurz: (id, l) => { const e = l.inhalt.eintrag(id); return { klasse: KLASSEN[e?.art ?? ''] ?? 'a-wort', titel: e?.titel ?? id, text: text(e) }; },
};
