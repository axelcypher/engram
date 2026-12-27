import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { tagPlus, tageZwischen } from '../core/tag.ts';

const mittag = (tag: string) => new Date(`${tag}T12:00:00`);
export const datum = (tag: string, o: Intl.DateTimeFormatOptions): string => mittag(tag).toLocaleDateString('de-DE', o);
const LANG: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
export const zahl = (n: number, stellen = 0): string => n.toLocaleString('de-DE', { maximumFractionDigits: stellen, useGrouping: n >= 10_000 });

/** Breite in Pixeln, damit Schrift und Linien im Diagramm immer gleich groß bleiben. */
function useBreite() {
  const ref = useRef<HTMLDivElement>(null), [breite, setBreite] = useState(0);
  useLayoutEffect(() => {
    const miss = () => setBreite(ref.current?.clientWidth ?? 0), b = new ResizeObserver(miss);
    miss();
    if (ref.current) b.observe(ref.current);
    return () => b.disconnect();
  }, []);
  return [ref, breite] as const;
}

/** Runde Werte für die senkrechte Achse. */
function stufen(max: number): number[] {
  const roh = Math.max(1, max) / 3, z = 10 ** Math.floor(Math.log10(roh)), s = Math.max(1, [1, 2, 5, 10].map((f) => f * z).find((x) => x >= roh)!);
  return Array.from({ length: Math.ceil(max / s) + 1 }, (_, i) => i * s);
}

interface Rahmen {
  name: string;
  hoehe: number;
  /** Zahl der Stellen, die sich ablesen lassen. */
  anzahl: number;
  stelle: (x: number, y: number, breite: number) => number | undefined;
  /** Was über dem Diagramm steht, mit und ohne gewählte Stelle. */
  lies: (i: number | undefined) => ComponentChildren;
  /** Dasselbe für eine Stelle als Text, für Vorleseprogramme. */
  sag: (i: number) => string;
  /** Stehen die Stellen in Spalten untereinander, wie viele je Spalte. */
  spalte?: number;
  /** Wo die Pfeiltasten beginnen: am Anfang oder am Ende. */
  beginn?: 'vorn' | 'hinten';
  tabelle: () => { kopf: string[]; zeilen: (string | number)[][] };
  children: (breite: number, i: number | undefined) => ComponentChildren;
}

/** Gemeinsames aller Diagramme: ablesen mit Maus, Finger und Pfeiltasten, dieselben Werte als Tabelle. */
function Diagramm({ name, hoehe, anzahl, stelle, lies, sag, spalte, beginn = 'hinten', tabelle, children }: Rahmen) {
  const [ref, breite] = useBreite(), [wahl, setI] = useState<number>(), [offen, setOffen] = useState(false);
  const i = wahl === undefined || wahl < anzahl ? wahl : undefined;
  const t = offen ? tabelle() : undefined;
  const zeig = (e: PointerEvent) => { const r = (e.currentTarget as Element).getBoundingClientRect(); setI(stelle(e.clientX - r.left, e.clientY - r.top, breite)); };
  const taste = (e: KeyboardEvent) => {
    const quer = spalte ?? 1, n = { ArrowLeft: -quer, ArrowRight: quer, ArrowUp: spalte ? -1 : 0, ArrowDown: spalte ? 1 : 0 }[e.key];
    if (e.key === 'Escape') return setI(undefined);
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); return setI(e.key === 'Home' ? 0 : anzahl - 1); }
    if (!n) return;
    e.preventDefault();
    setI((x) => (x === undefined && beginn === 'vorn' ? 0 : Math.min(anzahl - 1, Math.max(0, Math.min(x ?? anzahl - 1, anzahl - 1) + n))));
  };
  return (
    <div class="diagramm" ref={ref}>
      <p class="dlies">{lies(i)}</p>
      {breite > 0 && (
        <svg width={breite} height={hoehe} role="slider" aria-label={name} aria-valuemin={0} aria-valuemax={anzahl - 1} aria-valuenow={i ?? (beginn === 'vorn' ? 0 : anzahl - 1)} aria-valuetext={sag(i ?? (beginn === 'vorn' ? 0 : anzahl - 1))} tabIndex={0} onPointerMove={zeig} onPointerDown={zeig} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setI(undefined); }} onKeyDown={taste} onBlur={() => setI(undefined)}>
          {children(breite, i)}
        </svg>
      )}
      <details class="dtab" onToggle={(e) => setOffen(e.currentTarget.open)}><summary>Als Tabelle</summary>{t && <div><table><thead><tr>{t.kopf.map((k) => <th key={k} scope="col">{k}</th>)}</tr></thead><tbody>{t.zeilen.map((z) => <tr key={z[0]}>{z.map((w, j) => (j ? <td key={j}>{w}</td> : <th key={j} scope="row">{w}</th>))}</tr>)}</tbody></table></div>}</details>
    </div>
  );
}

