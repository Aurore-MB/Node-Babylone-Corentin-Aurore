import { describe, it, expect, vi, afterEach } from 'vitest';
import { errorHandler } from '../../src/middleware/error-handler.ts';
import { HttpError } from '../../src/errors.ts';
import { compose } from '../../src/middleware/compose.ts';
import type { MiddlewareFn, Response } from '../../src/types.ts';
import { makeFakeCtx } from '../helpers/fake-context.ts';

const ok: Response = { status: 200, body: { ok: true }, headers: {}, format: 'json' };

const internalBody = { error: { status: 500, message: 'Internal Server Error', code: 'INTERNAL_ERROR' } };

afterEach(() => {
    vi.restoreAllMocks();
});

describe('errorHandler', () => {
    it('laisse passer la réponse quand rien ne plante', async () => {
        const log = vi.fn();
        const ctx = makeFakeCtx();

        await compose([errorHandler({ log })], (c) => { c.response = ok; })(ctx);

        expect(ctx.response).toBe(ok);
        expect(log).not.toHaveBeenCalled();
    });

    it('transforme une HttpError en réponse au format unique, avec ses détails et ses en-têtes', async () => {
        const log = vi.fn();
        const ctx = makeFakeCtx();
        const details = [{ field: 'title', message: 'too short', code: 'MIN_LENGTH' }];

        await compose([errorHandler({ log })], () => {
            throw new HttpError(422, 'VALIDATION_ERROR', 'Invalid body', { details, headers: { 'X-Test': '1' } });
        })(ctx);

        expect(ctx.response).toEqual({
            status: 422,
            body: { error: { status: 422, message: 'Invalid body', code: 'VALIDATION_ERROR', details } },
            headers: { 'X-Test': '1' },
            format: 'json',
        });
        expect(log).not.toHaveBeenCalled(); // une erreur client (4xx) n'est pas un problème serveur
    });

    it('n\'ajoute pas de clé "details" quand l\'HttpError n\'en a pas', async () => {
        const ctx = makeFakeCtx();

        await compose([errorHandler({ log: vi.fn() })], () => {
            throw new HttpError(404, 'NOT_FOUND', 'Journey not found');
        })(ctx);

        expect(ctx.response?.body).toEqual({ error: { status: 404, message: 'Journey not found', code: 'NOT_FOUND' } });
        expect(ctx.response?.headers).toEqual({});
    });

    it('journalise une HttpError 5xx', async () => {
        const log = vi.fn();
        const error = new HttpError(503, 'UNAVAILABLE', 'Service unavailable');

        await compose([errorHandler({ log })], () => { throw error; })(makeFakeCtx());

        expect(log).toHaveBeenCalledWith(error);
    });

    it('ne divulgue jamais le message ni la pile d\'une erreur interne (500 générique)', async () => {
        const log = vi.fn();
        const ctx = makeFakeCtx();
        const dbError = new Error('relation "users" does not exist at /app/db.ts:42');

        await compose([errorHandler({ log })], async () => { throw dbError; })(ctx); // contrôleur ASYNCHRONE qui rejette

        expect(ctx.response?.status).toBe(500);
        expect(ctx.response?.body).toEqual(internalBody);
        expect(JSON.stringify(ctx.response)).not.toContain('relation');
        expect(log).toHaveBeenCalledWith(dbError); // l'erreur réelle reste visible côté serveur
    });

    it('rattrape une exception levée APRÈS next() par un middleware plus interne (§2.5)', async () => {
        const ctx = makeFakeCtx();
        const throwsAfterNext: MiddlewareFn = async (_c, next) => {
            await next();
            throw new Error('boom after next');
        };

        await compose([errorHandler({ log: vi.fn() }), throwsAfterNext], (c) => { c.response = ok; })(ctx);

        // la réponse 200 du contrôleur est remplacée par le 500 : l'erreur n'est pas perdue
        expect(ctx.response?.status).toBe(500);
    });

    it('gère une valeur levée qui n\'est pas une Error, et journalise par défaut avec console.error', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const ctx = makeFakeCtx();

        await compose([errorHandler()], () => {
            throw 'not an Error'; // en JS on peut lever n'importe quoi : c'est pour ça que catch reçoit `unknown`
        })(ctx);

        expect(ctx.response?.body).toEqual(internalBody);
        expect(spy).toHaveBeenCalledWith('not an Error');
    });
});
