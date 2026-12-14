import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import { Readable } from 'node:stream';
import { gunzipSync, inflateSync } from 'node:zlib';
import { compression, negotiateEncoding, isCompressible } from '../../src/middleware/compression.ts';
import { createRequestHandler } from '../../src/kernel.ts';
import { Router } from '../../src/router.ts';
import { verifyConfig } from '../../src/validate-config.ts';
import { getHeader } from '../../src/headers.ts';
import type { AppConfig, Context, MiddlewareFn, Response } from '../../src/types.ts';
import { fakeDb, makeFakeCtx, makeTestConfig } from '../helpers/fake-context.ts';

// JSON très répétitif (comme une vraie liste de carnets), bien au-dessus du seuil de 1024 octets
const bigBody = { journeys: Array.from({ length: 100 }, (_, id) => ({ id, title: 'Carnet de voyage', visibility: 'public' })) };
const bigText = 'ligne de journal répétitive\n'.repeat(200);

const json = (body: unknown, headers: Record<string, string> = {}): Response => ({ status: 200, body, headers, format: 'json' });

// lance le middleware sur un faux contexte : `produced` joue le rôle du contrôleur (la réponse posée par la suite de la chaîne)
const run = async (produced: Response | undefined, acceptEncoding?: string, config: Partial<AppConfig> = {}): Promise<Context> => {
    const ctx = makeFakeCtx({
        headers: acceptEncoding === undefined ? {} : { 'accept-encoding': acceptEncoding },
        config: makeTestConfig(config),
    });
    await compression()(ctx, async () => {
        ctx.response = produced;
    });
    return ctx;
};

const readAll = async (stream: NodeJS.ReadableStream): Promise<Buffer> => {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
};

// extrait le body en Buffer, ou échoue clairement (pas de conversion forcée)
const bytesOf = (ctx: Context): Buffer => {
    const body = ctx.response?.body;
    if (!Buffer.isBuffer(body)) {
        throw new Error('body is not a Buffer');
    }
    return body;
};
const streamOf = (ctx: Context): Readable => {
    const body = ctx.response?.body;
    if (!(body instanceof Readable)) {
        throw new Error('body is not a stream');
    }
    return body;
};

describe('negotiateEncoding — lecture de Accept-Encoding', () => {
    it.each([
        [undefined, undefined], // pas d'en-tête : le client ne sait peut-être pas décompresser
        ['gzip, deflate, br', 'gzip'], // à égalité, gzip est préféré
        ['GZIP', 'gzip'], // insensible à la casse
        ['gzip;q=0, deflate', 'deflate'], // q=0 = refus
        ['deflate;q=1, gzip;q=0.5', 'deflate'], // le poids le plus haut gagne
        ['gzip;q=0.5, deflate;q=0.8', 'deflate'],
        ['*', 'gzip'], // « n'importe lequel »
        ['*;q=0', undefined],
        ['deflate;q=0, *', 'gzip'], // un algorithme cité garde son poids, les autres prennent celui de *
        ['br', undefined], // aucun de nos algorithmes
        ['identity', undefined],
        ['gzip;q=abc', undefined], // poids illisible : refusé par prudence
        ['gzip; level=1', 'gzip'], // un paramètre autre que q ne change rien
        ['', undefined],
    ])('%j → %j', (header, expected) => {
        expect(negotiateEncoding(header)).toBe(expected);
    });

    it('accepte aussi un tableau de valeurs', () => {
        expect(negotiateEncoding(['br', 'deflate'])).toBe('deflate');
    });
});

describe('isCompressible — types qui valent la peine', () => {
    it.each([
        ['application/json; charset=utf-8', true],
        ['application/problem+json', true],
        ['text/html', true],
        ['text/csv', true],
        ['application/xml', true],
        ['image/svg+xml', true],
        ['application/javascript', true],
        ['text/event-stream', false], // SSE : la compression retarderait les événements
        ['image/png', false], // déjà compressé : grossirait
        ['application/zip', false],
        ['application/octet-stream', false], // inconnu : on ne prend pas le risque
    ])('%s → %s', (contentType, expected) => {
        expect(isCompressible(contentType)).toBe(expected);
    });
});

