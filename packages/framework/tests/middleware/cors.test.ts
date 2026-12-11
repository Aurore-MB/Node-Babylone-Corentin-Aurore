import { describe, it, expect } from 'vitest';
import { cors } from '../../src/middleware/cors.ts';
import { errorHandler } from '../../src/middleware/error-handler.ts';
import { compose } from '../../src/middleware/compose.ts';
import { HttpError } from '../../src/errors.ts';
import type { Context, Response } from '../../src/types.ts';
import { makeFakeCtx, makeTestConfig } from '../helpers/fake-context.ts';

const ORIGIN = 'http://localhost:5173';
const config = makeTestConfig({ corsEnabled: true, corsOrigins: [ORIGIN] });
const ok: Response = { status: 200, body: {}, headers: { vary: 'Accept-Encoding' }, format: 'json' };

// lance cors seul ; renvoie le ctx et si le "contrôleur" a été appelé
const run = async (overrides: Partial<Context>): Promise<{ ctx: Context; called: boolean }> => {
    const ctx = makeFakeCtx({ config, ...overrides });
    let called = false;
    await cors()(ctx, async () => {
        called = true;
        ctx.response = ok;
    });
    return { ctx, called };
};

describe('cors', () => {
    it("n'ajoute rien si CORS est désactivé ou sans en-tête Origin", async () => {
        const disabled = await run({ config: makeTestConfig(), headers: { origin: ORIGIN } });
        const noOrigin = await run({ headers: {} });

        expect(disabled.ctx.response).toEqual(ok);
        expect(noOrigin.ctx.response).toEqual(ok);
    });

    it("ajoute Allow-Origin et complète Vary pour une origine autorisée", async () => {
        const { ctx } = await run({ headers: { origin: ORIGIN } });

        expect(ctx.response?.headers['access-control-allow-origin']).toBe(ORIGIN);
        expect(ctx.response?.headers['vary']).toBe('Accept-Encoding, Origin');
    });

    it('refuse une origine inconnue en 403, sans appeler la suite', async () => {
        const { ctx, called } = await run({ headers: { origin: 'https://pirate.com' } });

        expect(called).toBe(false);
        expect(ctx.response?.status).toBe(403);
        expect(ctx.response?.body).toEqual({
            error: { status: 403, message: 'Origin not allowed', code: 'CORS_ORIGIN_DENIED' },
        });
    });

    it('répond au preflight en 204, sans appeler la suite', async () => {
        const { ctx, called } = await run({
            method: 'OPTIONS',
            headers: { origin: ORIGIN, 'access-control-request-method': 'DELETE' },
        });

        expect(called).toBe(false);
        expect(ctx.response?.status).toBe(204);
        expect(ctx.response?.headers['access-control-allow-methods']).toContain('DELETE');
        expect(ctx.response?.headers['vary']).toBe('Origin');
    });

    it("placé avant errorHandler, ajoute aussi Allow-Origin à une réponse d'erreur", async () => {
        const ctx = makeFakeCtx({ config, headers: { origin: ORIGIN } });

        await compose([cors(), errorHandler()], () => {
            throw new HttpError(404, 'NOT_FOUND', 'Not found');
        })(ctx);

        expect(ctx.response?.status).toBe(404);
        expect(ctx.response?.headers['access-control-allow-origin']).toBe(ORIGIN);
    });

    it('ne plante pas si aucune réponse n’a été produite', async () => {
        const ctx = makeFakeCtx({ config, headers: { origin: ORIGIN } });
        await cors()(ctx, async () => undefined);

        expect(ctx.response).toBeUndefined();
    });
});
