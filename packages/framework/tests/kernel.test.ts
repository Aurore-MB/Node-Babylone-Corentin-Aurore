import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { Socket } from 'node:net';
import { Readable } from 'node:stream';
import { createKernel, createRequestHandler } from '../src/kernel.ts';
import { Router } from '../src/router.ts';
import { logger } from '../src/middleware/logger.ts';
import type { Context, MiddlewareFn } from '../src/types.ts';
import { fakeDb, makeTestConfig } from './helpers/fake-context.ts';

const database = vi.hoisted(() => ({ connect: vi.fn(), close: vi.fn() }));

vi.mock('../src/database/client.ts', () => ({
    DatabaseClient: class {
        connect = database.connect;
        close = database.close;
    },
}));

/**
 * Démarre un vrai serveur HTTP sur un port libre avec le handler du kernel,
 * et renvoie son URL + une fonction pour l'arrêter. Chaque test a SON serveur (isolation, §2.10).
 */
const startTestServer = async (middlewares?: readonly MiddlewareFn[]) => {
    const handler = middlewares === undefined
        ? createRequestHandler(makeTestConfig(), fakeDb)
        : createRequestHandler(makeTestConfig(), fakeDb, middlewares);
    const server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    return {
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
};

beforeEach(() => {
    Router.clear(); // le registre est global : on le vide avant chaque test
    database.connect.mockReset();
    database.close.mockReset();
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    process.exitCode = undefined;
});

describe('kernel — chaîne de middlewares', () => {
    it('route trouvée : le contrôleur répond et le logger voit le statut 200', async () => {
        Router.get('/ping', (ctx) => ({ status: 200, body: { version: ctx.apiVersion }, headers: {}, format: 'json' }));
        const lines: string[] = [];
        const app = await startTestServer([logger({ write: (l) => lines.push(l) })]);

        const res = await fetch(`${app.url}/v1/ping`);
        await app.close();

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ version: 'v1' });
        expect(lines[0]).toMatch(/^GET \/v1\/ping 200 /);
    });

    it('exécute globaux puis middlewares de route, en oignon, et le logger voit le nom de la route', async () => {
        const trace: string[] = [];
        const tracing = (name: string): MiddlewareFn => async (_ctx, next) => {
            trace.push(`${name}-avant`);
            await next();
            trace.push(`${name}-après`);
        };
        Router.get('/journeys', () => {
            trace.push('controller');
            return { status: 200, body: {}, headers: {}, format: 'json' };
        }, { name: 'journeys.index', middlewares: [tracing('route1'), tracing('route2')] });
        const lines: string[] = [];
        const app = await startTestServer([logger({ write: (l) => lines.push(l) }), tracing('global')]);

        await fetch(`${app.url}/v1/journeys`);
        await app.close();

        expect(trace).toEqual([
            'global-avant', 'route1-avant', 'route2-avant',
            'controller',
            'route2-après', 'route1-après', 'global-après',
        ]);
        expect(lines[0]).toContain('route=journeys.index');
    });

    it('ordre complet exigé (§2.5) : globaux → groupe externe → groupe interne → route, en oignon', async () => {
        const trace: string[] = [];
        const tracing = (name: string): MiddlewareFn => async (_ctx, next) => {
            trace.push(`${name}-avant`);
            await next();
            trace.push(`${name}-après`);
        };
        Router.group({ prefix: '/journeys', name: 'journeys.', middlewares: [tracing('groupeExterne')] }, () => {
            Router.group({ prefix: '/{id}/steps', name: 'steps.', middlewares: [tracing('groupeInterne')] }, () => {
                Router.post('/', () => {
                    trace.push('controller');
                    return { status: 201, body: {}, headers: {}, format: 'json' };
                }, { name: 'store', middlewares: [tracing('route')] });
            });
        });
        const lines: string[] = [];
        const app = await startTestServer([logger({ write: (l) => lines.push(l) }), tracing('global1'), tracing('global2')]);

        const res = await fetch(`${app.url}/v1/journeys/4/steps`, { method: 'POST' });
        await app.close();

        expect(res.status).toBe(201);
        expect(trace).toEqual([
            'global1-avant', 'global2-avant', 'groupeExterne-avant', 'groupeInterne-avant', 'route-avant',
            'controller',
            'route-après', 'groupeInterne-après', 'groupeExterne-après', 'global2-après', 'global1-après',
        ]);
        expect(lines[0]).toContain('route=journeys.steps.store'); // nom final calculé par les groupes
    });

    it('un middleware de groupe peut refuser l\'accès à toutes les routes du groupe', async () => {
        const controller = vi.fn(() => ({ status: 200, body: {}, headers: {}, format: 'json' }));
        const deny: MiddlewareFn = (ctx) => {
            ctx.response = { status: 401, body: { error: 'unauthorized' }, headers: {}, format: 'json' };
        };
        Router.get('/journeys', controller); // route publique, hors du groupe
        Router.group({ middlewares: [deny] }, () => {
            Router.get('/me', controller);
            Router.post('/journeys', controller);
        });
        const app = await startTestServer();

        const publicRes = await fetch(`${app.url}/v1/journeys`);
        const meRes = await fetch(`${app.url}/v1/me`);
        const createRes = await fetch(`${app.url}/v1/journeys`, { method: 'POST' });
        await app.close();

        expect(publicRes.status).toBe(200);
        expect(meRes.status).toBe(401);
        expect(createRes.status).toBe(401);
        expect(controller).toHaveBeenCalledOnce(); // seulement pour la route publique
    });

    it('un middleware de route peut court-circuiter : le contrôleur ne tourne pas', async () => {
        const controller = vi.fn(() => ({ status: 200, body: {}, headers: {}, format: 'json' }));
        const forbid: MiddlewareFn = (ctx) => {
            ctx.response = { status: 403, body: { error: 'forbidden' }, headers: {}, format: 'json' };
        };
        Router.delete('/admin/comments/{id}', controller, { middlewares: [forbid] });
        const app = await startTestServer();

        const res = await fetch(`${app.url}/v1/admin/comments/5`, { method: 'DELETE' });
        await app.close();

        expect(res.status).toBe(403);
        expect(controller).not.toHaveBeenCalled();
    });

    it('transmet les paramètres de la route au contrôleur', async () => {
        Router.get('/users/{id}', (ctx) => ({ status: 200, body: ctx.params, headers: {}, format: 'json' }));
        const app = await startTestServer();

        const res = await fetch(`${app.url}/v1/users/42`);
        await app.close();

        expect(await res.json()).toEqual({ id: '42' });
    });

    it('donne la base de données au contrôleur dans ctx.db', async () => {
        Router.get('/db', (ctx) => ({ status: 200, body: { sameDb: ctx.db === fakeDb }, headers: {}, format: 'json' }));
        const app = await startTestServer();

        const res = await fetch(`${app.url}/v1/db`);
        await app.close();

        expect(await res.json()).toEqual({ sameDb: true });
    });

    it('404 : passe AUSSI par les middlewares globaux', async () => {
        const lines: string[] = [];
        const app = await startTestServer([logger({ write: (l) => lines.push(l) })]);

        const res = await fetch(`${app.url}/v1/nothing-here`);
        await app.close();

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: { status: 404, message: 'Route not found', code: 'NOT_FOUND' } });
        expect(lines[0]).toMatch(/^GET \/v1\/nothing-here 404 /);
    });

    it('405 : renvoie Allow et passe aussi par les middlewares globaux', async () => {
        Router.get('/ping', () => ({ status: 200, body: {}, headers: {}, format: 'json' }));
        Router.post('/ping', () => ({ status: 201, body: {}, headers: {}, format: 'json' }));
        const lines: string[] = [];
        const app = await startTestServer([logger({ write: (l) => lines.push(l) })]);

        const res = await fetch(`${app.url}/v1/ping`, { method: 'DELETE' });
        await app.close();

        expect(res.status).toBe(405);
        expect(res.headers.get('allow')).toBe('GET, POST');
        expect(lines[0]).toMatch(/^DELETE \/v1\/ping 405 /);
    });

    it("un middleware global peut répondre sans appeler next() : le contrôleur n'est pas appelé", async () => {
        const controller = vi.fn(() => ({ status: 200, body: {}, headers: {}, format: 'json' }));
        Router.get('/ping', controller);
        const deny: MiddlewareFn = (ctx) => {
            ctx.response = { status: 429, body: { error: 'too many' }, headers: { 'retry-after': '5' }, format: 'json' };
        };
        const app = await startTestServer([deny]);

        const res = await fetch(`${app.url}/v1/ping`);
        await app.close();

        expect(res.status).toBe(429);
        expect(res.headers.get('retry-after')).toBe('5');
        expect(controller).not.toHaveBeenCalled();
    });

    it('un middleware agit APRÈS le contrôleur avant l\'envoi (la réponse n\'est envoyée qu\'une fois, à la fin)', async () => {
        Router.get('/ping', () => ({ status: 200, body: { ok: true }, headers: {}, format: 'json' }));
        const addHeader: MiddlewareFn = async (ctx, next) => {
            await next();
            if (ctx.response !== undefined) {
                ctx.response = { ...ctx.response, headers: { ...ctx.response.headers, 'x-after': 'yes' } };
            }
        };
        const app = await startTestServer([addHeader]);

        const res = await fetch(`${app.url}/v1/ping`);
        await app.close();

        expect(res.headers.get('x-after')).toBe('yes');
    });

    it('erreur dans le contrôleur : 500 générique, sans fuite du message, et le logger logge 500', async () => {
        Router.get('/boom', () => { throw new Error('DB password=xyz'); });
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const lines: string[] = [];
        const app = await startTestServer([logger({ write: (l) => lines.push(l) })]);

        const res = await fetch(`${app.url}/v1/boom`);
        const text = await res.text();
        await app.close();

        expect(res.status).toBe(500);
        expect(text).not.toContain('xyz');
        expect(JSON.parse(text)).toEqual({ error: { status: 500, message: 'Internal Server Error', code: 'INTERNAL_ERROR' } });
        expect(errorLog).toHaveBeenCalledOnce();
        expect(lines[0]).toMatch(/^GET \/v1\/boom 500 /);
    });

    it("500 si aucun middleware n'a produit de réponse ni appelé next()", async () => {
        const silent: MiddlewareFn = () => {};
        const app = await startTestServer([silent]);

        const res = await fetch(`${app.url}/v1/ping`);
        await app.close();

        expect(res.status).toBe(500);
    });
});

