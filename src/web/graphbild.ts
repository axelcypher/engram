import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force';
import type { Kante, Linienregel, Zustand } from '../core/graph.ts';

export type Form = 'eintrag' | 'zeichen' | 'gruppe' | 'kontext';
export interface Knotenangabe {
  id: string;
  klasse: string;
  titel: string;
  text: string;
  lang?: string;
  zustand?: Zustand;
  form: Form;
  /** Überschrift, unter der der Eintrag im ganzen Graphen liegt. */
  gebiet?: { id: string; name: string };
}

interface Knoten extends Knotenangabe {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
  /** Start und Ziel, solange ein kleiner Graph an seinen neuen Platz gleitet. */
  vonX?: number;
  vonY?: number;
  nachX?: number;
  nachY?: number;
  grad: number;
  r: number;
  /** Halbe Breite samt Unterzeile, halbe Breite und Höhe des Schilds. */
  hb: number;
  hs: number;
  hh: number;
  kurz: string;
  unter: string;
  nahe: Set<Knoten>;
}
/** `quer`: verbindet zwei Wortfamilien und tritt deshalb zurück. `ex`, `ey`: Ende auf dem Bildschirm. */
interface Linie { art: Linienregel; a: Knoten; b: Knoten; cx: number; cy: number; ex: number; ey: number; phase: number; quer: boolean }
interface Farben { b: string; t: string; e: string; o: string }

const SCHRIFT_JA = '"Noto Sans JP Variable", Arial, sans-serif', SCHRIFT = 'Arial, "Helvetica Neue", Helvetica, "Noto Sans JP Variable", sans-serif';
const KLASSEN = ['a-wort', 'a-verb', 'a-adj', 'a-phrase', 'a-satz', 'a-kanji', 'a-thema'];
/** Ab dieser Vergrößerung stehen die Wörter als Schilder da, darunter sind sie Punkte. */
const SCHILD_AB = 0.8;
const KLEIN = 90;
/** Streifen am unteren Rand für Zahlen und Knöpfe. */
const UNTEN = 48;
/** So viele Rechenschritte bekommt eine Insel höchstens, geteilt durch ihre Größe. */
const SCHRITTE = 24_000;
const kuerze = (s: string, n: number) => ([...s].length > n ? `${[...s].slice(0, n - 1).join('').replace(/[\s,;…]+$/, '')}…` : s);

/** Zeichen für den Lernstand. Es ist an der Form zu erkennen, nicht nur an der Farbe. */
export function malZustand(c: CanvasRenderingContext2D, z: Zustand, x: number, y: number, r: number, farbe: string, grund: string): void {
  c.save();
  c.setLineDash([]);
  c.lineWidth = Math.max(1.2, r * 0.32);
  c.strokeStyle = c.fillStyle = farbe;
  const kreis = (rad: number) => { c.beginPath(); c.arc(x, y, rad, 0, 7); };
  kreis(r);
  if (z === 'neu' || z === 'arbeit' || z === 'ausgesetzt') { c.fillStyle = grund; c.fill(); c.fillStyle = farbe; c.stroke(); } else c.fill();
  if (z === 'arbeit') { c.beginPath(); c.arc(x, y, r, 0, Math.PI); c.fill(); }
  if (z === 'gefestigt') { kreis(r * 1.65); c.stroke(); }
  if (z === 'wackelt') { c.setLineDash([r * 0.85, r * 0.88]); kreis(r * 1.65); c.stroke(); }
  if (z === 'ausgesetzt') { c.beginPath(); for (const d of [-0.32, 0.32]) { c.moveTo(x + d * r, y - r * 0.42); c.lineTo(x + d * r, y + r * 0.42); } c.stroke(); }
  c.restore();
}

type Kasten = [links: number, oben: number, rechts: number, unten: number];
interface Block { b: number; h: number; setze: (x: number, y: number) => void }

/** Legt Rechtecke der Reihe nach dicht um die Mitte und setzt sie; liefert das Ganze wieder als Rechteck. */
function packe(bloecke: Block[], breit: number): Block {
  const da: { x: number; y: number; b: number; h: number }[] = [];
  let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
  for (const k of bloecke) {
    // Kandidaten sind die Ecken des schon Gelegten; es gewinnt, was der Mitte am nächsten liegt.
    let best: { x: number; y: number; d: number } | undefined;
    const pruefe = (x: number, y: number) => {
      const d = Math.hypot((x + k.b / 2) / breit, y + k.h / 2);
      if ((best && d >= best.d) || da.some((r) => x < r.x + r.b - 0.01 && x + k.b > r.x + 0.01 && y < r.y + r.h - 0.01 && y + k.h > r.y + 0.01)) return;
      best = { x, y, d };
    };
    if (!da.length) pruefe(-k.b / 2, -k.h / 2);
    for (const r of da) {
      for (const y of [r.y, r.y + r.h - k.h, r.y + (r.h - k.h) / 2]) { pruefe(r.x + r.b, y); pruefe(r.x - k.b, y); }
      for (const x of [r.x, r.x + r.b - k.b, r.x + (r.b - k.b) / 2]) { pruefe(x, r.y + r.h); pruefe(x, r.y - k.h); }
    }
    const { x, y } = best!;
    da.push({ x, y, b: k.b, h: k.h });
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + k.b); y1 = Math.max(y1, y + k.h);
  }
  return { b: x1 - x0, h: y1 - y0, setze: (x, y) => bloecke.forEach((k, i) => k.setze(da[i]!.x - x0 + x, da[i]!.y - y0 + y)) };
}

export interface Graphwahl {
  /** Angetippter Knoten oder null für die freie Fläche. */
  waehle: (id: string | null) => void;
  zeige: (id: string | null, x: number, y: number) => void;
}

