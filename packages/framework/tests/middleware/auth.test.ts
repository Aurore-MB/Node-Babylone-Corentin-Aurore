import { describe, it, expect } from 'vitest';
import { authenticate, requireRole } from '../../src/middleware/auth.ts';
import { signToken } from '../../src/auth/jwt.ts';
import type { Context, MiddlewareFn } from '../../src/types.ts';
import { makeFakeCtx, makeTestConfig } from '../helpers/fake-context.ts';

const config = makeTestConfig();
const user = { id: '42', role: 'user' };
const bearer = `Bearer ${signToken(user, config)}`;

// lance le middleware seul ; renvoie le ctx et si la suite a été appelée
const run = async (middleware: MiddlewareFn, overrides: Partial<Context>): Promise<{ ctx: Context; called: boolean }> => {
    const ctx = makeFakeCtx({ config, ...overrides });
    let called = false;
    await middleware(ctx, async () => {
        called = true;
    });
    return { ctx, called };
};

describe('authenticate', () => {
    it('remplit ctx.user avec un jeton valide puis poursuit', async () => {
        const { ctx, called } = await run(authenticate(), { headers: { authorization: bearer } });

        expect(ctx.user).toEqual(user);
        expect(called).toBe(true);
    });

    it('refuse en 401 une requête sans jeton, sans poursuivre', async () => {
        let called = false;
        const ctx = makeFakeCtx({ config, headers: {} });

        await expect(authenticate()(ctx, async () => { called = true; })).rejects.toMatchObject({ status: 401, headers: { 'www-authenticate': 'Bearer' } });
        expect(called).toBe(false);
    });

    it('mode optional : sans jeton, la requête passe en anonyme', async () => {
        const { ctx, called } = await run(authenticate({ optional: true }), { headers: {} });

        expect(ctx.user).toBeUndefined();
        expect(called).toBe(true);
    });

    it('refuse un jeton invalide ou un en-tête mal formé, même en mode optional', async () => {
        const optional = authenticate({ optional: true });

        await expect(run(optional, { headers: { authorization: 'Bearer abc.def.ghi' } })).rejects.toMatchObject({ status: 401 });
        await expect(run(optional, { headers: { authorization: 'Basic dXNlcjpwd2Q=' } })).rejects.toMatchObject({ status: 401 });
        await expect(run(optional, { headers: { authorization: [bearer, bearer] } })).rejects.toMatchObject({ status: 401 });
    });
});

describe('requireRole', () => {
    it('401 sans utilisateur, 403 si rôle insuffisant, poursuit si autorisé', async () => {
        await expect(run(requireRole('admin'), {})).rejects.toMatchObject({ status: 401 });
        await expect(run(requireRole('admin'), { user })).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

        const { called } = await run(requireRole('admin', 'user'), { user });
        expect(called).toBe(true);
    });
});
