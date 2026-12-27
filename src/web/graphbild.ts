import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force';
import { PUNKTE } from '../core/kranz.ts';
import type { Kante, Linienregel, Zustand } from '../core/graph.ts';

export type Form = 'eintrag' | 'zeichen' | 'gruppe' | 'kontext';
export interface Knotenangabe {
  id: string;
  klasse: string;
  titel: string;
  text: string;
  lang?: string;
  zustand?: Zustand;
  /** Je Fähigkeit eine Gruppe von Punkten rund um den Kern: gefüllt, so weit sie sitzt. */
  kranz?: { stufe: number; offen: boolean }[];
  form: Form;
  /** Überschrift, unter der der Eintrag im ganzen Graphen liegt. */
  gebiet?: { id: string; name: string };
  /** Name der Art, falls ein Gebiet aus nur einer besteht und selbst keinen Namen hat. */
  sorte?: string;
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
  /** Halbe Breite und Höhe des Platzes, den der Knoten samt Beschriftung braucht. */
  hb: number;
  hh: number;
  kurz: string;
  unter: string;
  nahe: Set<Knoten>;
}
/** `quer`: verbindet zwei Gebiete und tritt deshalb zurück. `ex`, `ey`: Ende auf dem Bildschirm. */
interface Linie { art: Linienregel; a: Knoten; b: Knoten; cx: number; cy: number; ex: number; ey: number; phase: number; quer: boolean; /** Die wievielte Linie zwischen denselben beiden */ nr?: number }
interface Gebiet { id: string; name: string; x: number; y: number; b: number; mitte: number; rad: number; knoten: Knoten[] }
/** Alle Linien zwischen zwei Gebieten zusammen */
interface Band { a: Gebiet; b: Gebiet; zahl: number; ton: number }
interface Farben { b: string; t: string; e: string; o: string }

const SCHRIFT_JA = '"Noto Sans JP Variable", sans-serif', SCHRIFT = '"Inter Variable", "Noto Sans JP Variable", sans-serif';
const KLASSEN = ['a-wort', 'a-verb', 'a-adj', 'a-phrase', 'a-satz', 'a-kanji', 'a-gram', 'a-thema'];
/** Ab dieser Vergrößerung haben Knoten Ring und Kern, ab diesem Radius auf dem Bildschirm auch den Kranz. */
const UEBERSICHT_BIS = 0.24, RING_AB = 0.33, KRANZ_AB = 6.6, UMWEGE_BIS = 14;
/** Halbmesser von Ring und Kranz, gemessen am Radius des Knotens. */
const RING = 1.24, KRANZ = 0.88;
const KLEIN = 90;
/** Platz für Wort und Bedeutung über dem Knoten. */
const SCHRIFTHOEHE = 36;
/** Wie viel Fläche von `k` unter den anderen Kästen liegt. */
const ueberlappung = (k: Kasten, andere: Kasten[]): number => {
  let summe = 0;
  for (const b of andere) if (k[0] < b[2] && k[2] > b[0] && k[1] < b[3] && k[3] > b[1]) summe += (Math.min(k[2], b[2]) - Math.max(k[0], b[0])) * (Math.min(k[3], b[3]) - Math.max(k[1], b[1]));
  return summe;
};
/** Platz für die Zahlen und Knöpfe am unteren Rand, am Handy weniger. */
const UNTEN = 60, UNTEN_ENG = 44;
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

const mische = (a: string, b: string, t: number): string => { const [x, y] = [a, b].map((h) => parseInt(h.slice(1), 16)) as [number, number]; return `#${[16, 8, 0].map((v) => Math.round(((x >> v) & 255) * (1 - t) + ((y >> v) & 255) * t).toString(16).padStart(2, '0')).join('')}`; };

type Kasten = [links: number, oben: number, rechts: number, unten: number];
export interface Graphwahl {
  /** Angetippter Knoten oder null für die freie Fläche. */
  waehle: (id: string | null) => void;
  zeige: (id: string | null, x: number, y: number) => void;
  vergroessert?: (k: number, uebersicht: boolean) => void;
}