/** Zeichnet den Graphen auf drei Ebenen: Linien, wanderndes Licht, Knoten. Nur das Licht wird laufend neu gemalt. */
export class Graphbild {
  private readonly buehne: HTMLElement;
  private readonly ebenen: Record<'linien' | 'licht' | 'knoten', HTMLCanvasElement>;
  private readonly wahl: Graphwahl;
  private readonly alle = new Map<string, Knoten>();
  private knoten: Knoten[] = [];
  private linien: Linie[] = [];
  private gebiete: { id: string; name: string; x: number; y: number; b: number }[] = [];
  private sicht = { x: 0, y: 0, k: 1 };
  /** So stark tritt zurück, was nicht zum Hervorgehobenen gehört. */
  private daempfung = 0.78;
  /** Nur jede n-te Linie leuchtet, wenn das Gerät sonst nicht nachkommt. */
  private jede = 1;
  private traege = 0;
  private gewaehlt?: Knoten;
  private zeiger?: Knoten;
  private schwach = 0;
  private bild = 0;
  private alt = true;
  private letzte = 0;
  private gleitet = 0;
  private fahrt?: { von: { x: number; y: number; k: number }; nach: { x: number; y: number; k: number }; seit: number };
  private farben = new Map<string, Farben>();
  private grund = { flaeche: '#fff', tinte: '#323232', matt: '#666669', linie: '#d6d6d6', feld: '#e6e6e6', dunkel: false, ton: ['', '', '', '', ''] };
  private readonly punkte = new Map<string, HTMLCanvasElement>();
  private readonly zeigerliste = new Map<number, { x: number; y: number }>();
  private zug?: { knoten?: Knoten; x: number; y: number; bewegt: boolean; abstand?: number };
  private readonly groesse: ResizeObserver;
  private readonly ruhig = matchMedia('(prefers-reduced-motion: reduce)');
  private weg = false;
  private breite = 0;
  private hoehe = 0;