describe('compression — corps en mémoire', () => {
    it('gzip : compresse un gros JSON, pose Content-Encoding et Vary, et l\'aller-retour redonne le JSON', async () => {
        const ctx = await run(json(bigBody), 'gzip, deflate');
        const body = bytesOf(ctx);

        expect(ctx.response?.headers).toEqual({
            vary: 'Accept-Encoding',
            'content-type': 'application/json; charset=utf-8',
            'content-encoding': 'gzip',
        });
        expect(body.length).toBeLessThan(Buffer.byteLength(JSON.stringify(bigBody))); // ça a vraiment réduit
        expect(JSON.parse(gunzipSync(body).toString())).toEqual(bigBody);
    });

    it('deflate quand le client ne veut que deflate', async () => {
        const ctx = await run(json(bigBody), 'deflate');

        expect(ctx.response?.headers['content-encoding']).toBe('deflate');
        expect(JSON.parse(inflateSync(bytesOf(ctx)).toString())).toEqual(bigBody);
    });

    it('sous le seuil : pas compressé, mais Vary posé et body déjà sérialisé (le kernel ne refait pas le travail)', async () => {
        const ctx = await run(json({ ok: true }), 'gzip');

        expect(ctx.response?.headers).toEqual({ vary: 'Accept-Encoding', 'content-type': 'application/json; charset=utf-8' });
        expect(bytesOf(ctx).toString()).toBe('{"ok":true}');
    });

    it('seuil configurable : à 0, même une petite réponse est compressée', async () => {
        const ctx = await run(json({ ok: true }), 'gzip', { compressionThreshold: 0 });

        expect(ctx.response?.headers['content-encoding']).toBe('gzip');
    });

    it('client sans Accept-Encoding : réponse en clair, body intact, mais Vary toujours posé', async () => {
        const ctx = await run(json(bigBody));

        expect(ctx.response?.body).toBe(bigBody);
        expect(ctx.response?.headers).toEqual({ vary: 'Accept-Encoding' });
    });

    it('type déjà compressé (image) : pas recompressé', async () => {
        const png = Buffer.alloc(5000, 1);
        const ctx = await run({ status: 200, body: png, headers: { 'Content-Type': 'image/png' }, format: 'binary' }, 'gzip');

        expect(bytesOf(ctx)).toBe(png);
        expect(ctx.response?.headers).toEqual({ vary: 'Accept-Encoding', 'content-type': 'image/png' });
    });

    it('le Content-Type du contrôleur l\'emporte sur celui du format, sans doublon de casse', async () => {
        const ctx = await run({ status: 200, body: bigText, headers: { 'Content-Type': 'text/csv' }, format: 'text' }, 'gzip');

        expect(ctx.response?.headers).toEqual({ vary: 'Accept-Encoding', 'content-type': 'text/csv', 'content-encoding': 'gzip' });
        expect(gunzipSync(bytesOf(ctx)).toString()).toBe(bigText);
    });
});

describe('compression — cas où le middleware ne touche à rien', () => {
    it('désactivé dans la config', async () => {
        const response = json(bigBody);
        const ctx = await run(response, 'gzip', { compressionEnabled: false });

        expect(ctx.response).toBe(response);
    });

    it('aucune réponse produite', async () => {
        expect((await run(undefined, 'gzip')).response).toBeUndefined();
    });

    it.each([204, 304])('statut %i (jamais de corps)', async (status) => {
        const response: Response = { status, body: undefined, headers: {}, format: 'json' };

        expect((await run(response, 'gzip')).response).toBe(response);
    });

    it('réponse déjà compressée (Content-Encoding présent)', async () => {
        const response = json(Buffer.from('déjà gzip'), { 'Content-Encoding': 'gzip' });

        expect((await run(response, 'gzip')).response).toBe(response);
    });
});

describe('compression — en-tête Vary déjà présent', () => {
    it.each([
        ['Origin', 'Origin, Accept-Encoding'], // posé par le CORS : on complète, on n'écrase pas
        ['Origin, accept-encoding', 'Origin, accept-encoding'], // déjà là : pas de doublon
        ['*', '*'], // « dépend de tout » : rien à ajouter
        [' ', 'Accept-Encoding'], // vide : on le remplace
    ])('Vary: %j → %j', async (existing, expected) => {
        const ctx = await run(json({}, { Vary: existing }));

        expect(getHeader(ctx.response?.headers ?? {}, 'vary')).toBe(expected); // en HTTP la casse du nom ne compte pas
        expect(Object.keys(ctx.response?.headers ?? {})).toHaveLength(1); // et jamais deux en-têtes Vary
    });
});

