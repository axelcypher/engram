import { bereicheVon, bereichsfeld, inSchleife, sicht } from './bereiche.ts';
import { Inhalt } from './inhalt.ts';
import { Lernstand, ueberlagerungAus } from './lernstand.ts';
import type { Fachmodul } from './modul.ts';
import { gruppen } from './schleife.ts';
import type { Lage, Schalter } from './sitzung.ts';
import { STARTWERTE } from './startwerte.ts';
import { lerntagVon } from './tag.ts';
import { type Bereichsziel, fragenFuer, heute, restminuten, teileAuf, teileBereiche } from './tagesziel.ts';
import type { BereichDeklaration, Ereignis, Ereignistyp, Paket } from './types.ts';

export interface Fachstand {
  paket: Paket;
  inhalt: Inhalt;
  stand: Lernstand;
  ueber: string;
}

/** Ereignisse, die auf frühere zurückwirken: Danach wird neu gerechnet statt angehängt. */
const WIRKT_ZURUECK = new Set<Ereignistyp>(['korrektur', 'rueckgaengig', 'akzeptiert', 'setze']);

/**
 * Inhalte, Protokoll und Einstellungen eines Kontos und was daraus für den Tag folgt. Woher sie kommen und wohin
 * neue Ereignisse gehen, weiß nur, wer davon ableitet: im Browser das Lager, auf dem Server der Zugang für Agenten.
 */
export abstract class Lernplan {
  /** Das Fach, auf das sich Fragen ohne Angabe beziehen. */
  fach = '';
  schalter: Schalter = {};
  protected ereignisse: Ereignis[] = [];
  protected readonly je = new Map<string, Fachstand>();
  protected readonly schaetzungen = new Map<string, number>();
  private readonly modulFuer: (fach: string) => Fachmodul;

  constructor(modulFuer: (fach: string) => Fachmodul) { this.modulFuer = modulFuer; }

  get lerntag(): string { return lerntagVon(new Date(), STARTWERTE.tageswechselStunde); }
  /** Fächer mit Inhalten in ihrer Reihenfolge. */
  abstract get aktive(): { id: string }[];

  /** Rechnet neue, späteste Ereignisse ein, die schon im Protokoll stehen. */
  protected rechneEin(es: Ereignis[]): void {
    if (es.some((e) => WIRKT_ZURUECK.has(e.typ))) this.berechneAlle();
    else for (const e of es) for (const f of this.je.values()) f.stand.anwenden(e);
  }

  protected berechne(fach: string, paket?: Paket): void {
    const alt = this.je.get(fach), p = paket ?? alt?.paket;
    if (!p) return;
    const u = ueberlagerungAus(this.ereignisse, fach);
    const ueber = JSON.stringify([[...u.felder], u.eigene, [...u.akzeptiert].map(([k, v]) => [k, [...v.values()]]), [...u.verweise], [...u.entfernt]]);
    const inhalt = alt && !paket && alt.ueber === ueber ? alt.inhalt : new Inhalt(p, this.modulFuer(fach), u);
    this.je.set(fach, { paket: p, inhalt, stand: new Lernstand(inhalt, this.ereignisse), ueber });
  }
  protected berechneAlle(): void { for (const f of this.je.keys()) this.berechne(f); }

  kontowert<T>(feld: string): T | undefined { return [...this.je.values()][0]?.stand.einstellung<T>('konto', 'konto', feld); }
  fachwert<T>(fach: string, feld: string): T | undefined { return this.je.get(fach)?.stand.einstellung<T>('fach', fach, feld); }
  get minutenTag(): number { return this.kontowert<number>('minutenTag') ?? STARTWERTE.minutenTag; }

  /** Lernbereiche eines Fachs; leer, wenn es als Ganzes gelernt wird. */
  bereiche = (fach = this.fach): BereichDeklaration[] => { const f = this.je.get(fach); return f ? bereicheVon(f.inhalt) : []; };
  /** Der Bereich, in dem in einer Schleife gelernt wird. */
  kreis = (fach = this.fach): BereichDeklaration | undefined => this.bereiche(fach).find((b) => inSchleife(this.je.get(fach)!.inhalt, b));
  /** Die Bereiche, die nach Tagesplan lernen und gemeinsam in Listen, Graph und freiem Üben stehen. */
  planbereiche = (fach = this.fach): BereichDeklaration[] => { const k = this.kreis(fach); return this.bereiche(fach).filter((b) => b !== k); };
  bereichswert<T>(fach: string, b: BereichDeklaration, feld: string): T | undefined { return this.fachwert<T>(fach, bereichsfeld(b, feld)); }

  /** Welche Gruppe der Schleife gerade gelernt wird, zu Beginn die erste. */
  gruppe = (fach = this.fach): string => {
    const k = this.kreis(fach), alle = k ? gruppen(this.je.get(fach)!.inhalt) : [], w = k && this.bereichswert<string>(fach, k, 'gruppe');
    return alle.find((g) => g === w) ?? alle[0] ?? '';
  };

  /** Pausiert, im Ganzen oder in jedem einzelnen Bereich. */
  ruht(fach = this.fach): boolean {
    const alle = this.bereiche(fach);
    return !!this.fachwert<boolean>(fach, 'pausiert') || (alle.length > 0 && alle.every((b) => this.bereichswert<boolean>(fach, b, 'pausiert')));
  }

