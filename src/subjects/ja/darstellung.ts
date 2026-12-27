import type { Bild, Bildlage, Darstellung, Lektion, Segment, Verwandt, Zeichen } from '../../core/bild.ts';
import type { Inhalt } from '../../core/inhalt.ts';
import { kartenId, type Lernstand } from '../../core/lernstand.ts';
import { beispiel, type Kontextstelle, type Lage } from '../../core/sitzung.ts';
import type { Eintrag, Teil } from '../../core/types.ts';
import { type Ruby, teilLesung } from './index.ts';
import { formen, furigana, themendaten, uebungsdaten, vorgabeText, wortdaten } from './grammatik.ts';
import { schleifenbild } from './schrift.ts';
import { angleichen, langeVokale } from './kana.ts';

const NAMEN: Record<string, string> = {
  nomen: 'Nomen', verb: 'Verb', adjektiv: 'Adjektiv', adverb: 'Adverb', pronomen: 'Pronomen', fragewort: 'Fragewort', zahl: 'Zahl', zaehlwort: 'Zählwort',
  vor_nomen: 'vor Nomen', konjunktion: 'Konjunktion', partikel: 'Partikel', nachsilbe: 'Nachsilbe', ausdruck: 'Ausdruck',
};
/** Beziehungsarten, die nach der Antwort zu sehen sind. */
const ZEIGEN = ['gegenteil', 'verbpaar', 'baut_auf', 'verwandt', 'gleichklang'];
const FURIGANA_WEG_AB = 7;

const fd = (e: Eintrag) => (e.fachdaten ?? {}) as { on?: string[]; kun?: string[]; striche?: number; lesungen?: string[]; furigana?: Ruby[]; wortart?: string; jlpt?: string | null };
const lesung = (e: Eintrag) => fd(e).lesungen?.[0] ?? e.titel ?? '';
const hatKanji = (s: string) => /\p{Script=Han}/u.test(s);
const bedeutung = (e: Eintrag, sinn?: number) => (e.bedeutungen ?? []).filter((b) => sinn === undefined || b.nr === sinn).map((b) => b.texte.join(', ')).join('; ');
const schreibung = (e: Eintrag) => (e.titel && e.titel !== lesung(e) ? e.titel : undefined);

/** Farben nach Wortart: Verben rot, Adjektive grün, alle anderen Wörter violett, Phrasen magenta. */
const NACH_ART: Record<string, string> = { phrase: 'a-phrase', kanji: 'a-kanji', satz: 'a-satz', uebung: 'a-satz', grammatik: 'a-gram', thema: 'a-thema', zeichen: 'a-kanji' };
const klasse = (e: Eintrag) => (NACH_ART[e.art] ?? { verb: 'a-verb', adjektiv: 'a-adj' }[fd(e).wortart ?? ''] ?? 'a-wort');

const zeichenVon = (t: Teil, ohneLesung: boolean): Zeichen[] =>
  ((t.fachdaten?.furigana as Ruby[] | undefined) ?? [{ text: t.text, lesung: null }]).map((r) => ({ text: r.text, lesung: ohneLesung ? null : r.lesung }));

function segmente(k: Kontextstelle, l: { inhalt: Inhalt; stand: Lernstand }, o: { unter?: boolean; luecke?: boolean; zielOhneLesung?: boolean; alleLesungen?: boolean; hilfe?: boolean }): Segment[] {
  return (k.eintrag.teile ?? []).map((t): Segment => {
    if (t === k.teil) return { art: o.luecke ? 'luecke' : 'ziel', zeichen: zeichenVon(t, !!o.zielOhneLesung) };
    const gelesen = t.eintrag !== undefined && (l.stand.karten.get(kartenId(t.eintrag, 'kanji_lesen'))?.s ?? 0) >= FURIGANA_WEG_AB;
    const zeichen = zeichenVon(t, gelesen && !o.alleLesungen);
    if (o.unter && t.inhaltswort && t.eintrag && !l.stand.gekonnt.has(t.eintrag)) { const w = l.inhalt.eintrag(t.eintrag); if (w) return { art: 'text', zeichen, unter: (w.bedeutungen?.find((b) => b.nr === t.sinn) ?? w.bedeutungen?.[0])?.texte[0] }; }
    if (!o.hilfe || t !== k.unbekannt) return { art: 'text', zeichen };
    const e = t.eintrag ? l.inhalt.eintrag(t.eintrag) : undefined;
    return { art: 'unbekannt', zeichen, hilfe: e ? `${t.text}: ${bedeutung(e, t.sinn)}` : `${t.text} (${teilLesung(t)}) steht noch nicht in deinen Wörtern.` };
  });
}

