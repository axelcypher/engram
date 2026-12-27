import { randomUUID } from 'node:crypto';
import { antwortDaten } from '../core/antwort.ts';
import { inSchleife } from '../core/bereiche.ts';
import type { Bild, Segment, Zeichen } from '../core/bild.ts';
import type { Neu } from '../core/eigen.ts';
import type { Listenfilter } from '../core/liste.ts';
import { abschluss, type Pruefung } from '../core/pruefung.ts';
import {
  abschrift, einstufung, gruppen, gruppeVon, mitglieder, naechsteInSchleife, naechsteLektion, offenIn, pruefeInSchleife, type Schleifenaufgabe, type Schleifenstand, tippbar, wortantwort, zaehle,
} from '../core/schleife.ts';
import { kartenId } from '../core/lernstand.ts';
import { type Aufgabe, auswahltext, type Lage, type Lernaufgabe, mehrNeues, naechsteAufgabe } from '../core/sitzung.ts';
import { heute } from '../core/tagesziel.ts';
import type { AntwortDaten, Eintrag } from '../core/types.ts';
import { entpacke, type Merkfrage, nochmal, uebungsart, uebungsarten, uebungsrunde, uebungsstoff, verpacke } from '../core/ueben.ts';
import { mische, zufall } from '../core/zufall.ts';
import { darstellungFuer, NOCHMAL, wortbild } from '../subjects/darstellungen.ts';
import { nichtMehrHeute, tagestitel } from '../subjects/rueckblick.ts';
import { Agentenplan } from './agentenplan.ts';
import { Importfehler } from './bestand.ts';
import type { Db } from './db.ts';

const fehler = (text: string): never => { throw new Importfehler([text]); };

/** Lesung in Klammern hinter der Schreibung, wie sie in der App darüber steht. */
export const schrift = (z: readonly Zeichen[]): string => z.map((x) => (x.lesung ? `${x.text}(${x.lesung})` : x.text)).join('');
export const satz = (s: readonly Segment[]): string => s.map((x) => (x.art === 'luecke' ? '＿＿' : schrift(x.zeichen))).join('');
/** Derselbe Satz mit Klammern um die Stelle, die in der App farbig ist. */
const markiert = (s: readonly Segment[]): string => s.map((x) => (x.art === 'ziel' ? `【${schrift(x.zeichen)}】` : satz([x]))).join('');

export interface Lernwahl {
  konto: string;
  fach: string;
  bereich?: string;
  ohneTippen?: boolean;
  ohneTon?: boolean;
  /** Nur in der Schleife: Gruppe und Lektion, sonst die eingestellte Gruppe und die nächste offene Lektion. */
  gruppe?: string;
  lektion?: string;
}

/** Freies Üben und Einstufung laufen über mehrere Fragen; der Tagesplan braucht das nicht, er folgt aus dem Protokoll. */
interface Uebung {
  wahl: Lernwahl;
  bis: number;
  gut: Map<number, boolean>;
  /** Welche Frage zu welchem Ereignis gehört. */
  nummern: Map<string, number>;
  /** Die letzten Antworten mit dem Stand davor, damit „Rückgängig“ auch hier gilt. */
  verlauf: { ereignis: string; nr: number; stand?: Schleifenstand; letzter?: string }[];
  weg:
    | { art: 'runde'; fragen: Merkfrage[]; nr: number }
    | { art: 'kreis'; woerter?: boolean; stand: Schleifenstand; letzter?: string; nr: number }
    | { art: 'einstufung'; ids: string[]; nr: number };
}
type Frage = Schleifenaufgabe | Aufgabe;
interface Offen {
  wahl: Lernwahl;
  uebung?: string;
  /** Nummer der Frage in der Übung. */
  nr: number;
  merk: string;
  versuche: Pruefung[];
  eingaben: string[];
  hilfen: Set<string>;
  erschwert: boolean;
  gezeigt: boolean;
  seit: number;
  bis: number;
}
export interface Eingabe {
  antwort?: string;
  wahl?: number;
  gewusst?: boolean;
  weiss_nicht?: boolean;
  weiter?: boolean;
  kenne_ich_schon?: boolean;
  hilfe?: boolean;
  loesung_zeigen?: boolean;
}

const GILT = 12 * 60 * 60_000, HOECHSTENS = 1000;

/** Woran sich erkennen lässt, ob es noch dieselbe Frage ist. */
const merkmal = (a: Frage): string => {
  switch (a.art) {
    case 'paarschau': return `paarschau|${a.paar.schluessel}`;
    case 'wort': return JSON.stringify(['wort', a.wort.id, a.typ.id, a.typ.art, a.fuer]);
    case 'lektion': case 'geschafft': return `${a.art}|${a.lektion.id}`;
    default: return JSON.stringify([a.zweck, verpacke(a), a.typ.art, a.runde, a.paar?.schluessel]);
  }
};
const vonSchleife = (a: Frage, l: Lage): boolean => a.art === 'wort' || (a.art === 'lernen' && !!inSchleife(l.inhalt, l.inhalt.fach.bereiche?.find((b) => b.id === l.inhalt.bereichVon(a.eintrag, a.faehigkeit))));

/** Lernen für Agenten: dieselben Fragen, dieselbe Prüfung und dasselbe Protokoll wie in der App. */
export class Lernbegleiter {
  private readonly offene = new Map<string, Offen>();
  private readonly uebungen = new Map<string, Uebung>();
  private readonly reihen = new Map<string, Promise<unknown>>();
  private readonly db: Db;
  constructor(db: Db) { this.db = db; }

