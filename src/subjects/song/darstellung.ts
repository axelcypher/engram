import type { Bild, Bildlage, Darstellung, Segment, Verwandt } from '../../core/bild.ts';
import type { Inhalt } from '../../core/inhalt.ts';
import { beispiel, type Kontextstelle } from '../../core/sitzung.ts';
import type { Eintrag } from '../../core/types.ts';

interface Fachdaten { kuerzel?: string[]; einsatz?: string; kernpunkt?: string; geltung?: string; frage?: string; erklaerung?: string }
const fd = (e: Eintrag) => (e.fachdaten ?? {}) as Fachdaten;
const text = (e: Eintrag) => (e.bedeutungen ?? []).map((b) => b.texte.join(' ')).join(' ');
const thema = (e: Eintrag, i: Inhalt) => i.beziehungenVon(e.id).filter((b) => b.art === 'thema' && b.von === e.id).map((b) => i.eintrag(b.nach)?.titel ?? '');
/** Hervorgehoben wird nur ein Teil des Textes. Gehört der ganze Text zum Eintrag, bleibt er schlicht. */
const segmente = (k: Kontextstelle): Segment[] => {
  const teile = k.eintrag.teile ?? [], ganz = teile.every((t) => t.eintrag || !t.text.trim());
  return teile.map((t) => ({ art: t.eintrag && !ganz ? 'ziel' : 'text', zeichen: [{ text: t.text }] }));
};
const ZEIGEN = ['gegenteil', 'baut_auf', 'verwandt', 'wendet_an'];
/** Gerichtete Beziehungen heißen vom Ziel aus anders. */
const VOM_ZIEL: Record<string, string> = { baut_auf: 'Baut darauf auf', wendet_an: 'Angewendet in' };
const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function verwandte(e: Eintrag, i: Inhalt): Verwandt[] {
  const namen = new Map(i.fach.beziehungsarten.map((b) => [b.art, b.name]));
  return ZEIGEN.flatMap((art) => i.beziehungenVon(e.id).filter((b) => b.art === art)).slice(0, 5).flatMap((b) => {
    const o = i.eintrag(b.von === e.id ? b.nach : b.von);
    return o ? [{ id: o.id, klasse: 'a-wort', art: (b.nach === e.id && VOM_ZIEL[b.art]) || gross(namen.get(b.art) ?? b.art), titel: o.titel ?? '', text: '' }] : [];
  });
}

function bild(a: Parameters<Darstellung['bild']>[0], { lage, phase }: Bildlage): Bild {
  const e = a.eintrag, d = fd(e), fertig = phase === 'fertig', begriff = e.art === 'begriff', auswahl = a.typ.art === 'auswahl', einfuehrung = a.typ.art === 'einfuehrung';
  const k = einfuehrung ? undefined : a.kontext, faustregel = d.geltung === 'faustregel';
  const b: Bild = {
    klasse: k ? 'a-satz' : 'a-wort', zielklasse: 'a-wort', label: '', frage: { art: 'text', zeichen: [{ text: e.titel ?? '' }], klein: true }, ton: [], erlaeuterungen: [],
    marken: [...thema(e, lage.inhalt), ...(faustregel ? ['Faustregel'] : [])], verwandt: fertig ? verwandte(e, lage.inhalt) : [],
  };
  const erklaerung = { text: text(e), kern: fertig && a.typ.art === 'aufdecken' ? d.kernpunkt : undefined };
  if (einfuehrung) {
    b.label = begriff ? 'Neuer Begriff' : 'Neue Situation';
    b.antwort = { text: text(e) };
    const bsp = beispiel(lage, e);
    if (bsp) b.beispiel = { label: 'Beispiel', segmente: segmente(bsp), text: fd(bsp.eintrag).erklaerung };
  } else if (a.faehigkeit === 'benennen') {
    if (k) { b.frage = { art: 'satz', segmente: segmente(k) }; b.label = fd(k.eintrag).frage ?? 'Beispiel'; } else { b.frage = { art: 'text', zeichen: [{ text: text(e) }], klein: true }; b.label = auswahl ? 'Erklärung: Welcher Begriff passt?' : 'Erklärung'; }
    b.antwort = { text: e.titel ?? '' };
    b.eingabe = { lang: 'de', name: 'Begriff', vor: 'des', was: 'Begriffs', nach: '' };
    if (fertig && k) b.erlaeuterungen.push({ label: 'Begründung', text: fd(k.eintrag).erklaerung ?? '' }, { label: 'Erklärung', text: text(e) });
  } else {
    b.label = begriff ? (auswahl ? 'Begriff: Welche Erklärung passt?' : 'Begriff: Was bedeutet er?') : faustregel ? 'Situation (Faustregel)' : 'Situation';
    b.antwort = erklaerung;
    b.selbst = 'Hattest du den markierten Punkt?';
    if (fertig && faustregel) b.erlaeuterungen.push({ label: 'Faustregel', text: 'Eine gute Möglichkeit, andere Ideen können auch passen.' });
  }
  if ((fertig || einfuehrung) && begriff) {
    if (d.kuerzel?.length) b.erlaeuterungen.push({ label: 'Kürzel', text: d.kuerzel.join(', ') });
    if (d.einsatz) b.erlaeuterungen.push({ label: 'Wann (Faustregel)', text: d.einsatz });
  }
  if ((fertig || einfuehrung) && e.merkhilfe) b.erlaeuterungen.push({ label: 'Merkhilfe', text: e.merkhilfe });
  return b;
}

