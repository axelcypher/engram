import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { CLINAMEN, type TutorCli } from '../core/tutor.ts';
import { Bildchen, mehrzahl } from './teile.tsx';
import { alsText, datum, frage, type Lauf, type Messung, type Staende, type Stand, type Uebersicht } from './tutornetz.ts';

const NACHFRAGEN_MS = 1000;
const AKTIONEN = [['anmelden', 'Anmelden'], ['status', 'Status'], ['abmelden', 'Abmelden']] as const;
const ENDE: Record<NonNullable<Lauf['ende']>, string> = { fertig: 'Fertig.', fehler: 'Das hat nicht geklappt.', abgebrochen: 'Abgebrochen.', zeit: 'Die Zeit ist abgelaufen. Fang bitte noch einmal an.' };
const SCHRITTE: Record<string, string> = { vorwissen: 'Vorwissen', weg: 'Weg', schritt: 'Schritt', anders: 'Anders erklärt', zwischenfrage: 'Zwischenfrage', abschluss: 'Abschluss' };
const FEHLER: Record<string, string> = { limit: 'Limit erreicht', anmeldung: 'nicht angemeldet', zeit: 'zu langsam', format: 'unpassende Antwort', fehler: 'Fehler' };

const standtext = (s: Stand | null | undefined): string => (s === undefined ? 'Status wird abgefragt …' : !s ? 'Status unbekannt' : !s.angemeldet ? 'Nicht angemeldet' : `Angemeldet${s.bis ? `, läuft am ${datum(s.bis)} ab` : ''}`);

/** Die Login-Konsole eines Anbieters. Sie kann nur anmelden, den Status zeigen und abmelden. */
function Konsole({ cli, name, modell, stand, neu }: { cli: TutorCli; name: string; modell: string; stand: Stand | null | undefined; neu: () => void }) {
  const [lauf, setLauf] = useState<Lauf | null>(null), [text, setText] = useState(''), [fehler, setFehler] = useState(''), [kopiert, setKopiert] = useState(false), [sicher, setSicher] = useState(false), aus = useRef<HTMLPreElement>(null), lief = useRef(false);
  const hole = useCallback(async (weg = `/${cli}`, koerper?: object) => {
    try { setLauf((await frage<{ lauf: Lauf | null }>(`/anmeldung${weg}`, koerper)).lauf); setFehler(''); return true; } catch (e) { setFehler(alsText(e)); return false; }
  }, [cli]);
  // Vielleicht läuft auf einem anderen Gerät schon eine Anmeldung.
  useEffect(() => { frage<{ lauf: Lauf | null }>(`/anmeldung/${cli}`).then((x) => x.lauf?.laeuft && setLauf(x.lauf), () => {}); }, [cli]);
  useEffect(() => {
    if (lief.current && !lauf?.laeuft) neu();
    lief.current = !!lauf?.laeuft;
    if (!lauf?.laeuft) return;
    const t = setInterval(() => void hole(), NACHFRAGEN_MS);
    return () => clearInterval(t);
  }, [lauf?.laeuft, hole]);
  useEffect(() => { aus.current?.scrollTo(0, aus.current.scrollHeight); }, [lauf?.ausgabe]);
  const starte = (aktion: string) => { setText(''); setKopiert(false); setSicher(false); lief.current = true; void hole('', { cli, aktion }); };
  const kopiere = async () => { try { await navigator.clipboard.writeText(lauf!.code!); setKopiert(true); } catch { setKopiert(false); } };
  return (
    <div class="tkonto" role="group" aria-label={name}>
      <div class="tkontok"><span><b>{name}</b><small>{standtext(stand)}{stand?.bald && '. Melde dich bald neu an.'}</small><small>{modell}</small></span>
        <span class="tkontob">{AKTIONEN.map(([a, t]) => (a !== 'abmelden' || stand?.angemeldet) && <button key={a} type="button" class="kn" disabled={!!lauf?.laeuft} onClick={() => (a === 'abmelden' && !sicher ? setSicher(true) : starte(a))}>{a === 'abmelden' && sicher ? 'Wirklich abmelden' : t}</button>)}</span>
      </div>
      {lauf && (
        <div class="tkonsole">
          <pre ref={aus} tabIndex={0} aria-label={`Ausgabe von ${name}`}>{lauf.ausgabe || (lauf.laeuft ? '…' : '')}</pre>
          {lauf.laeuft && lauf.links.map((l) => <p key={l}><a class="go" href={l} target="_blank" rel="noreferrer noopener">{new URL(l).hostname} öffnen</a></p>)}
          {lauf.laeuft && lauf.code && <p class="tcode"><b>{lauf.code}</b><button type="button" class="kn" onClick={() => void kopiere()}>{kopiert ? 'Kopiert' : 'Code kopieren'}</button></p>}
          {lauf.eingabe && <form onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t) { setText(''); void hole(`/${cli}/eingabe`, { text: t }); } }}><input class="feld" aria-label="Code von der Seite" placeholder="Code von der Seite einfügen" value={text} maxLength={512} autocomplete="off" autocapitalize="off" spellcheck={false} onInput={(e) => setText(e.currentTarget.value)} /><button type="submit" class="go" disabled={!text.trim()}>Senden</button></form>}
          <p class="tende" role="status">{lauf.ende && ENDE[lauf.ende]}{lauf.laeuft && <button type="button" class="link" onClick={() => void hole(`/${cli}/abbrechen`, {})}>Abbrechen</button>}{!lauf.laeuft && <button type="button" class="link" onClick={() => setLauf(null)}>Ausblenden</button>}</p>
          {cli === 'codex' && lauf.aktion === 'anmelden' && !stand?.angemeldet && <p class="tdazu">Lehnt ChatGPT den Code ab, schalte dort in den Sicherheitseinstellungen die Anmeldung per Gerätecode ein.</p>}
        </div>
      )}
      {fehler && <p class="tfehler" role="alert">{fehler}</p>}
    </div>
  );
}