  /** Je Konto nacheinander, damit eine Antwort nicht doppelt zählt. */
  nacheinander<T>(konto: string, arbeit: () => Promise<T>): Promise<T> {
    const r = (this.reihen.get(konto) ?? Promise.resolve()).then(arbeit), ende = r.then(() => {}, () => {});
    this.reihen.set(konto, ende);
    void ende.then(() => { if (this.reihen.get(konto) === ende) this.reihen.delete(konto); });
    return r;
  }

  private merke<T extends { bis: number }>(wo: Map<string, T>, x: T): string {
    const id = randomUUID();
    for (const [k, y] of wo) if (y.bis < Date.now() || wo.size >= HOECHSTENS) wo.delete(k);
    wo.set(id, x);
    return id;
  }
  private uebung(id: string, konto: string): Uebung {
    const u = this.uebungen.get(id);
    return u && u.bis >= Date.now() && u.wahl.konto === konto ? u : fehler('Diese Übung gibt es nicht mehr. „uebe“ beginnt eine neue.');
  }

  private oeffne = async (w: Lernwahl): Promise<Agentenplan> => {
    const p = await Agentenplan.oeffne(this.db, w.konto, w.fach, { ohneTippen: w.ohneTippen, ohneTon: w.ohneTon }), alle = p.bereiche();
    if (w.bereich && !alle.some((b) => b.id === w.bereich)) fehler(`Den Bereich „${w.bereich}“ gibt es nicht. Bereiche: ${alle.map((b) => b.id).join(', ') || 'keine'}.`);
    if (w.gruppe !== undefined || w.lektion !== undefined) {
      const k = p.kreis();
      if (!k || w.bereich !== k.id) return fehler(k ? `„gruppe“ und „lektion“ gibt es nur im Bereich „${k.id}“.` : '„gruppe“ und „lektion“ gibt es in diesem Fach nicht.');
      this.gruppeUndLektion(p, w);
    }
    return p;
  };
  /** Die gewählte Gruppe. Eine Lektion bringt ihre mit. */
  private gruppeUndLektion(p: Agentenplan, w: Lernwahl): { gruppe: string; lektion?: Eintrag } {
    const inhalt = p.inhalt(), alle = gruppen(inhalt), lektion = w.lektion ? inhalt.eintrag(w.lektion) : undefined;
    if (w.lektion && (lektion?.art !== inhalt.schleife!.lektionsart || lektion.entfallen)) fehler(`Die Lektion „${w.lektion}“ gibt es nicht. „lernstand“ nennt alle.`);
    const gruppe = w.gruppe ?? (lektion ? gruppeVon(inhalt, lektion) : p.gruppe());
    if (!alle.includes(gruppe) || (lektion && gruppeVon(inhalt, lektion) !== gruppe)) fehler(`Die Gruppe passt nicht. Es gibt: ${alle.join(', ')}.`);
    return { gruppe, lektion };
  }

  /** Die Frage, die nach heutigem Stand dran ist. `null`: nichts mehr. */
  private stelle(p: Agentenplan, w: Lernwahl, u?: Uebung): { a: Frage | null; l: Lage; nr: number; lektion?: Eintrag } {
    const kreis = p.kreis(), l = p.lage(p.fach, w.bereich);
    if (u?.weg.art === 'runde') {
      const g = u.weg, i = g.fragen.findIndex((m, n) => n >= g.nr && entpacke(p.inhalt(), m));
      return { l, nr: i, a: i < 0 ? null : entpacke(p.inhalt(), g.fragen[i]!)! };
    }
    if (u?.weg.art === 'einstufung') {
      const g = u.weg, r = l.inhalt.schleife!, i = g.ids.findIndex((id, n) => n >= g.nr && l.inhalt.eintrag(id) && !l.inhalt.eintrag(id)!.entfallen);
      return { l, nr: i, a: i < 0 ? null : { art: 'lernen', zweck: 'pruefung', eintrag: l.inhalt.eintrag(g.ids[i]!)!, faehigkeit: r.faehigkeit, typ: tippbar(l, r.typen.tippen) } };
    }
    if (kreis && w.bereich === kreis.id) {
      const { gruppe, lektion } = this.gruppeUndLektion(p, w);
      if (u?.weg.art === 'kreis') return { l, nr: u.weg.nr, a: naechsteInSchleife(l, { gruppe, lektion: w.lektion, nur: { lektion: w.lektion, woerter: u.weg.woerter } }, u.weg.stand, u.weg.letzter) };
      const wahl = { gruppe, lektion: lektion?.id ?? naechsteLektion(l, gruppe)?.id }, erste = naechsteInSchleife(l, wahl);
      // Die Erklärung einer neuen Lektion kommt gleich mit der ersten Frage
      return erste?.art === 'lektion' ? { l, nr: 0, lektion: erste.lektion, a: naechsteInSchleife(l, { ...wahl, erklaert: new Set([erste.lektion.id]) }) } : { l, nr: 0, a: erste };
    }
    return { l, nr: 0, a: naechsteAufgabe(l) };
  }