export const darstellung: Darstellung = {
  einheit: ['Eintrag', 'Einträge'],
  erstmals: { erklaeren: 'Erstmals selbst erklären' },
  faehigkeiten: { benennen: 'Benennen', erklaeren: 'Erklären', anwenden: 'Anwenden' },
  typen: {
    'MC-BEGRIFF': 'Begriff auswählen', 'MC-ERKL': 'Erklärung auswählen', 'MC-ANW': 'Anwendung auswählen', 'TIPP-BEGRIFF': 'Begriff tippen',
    BEISPIEL: 'Im Beispiel erkennen', ERKL: 'Selbst erklären', ANW: 'Selbst anwenden',
  },
  arten: { begriff: 'Begriffe', anwendung: 'Situationen' },
  angaben: (id, l) => {
    const e = l.inhalt.eintrag(id), d = e ? fd(e) : {};
    return {
      marken: !e ? [] : [{ begriff: 'Begriff', anwendung: 'Situation', thema: 'Thema', beispiel: 'Beispiel' }[e.art] ?? 'Eintrag', ...(d.geltung === 'faustregel' ? ['Faustregel'] : [])],
      erlaeuterungen: [
        ...(d.kuerzel?.length ? [{ label: 'Kürzel', text: d.kuerzel.join(', ') }] : []), ...(d.einsatz ? [{ label: 'Wann (Faustregel)', text: d.einsatz }] : []),
        ...(d.erklaerung ? [{ label: 'Begründung', text: d.erklaerung }] : []), ...(e?.merkhilfe ? [{ label: 'Merkhilfe', text: e.merkhilfe }] : []),
      ],
    };
  },
  kontext: (k, zu) => ({ segmente: segmente({ eintrag: k, teil: k.teile?.find((t) => t.eintrag === zu) ?? k.teile![0]!, luecke: false, zahl: 0 }), text: fd(k).erklaerung }),
  bild,
  option: (id, a, l) => {
    const e = l.inhalt.eintrag(id);
    if (!e) return { text: id };
    return a.faehigkeit === 'benennen' ? { text: e.titel ?? '' } : { text: text(e), heisst: e.id === a.eintrag.id ? undefined : e.titel };
  },
  kurz: (id, l) => { const e = l.inhalt.eintrag(id); return { klasse: { thema: 'a-thema', beispiel: 'a-satz' }[e?.art ?? ''] ?? 'a-wort', titel: e?.titel ?? (e?.teile?.map((t) => t.text).join('') || id), text: e ? text(e) : '' }; },
};
