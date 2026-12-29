import { baueAusgang } from './ausgang.ts';

const port = Number(process.env.PORT ?? 8091), server = baueAusgang();
server.listen(port, () => console.log(JSON.stringify({ bereit: port })));
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => process.exit(0));