describe('compression — corps en flux (stream)', () => {
    it('branche un compresseur sur le flux et retire le Content-Length (devenu faux)', async () => {
        const source = Readable.from([bigText.slice(0, 1000), bigText.slice(1000)]);
        const ctx = await run({ status: 200, body: source, headers: { 'content-length': String(Buffer.byteLength(bigText)) }, format: 'text' }, 'gzip');

        expect(ctx.response?.headers).toEqual({ vary: 'Accept-Encoding', 'content-type': 'text/plain; charset=utf-8', 'content-encoding': 'gzip' });
        expect(gunzipSync(await readAll(streamOf(ctx))).toString()).toBe(bigText);
    });

    it('deflate : le flux est compressé avec l\'algorithme choisi par le client', async () => {
        const ctx = await run({ status: 200, body: Readable.from([bigText]), headers: {}, format: 'text' }, 'deflate');

        expect(ctx.response?.headers['content-encoding']).toBe('deflate');
        expect(inflateSync(await readAll(streamOf(ctx))).toString()).toBe(bigText);
    });

    it('Content-Length annoncé sous le seuil : flux laissé tel quel', async () => {
        const source = Readable.from(['petit']);
        const ctx = await run({ status: 200, body: source, headers: { 'content-length': '5' }, format: 'text' }, 'gzip');

        expect(ctx.response?.body).toBe(source);
        expect(ctx.response?.headers['content-encoding']).toBeUndefined();
    });

    it('flux d\'un type non compressible (SSE, fichier binaire) : laissé tel quel', async () => {
        const sse = Readable.from(['data: hello\n\n']);
        const file = Readable.from([Buffer.alloc(5000)]);

        expect((await run({ status: 200, body: sse, headers: { 'content-type': 'text/event-stream' }, format: 'text' }, 'gzip')).response?.body).toBe(sse);
        expect((await run({ status: 200, body: file, headers: {}, format: 'file' }, 'gzip')).response?.body).toBe(file);
    });

    it('une erreur de la source arrive jusqu\'au compresseur (elle n\'est pas avalée)', async () => {
        const source = new Readable({
            read() {
                this.destroy(new Error('disk read failed'));
            },
        });
        const ctx = await run({ status: 200, body: source, headers: {}, format: 'text' }, 'gzip');

        await expect(readAll(streamOf(ctx))).rejects.toThrow('disk read failed');
    });
});

describe('compression — erreurs', () => {
    it('un format inconnu lève une erreur (rattrapée ensuite par l\'errorHandler)', async () => {
        await expect(run({ status: 200, body: {}, headers: {}, format: 'yaml' }, 'gzip')).rejects.toThrow('Unknown response format "yaml"');
    });

    it('la config refuse un seuil négatif ou non entier, en le nommant', () => {
        expect(verifyConfig(makeTestConfig({ compressionThreshold: -1 }))).toContain("'compressionThreshold' must be a non-negative integer");
        expect(verifyConfig(makeTestConfig({ compressionThreshold: 1.5 }))).toContain("'compressionThreshold' must be a non-negative integer");
        expect(verifyConfig(makeTestConfig({ compressionThreshold: 0 }))).toEqual([]);
    });
});

describe('compression — de bout en bout avec le kernel (vrai serveur HTTP)', () => {
    // requête brute avec node:http : contrairement à fetch, elle ne décompresse PAS en silence,
    // on voit donc les vrais octets qui ont voyagé
    const rawGet = (url: string, headers: Record<string, string>) => new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
        http.get(url, { headers }, (res) => {
            readAll(res).then((body) => resolve({ headers: res.headers, body }), reject);
        }).on('error', reject);
    });

    const startServer = async (middlewares: readonly MiddlewareFn[]) => {
        const server = http.createServer(createRequestHandler(makeTestConfig(), fakeDb, middlewares));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const address = server.address();
        const port = typeof address === 'object' && address !== null ? address.port : 0;
        return {
            url: `http://127.0.0.1:${port}`,
            close: () => new Promise<void>((resolve) => server.close(() => resolve())),
        };
    };

    beforeEach(() => {
        Router.clear();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('JSON : Content-Length = taille COMPRESSÉE, et les octets reçus se décompressent en JSON d\'origine', async () => {
        Router.get('/journeys', () => json(bigBody));
        const app = await startServer([compression()]);

        const res = await rawGet(`${app.url}/v1/journeys`, { 'accept-encoding': 'gzip' });
        await app.close();

        expect(res.headers['content-encoding']).toBe('gzip');
        expect(res.headers.vary).toBe('Accept-Encoding');
        expect(Number(res.headers['content-length'])).toBe(res.body.length);
        expect(JSON.parse(gunzipSync(res.body).toString())).toEqual(bigBody);
    });

    it('stream : envoyé en chunked (sans Content-Length), compressé morceau par morceau', async () => {
        Router.get('/export', () => ({ status: 200, body: Readable.from([bigText]), headers: {}, format: 'text' }));
        const app = await startServer([compression()]);

        const res = await rawGet(`${app.url}/v1/export`, { 'accept-encoding': 'gzip' });
        await app.close();

        expect(res.headers['transfer-encoding']).toBe('chunked');
        expect(res.headers['content-length']).toBeUndefined();
        expect(gunzipSync(res.body).toString()).toBe(bigText);
    });

    it('fetch décompresse en silence : le body lu est le JSON d\'origine, mais l\'en-tête reste visible', async () => {
        Router.get('/journeys', () => json(bigBody));
        const app = await startServer([compression()]);

        const res = await fetch(`${app.url}/v1/journeys`, { headers: { 'accept-encoding': 'gzip' } });
        const body: unknown = await res.json();
        await app.close();

        expect(res.headers.get('content-encoding')).toBe('gzip');
        expect(body).toEqual(bigBody);
    });
});