describe('kernel — une réponse n\'est envoyée qu\'une seule fois (§2.5)', () => {
    it('un middleware qui pose une réponse PUIS poursuit la chaîne ne provoque pas de double envoi', async () => {
        const controller = vi.fn(() => ({ status: 200, body: { from: 'controller' }, headers: {}, format: 'json' }));
        Router.get('/ping', controller);
        const respondThenContinue: MiddlewareFn = async (ctx, next) => {
            ctx.response = { status: 202, body: { from: 'middleware' }, headers: {}, format: 'json' };
            await next();
        };
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const app = await startTestServer([respondThenContinue]);

        const res = await fetch(`${app.url}/v1/ping`);
        const body: unknown = await res.json();
        await app.close();

        expect(controller).toHaveBeenCalledOnce();
        expect(res.status).toBe(200); // la dernière réponse posée (celle du contrôleur) est la seule envoyée
        expect(body).toEqual({ from: 'controller' });
        expect(errorLog).not.toHaveBeenCalled(); // aucune erreur « headers already sent »
    });

    it('un middleware qui écrit DIRECTEMENT sur rawRes puis poursuit : le kernel n\'envoie pas une 2e fois', async () => {
        const controller = vi.fn(() => ({ status: 200, body: { from: 'controller' }, headers: {}, format: 'json' }));
        Router.get('/ping', controller);
        const writeRawThenContinue: MiddlewareFn = async (ctx, next) => {
            ctx.rawRes.writeHead(203, { 'content-type': 'text/plain' });
            ctx.rawRes.end('raw');
            await next();
        };
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const app = await startTestServer([writeRawThenContinue]);

        const res = await fetch(`${app.url}/v1/ping`);
        const text = await res.text();
        await app.close();

        expect(controller).toHaveBeenCalledOnce();
        expect(res.status).toBe(203); // la première écriture réelle est gardée
        expect(text).toBe('raw');
        expect(errorLog).not.toHaveBeenCalled();
    });

    it('même si le contrôleur plante après une écriture brute, le filet du kernel ne renvoie rien', async () => {
        Router.get('/boom', () => { throw new Error('boom'); });
        const writeRawThenContinue: MiddlewareFn = async (ctx, next) => {
            ctx.rawRes.writeHead(203, { 'content-type': 'text/plain' });
            ctx.rawRes.end('raw');
            await next();
        };
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const app = await startTestServer([writeRawThenContinue]);

        const res = await fetch(`${app.url}/v1/boom`);
        const text = await res.text();
        await app.close();

        expect(res.status).toBe(203);
        expect(text).toBe('raw');
        expect(errorLog).toHaveBeenCalledOnce(); // l'erreur du contrôleur est bien journalisée, mais rien n'est renvoyé
    });
});

