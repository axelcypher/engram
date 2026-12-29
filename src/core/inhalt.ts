import { deutsch } from './deutsch.ts';
import { baueBeispiel, formFuer, themenart, type Werte } from './eigen.ts';
import type { Fachmodul, Formfrage } from './modul.ts';
import type { Fund, Pruefregel, Soll } from './pruefung.ts';
import { STARTWERTE } from './startwerte.ts';
import {
  EIGENE_FORM, ZUORDNUNG, type ArtDeklaration, Aufgabentyp, BereichDeklaration, Beziehung, Eintrag, FachDeklaration, FaehigkeitDeklaration, Faehigkeitsregel, Lernregeln, Manifest, Medium, Paket, Schleifenregel, Startwerte, Teil,
} from './types.ts';

const MAX_ANGEBOT = 3;

function lies(e: Eintrag, pfad: string): unknown {
  return pfad.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), e);
}

const alsTexte = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Eigene Fassung eines Kontos: Felder über dem Kartensatz, eigene Einträge, selbst akzeptierte Antworten. */
export interface Ueberlagerung {
  felder: Map<string, Record<string, unknown>>;
  /** In der Reihenfolge des Anlegens. Der Eintrag entsteht daraus erst mit den Regeln des Fachs. */
  eigene: Eigenes[];
  /** Schlüssel `eintrag|faehigkeit`, dann Text und Beispiel. Aus dem Beispiel folgt die Form, für die der Text gilt. */
  akzeptiert: Map<string, Map<string, { text: string; kontext?: string }>>;
  /** Zusammengeführte eigene Einträge: eigene ID, dann der Eintrag im Kartensatz. */
  verweise: Map<string, string>;
  /** Wieder entfernte Antworten, `eintrag|faehigkeit|text`. */
  entfernt: Set<string>;
}

/** Was jemand selbst angelegt hat, so wie es im Formular stand. */
export interface Eigenes {
  id: string;
  art: string;
  werte: Werte;
  /** Bei Beispielen der Eintrag, zu dem sie gehören. */
  zu?: string;
  thema?: string;
  /** Je Beziehungsart die Einträge, auf die er zeigt. */
  bezug?: Record<string, string[]>;
}

export const leereUeberlagerung = (): Ueberlagerung => ({ felder: new Map(), eigene: [], akzeptiert: new Map(), verweise: new Map(), entfernt: new Set() });

/** Felder, die ein Konto über den Kartensatz legen darf. */
export const UEBERLAGERBAR = ['titel', 'bedeutungen', 'merkhilfe', 'antworten', 'fachdaten', 'notiz'];

/** Alle Inhalte eines Fachs mit Verzeichnissen, aus Sicht eines Kontos. */
export class Inhalt {
  readonly manifest: Manifest;
  readonly fach: FachDeklaration;
  readonly modul: Fachmodul;
  readonly regeln: Lernregeln;
  readonly start: Startwerte;
  readonly eintraege = new Map<string, Eintrag>();
  readonly typen = new Map<string, Aufgabentyp>();
  /** Lernbare Einträge in Lernreihenfolge, eigene zuerst. */
  readonly reihe: Eintrag[] = [];
  readonly beziehungen: Beziehung[];
  private readonly arten = new Map<string, ArtDeklaration>();
  private readonly regelIndex = new Map<string, Faehigkeitsregel>();
  private readonly beziehungIndex = new Map<string, Beziehung[]>();
  private readonly sperren = new Map<string, Set<string>>();
  private readonly nahe = new Map<string, Set<string>>();
  private readonly kontextIndex = new Map<string, Eintrag[]>();
  private readonly medienIndex = new Map<string, Medium[]>();
  private readonly antwortIndex = new Map<string, Map<string, Fund[]>>();
  private readonly pruefregeln: Record<string, Pruefregel>;
  /** Nur bei der Sicht auf einen Lernbereich, siehe bereiche.ts. */
  readonly bereich?: BereichDeklaration;
  /** Regel der Art, die in einer Schleife gelernt wird, und ihre Einträge. In `reihe` stehen sie nur in der Sicht auf ihren Bereich. */
  readonly schleife?: Schleifenregel;
  readonly schleifenreihe: Eintrag[] = [];

