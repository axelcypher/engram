import { readFile } from 'node:fs/promises';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ZUSTAENDE } from '../core/graph.ts';
import { MELDEGRUENDE } from '../core/startwerte.ts';
import { EREIGNISTYPEN, type Ereignistyp } from '../core/types.ts';
import { konten } from './agentenplan.ts';
import { Importfehler } from './bestand.ts';
import type { Db } from './db.ts';
import { eintragsstand, lernliste, lernstand, oeffneMit, protokoll } from './lernansicht.ts';
import type { Lernbegleiter, Lernwahl } from './lernen.ts';
import { bearbeite, eigenes, nimmSchrittZurueck, stelleEin } from './lernpflege.ts';
import type { Medienablage } from './medien.ts';

export const LERNHINWEISE = `Lernen eines Kontos: Die Werkzeuge mit „konto“ sehen und tun dasselbe wie der angemeldete Mensch in der App.
- „konten“ nennt die Konten. Nimm nur das, für das du beauftragt bist, und schreib nur, was dieser Mensch gerade will: Antworten und Einstellungen verändern seinen Lernplan.
- Ablauf: „lernstand“ zeigt, was ansteht, und mit „fach“ auch den Rückblick auf den Tag, „naechste_aufgabe“ stellt eine Frage, „beantworte“ wertet die Antwort. Gib die Antworten des Menschen weiter, nie eigene. Zum Ausprobieren gibt es „uebe“, das den Lernplan nicht verändert.
- Kann der Mensch gerade nichts hören, nimm „ohne_ton“, sonst kommen auch reine Hörfragen. 【…】 markiert die gefragte Stelle, ＿＿ ist die Lücke, Lesungen stehen in Klammern hinter der Schreibung.
- Zurücknehmen, Löschen und Zusammenführen zeigen erst nur, was passieren würde, und gelten mit „bestaetigt“: true. Das Protokoll wird nie gelöscht, nur ergänzt.
- Konten anlegen, löschen oder zurücksetzen und alles rund um die Anmeldung gibt es hier nicht.`;

const LESEN = { readOnlyHint: true, openWorldHint: false }, SCHREIBEN = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, HEIKEL = { ...SCHREIBEN, destructiveHint: true };
const konto = z.uuid().describe('ID aus „konten“'), fach = z.string().min(1).max(50).describe('Kennung des Fachs'), id = z.string().min(1).max(200);
const bereich = z.string().min(1).max(50).optional().describe('Lernbereich, siehe „lernstand“'), wer = z.string().trim().min(1).max(50).describe('Wer schreibt: Name des Projekts oder Agenten. Steht im Protokoll');
const gruppe = z.string().max(100).optional().describe('Nur im Bereich mit Lektionen: welche Gruppe'), lektion = id.optional().describe('Nur im Bereich mit Lektionen: ID einer Lektion');
const ohne_tippen = z.boolean().optional().describe('Statt tippen auswählen oder selbst beurteilen'), ohne_ton = z.boolean().optional().describe('Keine Fragen, die man hören muss');
const wahlVon = (s: { konto: string; fach: string; bereich?: string; ohne_tippen?: boolean; ohne_ton?: boolean; gruppe?: string; lektion?: string }): Lernwahl =>
  ({ konto: s.konto, fach: s.fach, bereich: s.bereich, ohneTippen: s.ohne_tippen, ohneTon: s.ohne_ton, gruppe: s.gruppe, lektion: s.lektion });
const filter = {
  text: z.string().trim().max(200).optional(), art: z.string().max(50).optional(), thema: id.optional().describe('ID eines Themas'), zustand: z.enum(ZUSTAENDE).optional(),
  besonders: z.enum(['schwierig', 'gemeldet', 'geaendert', 'eigen']).optional().describe('„geaendert“: mit Notiz oder eigener Antwort'),
};
const texte = z.record(z.string().max(50), z.string().max(1000));
const ENDUNG: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav' };

type Antworte = (arbeit: () => Promise<unknown>, vorweg?: string) => Promise<{ isError?: boolean; content: { type: 'text'; text: string }[] }>;

