import { standardregeln } from './inhalt.ts';
import type { Fachmodul } from './modul.ts';
import { EIGEN, type Eintrag, type FachDeklaration, type Lernregeln, type Paket } from './types.ts';

const SCHEMA = 2;

/** Was die Datenbank vom bisherigen Stand weiß. */
export interface Bestand {
  eintraege: { id: string; entfallen: boolean }[];
}

/** Prüft ein Paket vollständig. Eine leere Liste heißt: darf eingespielt werden. */
export function pruefePaket(p: Paket, bestand?: Bestand, modul?: Pick<Fachmodul, 'regeln' | 'pruefe'>): string[] {
  const f: string[] = [], m = p.manifest, fach = m.fach;
  if (m.schemaVersion !== SCHEMA) return [`Schema ${m.schemaVersion} wird nicht unterstützt, erwartet wird ${SCHEMA}.`];
  if (!fach?.id || !fach.arten?.length) return ['Im Manifest fehlt die Fach-Deklaration.'];

  if (!/^[^\s:]+$/.test(fach.id)) return ['Die Kennung des Fachs darf weder Leerzeichen noch Doppelpunkt enthalten.'];
  for (const k of ['name', 'modulname'] as const) if ((k === 'name' || (fach[k] ?? null) !== null) && (typeof fach[k] !== 'string' || !fach[k].trim())) f.push(`Die Deklaration nennt keinen gültigen Text für „${k}“.`);
  const jaNein = (x: { id: string; entfallen?: unknown }) => { if (x.entfallen !== undefined && x.entfallen !== null && typeof x.entfallen !== 'boolean') f.push(`${x.id}: „entfallen“ ist weder true noch false.`); };

  const arten = new Map(fach.arten.map((a) => [a.art, a])), eintraege = new Map<string, Eintrag>();
  for (const e of p.eintraege) {
    if (typeof e.id !== 'string' || !/^\S+$/.test(e.id)) { f.push('Eintrag ohne gültige ID.'); continue; }
    jaNein(e);
    if (e.id.startsWith(EIGEN)) f.push(`${e.id}: Das Präfix „${EIGEN}“ ist eigenen Einträgen vorbehalten.`);
    if (!e.id.startsWith(`${fach.id}:`)) f.push(`${e.id}: gehört nicht zum Fach ${fach.id}.`);
    if (eintraege.has(e.id)) f.push(`${e.id}: doppelte ID.`);
    if (!arten.has(e.art)) f.push(`${e.id}: unbekannte Art „${e.art}“.`);
    eintraege.set(e.id, e);
  }

  const formen = new Set(fach.formen?.map((x) => x.form)), kontext = (e?: Eintrag) => !!e && arten.get(e.art)?.rolle === 'kontext';
  const lies = (e: Eintrag, pfad: string) => pfad.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), e);
  for (const e of eintraege.values()) {
    const nummern = (e.bedeutungen ?? []).map((b) => b.nr);
    if (e.bedeutungen?.some((b) => !Array.isArray(b.texte) || !b.texte.length || b.texte.some((t) => typeof t !== 'string' || !t.trim()))) f.push(`${e.id}: Bedeutung ohne Text.`);
    if (nummern.some((n) => !Number.isInteger(n))) f.push(`${e.id}: Bedeutung ohne Nummer.`);
    if (new Set(nummern).size !== nummern.length) f.push(`${e.id}: Bedeutungsnummer doppelt.`);
    const faehigkeiten = new Set(arten.get(e.art)?.faehigkeiten.map((x) => x.id)), texte = (v: unknown) => Array.isArray(v) && v.every((t) => typeof t === 'string' && t.trim());
    if (e.titel !== undefined && e.titel !== null && (typeof e.titel !== 'string' || !e.titel.trim())) f.push(`${e.id}: leerer Titel.`);
    for (const feld of ['antworten', 'ungenau'] as const) {
      for (const [k, v] of Object.entries(e[feld] ?? {})) if (!faehigkeiten.has(k) || !texte(v)) f.push(`${e.id}: „${feld}.${k}“ ist keine Textliste zu einer Fähigkeit dieser Art.`);
    }
    if (e.ohne && !(texte(e.ohne) && e.ohne.every((x) => faehigkeiten.has(x)))) f.push(`${e.id}: „ohne“ nennt eine unbekannte Fähigkeit.`);
    if (e.entfallen) continue;
    for (const x of arten.get(e.art)?.faehigkeiten ?? []) {
      if (e.ohne?.includes(x.id)) continue;
      const da = x.antwortAus.some((a) => { const v = lies(e, a); return Array.isArray(v) ? v.length > 0 : typeof v === 'string' && v !== ''; });
      if (!da) f.push(`${e.id}: keine Antwort für „${x.id}“.`);
    }
    for (const t of e.teile ?? []) {
      if (typeof t.text !== 'string') { f.push(`${e.id}: Teil ohne Text.`); continue; }
      if (/\r|\n{3}|<\/?[a-z]/i.test(t.text)) f.push(`${e.id}: unerlaubte Zeichen im Text eines Teils.`);
      if (t.luecke && t.text.includes('\n')) f.push(`${e.id}: Zeilenumbruch in einer Lücke.`);
      if (t.form && formen.size && !formen.has(t.form)) f.push(`${e.id}: unbekannte Form „${t.form}“.`);
      if (!t.eintrag) continue;
      const ziel = eintraege.get(t.eintrag);
      if (!ziel) { f.push(`${e.id}: verweist auf unbekannten Eintrag ${t.eintrag}.`); continue; }
      const sinne = ziel.bedeutungen ?? [];
      if (t.sinn === undefined ? sinne.length > 1 : !sinne.some((b) => b.nr === t.sinn)) f.push(`${e.id}: Teil „${t.text}“ nennt keinen gültigen Sinn von ${ziel.id}.`);
    }
  }

  const beziehungsarten = new Map(fach.beziehungsarten.map((b) => [b.art, b])), ids = new Set<string>();
  const pruefeId = (id: string) => {
    if (typeof id !== 'string' || !id.startsWith(`${fach.id}:`) || /\s/.test(id)) f.push(`${id}: gehört nicht zum Fach ${fach.id}.`);
    if (ids.has(id) || eintraege.has(id)) f.push(`${id}: doppelte ID.`);
    ids.add(id);
  };
  for (const b of p.beziehungen) {
    pruefeId(b.id);
    jaNein(b);
    if (!beziehungsarten.has(b.art)) f.push(`${b.id}: unbekannte Beziehungsart „${b.art}“.`);
    const von = eintraege.get(b.von), nach = eintraege.get(b.nach);
    if (!von || !nach) { f.push(`${b.id}: ${b.von} oder ${b.nach} fehlt.`); continue; }
    if (b.entfallen) continue;
    if (kontext(nach)) f.push(`${b.id}: Eine Beziehung darf nicht auf einen Kontext zeigen.`);
    if (kontext(von)) {
      if (beziehungsarten.get(b.art)?.wirkung !== 'sperrt_falsche_antwort') f.push(`${b.id}: „${b.art}“ darf nicht von einem Kontext ausgehen.`);
      if (von.teile?.some((t) => t.eintrag === b.nach)) f.push(`${b.id}: ${b.nach} ist in diesem Kontext selbst die richtige Antwort.`);
    }
  }

  for (const x of p.medien) {
    pruefeId(x.id);
    jaNein(x);
    if (typeof x.datei !== 'string' || !/\.(mp3|ogg|opus|m4a|wav)$/i.test(x.datei)) f.push(`${x.id}: „datei“ nennt keine Aufnahme.`);
    if (!eintraege.has(x.zu)) f.push(`${x.id}: gehört zu unbekanntem Eintrag ${x.zu}.`);
    if (!/^[0-9a-f]{64}$/.test(x.sha256 ?? '')) f.push(`${x.id}: Prüfsumme fehlt.`);
  }

  if (fach.bereiche !== undefined && fach.bereiche !== null) f.push(...pruefeBereiche(fach));
  // Der Kartensatz darf einzelne Regeln überschreiben, geprüft wird das Ergebnis.
  if (fach.lernregeln) f.push(...pruefeRegeln(fach, { ...(modul?.regeln ?? standardregeln(fach)), ...fach.lernregeln }));
  if (!f.length && modul?.pruefe) f.push(...modul.pruefe(p));
  // Vollständige Lieferung: Was verschwindet, muss ausdrücklich entfallen.
  for (const b of bestand?.eintraege ?? []) if (!b.entfallen && !eintraege.has(b.id)) f.push(`${b.id}: fehlt in der Lieferung, ohne als entfallen markiert zu sein.`);
  return f;
}

