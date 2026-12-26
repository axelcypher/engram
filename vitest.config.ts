import { defineConfig } from 'vitest/config';

// Die Servertests teilen sich eine Datenbank und laufen deshalb nacheinander.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], fileParallelism: false } });