const saeule = (x: number, y: number, b: number, h: number) => { const r = Math.min(4, h, b / 2); return `M${x} ${y + h}V${y + r}a${r} ${r} 0 0 1 ${r} ${-r}h${b - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h}z`; };

/** Säulen je Tag ab heute. Der Rückstand steht als eigene Säule davor. */
export function Tagessaeulen({ name, tage, rueckstand, einheit, ruhe }: { name: string; tage: { tag: string; anzahl: number }[]; rueckstand: number; einheit: [string, string]; ruhe: ComponentChildren }) {
  const H = 178, OBEN = 22, UNTEN = 38, LUECKE = 12, vorne = rueckstand > 0;
  const werte = [...(vorne ? [{ tag: '', anzahl: rueckstand }] : []), ...tage], max = Math.max(1, ...werte.map((w) => w.anzahl));
  const band = (b: number) => (b - (vorne ? LUECKE : 0)) / werte.length, x0 = (i: number, b: number) => i * band(b) + (vorne && i ? LUECKE : 0);
  const titel = (w: { tag: string }) => (w.tag ? (w.tag === tage[0]!.tag ? 'Heute' : w.tag === tage[1]?.tag ? 'Morgen' : datum(w.tag, LANG)) : 'Von früheren Tagen');
  return (
    <Diagramm name={name} hoehe={H} anzahl={werte.length} stelle={(x, _y, b) => { const i = werte.findIndex((_, j) => x < x0(j, b) + band(b)); return i < 0 ? werte.length - 1 : i; }}
      lies={(i) => (i === undefined ? ruhe : <><b>{zahl(werte[i]!.anzahl)}</b> {einheit[werte[i]!.anzahl === 1 ? 0 : 1]} <span>{titel(werte[i]!)}</span></>)}
      beginn="vorn" sag={(i) => `${titel(werte[i]!)}: ${werte[i]!.anzahl} ${einheit[werte[i]!.anzahl === 1 ? 0 : 1]}`} tabelle={() => ({ kopf: ['Tag', einheit[1]], zeilen: werte.map((w) => [titel(w), w.anzahl]) })}>
      {(b, i) => {
        const w = Math.min(16, band(b) - 6), y = (n: number) => ((H - OBEN - UNTEN) * n) / max;
        return (
          <>
            <path class="dachse" d={`M0 ${H - UNTEN + 0.5}H${b}`} />
            {werte.map((t, j) => {
              const m = x0(j, b) + band(b) / 2, h = Math.max(t.anzahl ? 2 : 0, y(t.anzahl)), eng = band(b) < 34;
              return (
                <g key={t.tag}>
                  {h > 0 && <path class={`dsaeule${i === j ? ' an' : ''}${!t.tag ? ' alt' : t.tag === tage[0]!.tag ? ' jetzt' : ''}`} d={saeule(m - w / 2, H - UNTEN - h, w, h)} />}
                  {t.anzahl > 0 && <text class="dwert" x={m} y={H - UNTEN - h - 7} text-anchor="middle">{zahl(t.anzahl)}</text>}
                  <text x={m} y={H - UNTEN + 16} text-anchor="middle" class={i === j ? 'an' : ''}>{t.tag ? datum(t.tag, { weekday: 'short' }).replace('.', '') : eng ? 'alt' : 'früher'}</text>
                  {t.tag && <text x={m} y={H - UNTEN + 32} text-anchor="middle" class={i === j ? 'an' : ''}>{mittag(t.tag).getDate()}</text>}
                </g>
              );
            })}
          </>
        );
      }}
    </Diagramm>
  );
}

export interface Reihe {
  name: string;
  werte: number[];
}