/** Prüft, ob alle Verweise der Lernregeln aufgehen. */
export function pruefeRegeln(fach: FachDeklaration, r: Partial<Lernregeln>): string[] {
  const f: string[] = [], typen = new Map((r.typen ?? []).map((t) => [t.id, t]));
  const kennt = (id: string | undefined, wo: string) => { if (id && !typen.has(id)) f.push(`Lernregeln: ${wo} nennt unbekannten Aufgabentyp „${id}“.`); };
  for (const t of typen.values()) {
    kennt(t.ersatz, t.id); kennt(t.ohneTippen, t.id);
    if (t.falscheAus !== undefined && !t.braucht?.includes('kontext')) f.push(`Lernregeln: ${t.id} nimmt falsche Antworten aus einem Kontext, braucht aber keinen.`);
  }
  for (const x of r.faehigkeiten ?? []) if (x.runde !== undefined && !(Number.isInteger(x.runde) && x.runde >= 2 && x.runde <= 10)) f.push(`Lernregeln: „runde“ ist bei ${x.art}/${x.faehigkeit} keine ganze Zahl von 2 bis 10.`);
  for (const a of fach.arten) for (const x of a.faehigkeiten) {
    const regel = r.faehigkeiten?.find((y) => y.art === a.art && y.faehigkeit === x.id);
    if (!regel) { f.push(`Lernregeln: ${a.art}/${x.id} fehlt.`); continue; }
    if (regel.oeffnet === 'einfuehrung' && !regel.neu.einfuehrung) f.push(`Lernregeln: ${a.art}/${x.id} hat keine Einführung.`);
    for (const id of [regel.neu.einfuehrung, ...regel.neu.uebung, regel.neu.erste, ...regel.stufen.flatMap((s) => s.typen)]) kennt(id, `${a.art}/${x.id}`);
  }
  return f;
}

