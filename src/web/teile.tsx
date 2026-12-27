import type { ComponentChildren } from 'preact';
import type { Segment, Zeichen } from '../core/bild.ts';
import type { Linienregel, Zustand } from '../core/graph.ts';
import { type Kranzteil, PUNKTE } from '../core/kranz.ts';
import type { BereichDeklaration } from '../core/types.ts';

const strich = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true } as const;
export const TonZeichen = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" {...strich}><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></svg>
);
const klein = { width: 14, height: 14, viewBox: '0 0 14 14', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true } as const;
export const Haken = () => <svg {...klein}><path d="M2.5 7.5l3 3 6-7" /></svg>;
export const Kreuz = () => <svg {...klein}><path d="M3 3l8 8M11 3l-8 8" /></svg>;
export const Sonne = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" {...strich}><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" /></svg>
);
export const Mond = () => <svg width="20" height="20" viewBox="0 0 24 24" {...strich}><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg>;

export const TonKnopf = ({ spiele, name = 'Anhören' }: { spiele: () => void; name?: string }) => <button type="button" class="ton" onClick={spiele} aria-label={name}><TonZeichen /></button>;

/** Zeichen mit Lesung darüber, wo es eine gibt. */
export const Schrift = ({ zeichen }: { zeichen: Zeichen[] }) => (
  <>{zeichen.map((z, i) => (z.lesung ? <ruby key={i}>{z.text}<rp>(</rp><rt>{z.lesung}</rt><rp>)</rp></ruby> : <span key={i}>{z.text}</span>))}</>
);

export function Satz({ segmente, zielklasse, zeigeHilfe }: { segmente: Segment[]; zielklasse: string; zeigeHilfe?: (text: string) => void }) {
  // Ein Satzzeichen nach einem hervorgehobenen Teil soll nicht allein in die nächste Zeile rutschen.
  const satzzeichen = (i: number) => (segmente[i]?.art === 'text' ? (/^[。、？！?!,.」）]+/.exec(segmente[i]!.zeichen[0]?.text ?? '')?.[0] ?? '') : '');
  return (
    <>
      {segmente.map((s, i) => {
        if (s.art === 'text') {
          const weg = i > 0 && segmente[i - 1]!.art !== 'text' ? satzzeichen(i).length : 0;
          if (s.unter) return <span key={i} class="mitunter"><span><Schrift zeichen={s.zeichen} /></span><small lang="de">{s.unter}</small></span>;
          return <span key={i}><Schrift zeichen={weg ? s.zeichen.map((z, j) => (j ? z : { ...z, text: z.text.slice(weg) })) : s.zeichen} /></span>;
        }
        const inhalt = <Schrift zeichen={s.zeichen} />;
        const teil = s.art === 'ziel' ? <mark class={zielklasse}>{inhalt}</mark>
          : s.art === 'luecke' ? <span class="luecke" role="img" aria-label="Lücke">…</span>
            : zeigeHilfe ? <button type="button" class="un" onClick={() => zeigeHilfe(s.hilfe ?? '')}>{inhalt}</button> : inhalt;
        return <span key={i} class="zusammen">{teil}{satzzeichen(i + 1)}</span>;
      })}
    </>
  );
}

/** Hebt den Ausschnitt `kern` hervor, wenn er im Text steht. */
export function MitKern({ text, kern }: { text: string; kern?: string }) {
  const i = kern ? text.indexOf(kern) : -1;
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<strong class="kern">{kern}</strong>{text.slice(i + kern!.length)}</>;
}

export const Abschnitt = ({ label, children }: { label: string; children: ComponentChildren }) => <div class="abschnitt"><p class="lab">{label}</p>{children}</div>;
/** So lange nach einem Wechsel zählen Enter und Klicks nicht, damit ein doppelter Druck nichts überspringt. */
export const SPERRE_MS = 350;
/** Für `onClickCapture`: verschluckt Klicks kurz nach dem Aufruf. Von der Tastatur ausgelöste haben `detail` 0. */
export const sperre = () => {
  const seit = Date.now();
  return (e: MouseEvent): void => { if (e.detail > 0 && Date.now() - seit < SPERRE_MS) { e.preventDefault(); e.stopPropagation(); } };
};

/** Setzt den Fokus für die Bedienung mit der Tastatur. Am Handy bliebe davon nur ein Rahmen um den Knopf. */
export const fokussiere = (e?: HTMLElement | null): void => { if (matchMedia('(hover: hover)').matches) e?.focus({ preventScroll: true }); };

export const mehrzahl = (n: number, [eins, viele]: [string, string]): string => (n === 1 ? eins : viele);

