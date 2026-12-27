import { useEffect, useState } from 'preact/hooks';
import { mengen, wartende } from '../core/sitzung.ts';
import { STARTWERTE } from '../core/startwerte.ts';
import type { Lager } from './lager.ts';
import { modulname } from './speicher.ts';
import { nennungen } from './Lizenzen.tsx';
import { mehrzahl } from './teile.tsx';
import { lade } from './ton.ts';

interface Bericht { ton?: number; bericht?: { behalten?: string[] } }

export function Einstellungen({ lager, lizenzen }: { lager: Lager; lizenzen: () => void }) {
  return (
    <div class="seite">
      <h1>Einstellungen</h1>
      {lager.hat() && <Lernziel lager={lager} />}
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
  /** Was gerade gilt, solange nichts eingetragen ist. */
  const vonSelbst = (fach: string, was: 'eintraege' | 'faehigkeiten') => {
    if (typeof lager.fachwert<number>(fach, was === 'eintraege' ? 'neueEintraege' : 'neueFaehigkeiten') === 'number') return undefined;
    const l = lager.lage(fach), n = mengen(l, wartende(l).length)[was];
    // Was heute mit „mehr lernen“ dazukam, gilt nur heute
    return `zurzeit von selbst ${was === 'eintraege' ? n - l.stand.tag(l.lerntag).mehr * l.inhalt.start.mehrEintraege : n}`;
  };
  return (
    <>
      <h2>Lernen</h2>
      <div class="zeilen">
        <Zahl name="Minuten am Tag" hilfe={`${aktiv.length > 1 ? 'für alle Fächer zusammen, ' : ''}begrenzt den Tag. Wie viel Neues kommt, steht darunter.`} wert={lager.minutenTag} von={5} bis={180} setze={(n) => setze('konto', 'konto', 'minutenTag', n ?? STARTWERTE.minutenTag)} />
        {aktiv.length > 1 && <label><span>Hauptfach<small>bekommt die Zeit, die die anderen übrig lassen</small></span><select value={hauptfach} onChange={(e) => setze('konto', 'konto', 'hauptfach', e.currentTarget.value)}>{aktiv.map((f) => <option key={f.id} value={f.id}>{modulname(f)}</option>)}</select></label>}
      </div>
      {aktiv.map((f) => (
        <div class="zeilen" key={f.id}>
          {aktiv.length > 1 && <h3>{modulname(f)}</h3>}
          <Zahl name="Neue Einträge am Tag" hilfe={vonSelbst(f.id, 'eintraege') ?? 'leer: passt sich der Warteliste an'} leer="von selbst" wert={lager.fachwert<number>(f.id, 'neueEintraege') ?? undefined} von={0} bis={50} setze={(n) => setze('fach', f.id, 'neueEintraege', n)} />
          <Zahl name="Neue Richtungen am Tag" hilfe={`erstmals selbst antworten, zum Beispiel in der Fremdsprache${vonSelbst(f.id, 'faehigkeiten') ? `, ${vonSelbst(f.id, 'faehigkeiten')}` : ''}`} leer="von selbst" wert={lager.fachwert<number>(f.id, 'neueFaehigkeiten') ?? undefined} von={0} bis={50} setze={(n) => setze('fach', f.id, 'neueFaehigkeiten', n)} />
          {aktiv.length > 1 && f.id !== hauptfach && <Zahl name="Höchstens Minuten am Tag" leer="von selbst" wert={lager.fachwert<number>(f.id, 'minuten') ?? undefined} von={1} bis={120} setze={(n) => setze('fach', f.id, 'minuten', n)} />}
          {aktiv.length > 1 && <label><span>Pausieren<small>zählt nicht zur Tageszeit</small></span><input type="checkbox" checked={!!lager.fachwert<boolean>(f.id, 'pausiert')} onChange={(e) => setze('fach', f.id, 'pausiert', e.currentTarget.checked)} /></label>}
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
