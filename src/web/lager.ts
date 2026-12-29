import { bereicheVon, bereichsfeld, inSchleife } from '../core/bereiche.ts';
import { kartenId, ordne } from '../core/lernstand.ts';
import { Lernplan } from '../core/lernplan.ts';
import { type Aufgabe, type Lage, mengen, naechsteAufgabe, neueEintraege, type Schalter } from '../core/sitzung.ts';
import { tagPlus } from '../core/tag.ts';
import { aufbau, grundlageSitzt, gruppen, mitglieder, naechsteLektion } from '../core/schleife.ts';
import type { Neu } from '../core/eigen.ts';
import type { BereichDeklaration, Ereignis, Ereignistyp, Medium, Paket } from '../core/types.ts';
import { modulFuer } from '../subjects/index.ts';
import { type Fachinfo, Speicher } from './speicher.ts';
import { loescheAufnahmen } from './aufnahmen.ts';
import { leereTon } from './ton.ts';

export interface Konto {
  id: string;
  name: string;
  verwaltet: boolean;
  /** Der KI-Tutor ist eingerichtet und für dieses Konto freigeschaltet. */
  tutor?: boolean;
}

const KONTO = 'engram-konto', BEREICH = 'engram-bereich', SENDEN_HOECHSTENS = 500;

const merke = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ohne Ablage */ } };
const erinnere = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

class Netzfehler extends Error {}
async function hole(pfad: string, init?: RequestInit): Promise<Response> {
  let r: Response;
  try { r = await fetch(pfad, { cache: 'no-store', ...init }); } catch { throw new Netzfehler('Keine Verbindung.'); }
  // Eine Seite statt Daten kommt von etwas dazwischen, zum Beispiel der Anmeldeseite eines Proxys.
  if (r.ok && !r.headers.get('content-type')?.includes('json')) throw new Netzfehler('Keine Verbindung.');
  return r;
}

/** Zustand der App: Konto, Inhalte, Protokoll und die daraus berechneten Lernstände. */
export class Lager extends Lernplan {
  konto: Konto | null = null;
  phase: 'laedt' | 'anmelden' | 'bereit' = 'laedt';
  private wartetSeit?: number;
  online = true;
  /** Die Anmeldung ist abgelaufen; gelernt wird mit dem Vorrat weiter. */
  abgelaufen = false;
  fehler = '';
  faecher: Fachinfo[] = [];
  override schalter: Schalter = JSON.parse(erinnere('engram-schalter') ?? '{}') as Schalter;
  /** Zählt Änderungen, die von anderen Geräten kamen. */
  fremd = 0;
  ladend = false;

  private speicher?: Speicher;
  private readonly bekannt = new Map<string, Ereignis>();
  private readonly offene = new Set<string>();
  private readonly hoerer = new Set<() => void>();
  private geraet = '';
  private nr = 0;
  private stand = 0;
  private marke: string | null = null;
  private laeuft: Promise<void> | null = null;
  private wieder = false;
  private oeffnet?: Promise<Speicher>;
  private wecker?: ReturnType<typeof setTimeout>;
  private warten: Promise<unknown> = Promise.resolve();

  constructor() { super(modulFuer); }

  abonniere = (f: () => void): (() => void) => { this.hoerer.add(f); return () => this.hoerer.delete(f); };
  private melde(): void { for (const f of this.hoerer) f(); }

  get uebertragbar(): number { return this.offene.size; }