  async naechste(w: Lernwahl, uebung?: string): Promise<object> {
    const u = uebung ? this.uebung(uebung, w.konto) : undefined, wahl = u ? { ...u.wahl, ohneTippen: w.ohneTippen ?? u.wahl.ohneTippen, ohneTon: w.ohneTon ?? u.wahl.ohneTon } : { ...w }, p = await this.oeffne(wahl);
    const alle = p.bereiche();
    if (!u && !wahl.bereich && alle.length) {
      // Ohne Wahl der erste Bereich, in dem heute noch etwas ansteht. Die Schleife endet nie und muss deshalb gewählt sein.
      const frei = p.planbereiche().filter((b) => !p.bereichswert<boolean>(p.fach, b, 'pausiert'));
      wahl.bereich = (frei.find((b) => naechsteAufgabe(p.lage(p.fach, b.id))) ?? frei[0] ?? p.planbereiche()[0] ?? alle[0])!.id;
    }
    const { a, l, nr, lektion } = this.stelle(p, wahl, u), wo = { fach: p.fach, ...(wahl.bereich && { bereich: wahl.bereich }), ...(u && { uebung }) };
    if (!a) return { ...wo, fertig: true, ...(u ? this.ergebnis(p, u) : { mehr_lernen_moeglich: mehrNeues(l), titel: tagestitel(heute(l)), text: nichtMehrHeute(heute(l)) || 'Für heute steht hier nichts mehr an.' }) };
    if (a.art === 'geschafft') return { ...wo, lektion_geschafft: a.lektion.titel, naechste_lektion: a.naechste && { id: a.naechste.id, titel: a.naechste.titel } };
    const gewaehlt = wahl.bereich && wahl.bereich === p.kreis()?.id ? this.gruppeUndLektion(p, wahl) : undefined, kreisLektion = gewaehlt && !u ? (gewaehlt.lektion ?? naechsteLektion(l, gewaehlt.gruppe)) : undefined;
    const aufgabe = this.merke(this.offene, { wahl, uebung, nr, merk: merkmal(a), versuche: [], eingaben: [], hilfen: new Set<string>(), erschwert: false, gezeigt: false, seit: Date.now(), bis: Date.now() + GILT });
    const stand = u ? { nr: u.weg.art === 'kreis' ? nr + 1 : `${nr + 1} von ${u.weg.art === 'runde' ? u.weg.fragen.length : u.weg.ids.length}`, ...(u.gut.size && { bisher_richtig: `${[...u.gut.values()].filter(Boolean).length} von ${u.gut.size}` }) } : vonSchleife(a, l) || a.art === 'paarschau' ? {} : { noch_heute: heute(l).aufgaben };
    return { ...wo, aufgabe, ...stand, ...(kreisLektion && { lektion: `${kreisLektion.titel}, noch ${offenIn(l, kreisLektion).length} offen` }), ...(lektion && { neue_lektion: lektionstext(l, lektion) }), ...zeigeFrage(p.lage(), l, a, new Set()) };
  }