/** Lernstand als Zeichen; dieselben Formen malt der Graph. */
export function ZustandZeichen({ z, name, teils }: { z: Zustand; name?: boolean; teils?: boolean }) {
  const voll = z === 'gekonnt' || z === 'gefestigt' || z === 'wackelt';
  return (
    <svg class={`zustand z-${z}`} width="18" height="18" viewBox="0 0 20 20" role={name ? 'img' : undefined} aria-label={name ? `Lernstand: ${z === 'arbeit' ? 'in Arbeit' : z}` : undefined} aria-hidden={name ? undefined : true} fill="none" stroke="currentColor" stroke-width="1.6">
      <circle cx="10" cy="10" r="4.6" fill={voll && !teils ? 'currentColor' : 'none'} />
      {(z === 'arbeit' || teils) && <path d="M5.4 10a4.6 4.6 0 0 0 9.2 0z" fill="currentColor" />}
      {z === 'gefestigt' && <circle cx="10" cy="10" r="8" />}
      {z === 'wackelt' && <circle cx="10" cy="10" r="8" stroke-dasharray="4 3.2" />}
      {z === 'ausgesetzt' && <path d="M8.6 8v4M11.4 8v4" />}
    </svg>
  );
}

const BILDER = {
  heute: 'M4.5 5.5h13v12h-13zM4.5 9h13M8 3.5v3.5M14 3.5v3.5M8 13l2 2 4-3.6', woerter: 'M8 5.5h10M8 11h10M8 16.5h10M4 5.5h.01M4 11h.01M4 16.5h.01',
  linien: 'M3.5 5.5h15M3.5 11h2.5M9.7 11h2.6M16 11h2.5M3.5 16.5h.01M8.5 16.5h.01M13.5 16.5h.01M18.5 16.5h.01',
  graph: 'M7.2 7l3 6.8M14.4 7.3l-2.6 6.4M8.3 5.5h5.4M6 7.8a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM16 7.8a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM11 18.6a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z',
  statistik: 'M3.5 18.5h15M6 15.5v-4M11 15.5V4M16 15.5V8', uhr: 'M11 18.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM11 6.8V11l3 2', satz: 'M4 5h14v9.5h-7.5L7 18v-3.5H4zM7.5 8.3h7M7.5 11.2h4.5', berg: 'M3.5 17.5l5.2-9 3.3 5.4 2-3 4.5 6.6z', weiter: 'M8.5 5.5L14 11l-5.5 5.5',
  einstellungen: 'M3.5 7h8M16 7h2.5M3.5 15H6M10.5 15h8M13.7 9.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM8.2 17.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z',
  suche: 'M9.5 15a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM13.6 13.6L18 18', wiederholen: 'M17.5 9A7 7 0 0 0 5 7.2L3.8 8.6M4.5 13A7 7 0 0 0 17 14.8l1.2-1.4M3.8 4.8v3.8h3.8M18.2 17.2v-3.8h-3.8',
  neu: 'M11 3.5l1.9 5.6 5.6 1.9-5.6 1.9L11 18.5l-1.9-5.6L3.5 11l5.6-1.9z', richtung: 'M4 8h13M13.5 4.5L17 8l-3.5 3.5M18 14.5H5M8.5 11L5 14.5 8.5 18', paar: 'M8.5 16a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM13.5 16a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  korb: 'M4.5 6.5h13M8.5 6.5V4.2h5v2.3M6.3 6.5l.8 11.3h7.8l.8-11.3M9.5 10v4.5M12.5 10v4.5', mikrofon: 'M11 13.5a2.8 2.8 0 0 0 2.8-2.8V6.3a2.8 2.8 0 0 0-5.6 0v4.4a2.8 2.8 0 0 0 2.8 2.8zM5.5 10.7a5.5 5.5 0 0 0 11 0M11 16.2v3', schloss: 'M5.5 10h11v8h-11zM7.8 10V7.4a3.2 3.2 0 0 1 6.4 0V10', auf: 'M6 9l5 5 5-5', stift: 'M4 18l.8-3.6L14.6 4.6l2.8 2.8-9.8 9.8zM12.8 6.4l2.8 2.8', pause: 'M8 5.5v11M14 5.5v11', spiel: 'M7.5 5v12l9-6z', haken: 'M4.5 11.5l4.2 4.2 8.8-9.4',
  morgen: 'M4 11h12M11.5 6.5L16 11l-4.5 4.5M19 5.5v11', plus: 'M11 5v12M5 11h12', minus: 'M5 11h12', zu: 'M5.5 5.5l11 11M16.5 5.5l-11 11', ganz: 'M4 8V4h4M14 4h4v4M18 14v4h-4M8 18H4v-4', fahne: 'M5.5 19V4M5.5 5h10l-2.2 3.5L15.5 12h-10', zurueck: 'M8.5 5L4 9.5 8.5 14M4 9.5h8.5a5 5 0 0 1 0 10H10',
} as const;
export type Bildname = keyof typeof BILDER;
/** Zeichen im Linienstil. Sie stehen immer neben einem Text oder in einem Knopf mit Namen. */
export const Bildchen = ({ n, g = 18 }: { n: Bildname; g?: number }) => <svg class="bild" width={g} height={g} viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width={g < 16 ? 2 : 1.6} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={BILDER[n]} /></svg>;