const verstecktLesungen = (k: Kontextstelle, l: Lage) => (k.eintrag.teile ?? []).some((t) => t !== k.teil && t.eintrag && t.fachdaten?.furigana && (l.stand.karten.get(kartenId(t.eintrag, 'kanji_lesen'))?.s ?? 0) >= FURIGANA_WEG_AB);

function verwandte(e: Eintrag, inhalt: Inhalt): Verwandt[] {
  const namen = new Map(inhalt.fach.beziehungsarten.map((b) => [b.art, b.name])), aus: Verwandt[] = [];
  for (const art of ZEIGEN) for (const b of inhalt.beziehungenVon(e.id)) {
    if (b.art !== art) continue;
    const o = inhalt.eintrag(b.von === e.id ? b.nach : b.von);
    if (!o || o.entfallen || aus.some((x) => x.id === o.id)) continue;
    const name = art === 'baut_auf' ? (b.nach === e.id ? (e.art === 'grammatik' ? 'Grundlage' : 'Grundwort') : 'Baut darauf auf') : (namen.get(art) ?? art);
    aus.push({ id: o.id, klasse: klasse(o), art: name.charAt(0).toUpperCase() + name.slice(1), titel: o.titel ?? '', lang: o.art === 'grammatik' ? undefined : 'ja', text: bedeutung(o) });
  }
  return aus.slice(0, 5);
}

const alleZeichen = (e: Eintrag): Zeichen[] => (e.teile ?? []).flatMap((t) => zeichenVon(t, false));
const reinerText = (z: Zeichen[]) => z.map((x) => x.text).join('');

function lektion(e: Eintrag, inhalt: Inhalt): Lektion {
  const d = themendaten(e), saetze = new Map(inhalt.kontexteVon(e.id).map((k) => [reinerText(alleZeichen(k)), k.id]));
  return {
    titel: e.titel ?? '', frage: d.frage, kurz: d.kurzantwort ?? [], erklaerung: d.erklaerung ?? [], aufbau: d.aufbau ?? [],
    tabelle: (d.tabelle ?? []).map((z) => ({ von: z.grundform, zu: z.ergebnis, heisst: z.bedeutung })),
    beispiele: (d.beispiele ?? []).map((b) => { const id = saetze.get(reinerText(b.furigana)); return { zeichen: b.furigana, text: b.bedeutung, ton: id && inhalt.tonVon(id) ? id : undefined }; }),
  };
}