  /** Wertet eine Eingabe. Festgehalten wird erst, was die Aufgabe beendet. */
  async beantworte(konto: string, wer: string, id: string, ein: Eingabe): Promise<object> {
    const o = this.offene.get(id);
    if (!o || o.bis < Date.now() || o.wahl.konto !== konto) return fehler('Diese Aufgabe ist nicht mehr offen. „naechste_aufgabe“ stellt die nächste.');
    // Wer alle Felder ausfüllt, meint mit `false` nichts. Nur allein heißt „gewusst: false“ etwas.
    const ja = Object.values(ein).filter((v) => v !== undefined && v !== false && v !== '');
    if (ja.length) ein = { ...ein, gewusst: ein.gewusst || undefined, antwort: ein.antwort || undefined };
    if (ja.length !== 1 && !(ja.length === 0 && ein.gewusst === false)) return fehler('Genau eine Angabe machen: antwort, wahl, gewusst, weiss_nicht, weiter, kenne_ich_schon, hilfe oder loesung_zeigen.');
    const u = o.uebung ? this.uebung(o.uebung, konto) : undefined, p = await this.oeffne(o.wahl), { a, l, nr } = this.stelle(p, o.wahl, u);
    if (!a || merkmal(a) !== o.merk || nr !== o.nr) { this.offene.delete(id); return fehler('Diese Aufgabe ist überholt, inzwischen wurde woanders weitergelernt oder etwas geändert. „naechste_aufgabe“ stellt die nächste.'); }
    const ganz = p.lage(), dauerMs = Date.now() - o.seit, fach = p.fach, inhalt = l.inhalt;
    const passtNicht = (was: string) => fehler(`Das passt nicht zu dieser Aufgabe. Erwartet: ${was}.`);

    if (a.art === 'paarschau') {
      if (!ein.weiter) return passtNicht('weiter');
      return this.halteFest(p, wer, id, o, u, { typ: 'paarschau', daten: { fach, paar: a.paar.schluessel, dauerMs } });
    }
    if (a.art === 'lektion' || a.art === 'geschafft') return passtNicht('keine Antwort');
    if (a.art === 'lernen' && a.typ.art === 'einfuehrung') {
      const schleife = vonSchleife(a, l);
      if (!ein.weiter && !(ein.kenne_ich_schon && !schleife)) return passtNicht(schleife ? 'weiter' : 'weiter oder kenne_ich_schon');
      return this.halteFest(p, wer, id, o, u, { typ: 'einfuehrung', daten: { fach, eintrag: a.eintrag.id, wahl: ein.weiter ? 'weiter' : 'kenne', dauerMs, ...(a.kontext && { kontext: a.kontext.eintrag.id }) } });
    }

    const kreis = vonSchleife(a, l), art = a.typ.art;
    if (ein.hilfe) {
      const h = kreis || a.art === 'wort' ? undefined : bildVon(ganz, a, o, 'frage').hilfe;
      if (!h) return fehler('Zu dieser Aufgabe gibt es keine Hilfe.');
      o.hilfen.add(h.id);
      o.erschwert ||= h.erschwert;
      return { aufgabe: id, ...zeigeFrage(ganz, l, a, o.hilfen) };
    }
    if (ein.loesung_zeigen) {
      if (art !== 'aufdecken') return passtNicht(erwartet(art));
      o.gezeigt = true;
      return { aufgabe: id, loesung: zeigeLoesung(ganz, l, a, o), dann: 'gewusst: true oder false' };
    }

    // Was herauskam: `null` heißt, es gibt noch einen Versuch
    let r: { ergebnis: Pruefung['ergebnis']; bewertung?: 1 | 2 | 3 | 4; hinweis?: string; anderer?: string; abweichend?: string[] };
    let eingaben = o.eingaben;
    if (ein.weiss_nicht) { r = { ergebnis: 'leer', bewertung: 1 }; eingaben = [...eingaben, '']; } else if (art === 'auswahl') {
      if (ein.wahl === undefined) return passtNicht(erwartet(art));
      const gewaehlt = (a as Lernaufgabe).angebot![ein.wahl - 1], e = (a as Lernaufgabe).eintrag;
      if (gewaehlt === undefined) return fehler(`Eine Antwort ${ein.wahl} steht nicht zur Wahl.`);
      const gut = gewaehlt === e.id || gewaehlt === auswahltext(inhalt, a as Lernaufgabe);
      r = { ergebnis: gut ? 'richtig' : 'falsch', anderer: !gut && inhalt.eintrag(gewaehlt) ? gewaehlt : undefined };
      eingaben = [gewaehlt];
    } else if (art === 'aufdecken') {
      if (ein.gewusst === undefined) return passtNicht(erwartet(art));
      if (!o.gezeigt) return fehler('Erst mit „loesung_zeigen“ die Lösung ansehen, dann beurteilen.');
      r = { ergebnis: ein.gewusst ? 'richtig' : 'falsch', bewertung: ein.gewusst ? 3 : 1 };
      eingaben = [''];
    } else {
      if (!ein.antwort?.trim() || (art === 'kacheln' && !ohneZeichen(ein.antwort))) return passtNicht(erwartet(art));
      if (art === 'kacheln') {
        const k = (a as Lernaufgabe).kacheln!, gelegt = lege(ohneZeichen(ein.antwort), k.angebot);
        if (!gelegt) return fehler(`Das lässt sich aus diesen Kacheln nicht legen: ${k.angebot.join(' · ')}. Jede geht einmal.`);
        r = { ergebnis: ohneZeichen(gelegt.join('')) === ohneZeichen(k.loesung.join('')) ? 'richtig' : 'falsch' };
        eingaben = [gelegt.join('')];
      } else {
        const v = this.pruefe(ganz, l, a, ein.antwort);
        eingaben = [...eingaben, v.eingabe];
        const versuche = [...o.versuche, v.p], nurNoch = kreis && versuche.length > 1 && v.p.ergebnis === 'fast', ende = kreis ? (v.p.ergebnis === 'fast' && !nurNoch ? null : { ergebnis: v.p.ergebnis === 'fast' || v.p.ergebnis === 'andere' ? 'falsch' as const : v.p.ergebnis }) : abschluss(versuche, o.erschwert);
        if (!ende) {
          o.versuche = versuche;
          o.eingaben = eingaben;
          return { aufgabe: id, noch_ein_versuch: true, hinweis: v.p.hinweis ?? (v.p.ergebnis === 'andere' ? 'Auch richtig, gesucht ist etwas anderes.' : 'Fast richtig.') };
        }
        r = { ...ende, hinweis: v.p.hinweis, anderer: v.p.anderer, abweichend: v.abweichend };
        // In der Schleife steht nur die letzte Eingabe im Protokoll
        if (kreis) eingaben = [ein.antwort.trim()];
      }
    }
    if (u?.weg.art === 'einstufung') r.bewertung = r.ergebnis === 'richtig' ? 3 : 1;
    const daten: AntwortDaten = a.art === 'wort' ? wortantwort(inhalt, a, { eingabe: eingaben.at(-1) ?? '', richtig: r.ergebnis === 'richtig', leer: r.ergebnis === 'leer', abweichend: r.abweichend ?? [], dauerMs })
      : antwortDaten(fach, a, { eingaben, ergebnis: r.ergebnis, bewertung: r.bewertung, anderer: u?.weg.art === 'einstufung' ? undefined : r.anderer, hilfe: [...o.hilfen].join(',') || undefined, dauerMs });
    const frei = u?.weg.art === 'kreis' ? { ...daten, modus: 'frei' as const, einzeln: undefined, bewertung: undefined, verwechselt: undefined } : daten;
    const loesung = zeigeLoesung(ganz, l, a, o), anderer = r.anderer && darstellungFuer(fach).kurz(r.anderer, ganz);
    const fest = await this.halteFest(p, wer, id, o, u, { typ: 'antwort', daten: JSON.parse(JSON.stringify(frei)) as AntwortDaten });
    if (u) {
      if (r.ergebnis !== 'andere') u.gut.set(o.nr, r.ergebnis === 'richtig');
      u.nummern.set(fest.ereignis, o.nr);
      u.verlauf.push({ ereignis: fest.ereignis, nr: o.nr, ...(u.weg.art === 'kreis' && { stand: abschrift(u.weg.stand), letzter: u.weg.letzter }) });
      if (u.verlauf.length > 20) u.verlauf.shift();
      if (u.weg.art === 'kreis') { zaehle(u.weg.stand, { ...daten, modus: 'schleife' }, inhalt.schleife!); u.weg.letzter = daten.eintrag; }
    }
    const karte = !u && p.lage().stand.karten.get(kartenId(daten.eintrag, daten.faehigkeit)), daneben = (r.abweichend ?? []).flatMap((x) => inhalt.eintrag(x)?.titel ?? []);
    return {
      ergebnis: r.ergebnis, ...(daneben.length && { daneben }), ...(karte && r.ergebnis !== 'andere' && { naechster_termin: karte.faellig }), ...(r.hinweis && { hinweis: r.hinweis }), ...(anderer && { [r.ergebnis === 'andere' ? 'passt_zu' : 'gehoert_zu']: [anderer.titel, anderer.neben, anderer.text].filter(Boolean).join(' · ') }),
      ...(r.ergebnis === 'andere' && { text: 'Das wird nicht gewertet.' }), ...(u?.weg.art === 'einstufung' ? { text: 'Beim Einstufen kommt die Lösung nicht, was fehlt, folgt in den Lektionen.' } : { loesung }), ...fest,
    };
  }