export const STUFENTEXT = ['noch nie beantwortet', 'gerade angefangen', 'wird fester', 'gekonnt', 'gefestigt'];
/** Wie fest eine Fähigkeit sitzt, als Punkte. */
export const Stufe = ({ n }: { n: number }) => <span class={`stufe s${n}`} title={STUFENTEXT[n]} role="img" aria-label={`${n} von ${PUNKTE} Stufen`}>{Array.from({ length: PUNKTE }, (_, i) => <i key={i} class={i < n ? 'an' : ''} />)}</span>;

const STUFENFARBEN = ['', 'var(--z-arbeit)', 'var(--z-arbeit)', 'var(--z-gekonnt)', 'var(--z-gefestigt)'];
/** Ein Eintrag als kleiner Knoten, so wie im Graphen: Kern und Ring in der Farbe der Art, dazwischen je Fähigkeit vier Punkte. */
export function Knotenbild({ klasse, teile, z, g = 30 }: { klasse: string; teile: Kranzteil[]; z?: Zustand; g?: number }) {
  const neu = z === 'neu', aus = z === 'ausgesetzt', spanne = 360 / Math.max(1, teile.length), farbe = aus ? 'var(--z-ausgesetzt)' : 'var(--e)';
  return (
    <svg class={`kranz ${klasse}`} width={g} height={g} viewBox="-16 -16 32 32" aria-hidden="true">
      <circle r="13.2" fill={farbe} opacity={neu ? 0.07 : 0.14} />
      <circle r="13.2" fill="none" stroke={z === 'wackelt' ? 'var(--z-wackelt)' : farbe} stroke-width="1.1" opacity={neu || aus ? 0.6 : 1} stroke-dasharray={z === 'wackelt' ? '3.4 2.2' : undefined} />
      {z === 'gefestigt' && <circle r="15.2" fill="none" stroke={farbe} stroke-width="0.7" opacity="0.6" />}
      <circle r="5" fill={farbe} opacity={neu ? 0.42 : aus ? 0.5 : 1} />
      {teile.flatMap((t, i) => Array.from({ length: PUNKTE }, (_, j) => {
        const w = ((-90 + spanne * (i + 0.5 + ((j + 0.5) / PUNKTE - 0.5) * (teile.length > 1 ? 0.84 : 1))) * Math.PI) / 180, an = j < t.stufe;
        return <circle key={`${i}${j}`} cx={(9.3 * Math.cos(w)).toFixed(2)} cy={(9.3 * Math.sin(w)).toFixed(2)} r={an ? 1.25 : 0.95} fill={an ? STUFENFARBEN[t.stufe] : 'var(--z-neu)'} opacity={an ? 1 : t.offen && !neu ? 0.6 : 0.34} />;
      }))}
    </svg>
  );
}

/** Auswahlfeld in Kurzform: Ohne Wahl steht der Name darin. */
export const Wahlfeld = ({ name, wert, werte, nimm }: { name: string; wert?: string; werte: [string, string][]; nimm: (w: string | undefined) => void }) => (
  <span class="wahlfeld"><select value={wert ?? ''} class={wert ? 'an' : ''} aria-label={name} onChange={(e) => nimm(e.currentTarget.value || undefined)}><option value="">{name}</option>{werte.map(([w, t]) => <option key={w} value={w}>{t}</option>)}</select><Bildchen n="auf" g={14} /></span>
);

/** Umschalter zwischen den Lernbereichen eines Fachs, mit allen zusammen an erster Stelle. */
export const Bereichswahl = ({ bereiche, wert, nimm }: { bereiche: BereichDeklaration[]; wert?: string; nimm: (id: string | undefined) => void }) => (
  <div class="gwechsel bwahl" role="group" aria-label="Lernbereich">{[{ id: undefined, name: 'Alle' }, ...bereiche].map((b) => <button key={b.id ?? ''} type="button" aria-pressed={wert === b.id} onClick={() => nimm(b.id)}>{b.name}</button>)}</div>
);

/** Muster einer Verbindung, wie sie im Graphen aussieht. */
export const Linienbild = ({ l }: { l: Linienregel }) => (
  <svg class={`glinie v${l.farbe ?? 3} ${l.muster ?? 'voll'}`} width="24" height="10" viewBox="0 0 24 10" aria-hidden="true"><path d={l.pfeil ? 'M5 5h12' : 'M5 5h14'} />{l.pfeil ? <path class="pfeil" d="M16.5 1.6L23 5l-6.5 3.4z" /> : <circle cx="21" cy="5" r="2.2" />}<circle cx="3" cy="5" r="2.2" /></svg>
);