  readonly paket: Paket;
  readonly ueber: Ueberlagerung;
  /** Eigene Einträge ohne Beispiele und ohne zusammengeführte. */
  readonly eigene: Eintrag[] = [];
  /** Verweise, deren Ziel dieses Gerät schon kennt. Bis dahin bleibt der eigene Eintrag. */
  readonly verweise = new Map<string, string>();

  constructor(paket: Paket, modul: Fachmodul, ueber: Ueberlagerung = leereUeberlagerung()) {
    this.paket = paket;
    this.manifest = paket.manifest;
    this.fach = paket.manifest.fach;
    this.modul = modul;
    const eigen = this.fach.lernregeln ?? {};
    const basis: Lernregeln = modul.regeln ?? standardregeln(this.fach);
    this.regeln = { ...basis, ...eigen, startwerte: { ...basis.startwerte, ...eigen.startwerte } };
    const schleife = this.regeln.schleife;
    if (schleife && this.fach.arten.some((a) => a.art === schleife.art && a.faehigkeiten.some((f) => f.id === schleife.faehigkeit))) this.schleife = schleife;
    this.start = { ...STARTWERTE, ...this.regeln.startwerte };
    this.pruefregeln = { de: deutsch, ...modul.pruefregeln };
    for (const a of this.fach.arten) this.arten.set(a.art, a);
    for (const t of this.regeln.typen) this.typen.set(t.id, t);
    for (const r of this.regeln.faehigkeiten) this.regelIndex.set(`${r.art}|${r.faehigkeit}`, r);
    if (this.schleife) this.regeln = { ...this.regeln, faehigkeiten: this.regeln.faehigkeiten.filter((r) => r.art !== schleife!.art) };

    const ziele = new Set(ueber.verweise.values()), da = ziele.size ? new Set(paket.eintraege.filter((e) => ziele.has(e.id) && !e.entfallen).map((e) => e.id)) : ziele;
    for (const [von, nach] of ueber.verweise) if (da.has(nach)) this.verweise.set(von, nach);
    this.ueber = ueber = this.verweise.size ? vereint(ueber, this.verweise) : ueber;
    for (const e of paket.eintraege) {
      const f = ueber.felder.get(e.id);
      this.eintraege.set(e.id, f ? { ...e, ...Object.fromEntries(Object.entries(f).filter(([k]) => UEBERLAGERBAR.includes(k))) } : e);
    }
    const themen = ueber.eigene.length ? themenart(this) : undefined, beziehungen: Beziehung[] = [];
    // Erst die Einträge, dann ihre Beispiele
    for (const x of [...ueber.eigene].sort((a, b) => Number(!!a.zu) - Number(!!b.zu))) this.nimmEigenes(x, beziehungen, themen);
    // Beziehungen zwischen eigenen Einträgen, sobald es beide gibt
    for (const x of ueber.eigene) for (const [art, ziele] of Object.entries(x.bezug ?? {})) {
      const von = this.verweise.get(x.id) ?? x.id;
      if (!this.eintraege.has(von) || !this.fach.beziehungsarten.some((b) => b.art === art)) continue;
      for (const z of ziele) { const nach = this.verweise.get(z) ?? z; if (nach !== von && this.eintraege.has(nach)) beziehungen.push({ id: `${x.id}|${art}|${z}`, art, von, nach }); }
    }
    for (const [id, f] of ueber.felder) {
      const e = this.eintraege.get(id), zu = Object.entries(f).filter(([k]) => k.startsWith(ZUORDNUNG));
      if (e?.teile && zu.length) this.eintraege.set(id, { ...e, teile: e.teile.map((t) => this.ordneZu(t, zu)) });
    }

    this.beziehungen = [
      ...paket.beziehungen.filter((b) => !b.entfallen),
      ...beziehungen,
    ];
    const wirkung = new Map(this.fach.beziehungsarten.map((b) => [b.art, b.wirkung]));
    for (const b of this.beziehungen) {
      haenge(this.beziehungIndex, b.von, b);
      haenge(this.beziehungIndex, b.nach, b);
      const w = wirkung.get(b.art);
      if (w === 'sperrt_falsche_antwort') {
        menge(this.sperren, b.von).add(b.nach);
        // Von einem Kontext aus gilt die Sperre nur in eine Richtung.
        if (this.rolle(b.von) !== 'kontext') menge(this.sperren, b.nach).add(b.von);
      } else if (w === 'bevorzugte_falsche_antwort') {
        menge(this.nahe, b.von).add(b.nach);
        menge(this.nahe, b.nach).add(b.von);
      }
    }
    for (const m of paket.medien) if (!m.entfallen) haenge(this.medienIndex, m.zu, m);
    for (const l of this.medienIndex.values()) l.sort((a, b) => Number(b.bevorzugt ?? false) - Number(a.bevorzugt ?? false));

    for (const e of this.eintraege.values()) {
      if (e.entfallen) continue;
      if (this.rolle(e.id) === 'kontext') {
        const nurZiel = this.regeln.nurFuerZiel?.includes(e.art);
        for (const id of new Set((e.teile ?? []).filter((t) => !nurZiel || t.haupt).map((t) => t.eintrag))) if (id) haenge(this.kontextIndex, id, e);
        continue;
      }
      const a = this.arten.get(e.art);
      if (!a?.faehigkeiten.length) continue;
      (e.art === this.schleife?.art ? this.schleifenreihe : this.reihe).push(e);
      for (const f of a.faehigkeiten) this.verzeichne(e, f);
    }
    this.schleifenreihe.sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || (a.id < b.id ? -1 : 1));
    this.reihe.sort((a, b) => Number(b.eigen ?? false) - Number(a.eigen ?? false) || (a.position ?? 1e9) - (b.position ?? 1e9) || (a.id < b.id ? -1 : 1));
  }

  private ordneZu(t: Teil, zu: [string, unknown][]): Teil {
    const id = !t.eintrag && t.inhaltswort ? zu.find(([k]) => k === ZUORDNUNG + t.text)?.[1] : undefined, e = typeof id === 'string' ? this.eintraege.get(this.verweise.get(id) ?? id) : undefined;
    if (!e || e.entfallen) return t;
    const mehr = formFuer(this, e.art)?.teil?.(e, t.text);
    return { ...t, eintrag: e.id, form: (typeof mehr === 'object' && mehr.form) || (t.text === e.titel ? 'grundform' : EIGENE_FORM) };
  }

  /** Was sich mit den Regeln des Fachs nicht bauen lässt, fehlt, statt das ganze Fach aufzuhalten. */
  private nimmEigenes(x: Eigenes, beziehungen: Beziehung[], themen?: string): void {
    const ziel = this.verweise.get(x.id), position = this.ueber.eigene.indexOf(x) + 1, notiz = this.ueber.felder.get(x.id)?.notiz;
    if (x.zu) {
      const zu = this.eintraege.get(this.verweise.get(x.zu) ?? x.zu), b = zu && this.arten.get(x.art)?.rolle === 'kontext' && baueBeispiel(formFuer(this, zu.art), zu, x.werte, true);
      if (b && b.wert) this.eintraege.set(x.id, { ...b.wert, id: x.id, art: x.art, position, eigen: true });
      return;
    }
    const wert = formFuer(this, x.art)?.baue(x.werte).wert;
    if (!wert) return;
    const e: Eintrag = { ...wert, id: x.id, art: x.art, position, eigen: true, ...(typeof notiz === 'string' && notiz && { notiz }) };
    if (ziel) return this.nimmAntworten(e, this.eintraege.get(ziel)!);
    this.eintraege.set(x.id, e);
    this.eigene.push(e);
    if (themen && x.thema && this.rolle(x.thema) === 'gruppe') beziehungen.push({ id: `${x.id}|${themen}`, art: themen, von: x.id, nach: x.thema });
  }

  /** Antworten, die nur der zusammengeführte eigene Eintrag kennt, gelten am Ziel als selbst ergänzte. */
  private nimmAntworten(e: Eintrag, ziel: Eintrag): void {
    for (const f of this.faehigkeiten(ziel)) {
      if (!this.faehigkeiten(e).some((x) => x.id === f.id)) continue;
      const regel = this.pruefregel(ziel, f.id), da = new Set(this.akzeptiert(ziel, f.id).flatMap(regel.schluessel)), k = kartenschluessel(ziel.id, f.id);
      for (const text of [...this.loesung(e, f.id), ...(e.antworten?.[f.id] ?? [])]) {
        if (regel.schluessel(text).some((s) => da.has(s)) || this.ueber.entfernt.has(`${k}|${text}`)) continue;
        this.ueber.akzeptiert.set(k, new Map(this.ueber.akzeptiert.get(k)).set(`${text}|`, { text }));
      }
    }
  }

  private verzeichne(e: Eintrag, f: FaehigkeitDeklaration): void {
    const regel = this.pruefregeln[f.antwortsprache];
    if (!regel) return;
    let index = this.antwortIndex.get(f.id);
    if (!index) this.antwortIndex.set(f.id, (index = new Map()));
    const lege = (text: string, form?: string) => {
      for (const s of regel.schluessel(text)) {
        const l = index.get(s);
        if (!l) index.set(s, [{ eintrag: e.id, form }]);
        else if (!l.some((x) => x.eintrag === e.id && x.form === form)) l.push({ eintrag: e.id, form });
      }
    };
    for (const t of this.akzeptiert(e, f.id)) lege(t);
    if (f.antwortsprache !== this.fach.ausgangssprache) for (const x of this.modul.formen?.(e) ?? []) for (const t of [...x.texte, ...this.selbstAkzeptiert(e, f.id, x.form)]) lege(t, x.form);
  }

  art = (e: Eintrag | string): ArtDeklaration | undefined => this.arten.get(typeof e === 'string' ? (this.eintraege.get(e)?.art ?? '') : e.art);
  rolle = (id: string) => this.art(id)?.rolle;
  eintrag = (id: string): Eintrag | undefined => this.eintraege.get(id);
  beziehungenVon = (id: string): Beziehung[] => this.beziehungIndex.get(id) ?? [];
  kontexteVon = (id: string): Eintrag[] => this.kontextIndex.get(id) ?? [];
  tonVon = (id: string): Medium | undefined => this.medienIndex.get(id)?.find((m) => m.art === 'ton');
  /** Lernregel einer Fähigkeit. Was in einer Schleife gelernt wird, hat außerhalb seines Bereichs keine. */
  regel = (e: Eintrag, faehigkeit: string): Faehigkeitsregel | undefined => (e.art === this.schleife?.art ? undefined : this.regelAuch(e, faehigkeit));
  regelAuch = (e: Eintrag, faehigkeit: string): Faehigkeitsregel | undefined => this.regelIndex.get(`${e.art}|${faehigkeit}`);
  /** Kommt diese Art nur in der Schleife vor? */
  abseits = (e: Eintrag): boolean => !!this.schleife?.abseits.includes(e.art);
  hatTyp = (id: string): Aufgabentyp | undefined => this.typen.get(id);
  typ = (id: string): Aufgabentyp => {
    const t = this.typen.get(id);
    if (!t) throw new Error(`Unbekannter Aufgabentyp: ${id}`);
    return t;
  };

  /** Fähigkeiten dieses Eintrags ohne die abgewählten. */
  faehigkeiten = (e: Eintrag): FaehigkeitDeklaration[] => (this.art(e)?.faehigkeiten ?? []).filter((f) => !e.ohne?.includes(f.id));
  /** Lernbereich eines Paares aus Art und Fähigkeit. */
  bereichVon = (e: Eintrag, faehigkeit: string): string | undefined => this.fach.bereiche?.find((b) => b.umfasst.some((u) => u.art === e.art && u.faehigkeiten.includes(faehigkeit)))?.id;
  /** Fähigkeit, an der die Anzeige den Lernstand abliest. In einem Bereich ohne die leitende ist es dessen erste. */
  gezeigt = (e: Eintrag): string => this.leitend(e);
  leitend = (e: Eintrag): string => {
    const f = this.art(e)?.faehigkeiten ?? [];
    return (f.find((x) => x.leitend) ?? f[0])?.id ?? '';
  };

  sperrt = (a: string, b: string): boolean => this.sperren.get(a)?.has(b) ?? false;
  verwechselbar = (id: string): ReadonlySet<string> => this.nahe.get(id) ?? new Set();

  /** Texte eines Feldes. `bedeutungen` ergibt alle Synonyme, mit `sinn` nur die einer Bedeutung. */
  feldtexte(e: Eintrag, feld: string, sinn?: number): string[] {
    if (feld === 'bedeutungen') return (e.bedeutungen ?? []).filter((b) => sinn === undefined || b.nr === sinn).flatMap((b) => b.texte);
    if (feld.startsWith('medien.')) return [];
    return alsTexte(lies(e, feld));
  }

  private deklaration = (e: Eintrag, faehigkeit: string) => this.art(e)?.faehigkeiten.find((f) => f.id === faehigkeit);

  frage = (e: Eintrag, faehigkeit: string, sinn?: number): string[] =>
    (this.deklaration(e, faehigkeit)?.frageAus ?? []).flatMap((f) => this.feldtexte(e, f, sinn));

  /** Lösung ohne Zusätze, so wie sie angezeigt wird. */
  loesung = (e: Eintrag, faehigkeit: string, sinn?: number): string[] =>
    [...new Set((this.deklaration(e, faehigkeit)?.antwortAus ?? []).flatMap((f) => this.feldtexte(e, f, sinn)))];

  /** Alle akzeptierten Antworten einer Fähigkeit samt Zusätzen und selbst akzeptierten. */
  akzeptiert(e: Eintrag, faehigkeit: string, sinn?: number): string[] {
    return [...new Set([...this.loesung(e, faehigkeit, sinn), ...(e.antworten?.[faehigkeit] ?? []), ...this.selbstAkzeptiert(e, faehigkeit)])];
  }

  /** Mit „Meine Antwort war richtig“ aufgenommene Antworten. In der Fremdsprache gelten sie nur für die Form, nach der gefragt war. */
  private selbstAkzeptiert(e: Eintrag, faehigkeit: string, form = 'grundform'): string[] {
    const alle = this.ueber.akzeptiert.get(kartenschluessel(e.id, faehigkeit));
    if (!alle) return [];
    const jede = this.deklaration(e, faehigkeit)?.antwortsprache === this.fach.ausgangssprache;
    return [...alle.values()].filter((x) => jede || this.formIn(e, x.kontext) === form).map((x) => x.text);
  }

  private formIn(e: Eintrag, kontext?: string): string {
    const teile = this.eintraege.get(kontext ?? '')?.teile?.filter((t) => t.eintrag === e.id) ?? [];
    return (teile.find((t) => t.haupt) ?? teile[0])?.form ?? 'grundform';
  }

  pruefregel = (e: Eintrag, faehigkeit: string): Pruefregel => this.pruefregeln[this.deklaration(e, faehigkeit)?.antwortsprache ?? 'de'] ?? deutsch;

  /** Hat die andere Antwort dieselbe Frage? Dann ist sie „andere passende Antwort“. */
  gleicheFrage(a: Eintrag, b: Eintrag, faehigkeit: string, sinn?: number): boolean {
    const norm = (s: string) => s.normalize('NFKC').toLowerCase().trim();
    const x = new Set(this.frage(a, faehigkeit, sinn).map(norm));
    return this.frage(b, faehigkeit).some((t) => x.has(norm(t)));
  }

  /**
   * Prüfvorgabe für eine Aufgabe. `luecke`: gefragt sind Text und Lesung des Teils;
   * sonst ist ein Kontext nur Umgebung, und es gilt die dort gemeinte Bedeutung.
   */
  soll(e: Eintrag, faehigkeit: string, rang: (id: string) => number, kontext?: { eintrag: Eintrag; teil: Teil; luecke: boolean }, formfrage?: Formfrage): Soll {
    const d = this.deklaration(e, faehigkeit)!;
    const muttersprache = d.antwortsprache === this.fach.ausgangssprache;
    const formen = this.modul.formen?.(e) ?? [];
    const teil = kontext?.teil;
    const form = teil?.form ?? 'grundform';
    const eigene = this.selbstAkzeptiert(e, faehigkeit, form);
    let akzeptiert: string[], andereFormen: string[] = [];
    if (teil && !muttersprache && this.modul.teilAntworten) {
      // Die Zusätze nennen nur Grundformen und gelten deshalb nur dort.
      const zusatz = form === 'grundform' || (!formen.length && form !== EIGENE_FORM) ? this.akzeptiert(e, faehigkeit) : [];
      akzeptiert = [...new Set([...this.modul.teilAntworten(teil, this.lueckenfelder(d)), ...zusatz, ...eigene])];
      andereFormen = [...this.akzeptiert(e, faehigkeit), ...formen.flatMap((f) => f.texte)];
    } else {
      akzeptiert = this.akzeptiert(e, faehigkeit, muttersprache ? teil?.sinn : undefined);
      if (!muttersprache) andereFormen = formen.flatMap((f) => f.texte);
    }
    const sinne = teil?.sinn !== undefined && muttersprache ? this.loesung(e, faehigkeit).filter((t) => !akzeptiert.includes(t)) : [];
    const index = this.antwortIndex.get(faehigkeit);
    const soll: Soll = {
      eintrag: e.id,
      faehigkeit,
      akzeptiert,
      eigene,
      ungenau: e.ungenau?.[faehigkeit] ?? [],
      ungenauHinweis: this.modul.ungenauHinweis?.[faehigkeit] ?? 'Genauer bitte.',
      andererSinn: sinne,
      formen: andereFormen,
      finde: (s) => (index?.get(s) ?? []).filter((f) => f.eintrag !== e.id),
      passtAuch: (id, andereForm) => {
        const o = this.eintrag(id);
        if (!o) return false;
        if (!muttersprache && (andereForm ?? 'grundform') !== form) return false;
        if (this.sperrt(e.id, id) || (kontext && this.sperrt(kontext.eintrag.id, id))) return true;
        return (!kontext || kontext.luecke) && this.gleicheFrage(e, o, faehigkeit, teil?.sinn);
      },
      rang,
      gemeinsam: (id) => {
        const o = this.eintrag(id), norm = (s: string) => s.normalize('NFKC').toLowerCase().trim(), x = new Set(this.akzeptiert(e, faehigkeit).map(norm));
        return !!o && this.akzeptiert(o, faehigkeit).some((t) => x.has(norm(t)));
      },
    };
    return this.modul.soll?.(soll, { inhalt: this, eintrag: e, kontext: kontext?.eintrag, teil: kontext?.teil, form: formfrage }) ?? soll;
  }

  /** Beim Lesen zählt nur, was die Fähigkeit als Antwort zulässt: steht „titel“ in der Frage, ist die Schreibung keine Antwort. */
  private lueckenfelder(d: FaehigkeitDeklaration): string[] {
    const alle = this.fach.lueckenantwort ?? ['text'];
    return d.frageAus.includes('titel') ? alle.filter((x) => x !== 'text') : alle;
  }

  /** Haben zwei Einträge eine akzeptierte Antwort gemeinsam? */
  gemeinsameAntwort(a: Eintrag, b: Eintrag, faehigkeit: string): boolean {
    const regel = this.pruefregel(a, faehigkeit);
    const x = new Set(this.akzeptiert(a, faehigkeit).flatMap(regel.schluessel));
    return this.akzeptiert(b, faehigkeit).some((t) => regel.schluessel(t).some((s) => x.has(s)));
  }

  /**
   * Drei falsche Antworten nach den Regeln des Kerns: passende Merkmale zuerst, eingeführte vor neuen,
   * nie gesperrte oder gleichbedeutende.
   */
  falscheAntworten(e: Eintrag, faehigkeit: string, lage: { eingefuehrt: (id: string) => boolean; partner?: string[]; aehnlichErlaubt: boolean; rnd: () => number }): Eintrag[] {
    const merkmale = this.art(e)?.falscheAntwortenNach ?? [];
    const werte = (x: Eintrag, m: string): string[] =>
      m.startsWith('relation:') ? this.beziehungenVon(x.id).filter((b) => b.art === m.slice(9) && b.von === x.id).map((b) => b.nach) : alsTexte(lies(x, m));
    const eigene = merkmale.map((m) => new Set(werte(e, m)));
    const erlaubt = (x: Eintrag) => x.id !== e.id && x.art === e.art && !this.sperrt(e.id, x.id) && !this.gemeinsameAntwort(e, x, faehigkeit) && !this.gleicheFrage(e, x, faehigkeit);
    const gewaehlt: Eintrag[] = [];
    const nimm = (x: Eintrag | undefined) => {
      if (x && gewaehlt.length < MAX_ANGEBOT && !gewaehlt.includes(x) && erlaubt(x) && gewaehlt.every((g) => !this.gemeinsameAntwort(g, x, faehigkeit))) gewaehlt.push(x);
    };
    for (const id of lage.partner ?? []) nimm(this.eintrag(id));
    const rangfolge = this.modul.rangfolge?.[faehigkeit];
    if (rangfolge) {
      const punkte = this.reihe
        .filter((x) => x.art === e.art && x.id !== e.id)
        .map((x) => ({ x, p: rangfolge(e, x) }))
        .filter(({ p }) => p >= 0)
        .map(({ x, p }) => ({ x, p: p + (lage.eingefuehrt(x.id) ? 0.3 : 0) + lage.rnd() * 0.2 }))
        .sort((a, b) => b.p - a.p);
      for (const { x } of punkte) { if (gewaehlt.length >= MAX_ANGEBOT) break; nimm(x); }
      return gewaehlt;
    }
    const nahe = this.verwechselbar(e.id);
    if (lage.aehnlichErlaubt && !gewaehlt.length) nimm([...nahe].filter(lage.eingefuehrt).map((id) => this.eintrag(id)).find(Boolean));
    // Vorauswahl ohne teure Vergleiche, dann der Reihe nach Merkmale fallen lassen.
    for (let weg = 0; weg <= merkmale.length && gewaehlt.length < MAX_ANGEBOT; weg++) {
      const passt = this.reihe.filter((x) => x.art === e.art && !nahe.has(x.id) && merkmale.every((m, i) => i < weg || werte(x, m).some((w) => eigene[i]!.has(w))));
      const bekannt = passt.filter((x) => lage.eingefuehrt(x.id)), neu = passt.filter((x) => !lage.eingefuehrt(x.id));
      const abst = (x: Eintrag) => Math.abs((x.position ?? 0) - (e.position ?? 0));
      const punkte = new Map(bekannt.map((x) => [x, lage.rnd() - (lage.aehnlichErlaubt ? -1 : 1) * (this.modul.aehnlichkeit?.(e, x, faehigkeit) ?? 0)]));
      for (const x of bekannt.sort((a, b) => punkte.get(b)! - punkte.get(a)!)) nimm(x);
      if (weg < merkmale.length && passt.length > 12) for (const x of neu.sort((a, b) => abst(a) - abst(b)).slice(0, 12)) nimm(x);
      else for (const x of neu.sort((a, b) => abst(a) - abst(b))) { if (gewaehlt.length >= MAX_ANGEBOT) break; nimm(x); }
    }
    return gewaehlt;
  }
}