  private pruefe(ganz: Lage, l: Lage, a: Extract<Frage, { art: 'wort' | 'lernen' }>, text: string): { p: Pruefung; eingabe: string; abweichend?: string[] } {
    if (vonSchleife(a, l)) { const p = pruefeInSchleife(l, a, text); return { p, eingabe: text.trim(), abweichend: p.abweichend }; }
    const { eintrag, faehigkeit, kontext, form } = a as Lernaufgabe, regel = ganz.inhalt.pruefregel(eintrag, faehigkeit);
    return { p: regel.pruefe(text, ganz.inhalt.soll(eintrag, faehigkeit, (id) => (ganz.stand.eingefuehrt.has(id) ? 0 : 1), kontext, form)), eingabe: regel.nachTippen?.(text) ?? regel.beimTippen?.(text) ?? text };
  }

  /** „Rückgängig“ in einer laufenden Übung: Die zurückgenommene Frage kommt noch einmal. */
  vergiss(konto: string, ereignis: string): void {
    for (const u of this.uebungen.values()) {
      const i = u.wahl.konto === konto ? u.verlauf.findIndex((x) => x.ereignis === ereignis) : -1, x = u.verlauf[i];
      if (!x) continue;
      u.gut.delete(x.nr);
      if (i === u.verlauf.length - 1) { u.weg.nr = x.nr; if (u.weg.art === 'kreis') { u.weg.stand = x.stand!; u.weg.letzter = x.letzter; } }
      u.verlauf.splice(i, 1);
    }
  }

  private async halteFest(p: Agentenplan, wer: string, id: string, o: Offen, u: Uebung | undefined, neu: Neu): Promise<{ ereignis: string; uebung?: string }> {
    const [e] = await p.schreibe(wer, [neu]);
    this.offene.delete(id);
    if (u) { u.weg.nr = o.nr + 1; u.bis = Date.now() + GILT; }
    return { ereignis: e!.id, ...(o.uebung && { uebung: o.uebung }) };
  }

  private ergebnis(p: Agentenplan, u: Uebung): object {
    const richtig = [...u.gut.values()].filter(Boolean).length, d = darstellungFuer(p.fach), l = p.lage(), g = u.weg;
    const ids = g.art === 'runde' ? g.fragen.map((m) => m.eintrag) : g.art === 'einstufung' ? g.ids : [];
    return { richtig, beantwortet: u.gut.size, falsch: [...u.gut].filter(([, x]) => !x).flatMap(([n]) => (ids[n] ? [{ id: ids[n], titel: d.kurz(ids[n]!, l).titel }] : [])) };
  }

  /** Beginnt freies Üben: eine Runde aus der Liste, die Schleife ohne Folgen oder dieselben Fragen noch einmal. */
  async uebe(w: Lernwahl, o: { filter: Listenfilter; typen?: string[]; mitHeute?: boolean; mitNeu?: boolean; anzahl: number; woerter?: boolean }): Promise<object> {
    const p = await this.oeffne(w), kreis = p.kreis();
    if (kreis && w.bereich === kreis.id) {
      if (Object.values(o.filter).some((x) => x !== undefined) || o.typen || o.mitHeute || o.mitNeu) fehler(`Im Bereich „${kreis.id}“ gibt es nur „gruppe“, „lektion“ und „nur_woerter“.`);
      return this.beginne({ ...w, gruppe: this.gruppeUndLektion(p, w).gruppe }, { art: 'kreis', woerter: o.woerter, stand: abschrift(p.lage(p.fach, kreis.id).stand.schleife), nr: 0 });
    }
    if (o.woerter) fehler('„nur_woerter“ gibt es hier nicht.');
    const l = p.lage(), arten = uebungsarten(l.inhalt).flatMap((a) => a.typen.map((t) => uebungsart(a.faehigkeit, t)));
    const falsch = o.typen?.filter((t) => !arten.includes(t));
    const { art, gruppe } = o.filter;
    if (art && !l.inhalt.fach.arten.some((a) => a.art === art)) fehler(`Die Art „${art}“ gibt es nicht. Es gibt: ${l.inhalt.fach.arten.map((a) => a.art).join(', ')}.`);
    if (gruppe && l.inhalt.rolle(gruppe) !== 'gruppe') fehler(`Das Thema „${gruppe}“ gibt es nicht.`);
    if (falsch?.length) fehler(`Diese Arten zu fragen gibt es nicht: ${falsch.join(', ')}. Es gibt: ${arten.join(', ')}.`);
    const wahl = { filter: { ...o.filter, bereich: w.bereich }, typen: o.typen && new Set(o.typen), mitHeute: o.mitHeute, mitNeu: o.mitNeu }, stoff = uebungsstoff(l, wahl, p.gemeldet());
    const fragen = uebungsrunde(l, wahl, stoff.eintraege, o.anzahl, randomUUID()), zahlen = { ...(!o.mitHeute && stoff.heute && { heute_noch_dran: stoff.heute }), ...(!o.mitNeu && stoff.neu && { noch_nie_dran: stoff.neu }) };
    if (!fragen.length) return { fragen: 0, ...zahlen, text: 'Dafür gibt es gerade nichts zu üben. „mit_heute“ und „mit_neu“ nehmen mehr dazu.' };
    return { fragen: fragen.length, ...zahlen, ...(await this.beginne(w, { art: 'runde', fragen: fragen.map(verpacke), nr: 0 })) };
  }