/** Linien über die Zeit, die größte zuerst; jede Fläche reicht bis zur nächsten Linie. Höchstens drei. */
export function Verlauf({ name, tage, reihen }: { name: string; tage: string[]; reihen: Reihe[] }) {
  const H = 218, OBEN = 10, UNTEN = 26, n = tage.length, achse = stufen(Math.max(...reihen[0]!.werte)), oben = Math.max(1, achse.at(-1)!), RAND = 12 + 8 * String(oben).length;
  const x = (i: number, b: number) => RAND + ((b - RAND - 6) * i) / Math.max(1, n - 1), y = (w: number) => H - UNTEN - ((H - OBEN - UNTEN) * w) / oben;
  const jahre = tage[0]!.slice(0, 4) !== tage.at(-1)!.slice(0, 4);
  return (
    <Diagramm name={name} hoehe={H} anzahl={n} stelle={(px, _y, b) => Math.min(n - 1, Math.max(0, Math.round(((px - RAND) / (b - RAND - 6)) * (n - 1))))}
      sag={(i) => `${datum(tage[i]!, LANG)}: ${reihen.map((r) => `${r.werte[i]} ${r.name}`).join(', ')}`}
      lies={(i) => <span class="dlegende"><span class="wann">{i === undefined || i === n - 1 ? 'Heute' : datum(tage[i]!, { day: 'numeric', month: 'short', ...(jahre ? { year: '2-digit' } : {}) })}</span>{reihen.map((r, j) => <span key={r.name}><i class={`d${j + 1}`} /><b>{zahl(r.werte[i ?? n - 1]!)}</b> {r.name}</span>)}</span>}
      tabelle={() => ({ kopf: ['Tag', ...reihen.map((r) => r.name)], zeilen: tage.map((t, i) => [datum(t, { day: 'numeric', month: 'short', ...(jahre ? { year: '2-digit' } : {}) }), ...reihen.map((r) => r.werte[i]!)]).reverse() })}>
      {(b, i) => {
        const marken = [...new Set(Array.from({ length: Math.min(n, b < 500 ? 3 : 5) }, (_, k, m = Math.min(n, b < 500 ? 3 : 5)) => Math.round(((n - 1) * k) / Math.max(1, m - 1))))];
        const linie = (r: Reihe) => r.werte.map((w, j) => `${j ? 'L' : 'M'}${x(j, b).toFixed(1)} ${y(w).toFixed(1)}`).join('');
        return (
          <>
            {achse.map((w) => <g key={w}><path class="dachse" d={`M${RAND} ${Math.round(y(w)) + 0.5}H${b}`} /><text x={RAND - 8} y={y(w) + 5} text-anchor="end">{zahl(w)}</text></g>)}
            {reihen.map((r, j) => <g key={r.name}><path class={`dflaeche d${j + 1}`} d={`${linie(r)}${(reihen[j + 1]?.werte ?? [0]).map((w, k, a) => (a.length > 1 ? `L${x(k, b).toFixed(1)} ${y(w).toFixed(1)}` : `L${x(n - 1, b)} ${y(0)}L${x(0, b)} ${y(0)}`)).reverse().join('')}z`} /><path class={`dlinie d${j + 1}`} d={linie(r)} /></g>)}
            {marken.map((k) => <text key={k} x={x(k, b)} y={H - 6} text-anchor={k === 0 ? 'start' : k === n - 1 ? 'end' : 'middle'}>{datum(tage[k]!, n > 150 ? { month: 'short', year: jahre ? '2-digit' : undefined } : { day: 'numeric', month: 'short' })}</text>)}
            {i !== undefined && <><path class="dlot" d={`M${x(i, b)} ${OBEN}V${y(0)}`} />{reihen.map((r, j) => <circle key={r.name} class={`dpunkt d${j + 1}`} cx={x(i, b)} cy={y(r.werte[i]!)} r="4" />)}</>}
          </>
        );
      }}
    </Diagramm>
  );
}