describe('kernel — démarrage et arrêt', () => {
    it('refuse de démarrer avec une configuration invalide, en nommant la valeur fautive', async () => {
        const kernel = createKernel(makeTestConfig({ jwtSecret: '' }));

        await expect(kernel.start()).rejects.toThrow("'jwtSecret' cannot be empty");
    });

    it('démarre puis s\'arrête proprement', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const kernel = createKernel(makeTestConfig(), { middlewares: [] });

        await kernel.start();
        await kernel.stop();

        expect(log).toHaveBeenCalledWith(expect.stringContaining('listening on'));
        expect(log).toHaveBeenCalledWith('Server shutdown');
    });

    it('stop() appelle les fonctions de nettoyage onStop (ex : minuteurs du rate limit)', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const cleanup = vi.fn();
        const kernel = createKernel(makeTestConfig(), { onStop: [cleanup] });

        await kernel.start();
        expect(cleanup).not.toHaveBeenCalled();
        await kernel.stop();

        expect(cleanup).toHaveBeenCalledOnce();
    });

    it('stop() sans start() ne fait rien', async () => {
        await expect(createKernel(makeTestConfig()).stop()).resolves.toBeUndefined();
    });

    it('start() ouvre la base de données et stop() la ferme', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const kernel = createKernel(makeTestConfig());

        await kernel.start();
        expect(database.connect).toHaveBeenCalledOnce();
        expect(database.close).not.toHaveBeenCalled();
        await kernel.stop();

        expect(database.close).toHaveBeenCalledOnce();
    });

    it('refuse de démarrer si la base de données est injoignable', async () => {
        database.connect.mockRejectedValue(new Error('connection refused'));
        const kernel = createKernel(makeTestConfig());

        await expect(kernel.start()).rejects.toThrow('connection refused');
        await kernel.stop();

        expect(database.close).not.toHaveBeenCalled();
    });
});

