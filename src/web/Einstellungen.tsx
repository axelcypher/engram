import { useEffect, useState } from 'preact/hooks';
import { bereichsfeld } from '../core/bereiche.ts';
import { fuehrtEin, mengen, wartende } from '../core/sitzung.ts';
import type { BereichDeklaration } from '../core/types.ts';
import { GRENZEN, STARTWERTE } from '../core/startwerte.ts';
import type { Lager } from './lager.ts';
import { modulname } from './speicher.ts';
import { nennungen } from './Lizenzen.tsx';
import { mehrzahl } from './teile.tsx';
import { Tutorkonto } from './Tutorkonto.tsx';
import { lade } from './ton.ts';

interface Bericht { ton?: number; bericht?: { behalten?: string[] } }

export function Einstellungen({ lager, lizenzen }: { lager: Lager; lizenzen: () => void }) {
  return (
    <div class="seite">
      <h1>Einstellungen</h1>
      {lager.hat() && <Lernziel lager={lager} />}
      {lager.konto?.tutor && <Tutorkonto />}
      {lager.hat() && <Offline lager={lager} />}
      {lager.konto?.verwaltet && <Einspielen lager={lager} />}
      <h2>Konto</h2>
      <div class="zeilen">
        <div><span>{lager.konto?.name}{!lager.online && <small role="status">Abmelden geht erst wieder mit Verbindung.</small>}</span><button type="button" class="link" onClick={() => void lager.abmelden()}>Abmelden</button></div>
      </div>
      {lager.hat() && nennungen(lager).length > 0 && <button type="button" class="link klein" onClick={lizenzen}>Lizenzen</button>}
    </div>
  );
}

function Zahl({ name, hilfe, wert, leer, von, bis, setze }: { name: string; hilfe?: string; wert?: number; leer?: string; von: number; bis: number; setze: (n: number | undefined) => void }) {
  const [text, setText] = useState(wert === undefined ? '' : String(wert));
  useEffect(() => setText(wert === undefined ? '' : String(wert)), [wert]);
  const uebernimm = () => {
    const n = text.trim() === '' && leer ? undefined : Math.round(Number(text));
    if (n !== undefined && (!Number.isFinite(n) || text.trim() === '')) return setText(wert === undefined ? '' : String(wert));
    const g = n === undefined ? n : Math.min(bis, Math.max(von, n));
    setText(g === undefined ? '' : String(g));
    if (g !== wert) setze(g);
  };
  return <label><span>{name}{hilfe && <small>{hilfe}</small>}</span><input type="number" inputMode="numeric" min={von} max={bis} placeholder={leer} value={text} onInput={(e) => setText(e.currentTarget.value)} onBlur={uebernimm} onKeyDown={(e) => { if (e.key === 'Enter') uebernimm(); }} /></label>;
}