const kartenschluessel = (eintrag: string, faehigkeit: string) => `${eintrag}|${faehigkeit}`;

function haenge<T>(m: Map<string, T[]>, k: string, v: T): void {
  const l = m.get(k);
  if (l) l.push(v); else m.set(k, [v]);
}
function menge(m: Map<string, Set<string>>, k: string): Set<string> {
  let s = m.get(k);
  if (!s) m.set(k, (s = new Set()));
  return s;
}

/** Änderungen an zusammengeführten eigenen Einträgen gelten am Ziel. Dessen eigene Angaben gehen vor, Notizen stehen untereinander. */
function vereint(u: Ueberlagerung, verweise: ReadonlyMap<string, string>): Ueberlagerung {
  const felder = new Map(u.felder), akzeptiert = new Map(u.akzeptiert);
  for (const [von, nach] of verweise) {
    const a = felder.get(von), b = felder.get(nach);
    if (a) felder.set(nach, { ...a, ...b, notiz: [...new Set([b?.notiz, a.notiz].filter((x) => typeof x === 'string' && x))].join('\n') || null });
    for (const [k, m] of u.akzeptiert) if (k.startsWith(`${von}|`)) { const z = nach + k.slice(von.length); akzeptiert.set(z, new Map([...[...m].filter(([, x]) => !u.entfernt.has(`${z}|${x.text}`)), ...(akzeptiert.get(z) ?? [])])); }
  }
  return { ...u, felder, akzeptiert };
}

/** Regeln für ein Fach ohne eigenes Modul: zeigen, auswählen, tippen. */
export function standardregeln(fach: FachDeklaration): Lernregeln {
  return {
    typen: [
      { id: 'ZEIGEN', art: 'einfuehrung', sekunden: 20 },
      { id: 'WAHL', art: 'auswahl', sekunden: 8 },
      { id: 'TIPPEN', art: 'tippen', sekunden: 12, ohneTippen: 'AUFDECKEN' },
      { id: 'AUFDECKEN', art: 'aufdecken', sekunden: 10 },
    ],
    faehigkeiten: fach.arten.flatMap((a) =>
      a.faehigkeiten.map((f, i) => {
        const leit = f.leitend ?? (i === 0 && !a.faehigkeiten.some((x) => x.leitend));
        return {
          art: a.art, faehigkeit: f.id, oeffnet: leit ? ('einfuehrung' as const) : ('gekonnt' as const),
          neu: { einfuehrung: leit ? 'ZEIGEN' : undefined, uebung: ['WAHL'], erste: 'TIPPEN' },
          stufen: [{ typen: ['TIPPEN'] }],
        };
      })),
    startwerte: {},
  };
}