  async uebeNochmal(konto: string, id: string, nurFalsche: boolean): Promise<object> {
    const u = this.uebung(id, konto);
    if (u.weg.art !== 'runde') return fehler('Noch einmal geht nur mit einer Runde aus der Liste.');
    const p = await this.oeffne(u.wahl), fragen = u.weg.fragen.filter((_, n) => !nurFalsche || u.gut.get(n) === false).flatMap((m) => entpacke(p.inhalt(), m) ?? []);
    if (!fragen.length) return fehler(nurFalsche ? 'Es war nichts falsch.' : 'Diese Fragen gibt es nicht mehr.');
    return this.beginne(u.wahl, { art: 'runde', fragen: nochmal(p.lage(), fragen, randomUUID()).map(verpacke), nr: 0 });
  }

  /** „Zeig, was ich schon kann“: jeder noch nicht eingeführte Eintrag der Schleife einmal, ohne Einführung. */
  async stufeEin(w: Lernwahl, rest: boolean): Promise<object> {
    const p = await this.oeffne(w), kreis = p.kreis();
    if (!kreis || w.bereich !== kreis.id) return fehler(kreis ? `Eine Einstufung gibt es nur im Bereich „${kreis.id}“.` : 'Eine Einstufung gibt es in diesem Fach nicht.');
    const { gruppe } = this.gruppeUndLektion(p, w), x = einstufung(p.lage(p.fach, kreis.id), gruppe, w.lektion), ids = mische(rest ? x.rest : x.grundlage, zufall(randomUUID())).map((e) => e.id);
    if (!ids.length) return { fragen: 0, uebrige: rest ? 0 : x.rest.length, text: 'Hier ist nichts mehr zu prüfen.' };
    return { fragen: ids.length, uebrige: rest ? 0 : x.rest.length, ...(await this.beginne({ ...w, gruppe }, { art: 'einstufung', ids, nr: 0 })) };
  }
  private async beginne(wahl: Lernwahl, weg: Uebung['weg']): Promise<object> {
    const id = this.merke(this.uebungen, { wahl, weg, gut: new Map<number, boolean>(), nummern: new Map<string, number>(), verlauf: [], bis: Date.now() + GILT });
    return this.naechste(wahl, id);
  }

  /** Aufnahme zu einer offenen Aufgabe, ohne zu verraten, wozu sie gehört. */
  async ton(konto: string, id: string): Promise<string | undefined> {
    const o = this.offene.get(id);
    if (!o || o.wahl.konto !== konto) return fehler('Diese Aufgabe ist nicht mehr offen.');
    const p = await this.oeffne(o.wahl), { a, l } = this.stelle(p, o.wahl, o.uebung ? this.uebung(o.uebung, konto) : undefined);
    if (!a || merkmal(a) !== o.merk || (a.art !== 'lernen' && a.art !== 'wort')) return undefined;
    const neu = a.typ.art === 'einfuehrung' || o.gezeigt;
    if (vonSchleife(a, l)) return a.typ.art === 'auswahl' || neu ? l.inhalt.tonVon(a.art === 'wort' ? a.wort.id : a.eintrag.id)?.sha256 : undefined;
    const b = bildVon(p.lage(), a as Lernaufgabe, o, neu ? 'fertig' : 'frage'), zu = neu ? b.ton[0]?.zu : b.tonFrage;
    return zu && l.inhalt.tonVon(zu)?.sha256;
  }

  /** Wertet eine getippte Antwort des heutigen Tages um, wie „Meine Antwort war richtig“ in der App. */
  async korrigiere(konto: string, wer: string, ereignis: string, ergebnis: 'richtig' | 'falsch'): Promise<object> {
    const roh = await Agentenplan.oeffne(this.db, konto), e = roh.protokoll.find((x) => x.id === ereignis);
    if (e?.typ !== 'antwort') return fehler('Diese Antwort gibt es nicht. „ereignis“ steht in der Antwort von „beantworte“ und im „lernprotokoll“.');
    const d = e.daten, eintrag = roh.aktive.some((f) => f.id === d.fach) ? roh.inhalt(d.fach).eintrag(d.eintrag) : undefined, vorher = roh.protokoll.filter((x) => (x.typ === 'korrektur' || x.typ === 'rueckgaengig') && x.daten.zu === ereignis).at(-1);
    if (vorher?.typ === 'rueckgaengig') return fehler('Diese Antwort ist zurückgenommen.');
    if (e.lerntag !== roh.lerntag || !['tippen', 'luecke'].includes(d.grundart) || d.modus === 'paar' || d.modus === 'schleife' || !eintrag || eintrag.art === roh.inhalt(d.fach).schleife?.art || roh.inhalt(d.fach).abseits(eintrag) || d.ergebnis === 'andere' || d.ergebnis === 'leer') return fehler('Umwerten geht nur bei getippten Antworten von heute, nicht bei Paaren und Schriftzeichen.');
    if ((vorher?.typ === 'korrektur' ? vorher.daten.ergebnis : d.ergebnis) === ergebnis) return { ereignis, ergebnis, text: 'Das gilt schon so.' };
    const eigene = d.eingaben.at(-1), auch = ergebnis === 'richtig' && d.ergebnis !== 'richtig' && d.modus !== 'frei' && eigene ? eigene : undefined;
    await roh.schreibe(wer, [{ typ: 'korrektur', daten: { zu: ereignis, ergebnis, ...(auch && { akzeptiert: auch }) } }]);
    for (const u of this.uebungen.values()) { const n = u.wahl.konto === konto ? u.nummern.get(ereignis) : undefined; if (n !== undefined) u.gut.set(n, ergebnis === 'richtig'); }
    return { ereignis, ergebnis, ...(auch && { gilt_ab_jetzt_auch: auch }) };
  }

