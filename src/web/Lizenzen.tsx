import type { Lager } from './lager.ts';

/** Nennungen, die die Quellen der Kartensätze verlangen, je Fach. */
export const nennungen = (lager: Lager) => lager.aktive.map((f) => ({ fach: f, quellen: (lager.lage(f.id).inhalt.manifest.quellen ?? []).filter((q) => q.nennung) })).filter((x) => x.quellen.length > 0);

export function Lizenzen({ lager, zurueck }: { lager: Lager; zurueck: () => void }) {
  const alle = lager.hat() ? nennungen(lager) : [];
  return (
    <div class="seite lizenzen">
      <h1>Lizenzen</h1>
      {alle.map(({ fach, quellen }) => (
        <section key={fach.id}>
          {alle.length > 1 && <h2>{fach.name}</h2>}
          {quellen.map((q) => <p key={q.nennung}>{q.was}: {q.nennung}{q.link && <> <a href={q.link} target="_blank" rel="noreferrer">Lizenz{q.lizenz ? ` (${q.lizenz})` : ''}</a></>}</p>)}
        </section>
      ))}
      {!alle.length && <p>Die Kartensätze verlangen keine Nennung.</p>}
      <button type="button" class="link" onClick={zurueck}>Zurück zu den Einstellungen</button>
    </div>
  );
}