function Lernziel({ lager }: { lager: Lager }) {
  const aktiv = lager.aktive;
  const setze = (bereich: 'konto' | 'fach', id: string, feld: string, wert: unknown) => void lager.schreibe('setze', { bereich, id, feld, wert: wert ?? null });
  const hauptfach = lager.kontowert<string>('hauptfach') ?? lager.erstesFach();
  /** Mengen, Zeit und Pause eines Fachs oder eines seiner Lernbereiche. */
  const regler = (fach: string, b?: BereichDeklaration) => {
    const l = lager.lage(fach, b?.id), feld = (x: string) => (b ? bereichsfeld(b, x) : x), wert = (x: string) => lager.fachwert<number>(fach, feld(x)) ?? undefined, ein = fuehrtEin(l.inhalt);
    /** Was gerade gilt, solange nichts eingetragen ist. */
    const vonSelbst = (was: 'eintraege' | 'faehigkeiten') => {
      if (typeof wert(was === 'eintraege' ? 'neueEintraege' : 'neueFaehigkeiten') === 'number') return undefined;
      const n = mengen(l, wartende(l).length)[was], mehr = l.stand.tag(l.lerntag).mehr * l.inhalt.start.mehrEintraege;
      // Was heute mit „mehr lernen“ dazukam, gilt nur heute
      return `zurzeit von selbst ${(was === 'eintraege') === ein ? n - mehr : n}`;
    };
    const zeithilfe = (gilt: number, ziel: number) => (gilt && gilt < Math.round(ziel) ? `zurzeit nur ${gilt}: Die Hälfte der Zeit bleibt für „${lager.bereiche(fach).find((x) => x.haupt)!.name}“` : `zurzeit ${gilt || 0}`);
    const f = vonSelbst('faehigkeiten'), minuten = b ? !b.haupt : aktiv.length > 1 && fach !== hauptfach;
    const kreis = b && lager.kreis(fach)?.id === b.id;
    return <>
      {ein && !kreis && <Zahl name="Neue Einträge am Tag" hilfe={vonSelbst('eintraege') ?? 'leer: passt sich der Warteliste an'} leer="von selbst" wert={wert('neueEintraege')} von={GRENZEN.neues[0]} bis={GRENZEN.neues[1]} setze={(n) => setze('fach', fach, feld('neueEintraege'), n)} />}
      {!kreis && <Zahl name={ein ? 'Neue Richtungen am Tag' : 'Neues am Tag'} hilfe={ein ? `Bekanntes erstmals selbst anwenden oder nennen${f ? `, ${f}` : ''}` : (f ?? 'leer: passt sich der Warteliste an')} leer="von selbst" wert={wert('neueFaehigkeiten')} von={GRENZEN.neues[0]} bis={GRENZEN.neues[1]} setze={(n) => setze('fach', fach, feld('neueFaehigkeiten'), n)} />}
      {minuten && <Zahl name="Höchstens Minuten am Tag" hilfe={kreis ? 'für Wiederholungen. Neue Lektionen zählen nicht zur Tageszeit' : b ? zeithilfe(Math.round(lager.zeitziel(fach, b.id)), wert('minuten') ?? b.minuten ?? l.inhalt.start.minutenBereich) : undefined} leer="von selbst" wert={wert('minuten')} von={GRENZEN.minuten[0]} bis={GRENZEN.minuten[1]} setze={(n) => setze('fach', fach, feld('minuten'), n)} />}
      {(b || aktiv.length > 1) && <label><span>Pausieren<small>{b ? 'kommt nicht dran, bis du es fortsetzt' : 'zählt nicht zur Tageszeit'}</small></span><input type="checkbox" checked={!!lager.fachwert<boolean>(fach, feld('pausiert'))} onChange={(e) => setze('fach', fach, feld('pausiert'), e.currentTarget.checked)} /></label>}
    </>;
  };
  return (
    <>
      <h2>Lernen</h2>
      <div class="zeilen">
        <Zahl name="Minuten am Tag" hilfe={`${aktiv.length > 1 ? 'für alle Fächer zusammen, ' : ''}begrenzt den Tag. Wie viel Neues kommt, steht darunter.`} wert={lager.minutenTag} von={GRENZEN.minutenTag[0]} bis={GRENZEN.minutenTag[1]} setze={(n) => setze('konto', 'konto', 'minutenTag', n ?? STARTWERTE.minutenTag)} />
        {aktiv.length > 1 && <label><span>Hauptfach<small>bekommt die Zeit, die die anderen übrig lassen</small></span><select value={hauptfach} onChange={(e) => setze('konto', 'konto', 'hauptfach', e.currentTarget.value)}>{aktiv.map((f) => <option key={f.id} value={f.id}>{modulname(f)}</option>)}</select></label>}
      </div>
      {aktiv.map((f) => (
        <div class="zeilen" key={f.id}>
          {aktiv.length > 1 && <h3>{modulname(f)}</h3>}
          {lager.bereiche(f.id).length ? <>
            {aktiv.length > 1 && f.id !== hauptfach && <Zahl name="Höchstens Minuten am Tag" hilfe="für alle Bereiche zusammen" leer="von selbst" wert={lager.fachwert<number>(f.id, 'minuten') ?? undefined} von={GRENZEN.minuten[0]} bis={GRENZEN.minuten[1]} setze={(n) => setze('fach', f.id, 'minuten', n)} />}
            {aktiv.length > 1 && <label><span>{modulname(f)} pausieren<small>zählt nicht zur Tageszeit</small></span><input type="checkbox" checked={!!lager.fachwert<boolean>(f.id, 'pausiert')} onChange={(e) => setze('fach', f.id, 'pausiert', e.currentTarget.checked)} /></label>}
            {lager.bereiche(f.id).map((b) => <div class="zeilen zbereich" key={b.id} role="group" aria-label={b.name}><h4>{b.name}{b.haupt && <small>bekommt die Zeit, die die anderen übrig lassen</small>}</h4>{regler(f.id, b)}</div>)}
          </> : regler(f.id)}
        </div>
      ))}
    </>
  );
}