  async mehrLernen(w: Lernwahl, wer: string): Promise<object> {
    const p = await this.oeffne(w);
    if (p.bereiche().length && !w.bereich) return fehler(`Bitte „bereich“ nennen: ${p.planbereiche().map((b) => b.id).join(', ')}.`);
    if (w.bereich && w.bereich === p.kreis()?.id) return fehler('Dieser Bereich läuft ohne Ende, „naechste_aufgabe“ genügt.');
    const l = p.lage(p.fach, w.bereich), rest = heute(l);
    if (!rest.bleiben && !rest.neuesBleibt && !mehrNeues(l)) return { mehr: false, text: 'Es gibt gerade nichts Weiteres.' };
    await p.schreibe(wer, [{ typ: 'mehr', daten: { fach: p.fach, ...(w.bereich && { bereich: w.bereich }) } }]);
    const jetzt = heute(p.lage(p.fach, w.bereich));
    return { mehr: jetzt.aufgaben > 0, noch_heute: jetzt.aufgaben, ...(!jetzt.aufgaben && { text: nichtMehrHeute(jetzt) || 'Freigegeben, aber heute kam schon mehr Neues, als eingestellt ist. Noch einmal „mehr_lernen“ oder höhere Mengen in „stelle_ein“ geben etwas frei.' }) };
  }
}

const ERWARTET: Record<string, string> = { auswahl: 'wahl (Nummer) oder weiss_nicht', aufdecken: 'loesung_zeigen, danach gewusst', kacheln: 'antwort (Kacheln hintereinander) oder weiss_nicht' };
const erwartet = (art: string): string => ERWARTET[art] ?? 'antwort (Text) oder weiss_nicht';

const bildVon = (l: Lage, a: Lernaufgabe, o: Pick<Offen, 'hilfen' | 'versuche'>, phase: 'frage' | 'raten' | 'fertig'): Bild => darstellungFuer(l.inhalt.fach.id).bild(a, { lage: l, phase, hilfen: o.hilfen, unterschied: o.versuche[0]?.ergebnis === 'andere' });
/** Satzzeichen und Leerstellen zählen beim Legen nicht. */
const ohneZeichen = (t: string): string => t.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
/** Zerlegt eine Antwort in Kacheln, jede höchstens einmal. */
function lege(text: string, angebot: readonly string[]): string[] | undefined {
  if (!text) return [];
  for (let i = 0; i < angebot.length; i++) {
    const k = ohneZeichen(angebot[i]!), rest = k && text.startsWith(k) ? lege(text.slice(k.length), angebot.filter((_, n) => n !== i)) : undefined;
    if (rest) return [angebot[i]!, ...rest];
  }
  return undefined;
}
const ohneLeere = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as T;

const lektionstext = ({ inhalt }: Lage, x: Eintrag) => ohneLeere({ id: x.id, titel: x.titel, abschnitt: x.fachdaten?.[inhalt.schleife!.abschnitt], erklaerung: x.fachdaten?.erklaerung, eintraege: mitglieder(inhalt, x).map((e) => e.titel).join(' ') });
const lehrtext = (k: NonNullable<Bild['lektion']>) => ohneLeere({
  titel: k.titel, frage: k.frage && schrift(k.frage), kurz: schrift(k.kurz), erklaerung: schrift(k.erklaerung), aufbau: k.aufbau.map(schrift),
  tabelle: k.tabelle.map((z) => [schrift(z.von), schrift(z.zu), z.heisst].filter(Boolean).join(' → ')), beispiele: k.beispiele.map((b) => `${schrift(b.zeichen)}: ${b.text}`),
});

