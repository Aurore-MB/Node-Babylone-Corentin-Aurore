import { describe, it, expect, vi } from 'vitest';
import { compose } from '../../src/middleware/compose.ts';
import type { MiddlewareFn } from '../../src/types.ts';
import { makeFakeCtx } from '../helpers/fake-context.ts';

// fabrique un middleware qui note son passage AVANT et APRÈS next() dans une trace
const tracing = (name: string, trace: string[]): MiddlewareFn => async (_ctx, next) => {
    trace.push(`${name}-avant`);
    await next();
    trace.push(`${name}-après`);
};

describe('compose', () => {
    it("exécute les middlewares en oignon : l'aller dans l'ordre, le retour dans l'ordre inverse", async () => {
        const trace: string[] = [];

        await compose([tracing('a', trace), tracing('b', trace), tracing('c', trace)], () => {
            trace.push('final');
        })(makeFakeCtx());

        expect(trace).toEqual(['a-avant', 'b-avant', 'c-avant', 'final', 'c-après', 'b-après', 'a-après']);
    });

    it('appelle directement l\'étape finale quand il n\'y a aucun middleware', async () => {
        const final = vi.fn();
        const ctx = makeFakeCtx();

        await compose([], final)(ctx);

        expect(final).toHaveBeenCalledOnce();
        expect(final).toHaveBeenCalledWith(ctx);
    });

    it('fait circuler le MÊME objet ctx dans toute la chaîne', async () => {
        const ctx = makeFakeCtx();
        const seen: unknown[] = [];
        const remember: MiddlewareFn = async (c, next) => { seen.push(c); await next(); };

        await compose([remember, remember], (c) => { seen.push(c); })(ctx);

        expect(seen).toEqual([ctx, ctx, ctx]);
        expect(seen.every((c) => c === ctx)).toBe(true);
    });

    it('accepte un middleware synchrone', async () => {
        const trace: string[] = [];
        const sync: MiddlewareFn = (_ctx, next) => { trace.push('sync'); return next(); };

        await compose([sync], () => { trace.push('final'); })(makeFakeCtx());

        expect(trace).toEqual(['sync', 'final']);
    });

    it("court-circuite : un middleware qui n'appelle pas next() empêche la suite de s'exécuter", async () => {
        const final = vi.fn();
        const after = vi.fn<MiddlewareFn>();
        const stop: MiddlewareFn = (ctx) => {
            ctx.response = { status: 401, body: {}, headers: {}, format: 'json' };
        };
        const ctx = makeFakeCtx();

        await compose([stop, after], final)(ctx);

        expect(after).not.toHaveBeenCalled();
        expect(final).not.toHaveBeenCalled();
        expect(ctx.response?.status).toBe(401);
    });

    it("transmet à l'appelant une erreur levée par l'étape finale", async () => {
        const run = compose([tracing('a', [])], () => { throw new Error('boom'); });

        await expect(run(makeFakeCtx())).rejects.toThrow('boom');
    });

    it('une exception levée APRÈS next() est rattrapée par un middleware placé plus haut', async () => {
        let caught: unknown;
        const catcher: MiddlewareFn = async (_ctx, next) => {
            try {
                await next();
            } catch (error: unknown) {
                caught = error;
            }
        };
        const failsAfterNext: MiddlewareFn = async (_ctx, next) => {
            await next();
            throw new Error('après next');
        };

        await compose([catcher, failsAfterNext], () => {})(makeFakeCtx());

        expect(caught).toBeInstanceOf(Error);
        expect(caught instanceof Error ? caught.message : '').toBe('après next');
    });

    it("capture une erreur asynchrone (promesse rejetée) sans la perdre", async () => {
        const asyncFailure: MiddlewareFn = async () => {
            await Promise.resolve();
            throw new Error('async boom');
        };

        await expect(compose([asyncFailure], () => {})(makeFakeCtx())).rejects.toThrow('async boom');
    });

    it('refuse un double appel à next() et ne relance pas la suite', async () => {
        const final = vi.fn();
        const twice: MiddlewareFn = async (_ctx, next) => {
            await next();
            await next();
        };

        await expect(compose([twice], final)(makeFakeCtx())).rejects.toThrow('next() called multiple times in middleware #0');
        expect(final).toHaveBeenCalledOnce();
    });

    it('peut être réutilisée pour plusieurs requêtes (chaque appel est indépendant)', async () => {
        const final = vi.fn();
        const passThrough: MiddlewareFn = (_ctx, next) => next();
        const run = compose([passThrough], final);

        await run(makeFakeCtx());
        await run(makeFakeCtx());

        expect(final).toHaveBeenCalledTimes(2);
    });
});