function Offline({ lager }: { lager: Lager }) {
  const [stand, setStand] = useState<[number, number] | null>(null), [laedt, setLaedt] = useState(false), [fehler, setFehler] = useState(''), n = lager.uebertragbar;
  const alles = async () => {
    setLaedt(true);
    setFehler('');
    if (!(await lade(lager.vorrat(true), (da, von) => setStand([da, von])))) setFehler('Nicht alles geladen. Bitte mit Verbindung noch einmal versuchen.');
    setLaedt(false);
  };
  return (
    <>
      <h2>Ohne Verbindung</h2>
      <div class="zeilen">
        <div><span>{n ? `${n} ${mehrzahl(n, ['Änderung ist', 'Änderungen sind'])} noch nicht übertragen` : 'Alles übertragen'}<small>{lager.abgelaufen ? 'Die Anmeldung ist abgelaufen.' : lager.online ? 'Verbunden' : 'Keine Verbindung. Was du lernst, bleibt auf diesem Gerät und wird später übertragen.'}</small></span>{n > 0 && lager.online && !lager.abgelaufen && <button type="button" class="link" onClick={() => void lager.gleicheAb()}>Jetzt übertragen</button>}</div>
        <div><span>Ton<small>{fehler || (stand ? `${stand[0]} von ${stand[1]} Aufnahmen auf diesem Gerät` : 'Für die nächsten 7 Tage wird er von selbst geladen.')}</small></span><button type="button" class="link" disabled={laedt} onClick={() => void alles()}>{laedt ? 'Lädt …' : 'Alles laden'}</button></div>
      </div>
    </>
  );
}

const behalten = (n: number) => (n ? `. ${n} ${mehrzahl(n, ['Eintrag war', 'Einträge waren'])} auch auf dem Server geändert, dort gilt weiter die Fassung des Servers` : '');

function Einspielen({ lager }: { lager: Lager }) {
  const [zeilen, setZeilen] = useState<{ text: string; fehler?: string[] }[]>([]), [laeuft, setLaeuft] = useState(false);
  const nimm = async (dateien: File[]) => {
    setLaeuft(true);
    setZeilen([]);
    // Ton zuerst: Der Kartensatz wird nur angenommen, wenn jede genannte Aufnahme da ist.
    for (const d of dateien.sort((a, b) => Number(/daten/i.test(a.name)) - Number(/daten/i.test(b.name)) || a.name.localeCompare(b.name))) {
      setZeilen((z) => [...z, { text: `${d.name}: wird geprüft …` }]);
      let neu: { text: string; fehler?: string[] };
      try {
        const r = await fetch('/api/einspielen', { method: 'POST', headers: { 'content-type': 'application/zip' }, body: d }), a = (await r.json().catch(() => ({}))) as Bericht & { fehler?: string[]; anzahl?: number };
        neu = r.ok ? { text: `${d.name}: ${a.bericht ? `Kartensatz eingespielt${behalten(a.bericht.behalten?.length ?? 0)}` : `${a.ton} Aufnahmen gespeichert`}`, fehler: a.bericht?.behalten?.length ? [a.bericht.behalten.join(', ')] : undefined } : { text: `${d.name}: nicht eingespielt${a.anzahl ? `, ${a.anzahl} Fehler` : ''}`, fehler: a.fehler ?? ['Der Server hat die Datei abgelehnt.'] };
      } catch { neu = { text: `${d.name}: nicht eingespielt`, fehler: ['Keine Verbindung.'] }; }
      setZeilen((z) => [...z.slice(0, -1), neu]);
    }
    await lager.ladeInhalte().catch(() => {});
    setLaeuft(false);
  };
  return (
    <>
      <h2 id="einspielen" tabIndex={-1}>Kartensätze</h2>
      <div class="zeilen">
        {lager.faecher.map((f) => <div key={f.id}><span>{modulname(f)}<small>Stand {f.version}{f.geaendert ? `, danach ${f.geaendert} ${mehrzahl(f.geaendert, ['Einzeländerung', 'Einzeländerungen'])}` : ''}</small></span></div>)}
        <div>
          <span>Einspielen<small>ZIP-Dateien mit Inhalten und Ton, mehrere auf einmal möglich. Dein Lernstand bleibt.</small></span>
          <label class={`link datei${laeuft ? ' aus' : ''}`}>{laeuft ? 'Läuft …' : 'Dateien wählen'}<input type="file" accept=".zip,application/zip" multiple disabled={laeuft} onChange={(e) => { const f = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; if (f.length) void nimm(f); }} /></label>
        </div>
      </div>
      <div role="status">{zeilen.map((z, i) => <p key={i} class="meldung">{z.text}{z.fehler?.map((f) => <small key={f}>{f}</small>)}</p>)}</div>
    </>
  );
}