/** Was vor der Antwort zu sehen ist, und nicht mehr. */
function zeigeFrage(ganz: Lage, l: Lage, a: Frage, hilfen: ReadonlySet<string>): object {
  const { inhalt } = ganz, d = darstellungFuer(inhalt.fach.id), k = d.schleife;
  if (a.art === 'paarschau') {
    return { frage_nach: 'Leicht zu verwechseln: Achte auf den Unterschied', paar: [a.paar.a, a.paar.b].map((id) => { const x = d.kurz(id, ganz), s = d.beispiel?.(id, ganz); return ohneLeere({ id, titel: x.titel, lesung: x.neben, text: x.text, merkhilfe: inhalt.eintrag(id)?.merkhilfe, beispiel: s && [satz(s.segmente), s.text].filter(Boolean).join(' – ') }); }), antworte_mit: 'weiter' };
  }
  if (a.art === 'lektion' || a.art === 'geschafft') return {};
  if (vonSchleife(a, l) && k) {
    if (a.art === 'wort') return { frage_nach: `Wort. ${k.eingabe}`, frage: wortbild(inhalt, a.wort).silben.map((s) => s.text).join(''), antworte_mit: erwartet(a.typ.art) };
    const e = a.eintrag;
    if (a.typ.art === 'einfuehrung') return ohneLeere({ frage_nach: 'Neu', frage: e.titel, laut: k.laut(e) ?? 'hat allein keinen Laut', merkhilfe: e.merkhilfe, eintrag: e.id, antworte_mit: 'weiter' });
    if (a.typ.art === 'auswahl') return { frage_nach: 'Was hörst du?', ton: 'mit „hoere“ und dieser Aufgabe', zur_wahl: a.angebot!.map((o, i) => `${i + 1}: ${inhalt.eintrag(o)?.titel}`), antworte_mit: erwartet('auswahl') };
    return { ...(NOCHMAL[a.zweck] && { anlass: NOCHMAL[a.zweck] }), frage_nach: k.eingabe, frage: e.titel, antworte_mit: erwartet(a.typ.art) };
  }
  if (a.art === 'wort') return {};
  const neu = a.typ.art === 'einfuehrung', b = bildVon(ganz, a, { hilfen: hilfen as Set<string>, versuche: [] }, neu ? 'fertig' : 'frage'), f = b.frage;
  const unbekannt = f.art === 'satz' ? f.segmente.flatMap((s) => (s.hilfe ? [s.hilfe] : s.unter ? [`${schrift(s.zeichen)}: ${s.unter}`] : [])) : [];
  return ohneLeere({
    anlass: NOCHMAL[a.zweck], frage_nach: b.label, art: d.typen[a.typ.id], frage: f.art === 'hoeren' ? 'Hören' : f.art === 'satz' ? markiert(f.segmente) : schrift(f.zeichen), ton: f.art === 'hoeren' || (b.tonFrage && inhalt.tonVon(b.tonFrage)) ? 'mit „hoere“ und dieser Aufgabe' : undefined,
    schreibung: b.schild?.text, vorgabe: b.vorgabe && [schrift(b.vorgabe.zeichen), b.vorgabe.text].filter(Boolean).join(' '), vorher: b.vorher && `${b.vorher.label}: ${b.vorher.text}`, unbekannte_woerter: unbekannt,
    eingabe: b.eingabe && !neu && ['tippen', 'luecke'].includes(a.typ.art) ? `${b.eingabe.vor} ${b.eingabe.was}${b.eingabe.nach}${b.eingabe.folgt ? `, danach folgt ${b.eingabe.folgt}` : ''}`.trim() : undefined,
    hilfe: b.hilfe && !hilfen.has(b.hilfe.id) ? `${b.hilfe.text}${b.hilfe.erschwert ? ' (zählt dann als schwer)' : ''}` : undefined, marken: b.marken,
    zur_wahl: a.typ.art === 'auswahl' ? a.angebot!.map((o, i) => `${i + 1}: ${d.option(o, a, ganz).text}`) : undefined, kacheln: a.kacheln?.angebot,
    ...(neu && { neu: zeigeLoesung(ganz, l, a, { hilfen: hilfen as Set<string>, versuche: [] }) }), antworte_mit: neu ? 'weiter oder kenne_ich_schon' : erwartet(a.typ.art),
  });
}

function zeigeLoesung(ganz: Lage, l: Lage, a: Extract<Frage, { art: 'wort' | 'lernen' }>, o: Pick<Offen, 'hilfen' | 'versuche'>): object {
  const { inhalt } = ganz, d = darstellungFuer(inhalt.fach.id);
  if (vonSchleife(a, l) && d.schleife) {
    if (a.art === 'wort') { const w = wortbild(inhalt, a.wort); return ohneLeere({ eintrag: a.wort.id, lesung: w.silben.map((s) => s.laut).join(''), schreibung: w.neben, bedeutung: w.text }); }
    return ohneLeere({ eintrag: a.eintrag.id, titel: a.eintrag.titel, lesung: d.schleife.laut(a.eintrag), merkhilfe: a.eintrag.merkhilfe });
  }
  const x = a as Lernaufgabe, b = bildVon(ganz, x, o, 'fertig'), richtig = x.angebot?.find((y) => y === x.eintrag.id || y === auswahltext(inhalt, x));
  const f = b.frage, inLuecke = f.art === 'satz' && bildVon(ganz, x, { hilfen: new Set(), versuche: [] }, 'frage').frage, luecke = inLuecke && inLuecke.art === 'satz' && inLuecke.segmente.some((s) => s.art === 'luecke');
  // Bei einer Lücke und bei einer Auswahl nennt das Bild daneben noch etwas anderes, meist die Übersetzung
  const daneben = b.antwort && (b.antwort.zeichen ? schrift(b.antwort.zeichen) : b.antwort.text), gewaehlt = richtig && d.option(richtig, x, ganz).text;
  const antwort = gewaehlt ?? (luecke && f.art === 'satz' ? f.segmente.filter((s) => s.art === 'ziel').map((s) => schrift(s.zeichen)).join(' … ') || daneben : daneben);
  return ohneLeere({
    eintrag: x.eintrag.id, antwort, [luecke ? 'uebersetzung' : 'dazu']: daneben === antwort ? undefined : daneben, satz: a.typ.art !== 'einfuehrung' && b.frage.art === 'satz' ? markiert(b.frage.segmente) : undefined, schreibung: b.schildNachher?.text, beispiel: b.beispiel && [satz(b.beispiel.segmente), b.beispiel.text].filter(Boolean).join(' – '),
    notiz: inhalt.eintrag(x.eintrag.id)?.notiz, erlaeuterungen: b.erlaeuterungen.map((e) => `${e.label}: ${e.text}`), lektion: b.lektion && lehrtext(b.lektion), verwandt: b.verwandt.map((v) => `${v.art}: ${v.titel} ${v.text}`),
  });
}