export function registriereLernen(server: McpServer, antworte: Antworte, db: Db, ablage: Medienablage, begleiter: Lernbegleiter, tonart: (d: Uint8Array) => string | undefined): void {
  const nacheinander = (k: string, arbeit: () => Promise<unknown>) => antworte(() => begleiter.nacheinander(k, arbeit)), lese = (arbeit: () => Promise<unknown>) => antworte(arbeit, '');

  server.registerTool('konten', { description: 'Zeigt die Konten mit Name und letztem Lerntag. Nur lesen: Anmeldung und Konten selbst ändert kein Werkzeug.', annotations: LESEN, inputSchema: z.strictObject({}) },
    () => lese(async () => ({ konten: await konten(db) })));

  server.registerTool('lernstand', {
    description: 'Was heute ansteht, je Fach und Lernbereich, mit Bestand, Lektionen und allen Einstellungen. Mit „ausfuehrlich“ auch die Statistik: Trefferquoten, Vorschau, Schwieriges, Verwechslungen, Lernzeit.', annotations: LESEN,
    inputSchema: z.strictObject({ konto, fach: fach.optional(), bereich, ausfuehrlich: z.boolean().default(false) }),
  }, (s) => lese(() => lernstand(db, s.konto, s.fach, s.bereich, s.ausfuehrlich)));

  server.registerTool('lernliste', {
    description: 'Listet die lernbaren Einträge eines Kontos mit Zustand und nächstem Termin, auch eigene. Filter lassen sich verbinden.', annotations: LESEN,
    inputSchema: z.strictObject({ konto, fach, bereich, ...filter, nach_termin: z.boolean().default(false), ab: z.int().min(0).default(0), grenze: z.int().min(1).max(200).default(50) }),
  }, (s) => lese(() => lernliste(db, s.konto, s.fach, { text: s.text, art: s.art, bereich: s.bereich, gruppe: s.thema, zustand: s.zustand, besonders: s.besonders, nach: s.nach_termin ? 'termin' : undefined }, s.ab, s.grenze)));

  server.registerTool('eintrag_lernstand', {
    description: 'Zeigt zu einem Eintrag alles, was nur dieses Konto betrifft: Zustand, Termine je Richtung, Notiz, eigene Antworten und Beispiele, Verwechslungen, Meldungen. Den Kartensatz dazu zeigt „lies“.', annotations: LESEN,
    inputSchema: z.strictObject({ konto, id }),
  }, (s) => lese(async () => eintragsstand(await oeffneMit(db, s.konto, s.id), s.id)));

  server.registerTool('lernprotokoll', {
    description: 'Zeigt das Protokoll eines Kontos, neueste zuerst: jede Antwort, Einführung, Einstellung und Änderung. Daraus folgt der ganze Lernstand.', annotations: LESEN,
    inputSchema: z.strictObject({ konto, fach: fach.optional(), eintrag: id.optional(), typen: z.array(z.enum(EREIGNISTYPEN as [Ereignistyp, ...Ereignistyp[]])).optional(), lerntag: z.iso.date().optional(), grenze: z.int().min(1).max(500).default(50) }),
  }, (s) => lese(() => protokoll(db, s.konto, { fach: s.fach, eintrag: s.eintrag, typen: s.typen, tag: s.lerntag, grenze: s.grenze })));

  server.registerTool('naechste_aufgabe', {
    description: 'Stellt die nächste Frage, dieselbe wie in der App. „aufgabe“ kommt in „beantworte“ zurück. Ohne „bereich“ der erste, in dem heute noch etwas ansteht; der mit Lektionen endet nie und muss genannt sein. Mit „uebung“ geht freies Üben oder eine Einstufung weiter. Verändert nichts.', annotations: { ...LESEN, idempotentHint: true },
    inputSchema: z.strictObject({ konto, fach, bereich, gruppe, lektion, uebung: z.uuid().optional().describe('Aus „uebe“'), ohne_tippen, ohne_ton }),
  }, (s) => lese(() => begleiter.naechste(wahlVon(s), s.uebung)));

  server.registerTool('beantworte', {
    description: 'Gibt genau eine Eingabe zu einer Aufgabe ab; welche passt, sagt „antworte_mit“. Fast Richtiges bekommt einen zweiten Versuch. Die Antwort nennt Ergebnis, Lösung und „ereignis“. Danach „naechste_aufgabe“.', annotations: SCHREIBEN,
    inputSchema: z.strictObject({
      konto, wer, aufgabe: z.uuid(), antwort: z.string().max(500).optional().describe('Getippte Antwort, oder die Kacheln hintereinander'), wahl: z.int().min(1).max(9).optional().describe('Nummer aus „zur_wahl“'), gewusst: z.boolean().optional().describe('Selbst beurteilt, nach „loesung_zeigen“'),
      weiss_nicht: z.boolean().optional(), weiter: z.boolean().optional().describe('Neues oder ein Paar ist gelesen'), kenne_ich_schon: z.boolean().optional().describe('Neues ist schon bekannt, dann folgt eine kurze Prüfung'), hilfe: z.boolean().optional().describe('Blendet die angebotene Hilfe ein'), loesung_zeigen: z.boolean().optional(),
    }),
  }, ({ konto: k, wer: w, aufgabe, ...ein }) => nacheinander(k, () => begleiter.beantworte(k, w, aufgabe, ein)));

  server.registerTool('korrigiere', {
    description: 'Wertet eine getippte Antwort von heute um. Wird aus „falsch“ „richtig“, gilt sie künftig auch als Antwort.', annotations: { ...SCHREIBEN, idempotentHint: true },
    inputSchema: z.strictObject({ konto, wer, ereignis: z.uuid(), ergebnis: z.enum(['richtig', 'falsch']) }),
  }, (s) => nacheinander(s.konto, () => begleiter.korrigiere(s.konto, s.wer, s.ereignis, s.ergebnis)));

  server.registerTool('uebe', {
    description: 'Beginnt freies Üben und stellt die erste Frage; der Lernplan bleibt, wie er ist. Eine Runde aus gefilterten Einträgen, im Bereich mit Lektionen ohne Ende. „einstufung“ fragt dort stattdessen einmal alles noch nicht Gelernte ab, und was sitzt, gilt als gekonnt. „nochmal“ wiederholt eine Runde.', annotations: LESEN,
    inputSchema: z.strictObject({
      konto, fach, bereich, gruppe, lektion, ohne_tippen, ohne_ton, ...filter, arten_zu_fragen: z.array(z.string().max(100)).max(100).optional().describe('Aus „lernstand“ mit „fach“; ohne Angabe alle'),
      mit_heute: z.boolean().default(false).describe('Auch, was heute noch beim Lernen drankommt'), mit_neu: z.boolean().default(false).describe('Auch, was noch nie dran war'), anzahl: z.int().min(1).max(100).default(20), nur_woerter: z.boolean().default(false),
      einstufung: z.enum(['grundlage', 'rest']).optional(), nochmal: z.uuid().optional().describe('Eine frühere „uebung“'), nur_falsche: z.boolean().default(false).describe('Mit „nochmal“'),
    }),
  }, (s) => lese(() => {
    if (s.nochmal) return begleiter.uebeNochmal(s.konto, s.nochmal, s.nur_falsche);
    if (s.einstufung) return begleiter.stufeEin(wahlVon(s), s.einstufung === 'rest');
    return begleiter.uebe(wahlVon(s), { filter: { text: s.text, art: s.art, gruppe: s.thema, zustand: s.zustand, besonders: s.besonders }, typen: s.arten_zu_fragen, mitHeute: s.mit_heute, mitNeu: s.mit_neu, anzahl: s.anzahl, woerter: s.nur_woerter });
  }));

  server.registerTool('mehr_lernen', {
    description: 'Gibt für heute mehr frei, wenn das Tagesziel erreicht ist.', annotations: SCHREIBEN, inputSchema: z.strictObject({ konto, wer, fach, bereich }),
  }, (s) => nacheinander(s.konto, () => begleiter.mehrLernen(wahlVon(s), s.wer)));

  server.registerTool('nimm_schritt_zurueck', {
    description: 'Nimmt den letzten Schritt des heutigen Tages zurück, wie „Rückgängig“ in der App. Der erste Aufruf zeigt nur, welcher das wäre; mit seinem „ereignis“ und „bestaetigt“: true gilt es. Mit „ereignis“ gehen auch freies Üben von heute, „kenne ich schon“ und eine Verwechslung.', annotations: HEIKEL,
    inputSchema: z.strictObject({ konto, wer, fach, bereich, ereignis: z.uuid().optional(), bestaetigt: z.boolean().default(false) }),
  }, ({ konto: k, wer: w, ...s }) => nacheinander(k, async () => { const r = await nimmSchrittZurueck(db, k, w, s); if ('zurueckgenommen' in r && r.zurueckgenommen && s.ereignis) begleiter.vergiss(k, s.ereignis); return r; }));

  const zahl = z.int().nullable().optional();
  server.registerTool('stelle_ein', {
    description: 'Ändert Einstellungen eines Kontos; was nicht genannt ist, bleibt. null heißt „von selbst“. Mengen, Zeit und Pause gelten für das Fach oder, wenn es Bereiche hat, für den genannten. „lernstand“ zeigt, was gilt.', annotations: { ...SCHREIBEN, idempotentHint: true },
    inputSchema: z.strictObject({ konto, wer, minuten_am_tag: z.int().optional(), hauptfach: fach.optional(), fach: fach.optional(), bereich, minuten: zahl.describe('Höchstens so viele Minuten am Tag'), neue_eintraege: zahl.describe('Neue Einträge am Tag'), neue_faehigkeiten: zahl.describe('Neue Richtungen am Tag'), pausiert: z.boolean().optional(), gruppe }),
  }, ({ konto: k, wer: w, ...s }) => nacheinander(k, () => stelleEin(db, k, w, s)));

  const eigeneAntwort = z.strictObject({ richtung: z.string().max(50), text: z.string().trim().min(1).max(200) }).optional();
  server.registerTool('bearbeite_eintrag', {
    description: 'Tut mit einem Eintrag, was seine Seite in der App anbietet, nur für dieses Konto: Notiz, aussetzen, vorziehen, auf morgen verschieben, eigene Antwort, Verwechslung, Fehler melden. Auch für ein Thema: aussetzen und als Nächstes. Den Kartensatz für alle ändert „aendere“.', annotations: SCHREIBEN,
    inputSchema: z.strictObject({
      konto, wer, id, notiz: z.string().max(1000).nullable().optional().describe('null entfernt sie'), aussetzen: z.union([z.boolean(), z.int().min(1).max(365)]).optional().describe('true, false oder für so viele Tage'),
      als_naechstes: z.boolean().optional(), auf_morgen: z.boolean().optional(), kenne_ich_schon: z.literal(true).optional(), antwort_ergaenzen: eigeneAntwort, antwort_entfernen: eigeneAntwort, verwechsle_mit: id.optional().describe('ID des anderen Eintrags'),
      fehler_melden: z.strictObject({ grund: z.enum(MELDEGRUENDE as [string, ...string[]]), text: z.string().max(500).optional() }).optional(),
    }),
  }, ({ konto: k, wer: w, id: e, ...s }) => nacheinander(k, () => bearbeite(db, k, w, e, s)));

  server.registerTool('eigener_eintrag', {
    description: 'Eigene Einträge und Beispiele eines Kontos. „formular“ nennt die Felder je Art. „anlegen“ mit „werte“ legt einen Eintrag an, mit „zu“ und „beispiel“ ein Beispiel zu einem Eintrag. „aendern“ nennt nur, was anders wird. „loeschen“ und „zusammenfuehren“ (mit demselben Eintrag im Kartensatz) brauchen „bestaetigt“; „wiederherstellen“ holt Gelöschtes zurück.', annotations: HEIKEL,
    inputSchema: z.strictObject({
      konto, wer, aktion: z.enum(['formular', 'anlegen', 'aendern', 'loeschen', 'wiederherstellen', 'zusammenfuehren']), fach: fach.optional(), id: id.optional(), art: z.string().max(50).optional(), zu: id.optional(),
      werte: texte.optional().describe('Felder aus „formular“, dazu „thema“ und beim Anlegen „notiz“'), beispiel: texte.optional().describe('text, ziel, lesung, uebersetzung'), zuordnen: z.array(id).max(50).optional().describe('Kontexte, in denen der Eintrag schon vorkommt'), bestaetigt: z.boolean().default(false),
    }),
  }, ({ konto: k, wer: w, ...s }) => nacheinander(k, () => eigenes(db, k, w, s)));

  server.registerTool('hoere', {
    description: 'Liefert eine Aufnahme zum Anhören: zu einer offenen Aufgabe („konto“ und „aufgabe“) oder zu einem Eintrag oder Satz („id“).', annotations: LESEN,
    inputSchema: z.strictObject({ konto: konto.optional(), aufgabe: z.uuid().optional(), id: id.optional() }),
  }, async (s) => {
    let ton: { data: string; mimeType: string } | undefined;
    const r = await lese(async () => {
      if (!(s.aufgabe && s.konto) === !s.id) throw new Importfehler(['Entweder „konto“ und „aufgabe“ oder „id“ angeben.']);
      const sha = s.id ? (await db.query<{ sha256: string }>("select sha256 from medium where zu = $1 and daten->>'art' = 'ton' and daten->'entfallen' is distinct from 'true' order by id limit 1", [s.id])).rows[0]?.sha256 : await begleiter.ton(s.konto!, s.aufgabe!);
      if (!sha || !(await ablage.hat(sha))) throw new Importfehler([s.id ? 'Dazu gibt es keine Aufnahme.' : 'Zu dieser Aufgabe gibt es vor der Antwort nichts zu hören.']);
      const d = await readFile(ablage.pfad(sha)), endung = tonart(d);
      ton = { data: d.toString('base64'), mimeType: ENDUNG[endung ?? ''] ?? 'application/octet-stream' };
      return { bytes: d.length };
    });
    return ton ? { content: [{ type: 'audio' as const, ...ton }] } : r;
  });
}