  async starte(): Promise<void> {
    const letztes = erinnere(KONTO);
    if (letztes) await this.oeffne(JSON.parse(letztes) as Konto);
    addEventListener('online', () => void this.gleicheAb());
    addEventListener('offline', () => { this.online = false; this.melde(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' || this.offene.size) void this.gleicheAb(); });
    setInterval(() => { if (document.visibilityState === 'visible') void this.gleicheAb(); }, 5 * 60_000);
    await this.pruefeKonto();
  }

  private async pruefeKonto(): Promise<void> {
    try {
      const r = await hole('/api/ich');
      this.online = r.status < 500;
      if (r.status === 401) this.abgelaufen = !!this.konto;
      else if (r.ok) {
        const k = (await r.json()) as Konto;
        if (k.id !== this.konto?.id) await this.oeffne(k);
        else this.konto = k;
        this.abgelaufen = false;
        merke(KONTO, JSON.stringify(k));
        void navigator.storage?.persist?.();
        this.ladend = !this.faecher.length;
        this.melde();
        await this.gleicheAb();
        await this.ladeInhalte();
      }
    } catch (e) {
      if (!(e instanceof Netzfehler)) throw e;
      this.online = false;
    }
    this.ladend = false;
    this.phase = this.konto ? 'bereit' : 'anmelden';
    this.melde();
  }

  private async oeffne(konto: Konto): Promise<void> {
    this.speicher?.schliesse();
    const s = await Speicher.oeffne(konto.id);
    this.speicher = s;
    this.konto = konto;
    this.je.clear();
    this.bekannt.clear();
    this.offene.clear();
    this.schaetzungen.clear();
    for (const { e, offen } of await s.ereignisse()) { this.bekannt.set(e.id, e); if (offen) this.offene.add(e.id); }
    this.ereignisse = [...this.bekannt.values()].sort(ordne);
    this.geraet = (await s.lies('geraet')) ?? crypto.randomUUID();
    await s.setze('geraet', this.geraet);
    this.nr = (await s.lies('nr')) ?? 0;
    this.stand = (await s.lies('stand')) ?? 0;
    this.marke = (await s.lies('marke')) ?? null;
    this.faecher = (await s.lies('faecher')) ?? [];
    for (const f of this.faecher) { const i = await s.inhalt(f.id); if (i) this.versuche(f.id, i.paket); }
    this.waehle(erinnere('engram-fach') ?? '');
    this.phase = 'bereit';
    this.melde();
  }

  /** Ein Kartensatz, der sich nicht berechnen lässt, darf die übrigen und den Abgleich nicht aufhalten. */
  private versuche(fach: string, paket: Paket): boolean {
    try { this.berechne(fach, paket); return true; } catch (e) {
      console.error(e);
      this.fehler = `Der Kartensatz „${paket.manifest?.fach?.name ?? fach}“ lässt sich nicht laden.`;
      return false;
    }
  }
  waehle(fach: string): void {
    this.fach = this.je.has(fach) ? fach : (this.aktive[0]?.id ?? this.faecher[0]?.id ?? '');
    if (this.fach) merke('engram-fach', this.fach);
    this.melde();
  }

  override get aktive(): Fachinfo[] { return this.faecher.filter((f) => this.je.has(f.id)); }
  hat = (fach = this.fach): boolean => this.je.has(fach);

  setzeSchalter(s: Partial<Schalter>): void {
    this.schalter = { ...this.schalter, ...s };
    merke('engram-schalter', JSON.stringify(this.schalter));
    this.melde();
  }

  /** Der Reihe nach für „Heute“: Womit man anfängt, steht oben, solange es noch nicht sitzt. */
  einstiege(fach = this.fach): BereichDeklaration[] {
    const k = this.kreis(fach);
    return k && !grundlageSitzt(this.lage(fach, k.id)) ? [k, ...this.planbereiche(fach)] : this.bereiche(fach);
  }
  waehleGruppe(g: string): void { const k = this.kreis(); if (k && g !== this.gruppe()) void this.schreibe('setze', { bereich: 'fach', id: this.fach, feld: bereichsfeld(k, 'gruppe'), wert: g }); }
  /** In welchem Bereich gerade gelernt wird. Hat das Fach Bereiche, ist es immer einer davon. */
  get lernbereich(): string | undefined {
    const alle = this.bereiche(), id = erinnere(`${BEREICH}-${this.fach}`);
    return alle.length ? (alle.find((b) => b.id === id) ?? alle.find((b) => b.haupt) ?? alle[0])!.id : undefined;
  }
  waehleBereich(id: string): void { merke(`${BEREICH}-${this.fach}`, id); this.melde(); }
  /** Bereich, auf den die Statistik gerade schaut; ohne Angabe alle. */
  private schaut: { fach: string; bereich?: string } = { fach: '' };
  get blick(): string | undefined { return this.schaut.fach === this.fach && this.bereiche().some((b) => b.id === this.schaut.bereich) ? this.schaut.bereich : undefined; }
  waehleBlick(bereich?: string): void { this.schaut = { fach: this.fach, bereich }; this.melde(); }
  lernlage = (): Lage => this.lage(this.fach, this.lernbereich);

  naechste = (): Aufgabe | null => naechsteAufgabe(this.lernlage());


  /** Hält ein Ereignis fest und rechnet es ein. Fertig, wenn es auf dem Gerät gespeichert ist. */
  schreibe = async <T extends Ereignistyp>(typ: T, daten: Extract<Ereignis, { typ: T }>['daten']): Promise<Ereignis> => (await this.schreibeAlle([{ typ, daten } as Neu]))[0]!;

  /** Mehrere zusammengehörende Ereignisse, mit nur einer Neuberechnung. */
  async schreibeAlle(neue: Neu[]): Promise<Ereignis[]> {
    const es = neue.map((n) => this.haengeAn(n));
    this.rechneEin(es);
    this.melde();
    try { await (this.warten = this.warten.catch(() => {}).then(async () => (await this.wach())!.neu(es))); this.fehler = ''; } catch {
      this.fehler = 'Die letzte Antwort ließ sich auf diesem Gerät nicht speichern. Bitte Speicherplatz prüfen und die Seite offen lassen.';
      this.melde();
    }
    clearTimeout(this.wecker);
    // Wer schnell antwortet, macht nie eine Pause: Spätestens nach zehn Sekunden wird trotzdem übertragen
    this.wartetSeit ??= Date.now();
    this.wecker = setTimeout(() => void this.gleicheAb(), Math.max(0, Math.min(1500, this.wartetSeit + 10_000 - Date.now())));
    return es;
  }

  private haengeAn({ typ, daten }: Neu): Ereignis {
    const letzte = this.ereignisse.at(-1), jetzt = new Date().toISOString();
    const e = {
      id: crypto.randomUUID(), geraet: this.geraet, nr: ++this.nr, zeit: letzte && letzte.zeit > jetzt ? new Date(Date.parse(letzte.zeit) + 1).toISOString() : jetzt,
      lerntag: this.lerntag, typ, daten,
    } as Ereignis;
    this.bekannt.set(e.id, e);
    this.offene.add(e.id);
    this.ereignisse.push(e);
    return e;
  }

  /** Überträgt offene Antworten und holt die der anderen Geräte. */
  gleicheAb = (): Promise<void> => {
    clearTimeout(this.wecker);
    this.wartetSeit = undefined;
    if (this.laeuft) { this.wieder = true; return this.laeuft; }
    this.laeuft = (async () => {
      try { do { this.wieder = false; await this.runde(); } while (this.wieder); } catch (e) {
        if (e instanceof Netzfehler) this.online = false; else this.fehler = (e as Error).message;
      } finally { this.laeuft = null; this.melde(); }
    })();
    return this.laeuft;
  };

  /**
   * Der offene Speicher. Hat sich ein anderes Fenster abgemeldet, ist die Datenbank geschlossen und gelöscht;
   * dieses Fenster lernt weiter und legt sie mit allem an, was es kennt, sonst fehlten Antworten.
   */
  private wach(): Promise<Speicher | undefined> {
    const konto = this.konto;
    if (!konto || !this.speicher?.zu) return Promise.resolve(this.speicher);
    return (this.oeffnet ??= (async () => {
      const s = await Speicher.oeffne(konto.id);
      if ((await s.lies('geraet')) === undefined) await s.fuelle({ geraet: this.geraet, nr: this.nr, stand: this.stand, marke: this.marke, faecher: this.faecher }, [...this.bekannt.values()], this.offene);
      return (this.speicher = s);
    })().finally(() => { this.oeffnet = undefined; }));
  }

  private async runde(): Promise<void> {
    const konto = this.konto;
    if (!konto) return;
    for (;;) {
      const s = await this.wach();
      if (!s) return;
      // Andere Fenster schreiben in denselben Speicher und können schon geschlossen sein.
      const unbekannt = (await s.offene()).filter((e) => !this.bekannt.has(e.id));
      if (unbekannt.length) { for (const e of unbekannt) this.offene.add(e.id); this.nimmAuf(unbekannt); }
      const senden = [...this.offene].slice(0, SENDEN_HOECHSTENS).map((id) => this.bekannt.get(id)!);
      const r = await hole('/api/abgleich', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ konto: konto.id, seit: this.stand, marke: this.marke, ereignisse: senden }) });
      if (this.konto?.id !== konto.id) return;
      if (r.status === 401) { this.abgelaufen = true; this.online = true; return; }
      if (r.status >= 500) throw new Netzfehler();
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { fehler?: string[] }).fehler?.[0] ?? 'Der Abgleich ist fehlgeschlagen.');
      const a = (await r.json()) as { vonVorn: true } | { vonVorn?: undefined; ereignisse: Ereignis[]; stand: number; marke: string | null; mehr: boolean; abgelehnt: string[] };
      this.online = true;
      this.abgelaufen = false;
      if (a.vonVorn) {
        await s.vonVorn();
        this.stand = 0;
        this.marke = null;
        for (const id of this.bekannt.keys()) this.offene.add(id);
        continue;
      }
      if (a.abgelehnt.length) this.fehler = 'Einzelne Antworten ließen sich nicht übertragen. Sie zählen nur auf diesem Gerät.';
      // Der Server kann Zeitpunkte berichtigt haben, deshalb gilt seine Fassung.
      const anders = a.ereignisse.filter((e) => { const b = this.bekannt.get(e.id); return b?.zeit !== e.zeit || b.lerntag !== e.lerntag; });
      await s.uebernimm(senden, a.ereignisse, a.stand, a.marke);
      for (const e of senden) this.offene.delete(e.id);
      this.stand = a.stand;
      this.marke = a.marke;
      if (anders.length) this.nimmAuf(anders, anders.some((e) => !this.bekannt.has(e.id)));
      if (!a.mehr && this.offene.size === 0) return;
    }
  }

  /** Nur `fremd`e lösen eine neue Aufgabe aus, eigene mit berichtigter Uhrzeit nicht. */
  private nimmAuf(neue: Ereignis[], fremd = true): void {
    for (const e of neue) this.bekannt.set(e.id, e);
    this.ereignisse = [...this.bekannt.values()].sort(ordne);
    this.schaetzungen.clear();
    this.berechneAlle();
    if (fremd) this.fremd++;
  }

  /** Holt neue Kartensätze; unveränderte kommen aus dem Gerätespeicher. */
  async ladeInhalte(): Promise<void> {
    const s = await this.wach();
    if (!s) return;
    const r = await hole('/api/faecher');
    if (!r.ok) return;
    const faecher = (await r.json()) as Fachinfo[];
    for (const f of faecher) {
      const alt = await s.inhalt(f.id);
      const x = await hole(`/api/inhalt/${encodeURIComponent(f.id)}`, alt ? { headers: { 'if-none-match': alt.marke } } : {});
      if (x.status === 304 || !x.ok) continue;
      const paket = (await x.json()) as Paket;
      if (!this.versuche(f.id, paket)) continue;
      await s.setzeInhalt(f.id, x.headers.get('etag') ?? '', paket);
      this.fremd++;
    }
    this.faecher = faecher;
    this.schaetzungen.clear();
    await s.setze('faecher', faecher);
    this.waehle(this.fach);
  }

  /** Ton für alles, was in den nächsten Tagen drankommt, samt Beispielen; mit `alles` der ganze Bestand. */
  vorrat(alles = false): string[] {
    const aus = new Set<string>(), nimm = (m?: Medium) => { if (m) aus.add(m.sha256); };
    for (const { inhalt, stand, paket } of this.je.values()) {
      if (alles) { for (const m of paket.medien) if (m.art === 'ton' && !m.entfallen) aus.add(m.sha256); continue; }
      const lerntag = this.lerntag, bis = tagPlus(lerntag, inhalt.start.vorratTage), l = { inhalt, stand, lerntag };
      const ids = new Set([...stand.karten.values()].filter((k) => k.faellig <= bis).map((k) => k.eintrag));
      for (const id of stand.eingefuehrt.keys()) if (inhalt.eintrag(id) && inhalt.faehigkeiten(inhalt.eintrag(id)!).some((f) => !stand.karten.has(kartenId(id, f.id)))) ids.add(id);
      for (const e of neueEintraege(l, mengen(l, 0).eintraege * inhalt.start.vorratTage, [])) ids.add(e.id);
      // In der Schleife kommt nach der Lektion gleich die nächste
      if (inhalt.schleifenreihe.length) for (const g of gruppen(inhalt)) {
        const x = naechsteLektion(l, g), alle = aufbau(inhalt, g), i = x ? alle.lektionen.indexOf(x) : -1;
        for (const y of i < 0 ? [] : alle.lektionen.slice(i, i + 2)) { for (const e of mitglieder(inhalt, y)) ids.add(e.id); for (const w of alle.worte) if (w.lektion === y.id) ids.add(w.wort.id); }
      }
      for (const id of ids) { nimm(inhalt.tonVon(id)); for (const k of inhalt.kontexteVon(id)) nimm(inhalt.tonVon(k.id)); }
    }
    return [...aus];
  }

  /** Lädt die Teile der Schrift, die im Bestand vorkommen, damit sie auch ohne Verbindung da sind. */
  async ladeSchrift(): Promise<void> {
    const zeichen = new Set<string>();
    for (const { paket } of this.je.values()) for (const z of JSON.stringify(paket.eintraege)) if (z > '\u2e7f') zeichen.add(z);
    if (zeichen.size) await document.fonts.load('20px "Noto Sans JP Variable"', [...zeichen].join('')).catch(() => []);
  }

  /** Ein anderes Fenster kann das Konto inzwischen abgemeldet haben. */
  angemeldet(): boolean { return !!this.konto && !!erinnere(KONTO)?.includes(this.konto.id); }

  /** Nicht übertragene Antworten bleiben beim Konto auf dem Gerät liegen, bis es sich wieder anmeldet. */
  async abmelden(): Promise<void> {
    await this.gleicheAb();
    let ziel = '/';
    try { const r = await hole('/auth/logout', { method: 'POST' }); if (r.ok) ziel = ((await r.json()) as { ziel: string }).ziel; } catch { this.online = false; this.melde(); return; }
    const id = this.konto!.id, s = await this.wach(), offen = (await s?.offene())?.length ?? 0;
    merke(KONTO, null);
    s?.schliesse();
    this.speicher = undefined;
    await loescheAufnahmen(id);
    if (!offen && !this.offene.size) await Speicher.loesche(id);
    await leereTon();
    location.assign(ziel);
  }
}