/** Prüft die Lernbereiche: Jede Fähigkeit jeder Art steht in genau einem, und genau einer ist der Hauptbereich. */
export function pruefeBereiche(fach: FachDeklaration): string[] {
  const f: string[] = [], alle = new Map(fach.arten.flatMap((a) => a.faehigkeiten.map((x): [string, string[]] => [`${a.art}/${x.id}`, []]))), ids = new Set<string>();
  if (!Array.isArray(fach.bereiche)) return ['Lernbereiche: „bereiche“ ist keine Liste.'];
  if (!fach.bereiche.length) return f;
  for (const b of fach.bereiche) {
    if (typeof b?.id !== 'string' || !/^[a-z0-9_-]+$/.test(b.id)) { f.push('Lernbereiche: Eine Kennung fehlt oder enthält mehr als Kleinbuchstaben, Ziffern, „-“ und „_“.'); continue; }
    if (ids.has(b.id)) f.push(`Lernbereiche: „${b.id}“ gibt es doppelt.`);
    ids.add(b.id);
    if (typeof b.name !== 'string' || !b.name.trim()) f.push(`Lernbereiche: „${b.id}“ hat keinen Namen.`);
    if (b.haupt !== undefined && typeof b.haupt !== 'boolean') f.push(`Lernbereiche: „haupt“ ist bei „${b.id}“ weder true noch false.`);
    if (!Array.isArray(b.umfasst) || !b.umfasst.length || b.umfasst.some((u) => typeof u?.art !== 'string' || !Array.isArray(u.faehigkeiten) || !u.faehigkeiten.length)) { f.push(`Lernbereiche: „umfasst“ nennt bei „${b.id}“ nicht je Art eine Liste von Fähigkeiten.`); continue; }
    for (const u of b.umfasst) for (const x of u.faehigkeiten) {
      const da = alle.get(`${u.art}/${x}`);
      if (da) da.push(b.id); else f.push(`Lernbereiche: „${b.id}“ nennt ${u.art}/${x}, das gibt es nicht.`);
    }
    if (b.einheit !== undefined && !(Array.isArray(b.einheit) && b.einheit.length === 2 && b.einheit.every((t) => typeof t === 'string' && t.trim()))) f.push(`Lernbereiche: „einheit“ nennt bei „${b.id}“ nicht zwei Wörter, für einen und für mehrere.`);
    const zahl = (name: string, w: unknown, von: number, bis: number, ganz = true) => { if (w !== undefined && !(typeof w === 'number' && w >= von && w <= bis && (!ganz || Number.isInteger(w)))) f.push(`Lernbereiche: „${name}“ ist bei „${b.id}“ keine${ganz ? ' ganze' : ''} Zahl von ${von} bis ${bis}.`); };
    zahl('minuten', b.minuten, 1, 120, false);
    if (b.haupt && b.minuten !== undefined) f.push(`Lernbereiche: „${b.id}“ ist der Hauptbereich und bekommt die übrige Zeit, „minuten“ gilt dort nicht.`);
    zahl('neueEintraege', b.neueEintraege, 0, 50);
    zahl('neueFaehigkeiten', b.neueFaehigkeiten, 0, 50);
    zahl('mehr', b.mehr, 1, 50);
    const w = b.langeWarteliste;
    if (w !== undefined) {
      if (typeof w !== 'object' || w === null || w.ab === undefined) { f.push(`Lernbereiche: „langeWarteliste“ nennt bei „${b.id}“ kein „ab“.`); continue; }
      zahl('langeWarteliste.ab', w.ab, 0, 10_000);
      zahl('langeWarteliste.neueEintraege', w.neueEintraege, 0, 50);
      zahl('langeWarteliste.neueFaehigkeiten', w.neueFaehigkeiten, 0, 50);
    }
  }
  if (fach.bereiche.filter((b) => b?.haupt === true).length !== 1) f.push('Lernbereiche: Genau einer muss der Hauptbereich sein („haupt“: true).');
  for (const [paar, wo] of alle) if (wo.length !== 1) f.push(`Lernbereiche: ${paar} steht ${wo.length ? `mehrmals: ${wo.join(', ')}` : 'in keinem Bereich'}.`);
  return f;
}