/** Grammatik: Der Name des Themas verriete die Antwort und steht deshalb erst danach da. */
function grammatikbild(a: Parameters<Darstellung['bild']>[0], { lage, phase, hilfen }: Bildlage): Bild {
  const { inhalt } = lage, e = a.eintrag, k = a.kontext, fertig = phase === 'fertig', einfuehrung = a.typ.art === 'einfuehrung', auswahl = a.typ.art === 'auswahl';
  const d = themendaten(e), titel: Bild['frage'] = { art: 'text', zeichen: [{ text: e.titel ?? '' }], klein: true };
  const nr = a.runde ? `${a.runde.nr} von ${a.runde.von} ${a.runde.nr > 1 ? 'zum Thema von vorhin' : 'zu einem Thema'}: ` : '';
  const b: Bild = {
    klasse: 'a-gram', zielklasse: 'a-gram', label: 'Neues Thema', frage: titel, erlaeuterungen: [], ton: [], marken: ['Grammatik'], lektion: lektion(e, inhalt),
    verwandt: fertig && !einfuehrung ? verwandte(e, inhalt).slice(0, 3) : [],
  };
  if (einfuehrung) return b;
  const ja = ' in Rōmaji oder Kana', wort = a.form && inhalt.eintrag(a.form.wort);
  if (wort) {
    const vorNomen = d.formuebung?.form === 'vor_nomen';
    b.label = `${nr}${vorNomen ? 'Wie steht das Wort vor einem Nomen?' : 'Welche Form ist gesucht?'}`;
    b.frage = { art: 'text', zeichen: fd(wort).furigana ?? [{ text: wort.titel ?? '' }], lang: 'ja' };
    b.vorgabe = { zeichen: [], text: vorgabeText(e, inhalt) };
    b.vorher = { label: 'Bedeutung der Grundform', text: bedeutung(wort) };
    const [text, gelesen] = a.form!.loesungen;
    b.antwort = { text: text!, zeichen: furigana(text!, gelesen), lang: 'ja' };
    b.eingabe = { lang: 'ja', name: 'Form auf Japanisch', vor: 'der', was: 'Form', nach: ja, ...(vorNomen && { folgt: '＋ Nomen' }) };
    b.selbst = 'Hattest du die Form so?';
    // Bei い-Adjektiven gleicht die Lösung der Grundform, ohne Erklärung sähe das nach einem Fehler aus
    if (fertig && vorNomen) b.erlaeuterungen.push({ label: 'Regel', text: wortdaten(wort).beugung === 'na' ? 'な-Adjektive brauchen な.' : 'い-Adjektive bleiben vor dem Nomen unverändert.' });
    if (fertig) b.erlaeuterungen.push({ label: 'Bedeutung der Grundform', text: bedeutung(wort) });
    return b;
  }
  if (!k) {
    b.label = `${nr}Thema: Wie geht das?`;
    b.antwort = { text: reinerText(d.kurzantwort ?? []) };
    return b;
  }
  const luecke = a.typ.art === 'luecke' || !!a.typ.luecke, uebersetzung = k.eintrag.bedeutungen?.[0]?.texte[0] ?? '';
  b.klasse = 'a-satz';
  b.frage = { art: 'satz', segmente: segmente(k, lage, { unter: true, luecke: luecke && !fertig, alleLesungen: fertig || hilfen.has('furigana') }), lang: 'ja' };
  if (!fertig && !hilfen.has('furigana') && verstecktLesungen(k, lage)) b.hilfe = { id: 'furigana', text: 'Furigana einblenden', erschwert: false };
  if (inhalt.tonVon(k.eintrag.id)) b.ton = [{ zu: k.eintrag.id, name: 'Satz' }];
  if (luecke) {
    const v = uebungsdaten(k.eintrag).vorgabe;
    b.label = `${nr}${auswahl ? 'Was passt in die Lücke?' : 'Satz mit Lücke'}`;
    b.vorher = { label: 'Bedeutung', text: uebersetzung };
    // Zur Auswahl stehen Formen, die Vorgabe nähme sie vorweg
    if (v && !auswahl) b.vorgabe = { zeichen: v.grundform ?? [], lang: 'ja', text: v.text };
    b.antwort = { text: uebersetzung };
    b.eingabe = { lang: 'ja', name: 'Antwort auf Japanisch', vor: 'der', was: 'Lücke', nach: ja };
    b.selbst = 'Hattest du die Lücke so?';
    if (auswahl && fertig) b.erlaeuterungen.push({ label: 'Bedeutung', text: uebersetzung });
  } else {
    b.label = auswahl ? 'Satz: Welche Übersetzung passt?' : 'Satz: Was heißt das?';
    b.tonFrage = k.eintrag.id;
    b.antwort = { text: uebersetzung };
    b.selbst = 'Hast du den Satz so verstanden?';
  }
  return b;
}