/** Ein Kästchen je Tag, eine Spalte je Woche. `ab`: Grenzen der drei Helligkeiten in Minuten, ab der zweiten gilt das Ziel als erreicht. */
export function Kalender({ name, minuten, heute, ab }: { name: string; minuten: ReadonlyMap<string, number>; heute: string; ab: [number, number] }) {
  const LINKS = 32, OBEN = 24, wt = (mittag(heute).getDay() + 6) % 7, erster = [...minuten.keys()].sort()[0] ?? heute;
  const [ref, breite] = useBreite();
  const wochen = Math.min(26, Math.max(8, Math.floor((breite - LINKS) / 21)), Math.max(8, Math.ceil((tageZwischen(erster, heute) + 7 - wt) / 7)));
  const g = Math.floor(Math.min(28, Math.max(16, (breite - LINKS) / wochen))), start = tagPlus(heute, -wt - (wochen - 1) * 7), anzahl = tageZwischen(start, heute) + 1;
  const tage = Array.from({ length: anzahl }, (_, i) => tagPlus(start, i)), stufe = (m: number) => (m <= 0 ? 0 : m < ab[0] ? 1 : m < ab[1] ? 2 : 3), min = (t: string) => minuten.get(t) ?? 0;
  const text = (t: string) => { const m = min(t); return m ? `${m < 1 ? 'weniger als 1' : zahl(Math.round(m))} Min.` : t === heute ? 'heute noch nicht gelernt' : 'nicht gelernt'; };
  // Der Monatsname steht über der ersten Woche, in der der Monat beginnt
  const monate = Array.from({ length: wochen }, (_, w) => tagPlus(start, w * 7)).map((t, w) => ({ w, t: tagPlus(t, 6) })).filter(({ t, w }) => w === 0 ? mittag(t).getDate() < 22 : mittag(t).getDate() <= 7);
  return (
    <div ref={ref}>
      <Diagramm name={name} hoehe={OBEN + 7 * g} anzahl={anzahl} spalte={7} sag={(i) => `${datum(tage[i]!, LANG)}: ${text(tage[i]!)}`} stelle={(x, y) => { const w = Math.floor((x - LINKS) / g), i = w * 7 + Math.floor((y - OBEN) / g); return x < LINKS || y < OBEN || w >= wochen || i >= anzahl ? undefined : i; }}
        lies={(i) => (i === undefined ? <span class="dlegende"><span><i class="s0" />nicht gelernt</span><span><i class="s1" />unter {zahl(ab[0])} Min.</span><span><i class="s2" />unter {zahl(ab[1])} Min.</span><span><i class="s3" />Ziel erreicht</span></span> : <><b>{text(tage[i]!)}</b> <span>{datum(tage[i]!, { weekday: 'long', day: 'numeric', month: 'long' })}</span></>)}
        tabelle={() => ({ kopf: ['Tag', 'Minuten'], zeilen: tage.filter((t) => min(t) > 0).reverse().map((t) => [datum(t, LANG), min(t) < 1 ? 'weniger als 1' : Math.round(min(t))]) })}>
        {(_b, i) => (
          <>
            {['Mo', 'Mi', 'Fr', 'So'].map((t, k) => <text key={t} x={0} y={OBEN + (k * 2 + 0.5) * g + 5}>{t}</text>)}
            {monate.map(({ w, t }) => <text key={w} x={LINKS + w * g} y={14}>{datum(t, { month: 'short' })}</text>)}
            {tage.map((t, k) => <rect key={t} class={`dtag s${stufe(min(t))}${i === k ? ' an' : ''}`} x={LINKS + Math.floor(k / 7) * g + 1} y={OBEN + (k % 7) * g + 1} width={g - 2} height={g - 2} rx="3" />)}
          </>
        )}
      </Diagramm>
    </div>
  );
}

/** Anteil von 0 bis 1 als Balken, auf Wunsch mit einem Strich für das Ziel. */
export const Anteil = ({ wert, ziel, dazu }: { wert?: number; ziel?: number; dazu?: number }) => (
  <span class="danteil" aria-hidden="true">{dazu !== undefined && <i class="dazu" style={{ width: `${dazu * 100}%` }} />}{wert !== undefined && <i style={{ width: `${wert * 100}%` }} />}{ziel !== undefined && <b style={{ left: `${ziel * 100}%` }} />}</span>
);

/** Anteil von 0 bis 1 als Ring mit einem Strich für das Ziel. */
export const Anteilsring = ({ wert, ziel, g = 58 }: { wert?: number; ziel?: number; g?: number }) => (
  <svg class="dring" width={g} height={g} viewBox="-29 -29 58 58" fill="none" aria-hidden="true">
    <circle r="24" stroke="var(--line)" stroke-width="4" />
    {!!wert && <circle r="24" stroke="currentColor" stroke-width="4" stroke-linecap="round" pathLength="100" stroke-dasharray={`${wert * 100} 100`} transform="rotate(-90)" />}
    {ziel !== undefined && <path class="dziel" d="M0 -28.4V-19.6" transform={`rotate(${ziel * 360})`} />}
    <text y="4.4" text-anchor="middle">{wert === undefined ? '–' : `${Math.round(wert * 100)} %`}</text>
  </svg>
);
