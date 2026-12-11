import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { rateLimit, type RateLimiter } from '../../src/middleware/rate-limit.ts';
import { compose } from '../../src/middleware/compose.ts';
import type { Context } from '../../src/types.ts';
import { makeFakeCtx, makeTestConfig } from '../helpers/fake-context.ts';

// les limiteurs créés dans un test, nettoyés après chaque test (isolation)
const created: RateLimiter[] = [];
const makeLimiter = (): RateLimiter => {
    const limiter = rateLimit();
    created.push(limiter);
    return limiter;
};

// un contexte neuf par requête, comme le kernel en crée un par requête
const makeCtx = (ip: string, max: number, windowMs: number): Context =>
    makeFakeCtx({ ip, config: makeTestConfig({ rateLimitMax: max, rateLimitWindowMs: windowMs }) });

// envoie une requête au middleware et dit si elle est passée (next appelé)
const hit = async (limiter: RateLimiter, ip: string, max = 2, windowMs = 1000): Promise<{ ctx: Context; passed: boolean }> => {
    const ctx = makeCtx(ip, max, windowMs);
    const next = vi.fn(async (): Promise<void> => {});
    await limiter.middleware(ctx, next);
    return { ctx, passed: next.mock.calls.length === 1 };
};

beforeEach(() => {
    vi.useFakeTimers(); // setTimeout ET Date.now sont simulés : on avance le temps à la main
    vi.setSystemTime(0);
});

afterEach(() => {
    created.forEach((limiter) => limiter.close());
    created.length = 0;
    vi.useRealTimers();
});

describe('rateLimit', () => {
    it('laisse passer les requêtes sous la limite', async () => {
        const limiter = makeLimiter();

        expect((await hit(limiter, '1.1.1.1')).passed).toBe(true);
        expect((await hit(limiter, '1.1.1.1')).passed).toBe(true);
    });

    it('répond 429 au format d\'erreur unique, sans appeler next, au-delà de la limite', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1');
        await hit(limiter, '1.1.1.1');

        const { ctx, passed } = await hit(limiter, '1.1.1.1');

        expect(passed).toBe(false);
        expect(ctx.response?.status).toBe(429);
        expect(ctx.response?.body).toEqual({
            error: { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Too Many Requests' },
        });
    });

    it('court-circuite la chaîne : le contrôleur ne s\'exécute pas', async () => {
        const limiter = makeLimiter();
        const controller = vi.fn((ctx: Context): void => {
            ctx.response = { status: 200, body: {}, headers: {}, format: 'json' };
        });
        const run = compose([limiter.middleware], controller);

        await run(makeCtx('1.1.1.1', 1, 1000));
        const blocked = makeCtx('1.1.1.1', 1, 1000);
        await run(blocked);

        expect(controller).toHaveBeenCalledTimes(1);
        expect(blocked.response?.status).toBe(429);
    });

    it('indique dans Retry-After le nombre de secondes avant qu\'une place se libère', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1', 2, 10_000); // t = 0 s
        vi.setSystemTime(3000);
        await hit(limiter, '1.1.1.1', 2, 10_000); // t = 3 s
        vi.setSystemTime(4000);

        const { ctx } = await hit(limiter, '1.1.1.1', 2, 10_000); // t = 4 s, bloquée

        // la requête de t = 0 s sort de la fenêtre à t = 10 s → 6 s d'attente
        expect(ctx.response?.headers['Retry-After']).toBe('6');
    });

    it('arrondit Retry-After à la seconde supérieure', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1', 1, 1000);
        vi.setSystemTime(999);

        const { ctx } = await hit(limiter, '1.1.1.1', 1, 1000);

        expect(ctx.response?.headers['Retry-After']).toBe('1'); // 1 ms restante → 1 s, jamais 0
    });

    it('fenêtre GLISSANTE : chaque requête sort du compte exactement windowMs après son arrivée', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1'); // t = 0
        vi.setSystemTime(600);
        await hit(limiter, '1.1.1.1'); // t = 600
        vi.setSystemTime(900);
        expect((await hit(limiter, '1.1.1.1')).passed).toBe(false); // 2 requêtes dans [−100, 900]

        vi.setSystemTime(1000);
        expect((await hit(limiter, '1.1.1.1')).passed).toBe(true); // celle de t = 0 est sortie

        vi.setSystemTime(1100);
        // une fenêtre FIXE (remise à zéro à t = 1000) laisserait passer : ici 600 et 1000 comptent encore
        expect((await hit(limiter, '1.1.1.1')).passed).toBe(false);
    });

    it('compte chaque adresse IP séparément', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1');
        await hit(limiter, '1.1.1.1');

        expect((await hit(limiter, '1.1.1.1')).passed).toBe(false);
        expect((await hit(limiter, '2.2.2.2')).passed).toBe(true);
    });

    it('un seul minuteur par IP, reprogrammé à chaque requête (pas de setInterval)', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1', 5);
        await hit(limiter, '1.1.1.1', 5);
        await hit(limiter, '1.1.1.1', 5);
        expect(vi.getTimerCount()).toBe(1);

        await hit(limiter, '2.2.2.2', 5);
        expect(vi.getTimerCount()).toBe(2);
    });

    it('supprime l\'entrée d\'une IP quand sa dernière requête expire', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1');
        await hit(limiter, '1.1.1.1');

        vi.advanceTimersByTime(1000);

        expect(vi.getTimerCount()).toBe(0); // le minuteur s'est déclenché et n'a rien reprogrammé
        expect((await hit(limiter, '1.1.1.1')).passed).toBe(true);
        expect((await hit(limiter, '1.1.1.1')).passed).toBe(true); // compteur reparti de zéro
    });

    it('une requête refusée ne prolonge pas le blocage', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1', 1, 1000); // t = 0
        vi.setSystemTime(500);
        await hit(limiter, '1.1.1.1', 1, 1000); // refusée, non comptée

        vi.setSystemTime(1000);

        expect((await hit(limiter, '1.1.1.1', 1, 1000)).passed).toBe(true);
    });

    it('close() annule tous les minuteurs et oublie les compteurs', async () => {
        const limiter = makeLimiter();
        await hit(limiter, '1.1.1.1');
        await hit(limiter, '1.1.1.1');
        await hit(limiter, '2.2.2.2');

        limiter.close();

        expect(vi.getTimerCount()).toBe(0);
        expect((await hit(limiter, '1.1.1.1')).passed).toBe(true);
    });

    it('laisse remonter une erreur levée plus loin dans la chaîne', async () => {
        const limiter = makeLimiter();
        const run = compose([limiter.middleware], () => {
            throw new Error('boom');
        });

        await expect(run(makeCtx('1.1.1.1', 2, 1000))).rejects.toThrow('boom');
    });
});
