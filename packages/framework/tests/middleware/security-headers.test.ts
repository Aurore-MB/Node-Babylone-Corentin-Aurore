import { describe, it, expect } from 'vitest';
import { securityHeaders } from '../../src/middleware/security-headers.ts';
import { errorHandler } from '../../src/middleware/error-handler.ts';
import { compose } from '../../src/middleware/compose.ts';
import type { Context, Response } from '../../src/types.ts';
import { makeFakeCtx, makeTestConfig } from '../helpers/fake-context.ts';

const config = makeTestConfig({
    securityHeaders: { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' },
});

// lance le middleware seul ; `produced` joue le rôle du contrôleur
const run = async (produced: Response | undefined): Promise<Context> => {
    const ctx = makeFakeCtx({ config });
    await securityHeaders()(ctx, async () => {
        ctx.response = produced;
    });
    return ctx;
};

describe('securityHeaders', () => {
    it('ajoute les en-têtes de la config à la réponse', async () => {
        const ctx = await run({ status: 200, body: {}, headers: { 'content-type': 'application/json' }, format: 'json' });

        expect(ctx.response?.headers).toEqual({
            'content-type': 'application/json',
            'x-frame-options': 'DENY',
            'x-content-type-options': 'nosniff',
        });
    });

    it("conserve un en-tête déjà posé par le contrôleur, quelle que soit la casse", async () => {
        const ctx = await run({ status: 200, body: {}, headers: { 'x-frame-options': 'SAMEORIGIN' }, format: 'json' });

        expect(ctx.response?.headers['x-frame-options']).toBe('SAMEORIGIN');
        expect(ctx.response?.headers['x-content-type-options']).toBe('nosniff');
    });

    it('ne plante pas quand aucune réponse n’a été produite', async () => {
        const ctx = await run(undefined);

        expect(ctx.response).toBeUndefined();
    });

    it("placé avant errorHandler, ajoute aussi les en-têtes à une réponse d'erreur 500", async () => {
        const ctx = makeFakeCtx({ config });

        await compose([securityHeaders(), errorHandler({ log: () => undefined })], () => {
            throw new Error('boom');
        })(ctx);

        expect(ctx.response?.status).toBe(500);
        expect(ctx.response?.headers['x-frame-options']).toBe('DENY');
    });
});