  /** Eingestellte Minuten am Tag für ein Fach oder einen Bereich, unabhängig davon, wie viel heute ansteht. */
  zeitziel(fach = this.fach, bereich?: string): number {
    if (bereich) return teileBereiche(this.zeitziel(fach), 0, this.bereichsziele(fach)).get(bereich)?.minuten ?? 0;
    const haupt = this.kontowert<string>('hauptfach') ?? this.erstesFach();
    const neben = [...this.je].filter(([id]) => id !== haupt && !this.fachwert<boolean>(id, 'pausiert')).map(([id, f]): [string, number] => [id, this.fachwert<number>(id, 'minuten') ?? f.inhalt.start.minutenNebenfach]);
    if (this.je.size === 1) return this.minutenTag;
    if (fach !== haupt) return this.fachwert<number>(fach, 'minuten') ?? this.je.get(fach)!.inhalt.start.minutenNebenfach;
    return Math.max(this.minutenTag * STARTWERTE.hauptfachMindestens, this.minutenTag - neben.reduce((n, [, m]) => n + m, 0));
  }
  protected bereichsziele(fach: string, lerntag?: string): Bereichsziel[] {
    const start = this.je.get(fach)!.inhalt.start;
    return this.bereiche(fach).map((b) => ({ bereich: b.id, haupt: b.haupt, geschaetzt: lerntag && !b.haupt ? this.schaetze(fach, lerntag, b.id) : Infinity, ziel: this.bereichswert<number>(fach, b, 'minuten') ?? b.minuten ?? start.minutenBereich, pausiert: this.bereichswert<boolean>(fach, b, 'pausiert') }));
  }

  /** Alles, was der Kern für die nächste Aufgabe braucht. Mit `bereich` nur, was dort gelernt wird. */
  lage(fach = this.fach, bereich?: string): Lage {
    const { inhalt, stand } = this.je.get(fach)!, lerntag = this.lerntag, tagesziel = this.minutenTag, fragen = fragenFuer(tagesziel);
    const basis = { inhalt, stand, lerntag, schalter: this.schalter };
    let zeit = { minuten: tagesziel, fragen };
    if (this.je.size > 1) {
      const hauptfach = this.kontowert<string>('hauptfach') ?? this.erstesFach();
      const ziele = [...this.je].map(([id, f]) => ({ fach: id, geschaetzt: this.schaetze(id, lerntag), ziel: this.fachwert<number>(id, 'minuten') ?? f.inhalt.start.minutenNebenfach, pausiert: this.fachwert<boolean>(id, 'pausiert') }));
      zeit = teileAuf(tagesziel, fragen, hauptfach, ziele, STARTWERTE.hauptfachMindestens).get(fach) ?? { minuten: 0, fragen: 0 };
    }
    if (!bereich || !this.bereiche(fach).some((b) => b.id === bereich)) return { ...basis, ...zeit };
    return { ...sicht(basis, bereich), ...(teileBereiche(zeit.minuten, zeit.fragen, this.bereichsziele(fach, lerntag)).get(bereich) ?? { minuten: 0, fragen: 0 }) };
  }

  /** Was in einem Fach heute noch ansteht, über alle seine Bereiche außer den pausierten. */
  rest(fach = this.fach): { aufgaben: number; minuten: number } {
    const alle = this.bereiche(fach), lagen = alle.length ? alle.filter((b) => !this.bereichswert<boolean>(fach, b, 'pausiert')).map((b) => this.lage(fach, b.id)) : [this.lage(fach)];
    return lagen.map(heute).reduce((a, r) => ({ aufgaben: a.aufgaben + r.aufgaben, minuten: a.minuten + r.minuten }), { aufgaben: 0, minuten: 0 });
  }

  meldungen = (id: string) => this.ereignisse.flatMap((e) => (e.typ === 'meldung' && e.daten.eintrag === id ? [{ grund: e.daten.grund, tag: e.lerntag }] : []));
  /** Einträge, zu denen dieses Konto einen Fehler gemeldet hat. */
  gemeldet = (): Set<string> => new Set(this.ereignisse.flatMap((e) => (e.typ === 'meldung' ? [e.daten.eintrag] : [])));

  /** Zu Beginn ist das zuerst gestartete Fach das Hauptfach. */
  erstesFach(): string {
    for (const e of this.ereignisse) if (e.typ === 'einfuehrung' && this.je.has(e.daten.fach)) return e.daten.fach;
    return this.aktive[0]?.id ?? '';
  }

  /** Schätzung vom Beginn des Lerntags, bleibt den Tag über stehen. */
  protected schaetze(fach: string, lerntag: string, bereich?: string): number {
    const { inhalt } = this.je.get(fach)!, alle = bereicheVon(inhalt), k = (id = '') => `${fach}|${lerntag}|${id}`;
    if (!this.schaetzungen.has(k(alle[0]?.id))) {
      const l = { inhalt, stand: new Lernstand(inhalt, this.ereignisse.filter((e) => e.lerntag < lerntag)), lerntag, minuten: STARTWERTE.minutenTag, fragen: STARTWERTE.fragenTag };
      if (!alle.length) this.schaetzungen.set(k(), restminuten(l));
      for (const b of alle) this.schaetzungen.set(k(b.id), restminuten(sicht(l, b.id)));
    }
    if (bereich || !alle.length) return this.schaetzungen.get(k(bereich)) ?? 0;
    // Ein Fach mit Bereichen braucht so viel wie sie zusammen
    return this.bereichsziele(fach, lerntag).reduce((n, b) => n + (b.pausiert ? 0 : b.haupt ? this.schaetzungen.get(k(b.bereich))! : Math.min(b.geschaetzt, b.ziel)), 0);
  }
}