describe('kernel — arrêt forcé et signaux du système', () => {
    const sendSignal = (signal: NodeJS.Signals) => process.listeners(signal).at(-1)?.(signal);

    it('refuse de démarrer si le port est déjà pris ; stop() nettoie quand même', async () => {
        const busy = await startTestServer();
        const cleanup = vi.fn();
        const kernel = createKernel(makeTestConfig({ port: Number(new URL(busy.url).port) }), { onStop: [cleanup] });

        await expect(kernel.start()).rejects.toThrow('EADDRINUSE');
        await expect(kernel.stop()).rejects.toThrow('Server is not running');
        await busy.close();

        expect(cleanup).toHaveBeenCalledOnce();
        expect(database.close).toHaveBeenCalledOnce();
    });

    it('coupe de force une requête encore en cours après 8 secondes', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const free = await startTestServer();
        await free.close();
        const requestReceived = new Promise<void>((resolve) => {
            Router.get('/slow', () => {
                resolve();
                return new Promise<never>(() => {});
            });
        });
        const kernel = createKernel(makeTestConfig({ port: Number(new URL(free.url).port) }));
        await kernel.start();
        const clientError = new Promise<Error>((resolve) => http.get(`${free.url}/v1/slow`).on('error', resolve));
        await requestReceived;

        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const stopping = kernel.stop();
        await vi.advanceTimersByTimeAsync(7999);
        expect(warn).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await stopping;

        expect(warn).toHaveBeenCalledWith('timeout : force close');
        expect((await clientError).message).toBe('socket hang up');
        expect(database.close).toHaveBeenCalledOnce();
    });

    it.each(['SIGTERM', 'SIGINT'] as const)('%s : arrête le serveur, retire les écouteurs et pose le code de sortie 0', async (signal) => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const listenersBefore = process.listenerCount(signal);
        const kernel = createKernel(makeTestConfig());

        await kernel.start();
        expect(process.listenerCount(signal)).toBe(listenersBefore + 1);
        await sendSignal(signal);

        expect(log).toHaveBeenCalledWith(`${signal} : server closing`);
        expect(log).toHaveBeenCalledWith('Server shutdown');
        expect(database.close).toHaveBeenCalledOnce();
        expect(process.listenerCount(signal)).toBe(listenersBefore);
        expect(process.exitCode).toBe(0);
    });

    it('signal reçu mais arrêt en échec : journalise l\'erreur et pose le code de sortie 1', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const closeError = new Error('database close failed');
        database.close.mockRejectedValue(closeError);
        const kernel = createKernel(makeTestConfig());

        await kernel.start();
        await sendSignal('SIGTERM');

        expect(errorLog).toHaveBeenCalledWith(closeError);
        expect(process.exitCode).toBe(1);
    });
});