/** Nur was in diesem Wort vorkommt: lange Vokale, kleines っ, Tonhöhe. */
export function aussprache(e: Eintrag): string {
  const l = angleichen(e.art === 'satz' ? (e.teile ?? []).map(teilLesung).join('') : lesung(e)), worauf: string[] = [];
  // Das う am Ende eines Verbs ist eine eigene Silbe, kein langer Vokal
  if (langeVokale(fd(e).wortart === 'verb' ? l.replace(/う$/, '') : l).includes('ー')) worauf.push('den langen Vokal');
  if (l.includes('っ')) worauf.push('die kleine Pause beim っ');
  return `Hör ${worauf.length ? `auf ${worauf.join(', auf ')} und ` : ''}darauf, ob und wo die Stimme sinkt.`;
}

const gross = (text: string): Bild['frage'] => ({ art: 'text', zeichen: [{ text }], lang: 'ja' });

function bild(a: Parameters<Darstellung['bild']>[0], bildlage: Bildlage): Bild {
  if (a.eintrag.art === 'grammatik') return grammatikbild(a, bildlage);
  const { lage, phase, hilfen, unterschied } = bildlage;
  const { inhalt } = lage, e = a.eintrag, k = a.kontext, fertig = phase === 'fertig', phrase = e.art === 'phrase';
  const farbe = klasse(e), f = a.faehigkeit, wort = phrase ? 'Phrase' : 'Vokabel', auswahl = a.typ.art === 'auswahl';
  const einfuehrung = a.typ.art === 'einfuehrung', raten = einfuehrung && phase === 'raten' && !!k;
  const luecke = a.typ.art === 'luecke', imSatz = !!k && !einfuehrung;
  const bsp = einfuehrung ? k : beispiel(lage, e);
  const zeigeSatz = imSatz || raten;
  const b: Bild = {
    klasse: zeigeSatz ? 'a-satz' : farbe, zielklasse: farbe, label: wort, frage: gross(lesung(e)), erlaeuterungen: [], verwandt: fertig ? verwandte(e, inhalt) : [],
    marken: phrase ? ['Phrase', ...(e.situation ? [e.situation] : [])] : [NAMEN[fd(e).wortart ?? ''] ?? 'Vokabel', ...(fd(e).jlpt ? [fd(e).jlpt!] : [])],
    ton: [{ zu: e.id, name: wort }, ...(bsp ? [{ zu: bsp.eintrag.id, name: 'Satz' }] : [])].filter((t) => inhalt.tonVon(t.zu)),
  };
  // Bei Phrasen steht der Satz samt Furigana, bei Wörtern die Lesung.
  const phrasenzeichen = (e.teile ?? []).flatMap((t) => zeichenVon(t, false));
  if (phrase) b.frage = { art: 'text', zeichen: phrasenzeichen.length ? phrasenzeichen : [{ text: e.titel ?? '' }], lang: 'ja', klein: true };
  const jaFrage = b.frage;
  const satz = (o: Parameters<typeof segmente>[2]): Bild['frage'] => ({ art: 'satz', segmente: segmente(k!, lage, { alleLesungen: hilfen.has('furigana'), hilfe: !fertig, ...o }), lang: 'ja' });
  const satzhilfe = () => { if (k && !fertig && !hilfen.has('furigana') && verstecktLesungen(k, lage)) b.hilfe = { id: 'furigana', text: 'Furigana einblenden', erschwert: false }; };

  if (einfuehrung) {
    b.label = raten ? 'Neues Wort im Satz' : `Neue ${wort}`;
    if (raten) { b.frage = satz({}); b.raten = `Was könnte ${e.titel} heißen?`; b.tonFrage = k!.eintrag.id; } else b.antwort = { text: bedeutung(e) };
  } else if (f === 'verstehen') {
    if (imSatz) {
      b.frage = satz({});
      b.label = fertig ? 'Satz' : 'Satz: Was heißt das markierte Wort?';
      if (!fertig) b.tonFrage = k!.eintrag.id;
      satzhilfe();
    } else {
      b.tonFrage = e.id;
      if (a.typ.id === 'HOER-DE' && !fertig && !hilfen.has('kana') && !unterschied) {
        b.frage = { art: 'hoeren' };
        b.label = `${wort}, nur Ton`;
        b.hilfe = { id: 'kana', text: 'Kana einblenden', erschwert: true };
      }
      if (auswahl) b.label += ': Welche Bedeutung passt?';
      if (unterschied && !fertig && schreibung(e)) b.schild = { text: e.titel!, lang: 'ja' };
    }
    b.antwort = { text: bedeutung(e, imSatz ? k!.teil.sinn : undefined) };
    b.eingabe = { lang: 'de', name: 'Antwort auf Deutsch', vor: 'der', was: 'Bedeutung', nach: '' };
  } else if (f === 'abrufen') {
    const ja = 'in Rōmaji oder Kana';
    b.antwort = { text: phrase ? e.titel! : lesung(e), lang: 'ja' };
    if (luecke) {
      const s = inhalt.start, stand = lage.stand.karten.get(kartenId(e.id, f))?.s ?? 0;
      const hinweis = stand < (a.typ.hinweisUnterS ?? s.gekonntAbS) || unterschied ? ` („${bedeutung(e, k!.teil.sinn)}“)` : '';
      b.frage = satz({ luecke: !fertig });
      b.label = 'Satz mit Lücke';
      b.vorher = { label: 'Bedeutung', text: bedeutung(k!.eintrag) };
      b.antwort = { text: bedeutung(k!.eintrag) };
      b.eingabe = { lang: 'ja', name: 'Antwort auf Japanisch', vor: 'der', was: 'Lücke', nach: `${hinweis} ${ja}` };
      satzhilfe();
    } else {
      b.frage = { art: 'text', zeichen: [{ text: bedeutung(e) }], klein: phrase };
      b.label = auswahl ? `Bedeutung: Welche ${wort} passt?` : phrase && e.situation ? `Bedeutung (${e.situation})` : 'Bedeutung';
      if (bsp && !fertig && !auswahl && a.typ.art !== 'kacheln' && !phrase) b.vorher = { label: 'Beispiel', text: bedeutung(bsp.eintrag) };
      b.eingabe = { lang: 'ja', name: 'Antwort auf Japanisch', vor: 'der', was: phrase ? 'Phrase' : ['verb', 'adjektiv'].includes(fd(e).wortart ?? '') ? 'Grundform' : 'Vokabel', nach: ` ${ja}` };
    }
  } else {
    // Kanji lesen: Das gefragte Wort trägt keine Lesung, sein Ton kommt erst danach.
    if (imSatz) { b.frage = satz({ zielOhneLesung: !fertig }); satzhilfe(); } else b.frage = gross(e.titel ?? '');
    b.label = auswahl ? `Kanji: Welche Lesung passt${(k?.teil.form ?? 'grundform') === 'grundform' ? '' : ' zur Grundform'}?` : fertig ? (imSatz ? 'Satz' : 'Kanji') : imSatz ? 'Satz: Wie liest man das markierte Wort?' : 'Kanji: Wie liest man das?';
    b.antwort = { text: imSatz ? teilLesung(k!.teil) : lesung(e), lang: 'ja' };
    b.eingabe = { lang: 'ja', name: 'Lesung', vor: 'der', was: 'Lesung', nach: ' in Rōmaji oder Kana' };
    if (fertig) b.erlaeuterungen.push({ label: 'Bedeutung', text: bedeutung(e, k?.teil.sinn) });
  }

  if (fertig || (einfuehrung && !raten)) {
    if (f !== 'kanji_lesen' && !imSatz && !phrase && schreibung(e) && hatKanji(e.titel!)) b.schildNachher = { text: e.titel!, lang: 'ja' };
    if (imSatz) {
      if (!luecke) b.erlaeuterungen.unshift({ label: 'Übersetzung', text: bedeutung(k!.eintrag) });
      b.ton.reverse();
      if (luecke) b.verwandt.unshift({ id: e.id, klasse: farbe, art: ['verb', 'adjektiv'].includes(fd(e).wortart ?? '') ? 'Grundform' : 'Vokabel', titel: e.titel! + (schreibung(e) ? ` (${lesung(e)})` : ''), lang: 'ja', text: bedeutung(e) });
    } else if (bsp && !phrase) b.beispiel = { label: 'Beispiel', segmente: segmente(bsp, lage, { alleLesungen: true }), lang: 'ja', text: bedeutung(bsp.eintrag) };
    if (e.merkhilfe) b.erlaeuterungen.push({ label: 'Merkhilfe', text: e.merkhilfe });
    if (phrase && f === 'abrufen') b.antwort = { text: e.titel!, lang: 'ja' };
  }
  if (phrase && f === 'verstehen') b.frage = jaFrage;
  return b;
}

