import type { Inhalt } from '../../src/core/inhalt.ts';
import { istFrei, Lernstand, vereinige } from '../../src/core/lernstand.ts';
import { type Aufgabe, type Lage, naechsteAufgabe } from '../../src/core/sitzung.ts';
import type { AntwortDaten, Bewertung, Ereignis } from '../../src/core/types.ts';

/** Ein ausgedachter Lerner, der Aufgaben beantwortet und das Protokoll führt. */
export class Lerner {
  protokoll: Ereignis[] = [];
  stand: Lernstand;
  aufgaben: Aufgabe[] = [];
  private nr = 0;
  readonly inhalt: Inhalt;
  readonly geraet: string;

  constructor(inhalt: Inhalt, geraet = 'pc') {
    this.inhalt = inhalt;
    this.geraet = geraet;
    this.stand = new Lernstand(inhalt);
  }

  lage = (lerntag: string, mehr: Partial<Lage> = {}): Lage => ({ inhalt: this.inhalt, stand: this.stand, lerntag, minuten: 20, fragen: 100, ...mehr });

  schreibe<T extends Ereignis['typ']>(lerntag: string, typ: T, daten: Extract<Ereignis, { typ: T }>['daten'], uhrzeit = '18:00'): Ereignis {
    const nr = ++this.nr;
    const zeit = new Date(Date.parse(`${lerntag}T${uhrzeit}:00Z`) + nr).toISOString();
    const e = { id: `${this.geraet}-${nr}`, geraet: this.geraet, nr, zeit, lerntag, typ, daten } as Ereignis;
    this.protokoll.push(e);
    this.stand.anwenden(e);
    return e;
  }

  rechneNeu(...weitere: Ereignis[][]): void {
    this.protokoll = vereinige(this.protokoll, ...weitere);
    this.stand = new Lernstand(this.inhalt, this.protokoll);
  }

  bewerte(tag: string, eintrag: string, faehigkeit: string, bewertung: Bewertung, uhrzeit?: string): Ereignis {
    return this.schreibe(tag, 'antwort', this.daten({ eintrag, faehigkeit, bewertung, ergebnis: bewertung === 1 ? 'falsch' : 'richtig' }), uhrzeit);
  }

  daten = (d: Partial<AntwortDaten> & { eintrag: string; faehigkeit: string }): AntwortDaten =>
    ({ fach: this.inhalt.fach.id, typ: 'TIPP-DE', grundart: 'tippen', eingaben: [''], ergebnis: 'richtig', modus: 'lernen', dauerMs: 8000, ...d });

  /** Beantwortet eine Aufgabe. */
  antworte(tag: string, a: Aufgabe, richtig: boolean, kenne = false): Ereignis {
    this.aufgaben.push(a);
    const fach = this.inhalt.fach.id;
    if (a.art === 'paarschau') return this.schreibe(tag, 'paarschau', { fach, paar: a.paar.schluessel, dauerMs: 10_000 });
    if (a.zweck === 'einfuehrung') return this.schreibe(tag, 'einfuehrung', { fach, eintrag: a.eintrag.id, wahl: kenne ? 'kenne' : 'weiter', kontext: a.kontext?.eintrag.id, dauerMs: a.typ.sekunden * 1000 });
    const frei = istFrei(a.typ.art), pruefung = a.zweck === 'pruefung';
    return this.schreibe(tag, 'antwort', {
      fach, eintrag: a.eintrag.id, faehigkeit: a.faehigkeit, typ: a.typ.id, grundart: a.typ.art, kontext: a.kontext?.eintrag.id, angebot: a.angebot, eingaben: [''],
      ergebnis: richtig ? 'richtig' : 'falsch', modus: a.paar ? 'paar' : pruefung ? 'pruefung' : 'lernen', paar: a.paar?.schluessel, paarVon: a.paarVon, dauerMs: a.typ.sekunden * 1000,
      bewertung: !frei || a.paar ? undefined : pruefung ? (richtig ? 4 : undefined) : richtig ? 3 : 1,
    });
  }

  /** Lernt, bis nichts mehr ansteht, und liefert die Aufgaben des Tages. */
  lerne(tag: string, richtig: (a: Aufgabe, nr: number) => boolean = () => true, mehr: Partial<Lage> = {}): Aufgabe[] {
    const heute: Aufgabe[] = [];
    for (let i = 0; i < 400; i++) {
      const a = naechsteAufgabe(this.lage(tag, mehr));
      if (!a) return heute;
      heute.push(a);
      this.antworte(tag, a, richtig(a, i));
    }
    throw new Error('Die Sitzung endet nicht.');
  }
}
