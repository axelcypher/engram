import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { heute } from '../core/tagesziel.ts';
import { darstellungFuer, MODULNAMEN } from '../subjects/darstellungen.ts';
import type { Lager } from './lager.ts';
import { modulname } from './speicher.ts';
import { Bildchen } from './teile.tsx';

/** Was in einem Lernmodul heute ansteht. */
function stand(lager: Lager, id: string): string {
  if (lager.fachwert<boolean>(id, 'pausiert')) return 'pausiert';
  const p = heute(lager.lage(id));
  return p.aufgaben ? `heute noch etwa ${Math.max(1, Math.round(p.minuten))} Min.` : 'heute nichts offen';
}

/** Name des Lernmoduls in der Kopfzeile und zugleich der Weg zu den anderen. Er bleibt auch da, wenn es erst eines gibt. */
export function Modulwahl({ lager, waehle, einspielen }: { lager: Lager; waehle: (fach: string) => void; einspielen: () => void }) {
  const [offen, setOffen] = useState(false), huelle = useRef<HTMLDivElement>(null), knopf = useRef<HTMLButtonElement>(null);
  const f = lager.faecher.find((x) => x.id === lager.fach), zusatz = f && darstellungFuer(f.id).zusatz;
  // Module, die die App schon kann, für die aber noch Inhalte fehlen
  const leer = Object.entries(MODULNAMEN).filter(([id]) => !lager.faecher.some((x) => x.id === id));
  const zu = () => { setOffen(false); knopf.current?.focus(); };
  // Vor dem Zeichnen, sonst holt sich die Liste den Fokus nach einem schnellen Escape zurück
  useLayoutEffect(() => {
    if (!offen) return;
    huelle.current?.querySelector<HTMLElement>('[aria-current]')?.focus();
    const draussen = (e: PointerEvent) => { if (!huelle.current?.contains(e.target as Node)) setOffen(false); };
    addEventListener('pointerdown', draussen);
    return () => removeEventListener('pointerdown', draussen);
  }, [offen]);
  const taste = (e: KeyboardEvent) => {
    if (!offen) return;
    const alle = [...huelle.current!.querySelectorAll<HTMLElement>('.module button')], i = alle.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') zu();
    else if (e.key === 'ArrowDown') alle[(i + 1) % alle.length]?.focus();
    else if (e.key === 'ArrowUp') alle[(i - 1 + alle.length) % alle.length]?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div class="modulwahl" ref={huelle} onKeyDown={taste} onFocusOut={(e) => { if (e.relatedTarget && !huelle.current?.contains(e.relatedTarget as Node)) setOffen(false); }}>
      <button type="button" class="modul" ref={knopf} aria-expanded={offen} title="Lernmodul wechseln" onClick={() => setOffen(!offen)}>
        <span>{f ? modulname(f) : 'Lernmodul'}{zusatz && <> <span lang={zusatz.lang}>{zusatz.text}</span></>}</span><Bildchen n="auf" g={14} />
      </button>
      {offen && (
        <div class="module" role="group" aria-label="Lernmodule">
          <p>Lernmodule</p>
          {lager.aktive.map((x) => (
            <button key={x.id} type="button" aria-current={x.id === lager.fach ? 'true' : undefined} onClick={() => { zu(); if (x.id !== lager.fach) waehle(x.id); }}>
              <span>{modulname(x)}{x.modulname && x.modulname !== x.name && <em>{x.name}</em>}<small>{stand(lager, x.id)}</small></span>{x.id === lager.fach && <Bildchen n="haken" g={16} />}
            </button>
          ))}
          {leer.map(([id, name]) => lager.konto?.verwaltet
            ? <button key={id} type="button" class="leer" onClick={() => { setOffen(false); einspielen(); }}><span>{name}<small>Inhalte fehlen noch, hier einspielen</small></span><Bildchen n="plus" g={16} /></button>
            : <div key={id} class="leer"><span>{name}<small>Inhalte fehlen noch</small></span></div>)}
        </div>
      )}
    </div>
  );
}