const sekunden = (ms: number) => `${(ms / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} s`, zahl = (n: number | null) => (n === null ? '–' : n.toLocaleString('de-DE'));

function Messungen() {
  const [m, setM] = useState<Messung>(), [auf, setAuf] = useState(false);
  useEffect(() => { frage<Messung>('/messung').then(setM, () => {}); }, []);
  if (!m) return null;
  if (!m.letzte.length) return <p class="tdazu">Hier stehen später Dauer und Verbrauch der Aufrufe.</p>;
  return (
    <>
      {m.je.length > 0 && <div class="tmess"><table><caption>Letzte 7 Tage</caption><thead><tr><th>Schritt</th><th>Aufrufe</th><th>Im Schnitt</th><th>Längster</th><th>Tokens ein</th><th>Tokens aus</th></tr></thead><tbody>{m.je.map((x) => <tr key={x.cli + x.schritt}><th scope="row">{CLINAMEN[x.cli]}, {SCHRITTE[x.schritt] ?? x.schritt}</th><td>{x.aufrufe}{x.fehler > 0 && `, ${x.fehler} ${mehrzahl(x.fehler, ['Fehler', 'Fehler'])}`}</td><td>{sekunden(x.dauer_ms)}</td><td>{sekunden(x.laengste_ms)}</td><td>{zahl(x.tokens_ein)}</td><td>{zahl(x.tokens_aus)}</td></tr>)}</tbody></table></div>}
      <button type="button" class="leise" aria-expanded={auf} onClick={() => setAuf(!auf)}>Letzte Aufrufe<Bildchen n="auf" g={14} /></button>
      {auf && <div class="tmess"><table><thead><tr><th>Wann</th><th>Schritt</th><th>Dauer</th><th>Tokens ein</th><th>Tokens aus</th><th>Ergebnis</th></tr></thead><tbody>{m.letzte.map((x, i) => <tr key={i}><th scope="row">{new Date(x.zeit).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}</th><td>{CLINAMEN[x.cli]}, {SCHRITTE[x.schritt] ?? x.schritt}</td><td>{sekunden(x.dauer_ms)}</td><td>{zahl(x.tokens_ein)}</td><td>{zahl(x.tokens_aus)}</td><td>{x.fehler ? (FEHLER[x.fehler] ?? x.fehler) : 'gut'}</td></tr>)}</tbody></table></div>}
    </>
  );
}

export function Tutorkonto() {
  const [clis, setClis] = useState<Uebersicht['clis']>(), [stand, setStand] = useState<Staende>(), [fehler, setFehler] = useState('');
  const frageStand = useCallback(() => { frage<Staende>('/stand').then(setStand, () => setStand({ claude: null, codex: null })); }, []);
  useEffect(() => { frage<Uebersicht>('').then((x) => setClis(x.clis), (e) => setFehler(alsText(e))); frageStand(); }, [frageStand]);
  return (
    <>
      <h2 id="ki-tutor" tabIndex={-1}>KI-Tutor</h2>
      {fehler && <p class="tfehler" role="alert">{fehler}</p>}
      {clis?.map((c) => <Konsole key={c.cli} {...c} stand={stand && (stand[c.cli] ?? null)} neu={frageStand} />)}
      {clis && <Messungen />}
    </>
  );
}
