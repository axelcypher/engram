import type { ComponentChildren } from 'preact';
import type { Segment, Zeichen } from '../core/bild.ts';
import type { Zustand } from '../core/graph.ts';

const strich = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true } as const;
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
export function ZustandZeichen({ z, name }: { z: Zustand; name?: boolean }) {
  const voll = z === 'gekonnt' || z === 'gefestigt' || z === 'wackelt';
  return (
    <svg class="zustand" width="20" height="20" viewBox="0 0 20 20" role={name ? 'img' : undefined} aria-label={name ? `Lernstand: ${z === 'arbeit' ? 'in Arbeit' : z}` : undefined} aria-hidden={name ? undefined : true} fill="none" stroke="currentColor" stroke-width="1.8">
      <circle cx="10" cy="10" r="5" fill={voll ? 'currentColor' : 'none'} />
      {z === 'arbeit' && <path d="M5 10a5 5 0 0 0 10 0z" fill="currentColor" />}
      {z === 'gefestigt' && <circle cx="10" cy="10" r="8.4" />}
      {z === 'wackelt' && <circle cx="10" cy="10" r="8.4" stroke-dasharray="4.4 4.4" />}
      {z === 'ausgesetzt' && <path d="M8.4 7.8v4.4M11.6 7.8v4.4" />}
    </svg>
  );
}
