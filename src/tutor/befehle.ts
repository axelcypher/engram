import { join } from 'node:path';

export type Cli = 'claude' | 'codex';
export type Aktion = 'anmelden' | 'status' | 'abmelden';
export const CLIS: readonly Cli[] = ['claude', 'codex'];

/** Alles, was die Login-Konsole starten kann. Der Browser nennt nur CLI und Aktion, nie einen Befehl. */
export const BEFEHLE: Readonly<Record<Cli, Readonly<Record<Aktion, readonly string[]>>>> = {
  claude: { anmelden: ['auth', 'login', '--claudeai'], status: ['auth', 'status', '--text'], abmelden: ['auth', 'logout'] },
  codex: { anmelden: ['login', '--device-auth'], status: ['login', 'status'], abmelden: ['logout'] },
};

export function befehlFuer(cli: unknown, aktion: unknown): readonly string[] | undefined {
  if (typeof cli !== 'string' || typeof aktion !== 'string' || !Object.hasOwn(BEFEHLE, cli)) return undefined;
  const b = BEFEHLE[cli as Cli];
  return Object.hasOwn(b, aktion) ? b[aktion as Aktion] : undefined;
}

/** Diese Variablen würden statt des Abos ein API-Konto belasten. */
export const VERBOTEN = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY'] as const;

export interface Einrichtung {
  programme: Record<Cli, string>;
  /** Hier liegen die Anmeldungen, je CLI in einem Ordner. */
  daten: string;
  proxy?: string;
}

export const ordner = (e: Einrichtung, cli: Cli): string => join(e.daten, cli);

/** Die Umgebung der CLIs entsteht neu. Vom Dienst selbst, etwa seinem Schlüssel, bekommen sie nichts. */
export function umgebung(e: Einrichtung, tmp: string): Record<string, string> {
  return {
    PATH: '/usr/local/bin:/usr/bin:/bin', HOME: tmp, TMPDIR: tmp, LANG: 'C.UTF-8', NO_COLOR: '1', TERM: 'dumb',
    CLAUDE_CONFIG_DIR: ordner(e, 'claude'), CODEX_HOME: ordner(e, 'codex'),
    DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    ...(e.proxy && { HTTPS_PROXY: e.proxy, HTTP_PROXY: e.proxy }),
  };
}

export type Aufwand = 'low' | 'medium';
export interface Anfrage { cli: Cli; modell: string; aufwand: Aufwand; grund: string; anfrage: string; schema: object }
export interface Dateien { grund: string; schema: string; antwort: string }

/** Die Anfrage selbst steht nie hier, sie geht über die Standardeingabe. */
export function argumente(a: Anfrage, d: Dateien): string[] {
  if (a.cli === 'claude') {
    return [
      '-p', '--model', a.modell, '--effort', a.aufwand, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
      '--permission-prompts', 'none', '--system-prompt-file', d.grund, '--output-format', 'json', '--json-schema', JSON.stringify(a.schema),
    ];
  }
  const aus = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'browser_use', 'computer_use', 'image_generation', 'view_image', 'multi_agent'];
  return [
    'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--sandbox', 'read-only', '--web-search', 'disabled', '--no-subagents', '--strict-config',
    '--model', a.modell, '--effort', a.aufwand, ...aus.flatMap((x) => ['--disable', x]), '--output-schema', d.schema, '-o', d.antwort, '-',
  ];
}
