import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { randomBytes } from 'node:crypto';
import type { AppConfig, Context, DatabaseAccess } from '../../src/types.ts';

/**
 * Configuration valide pour les tests.
 * Le secret est généré aléatoirement à chaque exécution : aucun secret écrit en dur dans le dépôt.
 */
export const makeTestConfig = (overrides: Partial<AppConfig> = {}): AppConfig => ({
    host: '127.0.0.1',
    port: 0, // 0 = le système choisit un port libre
    databaseUrl: 'postgres://localhost/test',
    jwtSecret: randomBytes(32).toString('hex'),
    jwtExpiresIn: '1h',
    passwordHashCost: 4,
    corsEnabled: false,
    corsOrigins: [],
    uploadDir: './uploads-test',
    maxUploadSize: 1024,
    maxBodySize: 1024,
    allowedMimeTypes: ['image/png'],
    securityHeaders: {},
    rateLimitMax: 10,
    rateLimitWindowMs: 1000,
    defaultApiVersion: 'v1',
    loggerEnabled: true,
    trustProxy: false,
    compressionEnabled: true,
    compressionThreshold: 1024,
    ...overrides,
});

export const fakeDb: DatabaseAccess = {
    table: () => { throw new Error('No database in fake context'); },
    transaction: async () => { throw new Error('No database in fake context'); },
};

/**
 * Faux contexte complet, sans serveur et sans conversion forcée (`as Context`).
 * Chaque test peut remplacer les champs qui l'intéressent : makeFakeCtx({ method: 'POST' }).
 */
export const makeFakeCtx = (overrides: Partial<Context> = {}): Context => {
    const rawReq = new IncomingMessage(new Socket());
    const rawRes = new ServerResponse(rawReq);
    const url = new URL('http://localhost/v1/journeys?page=2');

    return {
        method: 'GET',
        url,
        path: url.pathname,
        headers: { 'user-agent': 'vitest-agent' },
        params: {},
        query: url.searchParams,
        body: undefined,
        apiVersion: 'v1',
        config: makeTestConfig(),
        db: fakeDb,
        ip: '127.0.0.1',
        rawReq,
        rawRes,
        ...overrides,
    };
};