export const darstellung: Darstellung = {
  schleife: schleifenbild,
  einheit: ['Wort', 'Wörter'],
  einheiten: { grammatik: ['Thema', 'Themen'], zeichen: ['Zeichen', 'Zeichen'] },
  eigenes: 'Eigenes Wort',
  erstmals: { anwenden: 'Erstmals selbst anwenden', abrufen: 'Erstmals auf Japanisch antworten', kanji_lesen: 'Erstmals Kanji lesen' },
  zusatz: { text: '言の葉', lang: 'ja' },
  faehigkeiten: { lesen: 'Lesen', verstehen: 'Verstehen', abrufen: 'Auf Japanisch antworten', kanji_lesen: 'Kanji lesen', erkennen: 'Erkennen', anwenden: 'Anwenden' },
  faehigkeitenKurz: { abrufen: 'Japanisch', kanji_lesen: 'Kanji' },
  typen: {
    'MC-HOER': 'Bedeutung auswählen', 'MC-JP': 'Japanisches Wort auswählen', 'MC-LES': 'Lesung im Satz auswählen', 'MC-LES-WORT': 'Lesung auswählen', KACHELN: 'Aus Kacheln legen',
    'TIPP-DE': 'Bedeutung tippen', 'HOER-DE': 'Nur gehört, Bedeutung tippen', 'SATZ-DE': 'Bedeutung im Satz tippen', LUECKE: 'Lücke im Satz füllen', 'TIPP-JP': 'Auf Japanisch tippen',
    'TIPP-LES': 'Lesung tippen', 'TIPP-LES-SATZ': 'Lesung im Satz tippen', AUFDECKEN: 'Selbst beurteilen',
    'MC-GR': 'Übersetzung auswählen', 'SATZ-GR': 'Satz verstehen', 'MC-LUECKE-GR': 'Form für die Lücke auswählen', 'LUECKE-GR': 'Form in die Lücke tippen', 'LUECKE-GR-AUF': 'Lücke selbst beurteilen',
    FORM: 'Form bilden', 'FORM-AUF': 'Form selbst beurteilen', 'THEMA-GR': 'Thema selbst beurteilen',
    'TIPP-KANA': 'Zeichen lesen', 'HOER-KANA': 'Zeichen nach Gehör auswählen', 'WORT-KANA': 'Wort lesen', 'KANA-AUF': 'Zeichen selbst beurteilen',
  },
  aussprache,
  verstaendlich: 'Verständliche Sätze',
  arten: { wort: 'Wörter', phrase: 'Phrasen', grammatik: 'Grammatik' },
  nachschlagen: { grammatik: 'Nachschlagen' },
  abschnitt: (e) => { const d = themendaten(e); return e.art === 'grammatik' && d.stufe ? `Stufe ${d.stufe}: ${d.stufenname ?? ''}` : undefined; },
  gesucht: (a, l) => { const e = l.inhalt.eintrag(a.eintrag), w = l.inhalt.eintrag(a.kontext ?? ''), u = e && themendaten(e).formuebung; return u && w?.art === 'wort' ? formen(u, w)[0] : undefined; },
  klassen: { 'a-wort': 'Nomen und andere', 'a-verb': 'Verben', 'a-adj': 'Adjektive', 'a-phrase': 'Phrasen', 'a-gram': 'Grammatik' },
  angaben: (id, l) => {
    const e = l.inhalt.eintrag(id), erlaeuterungen: { label: string; text: string; lang?: string }[] = [];
    if (!e) return { marken: [], erlaeuterungen };
    const d = fd(e);
    if (e.art === 'kanji') {
      if (d.on?.length) erlaeuterungen.push({ label: 'On-Lesungen', text: d.on.join('、'), lang: 'ja' });
      if (d.kun?.length) erlaeuterungen.push({ label: 'Kun-Lesungen', text: d.kun.join('、'), lang: 'ja' });
    }
    if (e.merkhilfe) erlaeuterungen.push({ label: 'Merkhilfe', text: e.merkhilfe });
    if (e.art === 'grammatik') return { erlaeuterungen, lektion: lektion(e, l.inhalt), marken: ['Grammatik', l.inhalt.eintrag(id)?.bereich, themendaten(e).stufenname].filter((x): x is string => !!x) };
    return { erlaeuterungen, marken: ({ wort: [NAMEN[d.wortart ?? ''] ?? 'Vokabel', d.jlpt], phrase: ['Phrase', e.situation], kanji: ['Kanji', d.striche && `${d.striche} ${d.striche === 1 ? 'Strich' : 'Striche'}`], thema: ['Thema'], satz: ['Satz'] }[e.art] ?? []).filter((x): x is string => !!x) };
  },
  kontext: (k, zu, l) => {
    const teil = k.teile?.find((t) => t.eintrag === zu);
    return { segmente: teil ? segmente({ eintrag: k, teil, luecke: false, zahl: 0 }, l, { alleLesungen: true }) : (k.teile ?? []).map((t) => ({ art: 'text' as const, zeichen: zeichenVon(t, false) })), lang: 'ja', text: bedeutung(k) };
  },
  bild,
  option: (id, a, l) => {
    const e = l.inhalt.eintrag(id);
    if (!e) return { text: id, lang: a.typ.luecke ? 'ja' : undefined };
    if (a.faehigkeit === 'verstehen') return { text: bedeutung(e), heisst: e.art === 'phrase' ? e.titel : lesung(e) };
    return { text: e.art === 'phrase' ? e.titel! : lesung(e), lang: 'ja', heisst: a.faehigkeit === 'kanji_lesen' ? e.titel : bedeutung(e) };
  },
  kurz: (id, l) => {
    const e = l.inhalt.eintrag(id);
    if (!e) return { klasse: 'a-wort', titel: id, text: '' };
    if (e.art === 'grammatik') return { klasse: 'a-gram', titel: e.titel ?? '', text: reinerText(themendaten(e).kurzantwort ?? []), satz: true };
    if (e.art === 'zeichen') return { klasse: klasse(e), titel: e.titel ?? '', lang: 'ja', text: schleifenbild.laut(e) ?? 'nur im Wort', ton: l.inhalt.tonVon(e.id) ? e.id : undefined };
    if (e.art === 'thema') return { klasse: klasse(e), titel: e.titel ?? '', text: '' };
    return { klasse: klasse(e), titel: e.titel ?? (e.teile ?? []).map((t) => t.text).join(''), lang: 'ja', neben: e.art === 'wort' && schreibung(e) ? lesung(e) : undefined, text: bedeutung(e), ton: l.inhalt.tonVon(e.id) ? e.id : undefined };
  },
  beispiel: (id, l) => {
    const e = l.inhalt.eintrag(id), k = e && beispiel(l, e);
    return k && { segmente: segmente(k, l, { alleLesungen: true }), lang: 'ja', text: bedeutung(k.eintrag) };
  },
};
