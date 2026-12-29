import { createServer, type Server } from 'node:http';
import { connect, type Socket } from 'node:net';

/** Einziger Weg der CLIs nach draußen: ein CONNECT-Proxy, der nur bekannte Adressen durchlässt. */
export const ZIELE: readonly string[] = ['api.anthropic.com', 'claude.ai', 'claude.com', 'platform.claude.com', 'auth.openai.com', 'chatgpt.com'];

export function erlaubt(ziel: string, ziele: readonly string[] = ZIELE): string | undefined {
  const m = /^([a-z0-9.-]+):443$/i.exec(ziel), host = m?.[1]?.toLowerCase();
  return host && ziele.includes(host) ? host : undefined;
}

export function baueAusgang(ziele: readonly string[] = ZIELE, verbinde: (host: string) => Socket = (host) => connect(443, host)): Server {
  const server = createServer((_q, r) => { r.writeHead(_q.url === '/health' ? 200 : 403).end(); });
  server.on('connect', (q, unten: Socket, rest: Buffer) => {
    unten.on('error', () => unten.destroy());
    const host = erlaubt(q.url ?? '', ziele);
    if (!host) {
      console.log(JSON.stringify({ abgelehnt: (q.url ?? '').slice(0, 200) }));
      unten.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const oben = verbinde(host);
    oben.on('error', () => { if (oben.connecting || !oben.bytesRead) unten.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); else unten.destroy(); });
    oben.on('connect', () => { unten.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (rest.length) oben.write(rest); oben.pipe(unten).pipe(oben); });
    oben.on('close', () => unten.end());
    unten.on('close', () => oben.destroy());
  });
  return server;
}