describe('kernel — valeurs par défaut du contexte', () => {
    it('une route sans version reçoit la version par défaut de la config dans ctx.apiVersion', async () => {
        Router.get('/health', (ctx) => ({ status: 200, body: { version: ctx.apiVersion }, headers: {}, format: 'json' }), { version: false });
        const app = await startTestServer();

        const res = await fetch(`${app.url}/health`);
        await app.close();

        expect(await res.json()).toEqual({ version: 'v1' });
    });

    it('une requête sans méthode ni URL est traitée comme GET /', async () => {
        const controller = vi.fn((_ctx: Context) => ({ status: 200, body: {}, headers: {}, format: 'json' }));
        Router.get('/', controller, { version: false });
        const req = new http.IncomingMessage(new Socket());
        req.url = undefined;
        const res = new http.ServerResponse(req);

        await createRequestHandler(makeTestConfig(), fakeDb)(req, res);

        expect(res.statusCode).toBe(200);
        expect(controller).toHaveBeenCalledWith(expect.objectContaining({ method: 'GET', path: '/' }));
    });
});

describe('kernel — adresse IP du client (ctx.ip)', () => {
    // démarre un serveur avec la config donnée, envoie une requête et renvoie le ctx.ip vu par un middleware
    const ipSeenBy = async (trustProxy: boolean, headers: Record<string, string>): Promise<string> => {
        let seenIp = '';
        const spy: MiddlewareFn = async (ctx, next) => {
            seenIp = ctx.ip;
            await next();
        };
        const server = http.createServer(createRequestHandler(makeTestConfig({ trustProxy }), fakeDb, [spy]));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const address = server.address();
        const port = typeof address === 'object' && address !== null ? address.port : 0;

        await fetch(`http://127.0.0.1:${port}/`, { headers });
        await new Promise<void>((resolve) => server.close(() => resolve()));
        return seenIp;
    };

    it('par défaut, ignore X-Forwarded-For : un client ne peut pas choisir son IP', async () => {
        expect(await ipSeenBy(false, { 'x-forwarded-for': '1.2.3.4' })).toBe('127.0.0.1');
    });

    it('avec trustProxy, lit la dernière valeur de X-Forwarded-For', async () => {
        expect(await ipSeenBy(true, { 'x-forwarded-for': '1.2.3.4, 82.10.1.1' })).toBe('82.10.1.1');
    });
});

describe('kernel — envoi selon la forme du body (objet, Buffer, stream)', () => {
    it('format text : envoie la chaîne avec le bon Content-Type', async () => {
        Router.get('/hello', () => ({ status: 200, body: 'bonjour', headers: {}, format: 'text' }));
        const app = await startTestServer();

        const res = await fetch(`${app.url}/v1/hello`);
        const text = await res.text();
        await app.close();

        expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
        expect(text).toBe('bonjour');
    });

    it('un Buffer est envoyé tel quel (pas de JSON.stringify), avec sa taille en octets', async () => {
        Router.get('/bytes', () => ({ status: 200, body: Buffer.from([1, 2, 3]), headers: { 'Content-Type': 'application/x-test' }, format: 'binary' }));
        const app = await startTestServer();

        const res = await fetch(`${app.url}/v1/bytes`);
        const bytes = Buffer.from(await res.arrayBuffer());
        await app.close();

        expect([...bytes]).toEqual([1, 2, 3]);
        expect(res.headers.get('content-length')).toBe('3');
        expect(res.headers.get('content-type')).toBe('application/x-test'); // celui du contrôleur, sans doublon
    });

    it('un stream est envoyé morceau par morceau, sans Content-Length', async () => {
        Router.get('/stream', () => ({ status: 200, body: Readable.from(['morceau1-', 'morceau2']), headers: {}, format: 'text' }));
        const app = await startTestServer();

        const res = await fetch(`${app.url}/v1/stream`);
        const text = await res.text();
        await app.close();

        expect(text).toBe('morceau1-morceau2');
        expect(res.headers.get('content-length')).toBeNull();
        expect(res.headers.get('transfer-encoding')).toBe('chunked');
    });

    it('un stream qui plante en cours d\'envoi : connexion coupée (pas de fausse réussite) et erreur journalisée', async () => {
        const failing = new Readable({
            read() {
                this.push('début');
                this.destroy(new Error('disk read failed'));
            },
        });
        Router.get('/broken', () => ({ status: 200, body: failing, headers: {}, format: 'text' }));
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const app = await startTestServer();

        await expect(fetch(`${app.url}/v1/broken`).then((res) => res.text())).rejects.toThrow();
        await app.close();

        expect(errorLog).toHaveBeenCalledOnce();
    });

    it('format inconnu : 500 générique', async () => {
        Router.get('/yaml', () => ({ status: 200, body: {}, headers: {}, format: 'yaml' }));
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const app = await startTestServer();

        const res = await fetch(`${app.url}/v1/yaml`);
        await app.close();

        expect(res.status).toBe(500);
        expect(errorLog).toHaveBeenCalledOnce();
    });
});
