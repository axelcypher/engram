import type { Darstellung } from '../core/bild.ts';
import type { Inhalt } from '../core/inhalt.ts';
import type { Eintrag } from '../core/types.ts';

const verbinde = (t: string[]) => [...new Set(t)].join(', ');
const frage = (e: Eintrag, f: string, i: Inhalt) => verbinde(i.frage(e, f)) || (e.titel ?? '');
const antwort = (e: Eintrag, f: string, i: Inhalt) => verbinde(i.loesung(e, f));

/** Für Fächer ohne eigene Darstellung: Frage und Antwort so, wie die Deklaration sie nennt. */
export const standarddarstellung: Darstellung = {
  einheit: ['Eintrag', 'Einträge'],
  erstmals: {},
  faehigkeiten: {},
  typen: { WAHL: 'Auswählen', TIPPEN: 'Tippen', AUFDECKEN: 'Selbst beurteilen' },
  arten: {},
  angaben: (id, l) => { const e = l.inhalt.eintrag(id); return { marken: [], erlaeuterungen: e?.merkhilfe ? [{ label: 'Merkhilfe', text: e.merkhilfe }] : [] }; },
  kontext: (k) => ({ segmente: (k.teile ?? []).map((t) => ({ art: 'text', zeichen: [{ text: t.text }] })), text: k.bedeutungen?.[0]?.texte.join(', ') }),
  bild: (a, { lage, phase }) => {
    const i = lage.inhalt, e = a.eintrag, f = a.faehigkeit;
    return {
      klasse: 'a-wort', zielklasse: 'a-wort', label: a.typ.art === 'einfuehrung' ? 'Neu' : a.typ.art === 'auswahl' ? 'Was passt?' : 'Frage', frage: { art: 'text', zeichen: [{ text: frage(e, f, i) }], klein: true },
      ton: i.tonVon(e.id) ? [{ zu: e.id, name: 'Anhören' }] : [], antwort: { text: antwort(e, f, i) }, eingabe: { lang: 'de', name: 'Antwort', vor: 'der', was: 'Antwort', nach: '' },
      erlaeuterungen: phase === 'fertig' && e.merkhilfe ? [{ label: 'Merkhilfe', text: e.merkhilfe }] : [], marken: [], verwandt: [],
    };
  },
  option: (id, a, l) => { const e = l.inhalt.eintrag(id); return { text: e ? antwort(e, a.faehigkeit, l.inhalt) : id }; },
  kurz: (id, l) => { const e = l.inhalt.eintrag(id); return { klasse: 'a-wort', titel: e?.titel ?? (e?.teile?.map((t) => t.text).join('') || id), text: e ? antwort(e, l.inhalt.leitend(e), l.inhalt) : '' }; },
};