/** Zeichnet den Graphen auf drei Ebenen: Linien, wanderndes Licht, Knoten. Nur das Licht wird laufend neu gemalt. */
export class Graphbild {
  private readonly buehne: HTMLElement;
  private readonly ebenen: Record<'linien' | 'licht' | 'knoten', HTMLCanvasElement>;
  private readonly wahl: Graphwahl;
  private readonly alle = new Map<string, Knoten>();
  private knoten: Knoten[] = [];
  private linien: Linie[] = [];
  private gebiete: Gebiet[] = [];
  private baender: Band[] = [];
  /** Abstände der Themenübersicht am Handy */
  private raster?: { x: number; y: number };
  private sicht = { x: 0, y: 0, k: 1 };
  /** So stark tritt zurück, was nicht zum Hervorgehobenen gehört. */
  private daempfung = 0.86;
  private umgebung = false;
  private get eng(): boolean { return this.breite < 480; }
  /** Am Handy ist weit draußen je Thema nur ein Ring zu sehen; die Wörter kommen beim Hineinzoomen. */
  private get uebersicht(): boolean { return !!this.raster && this.sicht.k < UEBERSICHT_BIS && !this.gewaehlt && !this.zeiger; }
  private get unten(): number { return this.eng ? UNTEN_ENG + (this.umgebung ? 0 : 18) : UNTEN; }
  /** Nur jede n-te Linie leuchtet, wenn das Gerät sonst nicht nachkommt. */
  private jede = 1;
  private traege = 0;
  /** Was am gewählten Wort hängt, obwohl die Linienart gerade ausgeschaltet ist. */
  private zusatz: Linie[] = [];
  private betont?: string;
  private gewaehlt?: Knoten;
  private zeiger?: Knoten;
  private schwach = 0;
  private bild = 0;
  private alt = true;
  private letzte = 0;
  private gleitet = 0;
  private fahrt?: { von: { x: number; y: number; k: number }; nach: { x: number; y: number; k: number }; seit: number };
  private farben = new Map<string, Farben>();
  private grund = { flaeche: '#ffffff', tinte: '#222222', matt: '#666666', dunkel: false, ton: ['', '', '', '', ''], stufe: ['', '', '', '', ''], wackelt: '' };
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
    this.grund = { flaeche: w('--surface'), tinte: w('--ink'), matt: w('--mute'), dunkel: heller(w('--surface')) < 128, ton: ['', w('--v1'), w('--v2'), w('--v3'), w('--v4')], stufe: [w('--z-neu'), w('--z-arbeit'), w('--z-arbeit'), w('--z-gekonnt'), w('--z-gefestigt')], wackelt: w('--z-wackelt') };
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
    this.zusatz = [];
    const phasen = new Map(this.linien.map((l) => [`${l.art.id}|${l.a.id}|${l.b.id}`, l.phase]));
    const paare = new Map<string, number>();
    this.linien = kanten.flatMap((k, i) => {
      const a = da.get(k.a), b = da.get(k.b);
      if (!a || !b) return [];
      a.grad++; b.grad++; a.nahe.add(b); b.nahe.add(a);
      const paar = k.a < k.b ? `${k.a}|${k.b}` : `${k.b}|${k.a}`, nr = paare.get(paar) ?? 0;
      paare.set(paar, nr + 1);
      return [{ art: k.art, a, b, nr, cx: 0, cy: 0, ex: 0, ey: 0, quer: false, phase: phasen.get(`${k.art.id}|${k.a}|${k.b}`) ?? (i * 0.618) % 1 }];
    });
    for (const n of this.knoten) n.r = n === da.get(mitte ?? '') ? 24 : { gruppe: 9, kontext: 6, zeichen: 13, eintrag: 14 }[n.form] + (n.form === 'kontext' ? 0 : Math.min(7, Math.sqrt(n.grad) * 1.8));
    this.vermiss();
    if (this.zeiger && !da.has(this.zeiger.id)) this.setzeZeiger(undefined, 0, 0);
    if (this.gewaehlt && !da.has(this.gewaehlt.id)) this.gewaehlt = undefined;
    this.gebiete = [];
    this.baender = [];
    this.raster = undefined;
    this.umgebung = !!mitte;
    this.umwege.clear();
    this.daempfung = mitte ? 0.42 : 0.58;
    this.jede = 1;
    if (mitte) this.gleite(vorher, () => this.ordneUmgebung(da.get(mitte)), da.get(mitte));
    else this.gleite(vorher, () => this.ordneGebiete());
    this.wecke();
  }

  /** Nur Lernstand und Beschriftung, ohne neu anzuordnen. */
  erneuere(angaben: Knotenangabe[]): void {
    for (const a of angaben) { const n = this.alle.get(a.id); if (n) Object.assign(n, a); }
    this.vermiss();
    this.male();
  }

  private ordne(knoten: Knoten[], linien: Linie[], eng = 1): void {
    const platz = (n: Knoten) => Math.max(24, Math.hypot(n.hb, n.hh) * 0.86 * eng + 7);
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

  /** Schiebt Schilder auseinander, die sich überdecken. */
  private entzerre(knoten: Knoten[], fest?: Knoten, luft = 14, groesse = 1): void {
    for (let runde = 0; runde < 60; runde++) {
      let ruhig = true;
      for (let i = 0; i < knoten.length; i++) for (let j = i + 1; j < knoten.length; j++) {
        const a = knoten[i]!, b = knoten[j]!, dx = b.x - a.x, dy = b.y - a.y;
        const x = (a.hb + b.hb) * groesse + luft - Math.abs(dx), y = (a.hh + b.hh) * groesse + luft * 0.6 - Math.abs(dy);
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
    if (!this.eng) return;
    this.fuelle();
    // Verkleinert wird nur der Abstand, die Schrift bleibt groß: Sie braucht dann mehr Platz.
    this.entzerre(this.knoten, mitte, 6, Math.min(1.45, 1 / this.passend().k));
  }
  /** Am Handy ist jeder Bildpunkt knapp: Die Anordnung wird in die Richtung gestreckt, in der noch Platz ist. */
  private fuelle(): void {
    const spanne = (ax: 'x' | 'y') => Math.max(80, Math.max(...this.knoten.map((n) => n[ax])) - Math.min(...this.knoten.map((n) => n[ax])));
    const f = ((this.hoehe - this.unten - 68) / spanne('y')) / ((this.breite - 140) / spanne('x'));
    const x = Math.min(2, Math.max(1, 1 / f)), y = Math.min(2, Math.max(1, f));
    for (const n of this.knoten) { n.x *= x; n.y *= y; }
  }
  private readonly streue = (knoten: Knoten[], mitte?: Knoten): void => knoten.forEach((n, i) => { const w = i * 2.399963, r = n === mitte ? 0 : 60 * Math.sqrt(i + 1); n.x = Math.cos(w) * r; n.y = Math.sin(w) * r; });

  /**
   * Zu welchem Gebiet jeder Knoten gehört. Wer selbst keines hat, wie Kanji und Beispiele, liegt bei dem,
   * mit dem ihn am meisten verbindet.
   */
  private teileAuf(): Map<string, Knoten[]> {
    const wo = new Map<Knoten, string>(), aus = new Map<string, Knoten[]>();
    for (const n of this.knoten) if (n.gebiet) wo.set(n, n.gebiet.id);
    for (let runde = 0; runde < 3; runde++) for (const n of this.knoten) {
      if (wo.has(n)) continue;
      const zahl = new Map<string, number>();
      for (const x of n.nahe) { const g = wo.get(x); if (g !== undefined) zahl.set(g, (zahl.get(g) ?? 0) + 1); }
      const beste = [...zahl].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      if (beste) wo.set(n, beste[0]);
    }
    for (const n of this.knoten) { const g = wo.get(n) ?? '', v = aus.get(g); if (v) v.push(n); else aus.set(g, [n]); }
    for (const l of this.linien) l.quer = wo.get(l.a) !== wo.get(l.b);
    return aus;
  }

  /**
   * Jedes Gebiet wird eine runde Wolke, und Wolken mit vielen Verbindungen liegen beieinander. Die Ordnung folgt den
   * Linien, die das Fach von sich aus zeigt; so bleibt sie, wenn andere dazukommen.
   */
  private ordneGebiete(): void {
    const teile = this.teileAuf(), breit = Math.max(0.55, Math.min(1.9, this.breite / this.hoehe)), eng = this.knoten.length > KLEIN;
    const platz = (n: Knoten) => (eng ? n.r * RING + 12 : Math.hypot(n.hb, n.hh) * 0.86 + 7);
    const zieht = (l: Linie) => l.art.an || l.a.form !== 'eintrag' || l.b.form !== 'eintrag', je = new Map<Knoten, Linie[]>();
    for (const l of this.linien) if (!l.quer && zieht(l)) { const v = je.get(l.a); if (v) v.push(l); else je.set(l.a, [l]); }
    const wolken = [...teile].map(([id, knoten]) => {
      this.streue(knoten);
      const allein = teile.size < 2;
      forceSimulation(knoten)
        .force('linien', forceLink<Knoten, { source: Knoten; target: Knoten }>(knoten.flatMap((n) => je.get(n) ?? []).map((l) => ({ source: l.a, target: l.b }))).distance((l) => platz(l.source) + platz(l.target) + 6).strength(0.5))
        .force('abstand', forceManyBody<Knoten>().strength(-40).distanceMax(260))
        .force('x', forceX<Knoten>(0).strength(allein ? 0.07 / breit : 0.09))
        .force('y', forceY<Knoten>(0).strength(allein ? 0.07 * breit : 0.09))
        .force('platz', forceCollide<Knoten>(platz).iterations(2))
        .alphaDecay(0.045)
        .stop()
        .tick(110);
      const mx = knoten.reduce((a, n) => a + n.x, 0) / knoten.length, my = knoten.reduce((a, n) => a + n.y, 0) / knoten.length;
      for (const n of knoten) { n.x -= mx; n.y -= my; }
      const name = knoten.find((n) => n.gebiet?.id === id)?.gebiet?.name ?? (teile.size < 2 ? '' : (knoten.every((n) => n.sorte === knoten[0]!.sorte) && knoten[0]!.sorte) || 'Ohne Thema'), rad = Math.max(...knoten.map((n) => Math.hypot(n.x, n.y) + n.r * RING));
      return { id, name, knoten, rad, r: Math.max(rad + (name ? (this.eng ? 85 : 42) : 14), this.eng ? Math.max(...name.split(' ').map((t) => t.length)) * 22 : name.length * 9), x: 0, y: 0 };
    }).sort((a, b) => b.r - a.r);
    if (wolken.length < 2) return;
    const nummer = new Map(wolken.flatMap((w, i) => w.knoten.map((n) => [n, i] as const))), bande = new Map<string, number>();
    for (const l of this.linien) if (l.quer && zieht(l)) { const k = [nummer.get(l.a)!, nummer.get(l.b)!].sort((a, b) => a - b).join(); bande.set(k, (bande.get(k) ?? 0) + 1); }
    wolken.forEach((w, i) => { const a = i * 2.399963, d = 130 * Math.sqrt(i); w.x = Math.cos(a) * d * breit; w.y = Math.sin(a) * d; });
    type Wolke = (typeof wolken)[number];
    forceSimulation(wolken)
      .force('bande', forceLink<Wolke, { source: number | Wolke; target: number | Wolke; zahl: number }>([...bande].map(([k, zahl]) => { const [a, b] = k.split(',').map(Number) as [number, number]; return { source: a, target: b, zahl }; })).distance((l) => (l.source as Wolke).r + (l.target as Wolke).r).strength((l) => Math.min(0.12, 0.02 * l.zahl)))
      .force('x', forceX<Wolke>(0).strength(0.05 / breit ** 1.6))
      .force('y', forceY<Wolke>(0).strength(0.05 * breit ** 1.6))
      .force('platz', forceCollide<Wolke>((w) => w.r).iterations(4))
      .stop()
      .tick(240);
    if (this.eng && wolken.length > 6) this.reihe(wolken, [...bande].map(([k, zahl]) => { const [a, b] = k.split(',').map(Number) as [number, number]; return { a: wolken[a]!, b: wolken[b]!, zahl }; }));
    for (const w of wolken) {
      for (const n of w.knoten) { n.x += w.x; n.y += w.y; }
      if (w.name) this.gebiete.push({ id: w.id, name: w.name, x: w.x, y: w.y - w.rad - 16, b: 2 * w.rad, mitte: w.y, rad: w.rad, knoten: w.knoten });
    }
    this.buendle();
  }
  /** Verteilt die Themen gleichmäßig über den schmalen Schirm. Was viel miteinander zu tun hat, liegt nebeneinander. */
  private reihe<W extends { name: string; x: number; y: number; rad: number }>(wolken: W[], bande: { a: W; b: W; zahl: number }[]): void {
    const spalten = 5, zeilen = Math.ceil(wolken.length / spalten);
    const nachY = [...wolken].sort((a, b) => a.y - b.y), platz: { w: W; s: number; z: number }[] = [];
    for (let z = 0; z < zeilen; z++) {
      const reihe = nachY.slice(z * spalten, (z + 1) * spalten).sort((a, b) => a.x - b.x);
      reihe.forEach((w, i) => platz.push({ w, s: i + (spalten - reihe.length) / 2, z }));
    }
    const wo = new Map(platz.map((p) => [p.w, p])), je = new Map<W, { mit: W; zahl: number }[]>();
    for (const { a, b, zahl } of bande) for (const [v, mit] of [[a, b], [b, a]] as const) { const l = je.get(v); if (l) l.push({ mit, zahl }); else je.set(v, [{ mit, zahl }]); }
    const laenge = (p: { w: W; s: number; z: number }) => (je.get(p.w) ?? []).reduce((n, { mit, zahl }) => { const q = wo.get(mit)!; return n + Math.sqrt(zahl) * Math.hypot(p.s - q.s, (p.z - q.z) * 0.75); }, 0);
    // Tauscht Paare, solange die Linien dadurch kürzer werden.
    for (let runde = 0, besser = true; besser && runde < 12; runde++) {
      besser = false;
      for (let i = 0; i < platz.length; i++) for (let j = i + 1; j < platz.length; j++) {
        const p = platz[i]!, q = platz[j]!, vorher = laenge(p) + laenge(q), tausche = () => { [p.w, q.w] = [q.w, p.w]; wo.set(p.w, p); wo.set(q.w, q); };
        tausche();
        if (laenge(p) + laenge(q) < vorher - 1e-6) besser = true; else tausche();
      }
    }
    // Eine Reihe mit zweizeiligen Namen braucht mehr Höhe.
    const hoch = Array.from({ length: zeilen }, (_, z) => (platz.some((p) => p.z === z && p.w.name.includes(' ') && p.w.name.length > 13) ? 1.24 : 1)), summe = hoch.reduce((a, b) => a + b, 0);
    const schmal = (this.hoehe - this.unten - 12) / (summe + 0.2) / ((this.breite - 12) / spalten);
    const oben = hoch.map((_, z) => hoch.slice(0, z).reduce((a, b) => a + b, 0) + 0.5 - summe / 2);
    // So weit auseinander, dass sich die Wolken auch hineingezoomt nicht berühren
    let x = 0;
    for (const p of platz) for (const q of platz) if (p !== q && Math.abs(p.s - q.s) < 2 && Math.abs(p.z - q.z) < 2) x = Math.max(x, (p.w.rad + q.w.rad + 70) / Math.hypot(p.s - q.s, (p.z === q.z ? 0.16 * Math.abs((Math.round(p.s) % 2) - (Math.round(q.s) % 2)) : Math.abs(oben[p.z]! - oben[q.z]!)) * schmal));
    const y = x * schmal;
    for (const { w, s, z } of platz) { w.x = (s - (spalten - 1) / 2) * x; w.y = (oben[z]! + (Math.round(s) % 2 ? 0.08 : -0.08)) * y; }
    this.raster = { x, y };
  }
  private buendle(): void {
    if (!this.raster) return;
    const wo = new Map(this.gebiete.flatMap((g) => g.knoten.map((n) => [n, g] as const))), baender = new Map<string, Band & { toene: number[] }>();
    for (const l of this.linien) {
      const [a, b] = [wo.get(l.a), wo.get(l.b)].sort((x, y) => ((x?.id ?? '') < (y?.id ?? '') ? -1 : 1));
      if (!a || !b || a === b) continue;
      const k = `${a.id}|${b.id}`, band = baender.get(k) ?? { a, b, zahl: 0, ton: 3, toene: [0, 0, 0, 0, 0] };
      band.zahl++; band.toene[l.art.farbe ?? 3]!++;
      baender.set(k, band);
    }
    this.baender = [...baender.values()].sort((a, b) => b.zahl - a.zahl).slice(0, 22);
    for (const b of baender.values()) b.ton = b.toene.indexOf(Math.max(...b.toene));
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

  /** Hebt einen Eintrag hervor, samt allem, was an ihm hängt. `hin` fährt die Kamera so, dass man es sieht. */
  waehle(id: string | undefined, hin = false, dazu: Kante[] = []): void {
    for (const l of this.zusatz) { l.a.nahe.delete(l.b); l.b.nahe.delete(l.a); this.umwege.delete(l); }
    const je = new Map(this.knoten.map((n) => [n.id, n]));
    this.gewaehlt = id ? je.get(id) : undefined;
    this.zusatz = dazu.flatMap((k, i) => {
      const a = je.get(k.a), b = je.get(k.b);
      if (!a || !b || a.nahe.has(b)) return [];
      a.nahe.add(b); b.nahe.add(a);
      return [{ art: k.art, a, b, cx: 0, cy: 0, ex: 0, ey: 0, quer: true, phase: (i * 0.618) % 1 }];
    });
    const n = this.gewaehlt;
    if (hin) this.setzeZeiger(undefined, 0, 0);
    if (n && hin) { this.gewaehltSeit = performance.now(); this.zeigeWahl(n); }
    this.male();
  }
  private gewaehltSeit = -Infinity;
  /** Fährt so, dass das gewählte Wort mit seiner Schrift ganz zu sehen ist und möglichst alle Nachbarn. */
  private zeigeWahl(n: Knoten): void {
    const ort = (m: Knoten): [number, number] => (this.gleitet ? [m.nachX!, m.nachY!] : [m.x, m.y]), [x, y] = ort(n);
    const alle = [n, ...n.nahe].map(ort), von = (i: 0 | 1) => Math.min(...alle.map((o) => o[i])), bis = (i: 0 | 1) => Math.max(...alle.map((o) => o[i]));
    const k = Math.max(0.24, Math.min(1.1, (this.breite - 170) / Math.max(1, bis(0) - von(0)), (this.hoehe - 190) / Math.max(1, bis(1) - von(1))));
    // Der Ausschnitt rückt zu den Nachbarn; passen sie nicht alle hinein, bleibt das Wort im Bild.
    const schub = (i: 0 | 1, platz: number) => Math.max(-platz / 2 + 80, Math.min(platz / 2 - 80, ((von(i) + bis(i)) / 2 - ort(n)[i]) * k));
    this.fahre({ k, x: this.breite / 2 - x * k - schub(0, this.breite), y: this.hoehe / 2 - y * k - schub(1, this.hoehe) });
  }
  /** Hebt eine Linienart hervor, solange jemand auf ihren Schalter zeigt. */
  betone(art?: string): void { if (art !== this.betont) { this.betont = art; this.male(); } }
  gibt = (id: string): boolean => this.knoten.some((n) => n.id === id);

  alles = (): void => this.fahre(this.passend());
  zoome = (f: number): void => { const { breite: b, hoehe: h } = this; this.fahre(this.um(f, b / 2, h / 2)); };

  private fahre(nach: { x: number; y: number; k: number }): void {
    if (this.ruhig.matches) { this.sicht = nach; this.fahrt = undefined; } else this.fahrt = { von: { ...this.sicht }, nach, seit: performance.now() };
    this.male();
  }
  private um(f: number, x: number, y: number): { x: number; y: number; k: number } {
    const s = this.fahrt?.nach ?? this.sicht, k = Math.min(3, Math.max(this.raster ? 0.06 : 0.12, s.k * f));
    return { k, x: x - ((x - s.x) * k) / s.k, y: y - ((y - s.y) * k) / s.k };
  }
  private passend(punkte: { x: number; y: number; n: Knoten }[] = this.knoten.map((n) => ({ x: n.x, y: n.y, n }))): { x: number; y: number; k: number } {
    if (!punkte.length) return this.sicht;
    const klein = punkte.length <= KLEIN, g = this.gebiete;
    const x0 = Math.min(...punkte.map((p) => p.x), ...g.map((q) => q.x - q.b / 2)), x1 = Math.max(...punkte.map((p) => p.x), ...g.map((q) => q.x + q.b / 2)), y0 = Math.min(...punkte.map((p) => p.y), ...g.map((q) => q.y - 30)), y1 = Math.max(...punkte.map((p) => p.y));
    if (this.raster) {
      const { x, y } = this.raster, mx = g.map((q) => q.x), my = g.map((q) => q.mitte), l = Math.min(...mx) - x / 2, o = Math.min(...my) - y / 2, k = Math.min((this.breite - 12) / (Math.max(...mx) + x / 2 - l), (this.hoehe - this.unten - 6) / (Math.max(...my) + y / 2 - o));
      return { k, x: 6 - l * k, y: 4 - o * k };
    }
    // Schrift behält ihre Größe, deshalb zählt ihr Platz in Bildpunkten.
    const rx = klein ? Math.min(82, this.breite * 0.2) : 12, ry = klein ? (this.eng ? 36 : 46) : 12;
    const k = Math.min(1.25, Math.max(klein ? 0.3 : 0.05, Math.min((this.breite - 2 * rx) / Math.max(1, x1 - x0), (this.hoehe - this.unten - 2 * ry) / Math.max(1, y1 - y0))));
    return { k, x: this.breite / 2 - ((x0 + x1) / 2) * k, y: (this.hoehe - this.unten + 16) / 2 - ((y0 + y1) / 2) * k };
  }

  private passeAn(): void {
    const b = this.buehne.clientWidth, h = this.buehne.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (!b || !h || (b === this.breite && h === this.hoehe && this.ebenen.knoten.width === Math.round(b * d))) return;
    for (const c of Object.values(this.ebenen)) { c.width = Math.round(b * d); c.height = Math.round(h * d); }
    if (this.breite) { this.sicht.x += (b - this.breite) / 2; this.sicht.y += (h - this.hoehe) / 2; if (this.fahrt) { this.fahrt.nach.x += (b - this.breite) / 2; this.fahrt.nach.y += (h - this.hoehe) / 2; } }
    this.breite = b;
    this.hoehe = h;
    // Mit der Wahl geht oft die Seite daneben auf und das Bild wird kleiner: Dann noch einmal ausrichten.
    if (this.gewaehlt && performance.now() - this.gewaehltSeit < 1200) this.zeigeWahl(this.gewaehlt);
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
    c.save();
    for (const n of this.knoten) {
      n.kurz = kuerze(n.titel, n.form === 'kontext' ? 16 : n.lang === 'ja' ? 14 : 26);
      n.unter = n.form === 'gruppe' ? '' : kuerze(n.text, 26);
      c.font = this.schrift(n, 14);
      const wort = c.measureText(n.kurz).width / 2;
      c.font = `450 11.5px ${SCHRIFT}`;
      n.hb = Math.max(n.r * 1.5, Math.min(82, Math.max(wort, c.measureText(n.unter).width / 2)) + 4);
      n.hh = n.r * RING + 3 + SCHRIFTHOEHE / 2;
    }
    c.restore();
  }
  private readonly schrift = (n: Knoten, px: number) => `600 ${px}px ${n.lang === 'ja' ? SCHRIFT_JA : SCHRIFT}`;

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
    if (this.alt) { this.alt = false; this.wahl.vergroessert?.(this.sicht.k, this.uebersicht); this.maleLinien(mitte); this.maleKnoten(mitte); this.maleHof(); }
    const fliesst = !this.ruhig.matches && this.maleLicht(mitte, seit);
    if (weiter || fliesst || this.alt) this.wecke();
  };

  private readonly aufSchirm = (x: number, y: number): [number, number] => [x * this.sicht.k + this.sicht.x, y * this.sicht.k + this.sicht.y];
  private readonly sichtbar = (n: Knoten): boolean => { const [x, y] = this.aufSchirm(n.x, n.y); return x > -90 && y > -50 && x < this.breite + 90 && y < this.hoehe + 70; };
  /** Das hervorgehobene Wort und seine Nachbarn bleiben auch weit draußen groß genug zum Lesen. */
  private readonly vorn = (n: Knoten): boolean => { const m = this.zeiger ?? this.gewaehlt; return !!m && (n === m || m.nahe.has(n)); };
  private readonly rad_ = (n: Knoten): number => Math.max(this.vorn(n) ? (n === (this.zeiger ?? this.gewaehlt) ? 14 : 10) * this.schwach : 0, (n.form === 'eintrag' ? 2.8 : 2.2) * Math.max(0.65, Math.min(1, this.sicht.k / 0.28)), n.r * this.mass());
  /** Im Gesamtbild wachsen die Knoten beim Hineinzoomen langsamer als ihre Abstände: So entsteht Platz für jeden Namen. */
  private readonly mass = (): number => { const { k } = this.sicht, ab = 0.45; return this.umgebung || k < ab ? k : ab + (k - ab) * 0.3; };

  /** Wo eine Linie am Rand des Knotens endet. */
  private rand(n: Knoten, ausX: number, ausY: number, luft: number): [number, number] {
    const [x, y] = this.aufSchirm(n.x, n.y), dx = ausX - x, dy = ausY - y, l = Math.hypot(dx, dy) || 1, r = this.rad_(n) * (n === this.gewaehlt ? 1.72 : n.form === 'kontext' ? 1 : RING + 0.1) + luft;
    return [x + (dx / l) * r, y + (dy / l) * r];
  }

  /** Mehrere Linien zwischen denselben Wörtern fächern sich auf; dazugeholte biegen sich andersherum als die, die immer da sind. */
  private readonly bogen = (l: Linie, dazu: boolean): number => (l.a.id < l.b.id ? 1 : -1) * (dazu ? -0.17 : [0.13, -0.16, 0.34, -0.36][l.nr ?? 0] ?? 0.13);

  /**
   * Eine hervorgehobene Linie biegt sich um fremde Knoten herum, sonst sähe es aus, als hinge sie an ihnen.
   * Der Umweg bleibt, solange beide Enden stehen, wo sie sind.
   */
  private umweg(l: Linie, sonst: number): number {
    const { a, b } = l, wo = `${a.x}|${a.y}|${b.x}|${b.y}`, alt = this.umwege.get(l);
    if (alt?.wo === wo) return alt.bogen;
    // Solange sich etwas bewegt, bleibt der Bogen; gesucht wird erst, wenn die Knoten wieder liegen.
    if (alt && alt.zuletzt !== wo) { alt.zuletzt = wo; return alt.bogen; }
    const m = this.zeiger ?? this.gewaehlt;
    if (this.gleitet || m !== this.gewaehlt || (m?.nahe.size ?? 0) > UMWEGE_BIS) return sonst;
    const dx = b.x - a.x, dy = b.y - a.y, lang = Math.hypot(dx, dy) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const imWeg = this.knoten.filter((n) => n !== a && n !== b && Math.hypot(n.x - mx, n.y - my) < lang * 0.55 + 40 && Math.abs((n.x - mx) * dy - (n.y - my) * dx) / lang < lang * 0.35 + 40);
    // Was vom selben Wort in fast dieselbe Richtung geht, soll nicht aufeinander liegen.
    const ab = (x: Linie): [number, 1 | -1] => { const o = x.a === m ? x.b : x.a; return [Math.atan2(o.y - (m?.y ?? 0), o.x - (m?.x ?? 0)), x.a === m ? 1 : -1]; }, [hin, seite] = ab(l);
    const vergeben = [...this.umwege].filter(([x]) => x !== l && (x.a === m || x.b === m) && Math.cos(ab(x)[0] - hin) > 0.95).map(([x, u]) => u.bogen * ab(x)[1] * seite);
    const kosten = (g: number): number => {
      const cx = mx - dy * g, cy = my + dx * g;
      let summe = Math.abs(g) * 1.5 + Math.abs(g - sonst) * 0.5 + (vergeben.some((v) => Math.abs(v - g) < 0.12) ? 50 : 0);
      for (const n of imWeg) {
        // Durch einen anderen Nachbarn hindurch sähe es aus, als endete die Linie dort.
        const auch = !!m?.nahe.has(n), nah = n.r * RING + (auch ? 8 : 5);
        for (let i = 1; i < 40; i++) {
          const t = i / 40, u = 1 - t, d = Math.hypot(u * u * a.x + 2 * u * t * cx + t * t * b.x - n.x, u * u * a.y + 2 * u * t * cy + t * t * b.y - n.y);
          if (d < nah) { summe += auch ? 5 : 1; break; }
        }
      }
      return summe;
    };
    const bogen = [sonst, 0, ...[0.08, 0.16, 0.24, 0.32, 0.42, 0.54, 0.68].flatMap((g) => [g, -g])].map((g) => ({ g, k: kosten(g) })).sort((x, y) => x.k - y.k)[0]!.g;
    this.umwege.set(l, { wo, bogen });
    return bogen;
  }
  private readonly umwege = new Map<Linie, { wo: string; bogen: number; zuletzt?: string }>();

  /** Ein zarter Hof hält jedes Gebiet zusammen. Er kommt zuletzt unter die Linien, damit die Lücken für Schrift ihn nicht treffen. */
  private maleHof(): void {
    if (this.gleitet || this.uebersicht) return;
    const c = this.ebenen.linien.getContext('2d')!;
    c.globalCompositeOperation = 'destination-over';
    for (const g of this.gebiete) {
      const [x, y] = this.aufSchirm(g.x, g.mitte), w = (g.rad + 60) * this.sicht.k * 1.25;
      if (x + w < 0 || x - w > this.breite || y + w < 0 || y - w > this.hoehe) continue;
      c.globalAlpha = (this.grund.dunkel ? 0.17 : 0.2) * (1 - 0.4 * this.schwach);
      c.drawImage(this.hof(), x - w, y - w, w * 2, w * 2);
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }

  private maleLinien(mitte?: Knoten): void {
    const c = this.flaeche('linien'), dicke = Math.max(0.9, Math.min(1.7, 1.45 * Math.sqrt(this.sicht.k)));
    c.lineCap = 'round';
    if (this.uebersicht) return this.maleBaender(c);
    for (const nahe of [false, true]) for (const l of nahe && mitte === this.gewaehlt ? [...this.linien, ...this.zusatz] : this.linien) {
      const nah = !!mitte && (l.a === mitte || l.b === mitte);
      if (nah !== nahe || (!this.sichtbar(l.a) && !this.sichtbar(l.b))) continue;
      const [ax, ay] = this.aufSchirm(l.a.x, l.a.y), [bx, by] = this.aufSchirm(l.b.x, l.b.y), dx = bx - ax, dy = by - ay;
      const gerade = this.bogen(l, nahe && this.zusatz.includes(l)), bogen = nah && !this.umgebung ? gerade + (this.umweg(l, gerade) - gerade) * this.schwach : gerade;
      l.cx = (ax + bx) / 2 - dy * bogen;
      l.cy = (ay + by) / 2 + dx * bogen;
      const farbe = this.grund.ton[l.art.farbe ?? 3]!, staerke = nah ? this.schwach : 0, d = dicke * (1 + 0.45 * staerke) * (l.art.id === this.betont ? 2 : 1) * (l.art.muster === 'punkt' && !this.grund.dunkel ? 1.3 : 1);
      const ruhe = (l.quer ? (l.art.an ? (this.sicht.k < RING_AB ? 0.11 : 0.3) : 0.12) * (this.grund.dunkel ? 1 : this.sicht.k < RING_AB ? 1.9 : 1.2) : 0.72) * (this.betont && !nah ? (l.art.id === this.betont ? 6 : 0.25) : 1) * (nah ? 1 : 1 - this.daempfung * this.schwach) * (this.grund.dunkel || nah ? 1 : 1 - 0.5 * this.schwach), alpha = Math.min(1, ruhe + (1 - ruhe) * staerke);
      const [ex, ey] = l.art.pfeil ? this.rand(l.b, l.cx, l.cy, 1) : [bx, by];
      l.ex = ex; l.ey = ey;
      c.strokeStyle = c.fillStyle = farbe;
      c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(l.cx, l.cy, ex, ey);
      if (staerke > 0) { c.setLineDash([]); c.globalAlpha = 0.13 * staerke; c.lineWidth = d * 4.5; c.stroke(); }
      c.globalAlpha = alpha;
      c.lineWidth = d;
      c.setLineDash(l.art.muster === 'strich' ? [d * 3.4, d * 3.4] : l.art.muster === 'punkt' ? [0.01, d * 2.8] : []);
      c.stroke();
      if (l.art.pfeil && Math.hypot(dx, dy) > 22 && (nah || this.sicht.k > 0.4)) {
        const vx = ex - l.cx, vy = ey - l.cy, v = Math.hypot(vx, vy) || 1, ux = vx / v, uy = vy / v, s = Math.max(2.6, d * 2.3);
        c.setLineDash([]);
        c.beginPath(); c.moveTo(ex + ux, ey + uy); c.lineTo(ex - ux * s * 2 - uy * s, ey - uy * s * 2 + ux * s); c.lineTo(ex - ux * s * 1.5, ey - uy * s * 1.5); c.lineTo(ex - ux * s * 2 + uy * s, ey - uy * s * 2 - ux * s); c.closePath(); c.fill();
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
    if (this.uebersicht) return false;
    let da = false, nr = 0;
    // Kommt das Gerät nicht nach, leuchten weniger Linien statt aller ruckelig.
    this.traege = seit > 34 ? this.traege + 1 : Math.max(0, this.traege - 1);
    if (this.traege > 12 && this.jede < 16) { this.jede *= 2; this.traege = 0; }
    for (const l of nur && mitte === this.gewaehlt ? [...this.linien, ...this.zusatz] : this.linien) {
      nr++;
      const nah = nur && (l.a === mitte || l.b === mitte);
      if ((nur && !nah) || (!nur && (this.sicht.k < 0.2 || nr % (this.jede * 2))) || (!this.sichtbar(l.a) && !this.sichtbar(l.b))) continue;
      const [ax, ay] = this.aufSchirm(l.a.x, l.a.y), { ex: bx, ey: by } = l, laenge = Math.hypot(bx - ax, by - ay);
      if (laenge < (nah ? 8 : 26)) continue;
      da = true;
      l.phase = (l.phase + ((nah ? 62 : 34) * seit) / 1000 / laenge) % 1;
      const schweif = nah ? 11 : this.sicht.k > 0.35 ? 4 : 0, bild = this.punkt(this.grund.ton[l.art.farbe ?? 3]!), r = (nah ? 7 : 4.6) * Math.max(0.75, Math.min(1.2, Math.sqrt(this.sicht.k)));
      for (const zurueck of l.art.pfeil ? [false] : [false, true]) {
        const kopf = zurueck ? (l.phase + 0.5) % 1 : l.phase, blende = Math.min(1, (kopf * laenge) / 12, ((1 - kopf) * laenge) / 12);
        for (let j = schweif; j >= 0; j--) {
          const p = kopf - (j * r * 0.42) / laenge;
          if (p < 0) continue;
          const t = zurueck ? 1 - p : p, u = 1 - t, g = r * (j ? 0.72 * (1 - j / (schweif + 3)) : 1);
          c.globalAlpha = blende * (j ? 0.55 * (1 - j / (schweif + 1)) : 1) * (nah ? 1 : 0.7);
          c.drawImage(bild, u * u * ax + 2 * u * t * l.cx + t * t * bx - g, u * u * ay + 2 * u * t * l.cy + t * t * by - g, g * 2, g * 2);
        }
      }
    }
    // Der gewählte Knoten atmet
    const g = this.gewaehlt;
    if (g && this.sichtbar(g)) {
      this.atem = (this.atem + seit / 2600) % 1;
      const [x, y] = this.aufSchirm(g.x, g.y), w = this.rad_(g) * (3.1 + 0.35 * Math.sin(this.atem * 2 * Math.PI));
      c.globalAlpha = this.grund.dunkel ? 0.5 : 0.34;
      c.drawImage(this.schein(this.farbe(g).e), x - w, y - w, w * 2, w * 2);
      da = true;
    }
    return da;
  }
  private atem = 0;

  private readonly farbe = (n: Knoten): Farben => this.farben.get(n.klasse) ?? this.farben.get('a-wort')!;
  private vorlage(name: string, male: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement {
    let p = this.punkte.get(name);
    if (!p) { p = document.createElement('canvas'); p.width = p.height = 96; male(p.getContext('2d')!); this.punkte.set(name, p); }
    return p;
  }
  private readonly schein = (farbe: string) => this.vorlage(`schein${farbe}`, (c) => {
    const g = c.createRadialGradient(48, 48, 0, 48, 48, 48);
    for (const [t, a] of [[0, 'c0'], [0.3, '88'], [0.55, '38'], [0.8, '0e'], [1, '00']] as const) g.addColorStop(t, farbe + a);
    c.fillStyle = g;
    c.fillRect(0, 0, 96, 96);
  });
  private readonly hof = () => this.vorlage('hof', (c) => {
    const g = c.createRadialGradient(48, 48, 0, 48, 48, 48), farbe = this.grund.dunkel ? '#6f8ae0' : '#9fb4ee';
    for (const [t, a] of [[0, 'ff'], [0.55, 'c8'], [0.8, '50'], [1, '00']] as const) g.addColorStop(t, farbe + a);
    c.fillStyle = g;
    c.fillRect(0, 0, 96, 96);
  });
  /** Kern mit Licht von oben links, damit er rund wirkt. */
  private readonly kern = (farbe: string) => this.vorlage(`kern${farbe}`, (c) => {
    const g = c.createRadialGradient(36, 32, 2, 48, 48, 47);
    g.addColorStop(0, mische(farbe, '#ffffff', 0.42));
    g.addColorStop(0.5, farbe);
    g.addColorStop(1, mische(farbe, '#000000', 0.28));
    c.fillStyle = g;
    c.beginPath(); c.arc(48, 48, 47, 0, 7); c.fill();
  });

  private maleBaender(c: CanvasRenderingContext2D): void {
    const groesste = this.baender[0]?.zahl ?? 1;
    this.baender.forEach((b, i) => {
      const [ax, ay] = this.aufSchirm(b.a.x, b.a.mitte), [bx, by] = this.aufSchirm(b.b.x, b.b.mitte), t = Math.sqrt(b.zahl / groesste), bogen = i % 2 ? 0.14 : -0.14;
      c.strokeStyle = this.grund.ton[b.ton] ?? this.grund.matt;
      c.globalAlpha = 0.06 + 0.34 * t;
      c.lineWidth = 0.7 + 1.9 * t;
      c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo((ax + bx) / 2 - (by - ay) * bogen, (ay + by) / 2 + (bx - ax) * bogen, bx, by); c.stroke();
    });
  }
  /** Ein Ring je Thema: seine Farbe ist die häufigste Art darin, der Bogen zeigt, wie viel davon sitzt, die Zahl, wie viel es ist. */
  private maleUebersicht(c: CanvasRenderingContext2D): void {
    const { grund } = this, zahl = (g: Gebiet) => g.knoten.filter((n) => n.zustand).length, meiste = Math.max(1, ...this.gebiete.map(zahl));
    this.belegt = [];
    this.titel = [];
    const namen: (() => void)[] = [];
    for (const g of this.gebiete) {
      const [x, y0] = this.aufSchirm(g.x, g.mitte), alle = zahl(g), sitzt = g.knoten.filter((n) => n.zustand && n.zustand !== 'neu' && n.zustand !== 'arbeit' && n.zustand !== 'ausgesetzt').length;
      const klassen = new Map<string, number>();
      for (const n of g.knoten) if (n.form === 'eintrag') klassen.set(n.klasse, (klassen.get(n.klasse) ?? 0) + 1);
      const farbe = (this.farben.get([...klassen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '') ?? this.farbe(g.knoten[0]!)).e, r = 9.5 + 5 * Math.sqrt(alle / meiste), y = y0 - 9, kreis = (q: number) => { c.beginPath(); c.arc(x, y, q, 0, 7); };
      c.globalAlpha = (0.1 + 0.4 * (alle ? sitzt / alle : 0)) * (grund.dunkel ? 1 : 0.7);
      c.drawImage(this.schein(farbe), x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
      c.globalAlpha = 1; kreis(r); c.fillStyle = grund.flaeche; c.fill();
      c.globalAlpha = 0.12; c.fillStyle = farbe; c.fill();
      c.globalAlpha = 0.38; c.strokeStyle = farbe; c.lineWidth = 1.2; kreis(r); c.stroke();
      if (sitzt) { c.globalAlpha = 1; c.lineWidth = 2.6; c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (2 * Math.PI * sitzt) / alle); c.stroke(); }
      c.globalAlpha = 1; c.fillStyle = grund.tinte; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 ${r > 12 ? 11 : 9.5}px ${SCHRIFT}`;
      c.fillText(String(alle), x, y + 0.5);
      const px = 10, breit = (t: string) => c.measureText(t).width;
      c.font = `600 ${px}px ${SCHRIFT}`;
      const platz = this.raster!.x * this.sicht.k - 4, zeilen = this.umbruch(g.name, platz, breit), f = Math.min(1, platz / Math.max(...zeilen.map(breit)));
      namen.push(() => zeilen.forEach((t, i) => this.schreibe(c, t, x, y + r + 8 + i * px * 1.12, `600 ${Math.max(9, px * f)}px ${SCHRIFT}`, grund.tinte)));
      this.titel.push({ id: g.id, k: [x - platz / 2, y - r, x + platz / 2, y + r + 8 + zeilen.length * px] });
    }
    for (const male of namen) male();
  }

  private maleKnoten(mitte?: Knoten): void {
    if (this.uebersicht) return this.maleUebersicht(this.flaeche('knoten'));
    const c = this.flaeche('knoten'), { grund } = this, da = this.knoten.filter(this.sichtbar), nah = (n: Knoten) => !!mitte && (n === mitte || mitte.nahe.has(n));
    const matt = (n: Knoten) => (mitte && !nah(n) ? 1 - (this.grund.dunkel ? 1 : 0.85) * this.daempfung * this.schwach : 1);
    // Der Hervorgehobene liegt oben.
    if (mitte) da.sort((a, b) => Number(a === mitte) - Number(b === mitte) || Number(mitte.nahe.has(a)) - Number(mitte.nahe.has(b)));
    for (const n of da) {
      const r = this.rad_(n), gelernt = !!n.zustand && n.zustand !== 'neu' && n.zustand !== 'ausgesetzt';
      if ((this.sicht.k < RING_AB && r < 8) || (!gelernt && !nah(n))) continue;
      const [x, y] = this.aufSchirm(n.x, n.y), w = r * 2.7;
      c.globalAlpha = (nah(n) ? 0.16 + 0.34 * this.schwach : 0.16 * matt(n)) * (grund.dunkel ? 1 : 0.6);
      c.drawImage(this.schein(this.farbe(n).e), x - w, y - w, w * 2, w * 2);
    }
    for (const n of da) {
      const [x, y] = this.aufSchirm(n.x, n.y);
      this.maleEinen(c, n, x, y, this.rad_(n), matt(n));
      if (n === this.gewaehlt) {
        c.strokeStyle = this.farbe(n).e;
        for (const [f, a] of [[1.52, 0.8], [1.8, 0.35]] as const) { c.globalAlpha = a; c.lineWidth = 1.3; c.beginPath(); c.arc(x, y, this.rad_(n) * f + 1, 0, 7); c.stroke(); }
      }
    }
    c.globalAlpha = 1;
    this.ueberschriften(c, da);
    this.namen(c, da, mitte);
  }

  private maleEinen(c: CanvasRenderingContext2D, n: Knoten, x: number, y: number, r: number, alpha: number): void {
    const { grund } = this, f = this.farbe(n), aus = n.zustand === 'ausgesetzt', neu = n.zustand === 'neu', kreis = (rad: number) => { c.beginPath(); c.arc(x, y, rad, 0, 7); };
    c.globalAlpha = alpha;
    // Solange die Punkte zu klein zum Lesen wären, steht hier dasselbe Zeichen wie überall sonst.
    if (n.form === 'kontext' || (this.sicht.k < RING_AB && r < 8) || (n.form === 'eintrag' && n.zustand && r < KRANZ_AB)) {
      if (n.form === 'eintrag') malZustand(c, n.zustand ?? 'gekonnt', x, y, Math.min(r, 3.4 + r * 0.25), aus ? grund.matt : f.e, grund.flaeche);
      else { kreis(r * 0.8); c.fillStyle = f.e; c.fill(); }
      return;
    }
    // Eine deckende Scheibe, damit keine Linie durch den Knoten scheint
    c.globalAlpha = 1;
    kreis(r * RING); c.fillStyle = grund.flaeche; c.fill();
    c.globalAlpha = alpha * (neu ? 0.05 : 0.1);
    c.fillStyle = f.e; c.fill();
    const ring = aus ? grund.matt : n.zustand === 'wackelt' ? grund.wackelt : f.e;
    c.strokeStyle = ring;
    c.lineWidth = Math.max(1, r * 0.085);
    c.globalAlpha = alpha * (neu || aus ? (grund.dunkel ? 0.55 : 0.95) : 1);
    if (n.zustand === 'wackelt') c.setLineDash([r * 0.34, r * 0.22]);
    c.stroke();
    c.setLineDash([]);
    if (n.zustand === 'gefestigt') { c.globalAlpha = alpha * 0.55; c.lineWidth = Math.max(0.8, r * 0.045); kreis(r * (RING + 0.17)); c.stroke(); }
    if (n.form === 'zeichen') {
      c.globalAlpha = alpha;
      kreis(r); c.fillStyle = f.b; c.fill();
      if (r > 6) { c.fillStyle = f.t; c.font = this.schrift(n, r * 1.05); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText([...n.titel][0] ?? '', x, y + r * 0.04); }
      return;
    }
    const mitKranz = r >= KRANZ_AB && !!n.kranz?.length, k = r * (mitKranz ? 0.5 : 0.8), kern = this.kern(aus ? grund.matt : f.e);
    c.globalAlpha = alpha * (neu ? (grund.dunkel ? 0.42 : 0.55) : aus ? 0.4 : 1);
    c.drawImage(kern, x - k, y - k, k * 2, k * 2);
    if (aus && r > 7) { c.globalAlpha = alpha; c.strokeStyle = grund.tinte; c.lineWidth = Math.max(1, r * 0.11); c.beginPath(); for (const d of [-0.14, 0.14]) { c.moveTo(x + d * r, y - r * 0.2); c.lineTo(x + d * r, y + r * 0.2); } c.stroke(); }
    if (!mitKranz) return;
    const teile = n.kranz!, spanne = (2 * Math.PI) / teile.length;
    teile.forEach((t, i) => {
      for (let j = 0; j < PUNKTE; j++) {
        const w = -Math.PI / 2 + spanne * (i + 0.5 + ((j + 0.5) / PUNKTE - 0.5) * (teile.length > 1 ? 0.84 : 1)), an = j < t.stufe;
        c.globalAlpha = alpha * (aus ? 0.4 : an ? 1 : t.offen && !neu ? 0.5 : 0.26);
        c.fillStyle = an ? grund.stufe[t.stufe]! : grund.stufe[0]!;
        c.beginPath(); c.arc(x + Math.cos(w) * r * KRANZ, y + Math.sin(w) * r * KRANZ, Math.max(0.8, r * (an ? 0.095 : 0.07)), 0, 7); c.fill();
      }
    });
  }
  private schreibe(c: CanvasRenderingContext2D, text: string, x: number, y: number, schrift: string, farbe: string): void {
    c.font = schrift;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 3.5;
    c.strokeStyle = this.grund.flaeche;
    c.strokeText(text, x, y);
    c.fillStyle = farbe;
    c.fillText(text, x, y);
  }

  /** Name je Gebiet über seinen Inseln, in gleicher Größe bei jeder Vergrößerung. */
  private ueberschriften(c: CanvasRenderingContext2D, da: Knoten[]): void {
    // Unten liegen die Zahlen und die Knöpfe
    this.belegt = [[0, this.hoehe - (this.eng ? 48 : 40), this.eng ? 240 : 300, this.hoehe], [this.breite - (this.eng ? 140 : 170), this.hoehe - (this.eng ? 50 : 58), this.breite, this.hoehe]];
    this.titel = [];
    if (this.gleitet) return;
    c.globalAlpha = 1 - (this.zeiger ?? this.gewaehlt ? (this.grund.dunkel ? 0.62 : 0.5) * this.schwach : 0);
    const punkte = da.map((n) => this.aufSchirm(n.x, n.y));
    // Rund um das gewählte Wort und seine Nachbarn bleibt Platz für deren eigene Namen.
    const eigene = this.belegt.length, wahl = this.zeiger ?? this.gewaehlt;
    if (wahl && this.schwach > 0.4) for (const n of [wahl, ...wahl.nahe]) { const [x, y] = this.aufSchirm(n.x, n.y); this.belegt.push([x - 70, y - 26, x + 70, y + 84]); }
    const reserviert = this.belegt.length - eigene;
    const px = Math.max(this.eng ? 10.5 : 11.5, Math.min(this.gewaehlt ? 13 : 17, 36 * this.sicht.k)), schrift = `600 ${px}px ${SCHRIFT}`;
    c.font = schrift;
    // Größere zuerst; wo ein Name viel breiter als sein Gebiet wäre, wartet er aufs Hineinzoomen.
    const versuche = (g: Gebiet, px: number, versatz: number[]): boolean => {
      const [mx, y] = this.aufSchirm(g.x, g.y), breit = (t: string) => c.measureText(t).width / 2, zeilen = this.umbruch(g.name, g.rad * this.sicht.k * 1.15, breit), w = Math.max(...zeilen.map(breit)), h = px * 0.6 * zeilen.length;
      if (!this.eng && this.sicht.k < 0.2 && w > g.rad * this.sicht.k * 2.2) return true;
      if (mx + w < 0 || mx - w > this.breite || y < -20 || y > this.hoehe + 20) return true;
      const unten = this.aufSchirm(g.x, 2 * g.mitte - g.y)[1], dazu = h - px * 0.6, luft = this.eng ? 2 : 4;
      const kasten = ([x, m]: [number, number]): Kasten => [x - w - luft, m - h, x + w + luft, m + h], verdeckt = (o: [number, number]) => { const q = kasten(o); return punkte.filter(([a, b]) => a > q[0] && a < q[2] && b > q[1] && b < q[3]).length; };
      const orte = versatz.flatMap((v) => (this.eng ? [y - dazu + 3, unten + dazu - 3] : [y - dazu, unten + dazu, y - dazu - px, unten + dazu + px]).map((m): [number, number] => [Math.max(w + 4, Math.min(this.breite - w - 4, mx + v * w)), m]));
      // Wo die wenigsten Knoten unter der Schrift lägen, und nie auf einem anderen Namen
      const ort = orte.filter((o) => !this.verdeckt(kasten(o))).map((o, i) => ({ o, kosten: verdeckt(o) + i * (this.eng ? 6 : 0.5) })).sort((a, b) => a.kosten - b.kosten)[0]?.o;
      if (!ort) return false;
      zeilen.forEach((t, i) => this.schreibe(c, t, ort[0], ort[1] + (i - (zeilen.length - 1) / 2) * px * 1.15, c.font, px < 10 ? this.grund.matt : this.grund.tinte));
      const k = kasten(ort);
      this.belegt.push(k);
      this.titel.push({ id: g.id, k });
      return true;
    };
    const offen = [...this.gebiete].sort((a, b) => b.rad - a.rad).filter((g) => !versuche(g, px, [0]));
    // Am Handy soll jedes Gebiet einen Namen haben, notfalls kleiner und etwas zur Seite gerückt.
    if (this.eng) { c.font = `550 9.5px ${SCHRIFT}`; for (const g of offen) versuche(g, 9.5, [0, 0.5, -0.5, 0.85, -0.85]); }
    this.belegt.splice(eigene, reserviert);
    if (da.length) c.globalAlpha = 1;
  }
  /** Ein Name aus mehreren Wörtern bricht möglichst gleich lang um, wenn er breiter als sein Gebiet ist. */
  private umbruch(name: string, platz: number, breit: (t: string) => number): string[] {
    const w = name.split(' ');
    if (w.length < 2 || breit(name) < platz) return [name];
    return w.slice(1).map((_, i) => [w.slice(0, i + 1).join(' '), w.slice(i + 1).join(' ')]).sort((a, b) => Math.max(...a.map(breit)) - Math.max(...b.map(breit)))[0]!;
  }
  private belegt: Kasten[] = [];
  private titel: { id: string; k: Kasten }[] = [];
  private readonly titelBei = (x: number, y: number) => this.titel.find(({ k }) => x > k[0] - 4 && x < k[2] + 4 && y > k[1] - 8 && y < k[3] + 8)?.id;
  private readonly ueberlappt = (k: Kasten): number => ueberlappung(k, this.belegt);
  private readonly verdeckt = (k: Kasten): boolean => this.belegt.some((b) => k[0] < b[2] && k[2] > b[0] && k[1] < b[3] && k[3] > b[1]);

  /** Wort und darunter kleiner die Bedeutung, am liebsten über dem Knoten und nie übereinander; besser verbundene zuerst. */
  private namen(c: CanvasRenderingContext2D, da: Knoten[], mitte?: Knoten): void {
    const belegt = this.belegt, nah = mitte && this.schwach > 0.4;
    const gelernt = (n: Knoten) => !!n.zustand && n.zustand !== 'neu' && n.zustand !== 'ausgesetzt';
    const rang = (n: Knoten) => (n === mitte ? 1e6 : 0) + (n === this.gewaehlt ? 1e5 : 0) + (nah && mitte!.nahe.has(n) ? 5000 : 0) + (n.form === 'gruppe' ? 1000 : 0) + (gelernt(n) ? 200 : 0) + n.grad;
    // Ganz weit draußen genügen die Überschriften.
    if (this.gebiete.length && this.sicht.k < 0.55 && !nah) return;
    const beiDir = (n: Knoten) => !nah || n === mitte || mitte!.nahe.has(n);
    const reihe = da.filter((n) => this.umgebung || beiDir(n) || (this.sicht.k >= 0.55 && !this.eng)).sort((a, b) => rang(b) - rang(a)).slice(0, 700);
    const knoten = da.map((n): Kasten => { const [x, y] = this.aufSchirm(n.x, n.y), r = this.rad_(n) * (n === this.gewaehlt ? 1.95 : RING); return [x - r, y - r, x + r, y + r]; });
    // Punkte entlang der hervorgehobenen Linien: Schrift weicht ihnen aus, wenn es geht.
    const spur: Kasten[] = nah ? [...this.linien, ...this.zusatz].filter((l) => l.a === mitte || l.b === mitte).flatMap((l) => {
      const [ax, ay] = this.aufSchirm(l.a.x, l.a.y), [bx, by] = this.aufSchirm(l.b.x, l.b.y);
      return Array.from({ length: 24 }, (_, i): Kasten => { const t = (i + 1) / 25, u = 1 - t, x = u * u * ax + 2 * u * t * l.cx + t * t * bx, y = u * u * ay + 2 * u * t * l.cy + t * t * by; return [x - 2, y - 2, x + 2, y + 2]; });
    }) : [];
    const wahl = nah, dicht = this.gebiete.length > 0 && this.sicht.k < 0.8;
    for (const n of reihe) {
      // Was nicht zur Auswahl gehört, behält seinen Namen, nur blasser.
      const nah = wahl && (this.umgebung || beiDir(n)), fern = !!wahl && !nah;
      c.globalAlpha = fern ? (this.grund.dunkel ? 0.45 : 0.75) : 1;
      const [x, y] = this.aufSchirm(n.x, n.y), r = this.rad_(n), vorn = n === mitte || n === this.gewaehlt, zeichen = n.form === 'zeichen' && r > 6;
      const px = vorn ? 16 : r > 11 ? 14 : dicht ? 11 : 12.5, klein = vorn ? 12.5 : 11.5, ab = r * (n === this.gewaehlt ? 1.85 : n.form === 'kontext' ? 1 : RING + 0.1) + (nah || this.umgebung ? 4 : 2);
      const oben = zeichen ? '' : nah || this.umgebung || n.lang !== 'ja' ? n.kurz : kuerze(n.kurz, 8), unten = (r > 8 && !fern && (nah || this.umgebung || !this.gebiete.length || this.sicht.k >= 0.95) && !(this.eng && nah && !beiDir(n))) || vorn || (nah && beiDir(n)) || (zeichen && !this.eng) ? n.unter : '';
      c.font = this.schrift(n, px);
      const bo = c.measureText(oben).width;
      c.font = `450 ${klein}px ${SCHRIFT}`;
      const bu = c.measureText(unten).width;
      fertig: for (const mit of unten && oben ? [true, false] : [true]) {
        const w = (mit ? Math.max(bo, bu) : bo) + 6, ho = oben ? px * 1.22 : 0, hu = mit && unten ? klein * 1.3 : 0, h = ho + hu;
        const kasten = ([mx, my]: readonly [number, number]): Kasten => [mx - w / 2, my - h / 2, mx + w / 2, my + h / 2];
        const drin = ([mx, my]: readonly [number, number]) => [Math.max(w / 2 + 6, Math.min(this.breite - w / 2 - 6, mx)), my] as const;
        // Im dichten Gesamtbild steht Schrift immer unter ihrem Knoten, sonst wäre unklar, zu welchem sie gehört.
        const orte = ([[x, y + ab + h / 2], ...(nah || this.umgebung ? [[x, y - ab - h / 2], [x + ab + w / 2, y], [x - ab - w / 2, y]] : []), ...(nah || this.umgebung ? [-1, 1].flatMap((s) => [-1, 1].map((t) => [x + s * (ab * 0.75 + w / 2), y + t * (ab * 0.75 + h / 2)] as const)) : [])] as (readonly [number, number])[]).map((o) => (vorn ? drin(o) : o));
        // Das gewählte Wort steht immer da, notfalls wo es am wenigsten verdeckt. Gelernte Wörter dürfen neue Nachbarn etwas überdecken.
        const nachsicht = this.eng && zeichen && !vorn ? 0 : vorn || (nah && beiDir(n)) ? Infinity : this.umgebung ? w * h * 0.15 : !nah && !mit ? w * h * (gelernt(n) ? 0.6 : dicht ? 0.4 : 0.15) : 0;
        const beste = orte.map((o, i) => { const k = kasten(o), hart = this.ueberlappt(k), weich = ueberlappung(k, knoten); return { k, mx: o[0], erlaubt: vorn || (!hart && weich <= nachsicht && !(fern && ueberlappung(k, spur)) && k[0] >= 0 && k[2] <= this.breite), kosten: hart * 8 + weich * (nah && !this.umgebung ? 1 : 6) + ueberlappung(k, spur) * (this.umgebung ? 0.5 : 12) + (vorn ? (i < 2 ? i * 20 : 400) : i * 2 + (i > 3 ? 500 : 0)) }; }).filter((o) => o.erlaubt).sort((a, b) => a.kosten - b.kosten)[0];
        if (beste) {
          const { k, mx } = beste;
          if (nah || this.betont) this.lichte(k);
          belegt.push([k[0] - 3, k[1] - 3, k[2] + 3, k[3] + 3]);
          const matt = n.zustand === 'neu' || n.zustand === 'ausgesetzt';
          if (oben) this.schreibe(c, oben, mx, k[1] + ho / 2, this.schrift(n, px), (nah ? !beiDir(n) : matt) ? this.grund.matt : this.grund.tinte);
          if (hu) this.schreibe(c, unten, mx, k[3] - hu / 2, `450 ${klein}px ${SCHRIFT}`, this.grund.matt);
          break fertig;
        }
      }
    }
    c.globalAlpha = 1;
  }

  /** Nimmt die Linien hinter einer Beschriftung weg, damit nichts durch die Schrift läuft. */
  private lichte([l, o, r, u]: Kasten): void {
    const c = this.ebenen.linien.getContext('2d')!;
    c.save();
    c.globalCompositeOperation = 'destination-out';
    c.globalAlpha = 0.9 * this.schwach;
    c.beginPath(); c.roundRect(l, o + 1, r - l, u - o - 2, 6); c.fill();
    c.restore();
  }

  // --- Bedienung ----------------------------------------------------------------

  private stelle(e: { clientX: number; clientY: number }): { x: number; y: number } { const r = this.ebenen.knoten.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private bei(x: number, y: number, luft: number): Knoten | undefined {
    let best: Knoten | undefined, naechster = luft;
    for (const n of this.knoten) {
      const [nx, ny] = this.aufSchirm(n.x, n.y), d = Math.hypot(x - nx, y - ny) - this.rad_(n) * RING;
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
    if (!z.bewegt && e.type === 'pointerup') {
      if (e.pointerType === 'touch') this.zeiger = undefined;
      // Weit draußen sind Knoten für den Finger zu klein: Dann öffnet der erste Tipp das Gebiet.
      const g = this.uebersicht ? this.gebiete.find((q) => q.id === this.titelBei(z.x, z.y)) : e.pointerType === 'touch' && this.sicht.k < UEBERSICHT_BIS ? this.gebiete.find((q) => { const [x, y] = this.aufSchirm(q.x, q.mitte); return Math.hypot(z.x - x, z.y - y) < q.rad * this.sicht.k + 14; }) : undefined;
      if (g) { const k = Math.min(1, (Math.min(this.breite, this.hoehe - this.unten) - 40) / (2 * g.rad)); this.fahre({ k, x: this.breite / 2 - g.x * k, y: (this.hoehe - this.unten) / 2 - g.mitte * k + 10 }); return; }
      this.wahl.waehle(z.knoten?.id ?? this.titelBei(z.x, z.y) ?? null); }
  };
  private readonly rad = (e: WheelEvent): void => {
    e.preventDefault();
    const p = this.stelle(e);
    this.fahrt = undefined;
    this.sicht = this.um(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 30 : 1) * 0.0015), p.x, p.y);
    this.male();
  };
}
