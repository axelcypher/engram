import { useEffect, useRef, useState } from 'preact/hooks';
import type { TutorCli } from '../core/tutor.ts';
import { heute } from '../core/tagesziel.ts';
import type { Lager } from './lager.ts';
import { fokussiere, mehrzahl } from './teile.tsx';
import { alsText, frage, hinweis, type Staende, type Thema, type Uebersicht } from './tutornetz.ts';

const CLI = 'engram-tutor-cli', UMFANG = 81.7;
const gemerkt = (): TutorCli | null => { try { return localStorage.getItem(CLI) as TutorCli | null; } catch { return null; } };

/** Startseite des Fachs „Wissen“: ein neues Thema beginnen, eins fortsetzen oder wiederholen. */
export function Wissen({ lager, oeffne, lernen, ueben, einstellungen }: { lager: Lager; oeffne: (id: string) => void; lernen: () => void; ueben: () => void; einstellungen: () => void }) {
  const [da, setDa] = useState<Uebersicht>(), [stand, setStand] = useState<Staende>({}), [fehler, setFehler] = useState(''), [ziel, setZiel] = useState(''), [cli, setCli] = useState(gemerkt), [laeuft, setLaeuft] = useState(false), feld = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let an = true;
    frage<Uebersicht>('').then((x) => an && setDa(x), (e) => an && setFehler(alsText(e)));
    frage<Staende>('/stand').then((x) => an && setStand(x), () => {});
    fokussiere(feld.current);
    return () => { an = false; };
  }, [lager.online]);
  const l = lager.lage(), p = heute(l), minuten = Math.max(1, Math.round(p.minuten)), wahl = da?.clis.find((c) => c.cli === cli) ?? da?.clis[0], offen = wahl && hinweis(wahl.name, stand[wahl.cli]);
  const los = async () => {
    if (laeuft || !wahl || ziel.trim().length < 3) return;
    setLaeuft(true);
    setFehler('');
    try { oeffne((await frage<Thema>('/themen', { ziel: ziel.trim(), cli: wahl.cli })).id); } catch (e) { setFehler(alsText(e)); setLaeuft(false); }
  };
  const nimm = (c: TutorCli) => { setCli(c); try { localStorage.setItem(CLI, c); } catch { /* nur für diese Sitzung */ } };
  return (
    <div class="seite heute wissen a-tutor">
      <div>
        <h1>Was willst du verstehen?</h1>
        <p class="leiste">Ein Satz reicht. Danach kommen ein paar kurze Fragen, damit nichts erklärt wird, was du schon weißt.</p>
        <form class="wneu" onSubmit={(e) => { e.preventDefault(); void los(); }}>
          <input ref={feld} class="feld" aria-label="Thema" maxLength={500} value={ziel} onInput={(e) => setZiel(e.currentTarget.value)} enterkeyhint="go" autocomplete="off" />
          <button type="submit" class="go" disabled={laeuft || !wahl || ziel.trim().length < 3}>Los geht’s</button>
        </form>
        {da && da.clis.length > 0 && <div class="wer"><span>Es erklärt</span><span class="gwechsel" role="group" aria-label="Modell">{da.clis.map((c) => <button key={c.cli} type="button" aria-pressed={c === wahl} title={c.modell} onClick={() => nimm(c.cli)}>{c.name}</button>)}</span></div>}
        {offen && <p class="whinweis">{offen} <button type="button" class="link" onClick={einstellungen}>Zu den Einstellungen</button></p>}
        {fehler && <p class="whinweis" role="alert">{fehler}</p>}
        {da && da.themen.length > 0 && <>
          <h2>Deine Themen</h2>
          <div class="themen">{da.themen.map((t) => {
            const fertig = t.phase === 'fertig', teil = fertig ? 1 : t.schritte ? t.fertig / t.schritte : 0;
            return (
              <button key={t.id} type="button" onClick={() => oeffne(t.id)}>
                <svg width="32" height="32" viewBox="-16 -16 32 32" aria-hidden="true"><circle r="13" fill="var(--e)" opacity=".14" /><circle r="13" fill="none" stroke="var(--kante)" stroke-width="2.4" />{teil > 0 && <circle r="13" fill="none" stroke="var(--e)" stroke-width="2.4" stroke-dasharray={`${UMFANG * teil} 90`} transform="rotate(-90)" />}<circle r="4.6" fill="var(--e)" /></svg>
                <span><b>{t.titel}</b><small>{fertig ? `Verstanden${t.karten ? `, ${t.karten} ${mehrzahl(t.karten, ['Karte', 'Karten'])}` : ''}` : t.schritte ? `${t.fertig} von ${t.schritte} Schritten` : 'Gerade angefangen'}</small></span>
                <em>{fertig ? 'Ansehen' : 'Weiter'}</em>
              </button>
            );
          })}</div>
        </>}
      </div>
      <aside class="neben2">
        <h2>Heute wiederholen</h2>
        {p.aufgaben > 0 ? <>
          <p class="wzahl"><b>{p.aufgaben}</b> {mehrzahl(p.aufgaben, ['Karte', 'Karten'])}, etwa {minuten} {mehrzahl(minuten, ['Minute', 'Minuten'])}</p>
          <p class="wdazu">Aus Themen, die du schon verstanden hast.</p>
          <button type="button" class="go zweit" onClick={lernen}>Lernen beginnen</button>
        </> : <p class="wdazu">{l.stand.eingefuehrt.size ? 'Heute steht nichts an.' : 'Hier stehen deine Karten, sobald du welche behalten hast.'}</p>}
        {l.stand.eingefuehrt.size > 0 && <p><button type="button" class="link" onClick={ueben}>Frei üben</button></p>}
      </aside>
    </div>
  );
}