  constructor(buehne: HTMLElement, wahl: Graphwahl) {
    this.buehne = buehne;
    this.wahl = wahl;
    const [linien, licht, knoten] = [...buehne.querySelectorAll('canvas')] as [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
    this.ebenen = { linien, licht, knoten };
    this.groesse = new ResizeObserver(() => this.passeAn());
    this.groesse.observe(buehne);
    this.passeAn();
    knoten.addEventListener('mousedown', this.ohneAuswahl);
    knoten.addEventListener('dragstart', (e) => e.preventDefault());
    knoten.addEventListener('pointerdown', this.runter);
    knoten.addEventListener('pointermove', this.bewegt);
    knoten.addEventListener('pointerup', this.hoch);
    knoten.addEventListener('pointercancel', this.hoch);
    knoten.addEventListener('pointerleave', () => { if (!this.zug) this.setzeZeiger(undefined, 0, 0); });
    knoten.addEventListener('wheel', this.rad, { passive: false });
    this.ruhig.addEventListener('change', this.wecke);
    void document.fonts?.ready.then(() => { if (!this.weg) { this.vermiss(); this.male(); } });
    document.fonts?.addEventListener?.('loadingdone', this.schriftDa);
  }
  private readonly schriftDa = () => { this.vermiss(); this.male(); };

  schliesse(): void {
    this.weg = true;
    cancelAnimationFrame(this.bild);
    this.groesse.disconnect();
    this.ruhig.removeEventListener('change', this.wecke);
    document.fonts?.removeEventListener?.('loadingdone', this.schriftDa);
  }

  /** Liest die Farben aus dem Stylesheet, damit Hell und Dunkel an einer Stelle stehen. */
  liesFarben(): void {
    const s = getComputedStyle(this.buehne), w = (n: string) => s.getPropertyValue(n).trim();
    const heller = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) + ((n >> 8) & 255) + (n & 255)) / 3; };
    this.grund = { flaeche: w('--surface'), tinte: w('--ink'), matt: w('--mute'), linie: w('--line'), feld: w('--feld'), dunkel: heller(w('--surface')) < 128, ton: ['', w('--v1'), w('--v2'), w('--v3'), w('--v4')] };
    const probe = document.createElement('i');
    this.buehne.append(probe);
    for (const k of KLASSEN) {
      probe.className = k;
      const c = getComputedStyle(probe), v = (n: string) => c.getPropertyValue(n).trim();
      this.farben.set(k, { b: v('--b'), t: v('--t'), e: v('--e'), o: v('--o') });
    }
    probe.remove();
    this.punkte.clear();
    this.male();
  }

  /** Neuer Inhalt. Was schon zu sehen war, behält seinen Platz oder gleitet zum neuen. */
  setze(angaben: Knotenangabe[], kanten: Kante[], mitte?: string): void {
    this.passeAn();
    const vorher = new Set(this.knoten), da = new Map<string, Knoten>();
    for (const a of angaben) {
      const n = this.alle.get(a.id) ?? ({ x: NaN, y: NaN } as Knoten);
      Object.assign(n, a, { grad: 0, nahe: new Set(), vx: 0, vy: 0, fx: null, fy: null });
      this.alle.set(a.id, n);
      da.set(a.id, n);
    }
    this.knoten = [...da.values()];
    const phasen = new Map(this.linien.map((l) => [`${l.art.id}|${l.a.id}|${l.b.id}`, l.phase]));
    this.linien = kanten.flatMap((k, i) => {
      const a = da.get(k.a), b = da.get(k.b);
      if (!a || !b) return [];
      a.grad++; b.grad++; a.nahe.add(b); b.nahe.add(a);
      return [{ art: k.art, a, b, cx: 0, cy: 0, ex: 0, ey: 0, quer: false, phase: phasen.get(`${k.art.id}|${k.a}|${k.b}`) ?? (i * 0.618) % 1 }];
    });
    this.vermiss();
    for (const n of this.knoten) n.r = (n.form === 'gruppe' ? 9 : n.form === 'kontext' ? 5 : 7) + Math.min(6, Math.sqrt(n.grad) * 1.6);
    if (this.zeiger && !da.has(this.zeiger.id)) this.setzeZeiger(undefined, 0, 0);
    if (this.gewaehlt && !da.has(this.gewaehlt.id)) this.gewaehlt = undefined;
    this.gebiete = [];
    this.daempfung = mitte ? 0.5 : 0.78;
    this.jede = 1;
    if (mitte) this.gleite(vorher, () => this.ordneUmgebung(da.get(mitte)), da.get(mitte));
    else this.gleite(vorher, () => this.ordneInseln());
    this.wecke();
  }

  /** Nur Lernstand und Beschriftung, ohne neu anzuordnen. */
  erneuere(angaben: Knotenangabe[]): void {
    for (const a of angaben) { const n = this.alle.get(a.id); if (n) Object.assign(n, a); }
    this.vermiss();
    this.male();
  }

  private ordne(knoten: Knoten[], linien: Linie[], eng = 1): void {
    const platz = (n: Knoten) => Math.max(24, Math.hypot(n.hb, n.hh + (n.unter ? 9 : 0)) * 0.98 * eng + 7);
    forceSimulation(knoten)
      .force('linien', forceLink<Knoten, { source: Knoten; target: Knoten }>(linien.map((l) => ({ source: l.a, target: l.b })))
        .distance((l) => platz(l.source) + platz(l.target) + 26 * eng + Math.log1p(Math.min(l.source.grad, l.target.grad)) * 8)
        .strength((l) => 0.75 / Math.sqrt(Math.min(l.source.grad, l.target.grad) || 1)))
      .force('abstand', forceManyBody<Knoten>().strength(-380 * eng).distanceMax(700).theta(1))
      .force('x', forceX<Knoten>(0).strength(0.05))
      .force('y', forceY<Knoten>(0).strength(this.hoehe > this.breite ? 0.035 : 0.08))
      .force('platz', forceCollide<Knoten>(platz).iterations(3))
      .stop()
      .tick(Math.round(Math.max(60, Math.min(eng < 1 ? 160 : 320, SCHRITTE / knoten.length))));
  }

  /**
   * Wortfamilien: was über die Linien zusammenhängt, die das Fach von sich aus zeigt. Zeichen und Beispiele
   * hängen sich an die Familie, mit der sie am meisten verbindet. So bleibt die Ordnung, wenn Linien dazukommen.
   */
  private inseln(): Knoten[][] {
    const nummer = new Map<Knoten, number>(), aus: Knoten[][] = [], kern = new Map<Knoten, Knoten[]>();
    for (const l of this.linien) if (l.art.an && l.a.form === 'eintrag' && l.b.form === 'eintrag') for (const [x, y] of [[l.a, l.b], [l.b, l.a]] as const) { const v = kern.get(x); if (v) v.push(y); else kern.set(x, [y]); }
    const neu = (n: Knoten) => { nummer.set(n, aus.length); aus.push([n]); };
    for (const n of this.knoten) {
      if (nummer.has(n) || (n.form !== 'eintrag' && n.form !== 'gruppe')) continue;
      neu(n);
      const insel = aus.at(-1)!;
      for (const x of insel) for (const y of kern.get(x) ?? []) if (!nummer.has(y)) { nummer.set(y, aus.length - 1); insel.push(y); }
    }
    for (let runde = 0; runde < 3; runde++) for (const n of this.knoten) {
      if (nummer.has(n)) continue;
      const zahl = new Map<number, number>();
      for (const x of n.nahe) { const i = nummer.get(x); if (i !== undefined && x.form !== 'gruppe') zahl.set(i, (zahl.get(i) ?? 0) + 1); }
      const beste = [...zahl].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      if (beste) { nummer.set(n, beste[0]); aus[beste[0]]!.push(n); }
    }
    for (const n of this.knoten) if (!nummer.has(n)) neu(n);
    for (const l of this.linien) l.quer = nummer.get(l.a) !== nummer.get(l.b);
    return aus.sort((a, b) => b.length - a.length);
  }

  /** Schiebt Schilder auseinander, die sich überdecken. */
  private entzerre(knoten: Knoten[], fest?: Knoten, luft = 14): void {
    for (let runde = 0; runde < 60; runde++) {
      let ruhig = true;
      for (let i = 0; i < knoten.length; i++) for (let j = i + 1; j < knoten.length; j++) {
        const a = knoten[i]!, b = knoten[j]!, dx = b.x - a.x, dy = b.y - a.y, unter = a.unter || b.unter ? 20 : 0;
        const x = a.hb + b.hb + luft - Math.abs(dx), y = a.hh + b.hh + luft * 0.8 + unter - Math.abs(dy);
        if (x <= 0 || y <= 0) continue;
        ruhig = false;
        const quer = x < y, s = (quer ? x : y) / 2 + 0.5, v = (quer ? dx : dy) < 0 ? -1 : 1, ax = quer ? 'x' : 'y';
        if (a !== fest) a[ax] -= s * v * (b === fest ? 2 : 1);
        if (b !== fest) b[ax] += s * v * (a === fest ? 2 : 1);
      }
      if (ruhig) return;
    }
  }

  private ordneUmgebung(mitte?: Knoten): void {
    this.streue(this.knoten, mitte);
    if (mitte) { mitte.fx = 0; mitte.fy = 0; }
    this.ordne(this.knoten, this.linien);
    this.entzerre(this.knoten, mitte);
  }
  private readonly streue = (knoten: Knoten[], mitte?: Knoten): void => knoten.forEach((n, i) => { const w = i * 2.399963, r = n === mitte ? 0 : 60 * Math.sqrt(i + 1); n.x = Math.cos(w) * r; n.y = Math.sin(w) * r; });

  /** Jede Wortfamilie für sich anordnen, die Inseln eines Gebiets zusammenlegen und die Gebiete dicht um die Mitte. */
  private ordneInseln(): void {
    const inseln = this.inseln();
    if (!inseln.length) return;
    const je = new Map<Knoten, Linie[]>(), gebiete = new Map<string, Block[]>(), namen = new Map<string, string>(), breit = Math.max(0.6, Math.min(1.7, this.breite / this.hoehe));
    for (const l of this.linien) { const v = je.get(l.a); if (v) v.push(l); else je.set(l.a, [l]); }
    for (const insel of inseln) {
      if (insel.length > 1) { this.streue(insel); this.ordne(insel, insel.flatMap((n) => je.get(n) ?? []).filter((l) => !l.quer), 0.55); this.entzerre(insel, undefined, 34); } else insel[0]!.x = insel[0]!.y = 0;
      const unter = insel.some((n) => n.unter) ? 18 : 0;
      const x0 = Math.min(...insel.map((n) => n.x - n.hb)) - 12, x1 = Math.max(...insel.map((n) => n.x + n.hb)) + 12, y0 = Math.min(...insel.map((n) => n.y - n.hh)) - 12, y1 = Math.max(...insel.map((n) => n.y + n.hh)) + 12 + unter;
      // Eine Insel gehört dahin, wo die meisten ihrer Einträge hingehören.
      const zahl = new Map<string, number>();
      for (const n of insel) if (n.gebiet) { zahl.set(n.gebiet.id, (zahl.get(n.gebiet.id) ?? 0) + 1); namen.set(n.gebiet.id, n.gebiet.name); }
      const gebiet = [...zahl].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '', liste = gebiete.get(gebiet) ?? [];
      liste.push({ b: x1 - x0, h: y1 - y0, setze: (x, y) => { for (const n of insel) { n.x += x - x0; n.y += y - y0; } } });
      gebiete.set(gebiet, liste);
    }
    if (gebiete.size < 2) { packe([...gebiete.values()][0]!, breit).setze(0, 0); return; }
    const bloecke = [...gebiete].map(([id, liste]): Block => {
      const name = namen.get(id) ?? '', g = packe(liste, 1.3), rand = 46, oben = 96, b = Math.max(g.b, [...name].length * 24) + 2 * rand;
      return { b, h: g.h + oben + rand, setze: (x, y) => { g.setze(x + (b - g.b) / 2, y + oben); if (name) this.gebiete.push({ id, name, x: x + b / 2, y: y + 52, b }); } };
    });
    packe(bloecke.sort((x, y) => y.b * y.h - x.b * x.h), breit).setze(0, 0);
  }

  /** Ordnet auf einen Schlag an und lässt die Knoten vom alten zum neuen Platz gleiten. */
  private gleite(vorher: Set<Knoten>, ordne: () => void, mitte?: Knoten): void {
    const alt = this.knoten.map((n) => (vorher.has(n) && Number.isFinite(n.x) ? { x: n.x, y: n.y } : undefined)), m = mitte && Number.isFinite(mitte.x) && vorher.has(mitte) ? { x: mitte.x, y: mitte.y } : { x: 0, y: 0 };
    ordne();
    this.knoten.forEach((n, i) => {
      n.nachX = n.x; n.nachY = n.y;
      const start = alt[i] ?? { x: m.x + n.x * 0.15, y: m.y + n.y * 0.15 };
      n.vonX = start.x - m.x; n.vonY = start.y - m.y;
      if (!this.ruhig.matches) { n.x = n.vonX; n.y = n.vonY; }
    });
    // Der Ausschnitt der Kamera wandert mit dem Mittelpunkt, sonst spränge das Bild.
    this.sicht.x += m.x * this.sicht.k; this.sicht.y += m.y * this.sicht.k;
    this.gleitet = this.ruhig.matches ? 0 : performance.now();
    const ziel = this.passend(this.knoten.map((n) => ({ x: n.nachX!, y: n.nachY!, n })));
    if (this.ruhig.matches || !vorher.size) this.sicht = ziel; else this.fahrt = { von: { ...this.sicht }, nach: ziel, seit: performance.now() };
  }

  /** Hebt einen Eintrag hervor. Ist er im Bild nicht zu sehen, fährt die Kamera hin. */
  waehle(id: string | undefined, hin = false): void {
    this.gewaehlt = id ? this.knoten.find((n) => n.id === id) : undefined;
    const n = this.gewaehlt;
    if (hin) this.setzeZeiger(undefined, 0, 0);
    if (n && hin) {
      const k = Math.max(this.sicht.k, 1.05);
      const [x, y] = this.gleitet ? [n.nachX!, n.nachY!] : [n.x, n.y];
      this.fahre({ k, x: this.breite / 2 - x * k, y: this.hoehe / 2 - y * k });
    }
    this.male();
  }
  gibt = (id: string): boolean => this.knoten.some((n) => n.id === id);

  alles = (): void => this.fahre(this.passend());
  zoome = (f: number): void => { const { breite: b, hoehe: h } = this; this.fahre(this.um(f, b / 2, h / 2)); };

  private fahre(nach: { x: number; y: number; k: number }): void {
    if (this.ruhig.matches) { this.sicht = nach; this.fahrt = undefined; } else this.fahrt = { von: { ...this.sicht }, nach, seit: performance.now() };
    this.male();
  }
  private um(f: number, x: number, y: number): { x: number; y: number; k: number } {
    const s = this.fahrt?.nach ?? this.sicht, k = Math.min(3, Math.max(0.12, s.k * f));
    return { k, x: x - ((x - s.x) * k) / s.k, y: y - ((y - s.y) * k) / s.k };
  }
  private passend(punkte: { x: number; y: number; n: Knoten }[] = this.knoten.map((n) => ({ x: n.x, y: n.y, n }))): { x: number; y: number; k: number } {
    if (!punkte.length) return this.sicht;
    const klein = punkte.length <= KLEIN, rx = (p: { n: Knoten }) => (klein ? p.n.hb + 4 : 20), ry = (p: { n: Knoten }) => (klein ? p.n.hh + 16 : 20);
    const g = this.gebiete;
    const x0 = Math.min(...punkte.map((p) => p.x - rx(p)), ...g.map((q) => q.x - q.b / 2 + 40)), x1 = Math.max(...punkte.map((p) => p.x + rx(p)), ...g.map((q) => q.x + q.b / 2 - 40)), y0 = Math.min(...punkte.map((p) => p.y - ry(p)), ...g.map((q) => q.y - 30)), y1 = Math.max(...punkte.map((p) => p.y + ry(p)));
    const k = Math.min(1.25, Math.max(klein ? 0.3 : 0.05, Math.min((this.breite - 24) / (x1 - x0), (this.hoehe - UNTEN - 28) / (y1 - y0))));
    return { k, x: this.breite / 2 - ((x0 + x1) / 2) * k, y: (this.hoehe - UNTEN + 16) / 2 - ((y0 + y1) / 2) * k };
  }

  private passeAn(): void {
    const b = this.buehne.clientWidth, h = this.buehne.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (!b || !h || (b === this.breite && h === this.hoehe && this.ebenen.knoten.width === Math.round(b * d))) return;
    for (const c of Object.values(this.ebenen)) { c.width = Math.round(b * d); c.height = Math.round(h * d); }
    if (this.breite) { this.sicht.x += (b - this.breite) / 2; this.sicht.y += (h - this.hoehe) / 2; if (this.fahrt) { this.fahrt.nach.x += (b - this.breite) / 2; this.fahrt.nach.y += (h - this.hoehe) / 2; } }
    this.breite = b;
    this.hoehe = h;
    this.male();
  }
  private flaeche(name: keyof Graphbild['ebenen']): CanvasRenderingContext2D {
    const c = this.ebenen[name].getContext('2d')!, d = Math.min(2, devicePixelRatio || 1);
    c.setTransform(d, 0, 0, d, 0, 0);
    c.globalAlpha = 1;
    c.clearRect(0, 0, this.breite, this.hoehe);
    return c;
  }

  private vermiss(): void {
    const c = this.ebenen.knoten.getContext('2d')!;
    const klein = this.knoten.length <= KLEIN;
    c.save();
    for (const n of this.knoten) {
      n.kurz = kuerze(n.titel, n.form === 'kontext' ? 14 : n.lang === 'ja' ? 12 : 24);
      n.unter = klein && n.form !== 'gruppe' && n.text ? kuerze(n.text, 22) : '';
      c.font = this.schrift(n, 16);
      n.hb = n.hs = c.measureText(n.kurz).width / 2 + (n.zustand ? 19 : 9);
      n.hh = n.form === 'gruppe' ? 15 : 14;
      if (n.unter) { c.font = `400 12.5px ${SCHRIFT}`; n.hb = Math.max(n.hb, c.measureText(n.unter).width / 2 + 2); }
    }
    c.restore();
  }
  private readonly schrift = (n: Knoten, px: number) => `700 ${px}px ${n.lang === 'ja' ? SCHRIFT_JA : SCHRIFT}`;

  // --- Bilder -----------------------------------------------------------------

  male = (): void => { this.alt = true; this.wecke(); };
  private readonly wecke = (): void => { if (!this.bild && !this.weg) this.bild = requestAnimationFrame(this.takt); };

  private readonly takt = (jetzt: number): void => {
    this.bild = 0;
    if (this.weg || !this.breite) return;
    const seit = Math.min(60, jetzt - this.letzte);
    this.letzte = jetzt;
    let weiter = false;
    if (this.gleitet) {
      const t = Math.min(1, Math.max(0, performance.now() - this.gleitet) / 520), f = 1 - (1 - t) ** 3;
      for (const n of this.knoten) if (n.nachX !== undefined) { n.x = n.vonX! + (n.nachX - n.vonX!) * f; n.y = n.vonY! + (n.nachY! - n.vonY!) * f; }
      if (t === 1) { this.gleitet = 0; for (const n of this.knoten) n.fx = n.fy = null; }
      this.alt = weiter = true;
    }
    if (this.fahrt) {
      const { von, nach, seit: s } = this.fahrt, t = Math.min(1, Math.max(0, performance.now() - s) / 520), f = 1 - (1 - t) ** 3;
      this.sicht = { x: von.x + (nach.x - von.x) * f, y: von.y + (nach.y - von.y) * f, k: von.k + (nach.k - von.k) * f };
      if (t === 1) this.fahrt = undefined;
      this.alt = weiter = true;
    }
    const mitte = this.zeiger ?? this.gewaehlt, ziel = mitte ? 1 : 0;
    if (this.schwach !== ziel) { this.schwach = ziel ? Math.min(1, this.schwach + seit / 140) : Math.max(0, this.schwach - seit / 200); this.alt = weiter = true; }
    if (this.alt) { this.alt = false; this.maleLinien(mitte); this.maleKnoten(mitte); }
    const fliesst = !this.ruhig.matches && this.maleLicht(mitte, seit);
    if (weiter || fliesst || this.alt) this.wecke();
  };

  private readonly aufSchirm = (x: number, y: number): [number, number] => [x * this.sicht.k + this.sicht.x, y * this.sicht.k + this.sicht.y];
  private get schilder(): boolean { return this.sicht.k >= (this.knoten.length <= KLEIN ? 0.5 : SCHILD_AB); }
  /** Größe der Schilder: wächst mit, bleibt aber lesbar. */
  private get mass(): number { return Math.max(0.62, Math.min(1.35, this.sicht.k)); }
  private readonly sichtbar = (n: Knoten): boolean => { const [x, y] = this.aufSchirm(n.x, n.y); return x > -80 && y > -40 && x < this.breite + 80 && y < this.hoehe + 40; };
  private readonly rad_ = (n: Knoten): number => Math.max((n.form === 'eintrag' ? 3 : 2.4) * Math.max(0.65, Math.min(1, this.sicht.k / 0.28)), n.r * this.sicht.k);

  /** Wo eine Linie am Rand des Knotens endet. */
  private rand(n: Knoten, ausX: number, ausY: number, luft: number): [number, number] {
    const [x, y] = this.aufSchirm(n.x, n.y), dx = ausX - x, dy = ausY - y, l = Math.hypot(dx, dy) || 1;
    if (!this.schilder) { const r = this.rad_(n) * (n.zustand === 'gefestigt' || n.zustand === 'wackelt' ? 1.7 : 1) + luft; return [x + (dx / l) * r, y + (dy / l) * r]; }
    const m = this.mass, hb = n.hs * m + luft, hh = (n.hh + (n.unter && dy > 0 ? 19 : 0)) * m + luft, t = Math.min(hb / Math.abs(dx || 1e-6), hh / Math.abs(dy || 1e-6));
    return [x + dx * t, y + dy * t];
  }

  private maleLinien(mitte?: Knoten): void {
    const c = this.flaeche('linien'), dicke = Math.max(1.1, Math.min(2.6, 1.9 * Math.sqrt(this.sicht.k)));
    for (const l of this.linien) {
      if (!this.sichtbar(l.a) && !this.sichtbar(l.b)) continue;
      const [ax, ay] = this.aufSchirm(l.a.x, l.a.y), [bx, by] = this.aufSchirm(l.b.x, l.b.y), dx = bx - ax, dy = by - ay;
      l.cx = (ax + bx) / 2 - dy * 0.1;
      l.cy = (ay + by) / 2 + dx * 0.1;
      const nah = mitte && (l.a === mitte || l.b === mitte), farbe = this.grund.ton[l.art.farbe ?? 3]!;
      c.globalAlpha = nah ? 1 : (l.quer ? 0.2 : 0.62) * (1 - this.daempfung * 0.92 * this.schwach);
      c.strokeStyle = c.fillStyle = farbe;
      c.lineWidth = nah ? dicke * 1.35 : dicke;
      c.lineCap = l.art.muster === 'punkt' ? 'round' : 'butt';
      c.setLineDash(l.art.muster === 'strich' ? [dicke * 4, dicke * 2.6] : l.art.muster === 'punkt' ? [0.01, dicke * 2.6] : []);
      const [ex, ey] = l.art.pfeil ? this.rand(l.b, l.cx, l.cy, 2) : [bx, by];
      l.ex = ex; l.ey = ey;
      c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(l.cx, l.cy, ex, ey); c.stroke();
      if (l.art.pfeil && Math.hypot(dx, dy) > 22) {
        const vx = ex - l.cx, vy = ey - l.cy, v = Math.hypot(vx, vy) || 1, ux = vx / v, uy = vy / v, s = Math.max(3.2, dicke * 2.1);
        c.setLineDash([]);
        c.beginPath(); c.moveTo(ex + ux, ey + uy); c.lineTo(ex - ux * s * 1.7 - uy * s, ey - uy * s * 1.7 + ux * s); c.lineTo(ex - ux * s * 1.7 + uy * s, ey - uy * s * 1.7 - ux * s); c.closePath(); c.fill();
      }
    }
    c.setLineDash([]);
  }

  private punkt(farbe: string): HTMLCanvasElement {
    let p = this.punkte.get(farbe);
    if (!p) {
      p = document.createElement('canvas');
      p.width = p.height = 48;
      const c = p.getContext('2d')!, g = c.createRadialGradient(24, 24, 0, 24, 24, 24);
      g.addColorStop(0, this.grund.dunkel ? '#fff' : farbe);
      g.addColorStop(0.2, farbe);
      g.addColorStop(0.42, `${farbe}66`);
      g.addColorStop(1, `${farbe}00`);
      c.fillStyle = g;
      c.fillRect(0, 0, 48, 48);
      this.punkte.set(farbe, p);
    }
    return p;
  }

  /** Licht wandert die Linien entlang: mit dem Pfeil, sonst in beide Richtungen. */
  private maleLicht(mitte: Knoten | undefined, seit: number): boolean {
    const c = this.flaeche('licht'), nur = mitte && this.schwach > 0.4;
    let da = false, nr = 0;
    // Kommt das Gerät nicht nach, leuchten weniger Linien statt aller ruckelig.
    this.traege = seit > 34 ? this.traege + 1 : Math.max(0, this.traege - 1);
    if (this.traege > 12 && this.jede < 16) { this.jede *= 2; this.traege = 0; }
    for (const l of this.linien) {
      nr++;
      const nah = nur && (l.a === mitte || l.b === mitte);
      if ((nur && !nah) || (!nur && (l.quer || nr % this.jede)) || (!this.sichtbar(l.a) && !this.sichtbar(l.b))) continue;
      const [ax, ay] = this.aufSchirm(l.a.x, l.a.y), { ex: bx, ey: by } = l, laenge = Math.hypot(bx - ax, by - ay);
      if (laenge < 8) continue;
      da = true;
      l.phase = (l.phase + ((nah ? 62 : 34) * seit) / 1000 / laenge) % 1;
      const bild = this.punkt(this.grund.ton[l.art.farbe ?? 3]!), r = (nah ? 7.5 : 5.2) * Math.max(0.75, Math.min(1.2, Math.sqrt(this.sicht.k)));
      for (const zurueck of l.art.pfeil ? [false] : [false, true]) {
        const kopf = zurueck ? (l.phase + 0.5) % 1 : l.phase, blende = Math.min(1, (kopf * laenge) / 12, ((1 - kopf) * laenge) / 12);
        for (let j = nah ? 3 : 1; j >= 0; j--) {
          const p = kopf - (j * r * 0.5) / laenge;
          if (p < 0) continue;
          const t = zurueck ? 1 - p : p, u = 1 - t, g = r * (1 - j * 0.18);
          c.globalAlpha = blende * (j ? 0.4 - j * 0.08 : 1) * (nah ? 1 : 0.8);
          c.drawImage(bild, u * u * ax + 2 * u * t * l.cx + t * t * bx - g, u * u * ay + 2 * u * t * l.cy + t * t * by - g, g * 2, g * 2);
        }
      }
    }
    return da;
  }

  private maleKnoten(mitte?: Knoten): void {
    const c = this.flaeche('knoten'), { grund } = this, da = this.knoten.filter(this.sichtbar), m = this.mass, alsSchild = this.schilder;
    const matt = (n: Knoten) => (mitte && n !== mitte && !mitte.nahe.has(n) ? 1 - this.daempfung * this.schwach : 1);
    // Der Hervorgehobene liegt oben.
    if (mitte) da.sort((a, b) => Number(a === mitte) - Number(b === mitte) || Number(mitte.nahe.has(a)) - Number(mitte.nahe.has(b)));
    for (const n of da) {
      const [x, y] = this.aufSchirm(n.x, n.y), f = this.farben.get(n.klasse) ?? this.farben.get('a-wort')!, offen = n.zustand === 'neu' || n.zustand === 'ausgesetzt';
      c.globalAlpha = matt(n);
      if (!alsSchild) {
        const r = this.rad_(n);
        if (n.form === 'eintrag') malZustand(c, n.zustand ?? 'gekonnt', x, y, r, n.zustand === 'ausgesetzt' ? grund.matt : f.e, grund.flaeche);
        else {
          c.fillStyle = f.b; c.strokeStyle = f.e; c.lineWidth = 1.5;
          c.beginPath();
          if (n.form === 'zeichen') c.roundRect(x - r, y - r, 2 * r, 2 * r, r * 0.35); else if (n.form === 'gruppe') c.roundRect(x - r * 1.5, y - r * 0.85, r * 3, r * 1.7, r * 0.85); else c.arc(x, y, r * 0.8, 0, 7);
          c.fill(); c.stroke();
        }
      } else {
        const hh = n.hh * m, schmal = n.hs * m;
        c.beginPath();
        c.roundRect(x - schmal, y - hh, schmal * 2, hh * 2, n.form === 'gruppe' ? hh : 6 * m);
        c.fillStyle = grund.flaeche;
        c.globalAlpha = 1;
        c.fill();
        c.globalAlpha = matt(n);
        if (!offen) { c.fillStyle = f.b; c.fill(); }
        c.lineWidth = offen ? 1.8 : 1.4;
        c.strokeStyle = n.zustand === 'ausgesetzt' ? grund.linie : offen ? f.b : n.form === 'eintrag' ? f.b : f.e;
        c.stroke();
        const mitZeichen = n.zustand ? 10 * m : 0, schriftfarbe = n.zustand === 'ausgesetzt' ? grund.matt : offen ? f.o : f.t;
        if (n.zustand) malZustand(c, n.zustand, x - schmal + 12 * m, y, 3.7 * m, schriftfarbe, offen ? grund.flaeche : f.b);
        c.font = this.schrift(n, 16 * m);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = schriftfarbe;
        c.fillText(n.kurz, x + mitZeichen * 0.62, y + 1);
        if (n.unter && this.sicht.k > 0.55) {
          // Klein gezeichnet bleibt die Schrift lesbar, dafür wird der Text kürzer statt über den Nachbarn zu laufen.
          const schrift = `400 ${Math.max(11, 12.5 * m)}px ${SCHRIFT}`, platz = n.hb * 2 * m + 2;
          let text = n.unter;
          c.font = schrift;
          while ([...text].length > 4 && c.measureText(text).width > platz) text = kuerze(text, [...text].length - 1);
          this.schreibe(c, text, x, y + hh + (n === this.gewaehlt || n === this.zeiger ? 14 : 9.5) * m, schrift, grund.matt);
        }
      }
      if (n === this.gewaehlt || n === this.zeiger) {
        c.globalAlpha = 1;
        c.strokeStyle = grund.tinte;
        c.lineWidth = 2.2;
        c.beginPath();
        if (alsSchild) { const hb = n.hs * m + 4, hh = n.hh * m + 4; c.roundRect(x - hb, y - hh, hb * 2, hh * 2, 6 * m + 4); } else c.arc(x, y, this.rad_(n) * 1.7 + 4, 0, 7);
        c.stroke();
      }
    }
    c.globalAlpha = 1;
    this.ueberschriften(c, da);
    if (!alsSchild) this.namen(c, da, mitte);
  }
  private schreibe(c: CanvasRenderingContext2D, text: string, x: number, y: number, schrift: string, farbe: string): void {
    c.font = schrift;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 4;
    c.strokeStyle = this.grund.flaeche;
    c.strokeText(text, x, y);
    c.fillStyle = farbe;
    c.fillText(text, x, y);
  }

  /** Name je Gebiet über seinen Inseln, in gleicher Größe bei jeder Vergrößerung. */
  private ueberschriften(c: CanvasRenderingContext2D, da: Knoten[]): void {
    this.belegt = [];
    this.titel = [];
    if (this.gleitet) return;
    c.globalAlpha = 1 - (this.zeiger ?? this.gewaehlt ? 0.5 * this.schwach : 0);
    const px = Math.max(12, Math.min(20, 40 * this.sicht.k)), schrift = `700 ${px}px ${SCHRIFT}`;
    c.font = schrift;
    for (const g of this.gebiete) {
      const [mx, y] = this.aufSchirm(g.x, g.y), w = c.measureText(g.name).width / 2;
      if (mx + w < 0 || mx - w > this.breite || y < -20 || y > this.hoehe + 20) continue;
      const x = Math.max(w + 4, Math.min(this.breite - w - 4, mx)), k: Kasten = [x - w - 4, y - px * 0.6, x + w + 4, y + px * 0.6];
      if (this.verdeckt(k)) continue;
      this.schreibe(c, g.name, x, y, schrift, this.grund.tinte);
      this.belegt.push(k);
      this.titel.push({ id: g.id, k });
    }
    if (da.length) c.globalAlpha = 1;
  }
  private belegt: Kasten[] = [];
  private titel: { id: string; k: Kasten }[] = [];
  private readonly titelBei = (x: number, y: number) => this.titel.find(({ k }) => x > k[0] - 4 && x < k[2] + 4 && y > k[1] - 8 && y < k[3] + 8)?.id;
  private readonly verdeckt = (k: Kasten): boolean => this.belegt.some((b) => k[0] < b[2] && k[2] > b[0] && k[1] < b[3] && k[3] > b[1]);

  /** Beschriftung der Punkte, ohne Überlappung; besser verbundene zuerst. */
  private namen(c: CanvasRenderingContext2D, da: Knoten[], mitte?: Knoten): void {
    const belegt = this.belegt, nah = mitte && this.schwach > 0.4;
    const rang = (n: Knoten) => (n === mitte ? 1e6 : 0) + (n.form === 'gruppe' ? 1000 : 0) + (n.zustand && n.zustand !== 'neu' ? 5 : 0) + n.grad;
    // Ganz weit draußen genügen die Überschriften.
    if (this.gebiete.length && this.sicht.k < 0.2 && !nah) return;
    const reihe = da.filter((n) => !nah || n === mitte || mitte!.nahe.has(n)).sort((a, b) => rang(b) - rang(a)).slice(0, 700);
    for (const n of da) { const [x, y] = this.aufSchirm(n.x, n.y), r = this.rad_(n); belegt.push([x - r, y - r, x + r, y + r]); }
    for (const n of reihe) {
      const [x, y] = this.aufSchirm(n.x, n.y), r = this.rad_(n) * 1.7, px = n === mitte ? 17 : 13.5;
      c.font = this.schrift(n, px);
      const w = c.measureText(n.kurz).width + 4;
      for (const [mx, my] of [[x, y + r + px * 0.72], [x, y - r - px * 0.72], [x + r + w / 2 + 2, y], [x - r - w / 2 - 2, y]] as const) {
        const k: Kasten = [mx - w / 2, my - px * 0.62, mx + w / 2, my + px * 0.62];
        if (n !== mitte && (k[0] < 0 || k[2] > this.breite || this.verdeckt(k))) continue;
        belegt.push(k);
        this.schreibe(c, n.kurz, mx, my, this.schrift(n, px), n.zustand === 'neu' || n.zustand === 'ausgesetzt' ? this.grund.matt : this.grund.tinte);
        break;
      }
    }
  }

  // --- Bedienung ----------------------------------------------------------------

  private stelle(e: { clientX: number; clientY: number }): { x: number; y: number } { const r = this.ebenen.knoten.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private bei(x: number, y: number, luft: number): Knoten | undefined {
    let best: Knoten | undefined, naechster = luft;
    for (const n of this.knoten) {
      const [nx, ny] = this.aufSchirm(n.x, n.y), m = this.mass;
      const d = this.schilder ? Math.hypot(Math.max(0, Math.abs(x - nx) - n.hs * m), Math.max(0, Math.abs(y - ny) - n.hh * m)) : Math.hypot(x - nx, y - ny) - this.rad_(n);
      if (d < naechster) { naechster = d; best = n; }
    }
    return best;
  }
  private setzeZeiger(n: Knoten | undefined, x: number, y: number): void {
    this.ebenen.knoten.style.cursor = n ? 'pointer' : 'grab';
    this.wahl.zeige(n?.id ?? null, x, y);
    if (n === this.zeiger) return;
    this.zeiger = n;
    this.male();
  }

  /**
   * Sonst markiert ein Doppelklick Text neben dem Graphen, und beim nächsten Ziehen nähme der Browser
   * diese Auswahl mit und bräche das Ziehen ab.
   */
  private readonly ohneAuswahl = (e: MouseEvent): void => {
    e.preventDefault();
    getSelection()?.removeAllRanges();
    // Das macht der Browser nach preventDefault nicht mehr selbst
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  private readonly runter = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const p = this.stelle(e);
    this.ebenen.knoten.setPointerCapture(e.pointerId);
    this.zeigerliste.set(e.pointerId, p);
    if (this.fahrt) this.fahrt = undefined;
    if (this.zeigerliste.size >= 2) {
      const [a, b] = [...this.zeigerliste.values()] as [{ x: number; y: number }, { x: number; y: number }];
      this.zug = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, bewegt: true, abstand: Math.hypot(a.x - b.x, a.y - b.y) };
    } else this.zug = { knoten: this.bei(p.x, p.y, e.pointerType === 'touch' ? 14 : 5), ...p, bewegt: false };
  };
  private readonly bewegt = (e: PointerEvent): void => {
    const p = this.stelle(e), z = this.zug;
    if (!z) { if (e.pointerType !== 'touch') { const n = this.bei(p.x, p.y, 5); this.setzeZeiger(n, p.x, p.y); if (!n && this.titelBei(p.x, p.y)) this.ebenen.knoten.style.cursor = 'pointer'; } return; }
    if (!this.zeigerliste.has(e.pointerId)) return;
    this.zeigerliste.set(e.pointerId, p);
    if (z.abstand !== undefined) {
      const [a, b] = [...this.zeigerliste.values()];
      if (!a || !b) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      this.sicht = this.um(d / Math.max(1, z.abstand), x, y);
      this.sicht.x += x - z.x; this.sicht.y += y - z.y;
      Object.assign(z, { x, y, abstand: d });
      return this.male();
    }
    if (!z.bewegt && Math.hypot(p.x - z.x, p.y - z.y) < (e.pointerType === 'touch' ? 9 : 4)) return;
    z.bewegt = true;
    if (z.knoten && e.pointerType !== 'touch') { z.knoten.x += (p.x - z.x) / this.sicht.k; z.knoten.y += (p.y - z.y) / this.sicht.k; z.knoten.nachX = z.knoten.nachX === undefined ? undefined : z.knoten.x; z.knoten.nachY = z.knoten.y; this.wahl.zeige(null, 0, 0); } else {
      this.sicht.x += p.x - z.x; this.sicht.y += p.y - z.y;
      this.ebenen.knoten.style.cursor = 'grabbing';
    }
    z.x = p.x; z.y = p.y;
    this.male();
  };
  private readonly hoch = (e: PointerEvent): void => {
    this.zeigerliste.delete(e.pointerId);
    const z = this.zug;
    if (!z) return;
    if (z.abstand !== undefined) {
      const [rest] = this.zeigerliste.values();
      this.zug = rest ? { ...rest, bewegt: true } : undefined;
      return;
    }
    this.zug = undefined;
    this.ebenen.knoten.style.cursor = 'grab';
    if (!z.bewegt && e.type === 'pointerup') { if (e.pointerType === 'touch') this.zeiger = undefined; this.wahl.waehle(z.knoten?.id ?? this.titelBei(z.x, z.y) ?? null); }
  };
  private readonly rad = (e: WheelEvent): void => {
    e.preventDefault();
    const p = this.stelle(e);
    this.fahrt = undefined;
    this.sicht = this.um(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 30 : 1) * 0.0015), p.x, p.y);
    this.male();
  };
}
