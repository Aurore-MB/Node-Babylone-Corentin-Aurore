import { describe, it, expect, vi, afterEach } from 'vitest';
import { logger, formatLogLine } from '../src/middleware/logger.ts';
import { compose } from '../src/middleware/compose.ts';
import type { MiddlewareFn, Response } from '../src/types.ts';
import { makeFakeCtx, makeTestConfig } from './helpers/fake-context.ts';

const ok: Response = { status: 200, body: {}, headers: {}, format: 'json' };

// fausse horloge : renvoie les valeurs données, dans l'ordre
const fakeClock = (...values: number[]): (() => number) => {
    const fn = vi.fn<() => number>();
    values.forEach((value) => fn.mockReturnValueOnce(value));
    return fn;
};

afterEach(() => {
    vi.restoreAllMocks();
});

describe('formatLogLine', () => {
    it('contient les 6 informations exigées : méthode+URL, statut, durée, IP, route, user-agent', () => {
        const ctx = makeFakeCtx({ routeName: 'journeys.index', ip: '10.0.0.1' });

        const line = formatLogLine(ctx, 200, 4.25);

        expect(line).toBe('GET /v1/journeys?page=2 200 4.3ms ip=10.0.0.1 route=journeys.index ua="vitest-agent"');
    });

    it('affiche "-" quand la route n\'a pas de nom (ex : 404)', () => {
        expect(formatLogLine(makeFakeCtx(), 404, 1)).toContain('route=-');
    });

    it('affiche "-" quand il n\'y a pas de user-agent', () => {
        expect(formatLogLine(makeFakeCtx({ headers: {} }), 200, 1)).toContain('ua="-"');
    });

    it('accepte un user-agent sous forme de tableau', () => {
        const ctx = makeFakeCtx({ headers: { 'user-agent': ['agent-a', 'agent-b'] } });

        expect(formatLogLine(ctx, 200, 1)).toContain('ua="agent-a, agent-b"');
    });

    it('échappe le user-agent pour empêcher de fabriquer de fausses lignes de log', () => {
        const ctx = makeFakeCtx({ headers: { 'user-agent': 'evil"\nGET /admin 200' } });

        const line = formatLogLine(ctx, 200, 1);

        expect(line).not.toContain('\n');
        expect(line).toContain('ua="evil\\"\\nGET /admin 200"');
    });

    it('ne logge ni le corps ni le jeton', () => {
        const ctx = makeFakeCtx({
            body: { password: 'super-secret' },
            headers: { authorization: 'Bearer my-token', 'user-agent': 'x' },
        });

        const line = formatLogLine(ctx, 200, 1);

        expect(line).not.toContain('super-secret');
        expect(line).not.toContain('my-token');
    });
});

describe('logger middleware', () => {
    it('écrit une ligne APRÈS la requête, avec le statut et la durée mesurée', async () => {
        const lines: string[] = [];
        const ctx = makeFakeCtx();
        const mw = logger({ write: (line) => lines.push(line), now: fakeClock(10, 25) });

        await compose([mw], (c) => { c.response = ok; })(ctx);

        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain(' 200 ');
        expect(lines[0]).toContain('15.0ms');
    });

    it("n'écrit rien AVANT next() : la ligne arrive une fois la suite terminée", async () => {
        const lines: string[] = [];
        const mw = logger({ write: (line) => lines.push(line), now: fakeClock(0, 0) });
        let linesDuringController = -1;

        await compose([mw], (c) => {
            linesDuringController = lines.length;
            c.response = ok;
        })(makeFakeCtx());

        expect(linesDuringController).toBe(0);
        expect(lines).toHaveLength(1);
    });

    it('logge le statut posé par un middleware intérieur qui court-circuite (ex : 401)', async () => {
        const lines: string[] = [];
        const deny: MiddlewareFn = (ctx) => {
            ctx.response = { status: 401, body: {}, headers: {}, format: 'json' };
        };
        const final = vi.fn();

        await compose([logger({ write: (l) => lines.push(l), now: fakeClock(0, 1) }), deny], final)(makeFakeCtx());

        expect(final).not.toHaveBeenCalled();
        expect(lines[0]).toContain(' 401 ');
    });

    it('écrit quand même une ligne (statut 500) si une exception le traverse, puis relance l\'erreur', async () => {
        const lines: string[] = [];
        const mw = logger({ write: (l) => lines.push(l), now: fakeClock(0, 3) });
        const ctx = makeFakeCtx();

        const run = compose([mw], (c) => {
            c.response = ok; // même si une réponse avait été posée, le kernel enverra 500
            throw new Error('controller crashed');
        });

        await expect(run(ctx)).rejects.toThrow('controller crashed');
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain(' 500 ');
    });

    it('affiche "-" comme statut si aucune réponse n\'a été produite', async () => {
        const lines: string[] = [];

        await compose([logger({ write: (l) => lines.push(l), now: fakeClock(0, 0) })], () => {})(makeFakeCtx());

        expect(lines[0]).toContain('GET /v1/journeys?page=2 - ');
    });

    it('voit le nom de la route rempli APRÈS lui (même objet ctx)', async () => {
        const lines: string[] = [];

        await compose([logger({ write: (l) => lines.push(l), now: fakeClock(0, 0) })], (c) => {
            c.routeName = 'journeys.index'; // c'est ce que fera le kernel après le routage
            c.response = ok;
        })(makeFakeCtx());

        expect(lines[0]).toContain('route=journeys.index');
    });

    it("n'écrit rien quand loggerEnabled vaut false, mais laisse passer la requête", async () => {
        const lines: string[] = [];
        const final = vi.fn();
        const ctx = makeFakeCtx({ config: makeTestConfig({ loggerEnabled: false }) });

        await compose([logger({ write: (l) => lines.push(l) })], final)(ctx);

        expect(final).toHaveBeenCalledOnce();
        expect(lines).toEqual([]);
    });

    it("laisse remonter une erreur quand il est désactivé", async () => {
        const ctx = makeFakeCtx({ config: makeTestConfig({ loggerEnabled: false }) });

        await expect(compose([logger()], () => { throw new Error('boom'); })(ctx)).rejects.toThrow('boom');
    });

    it('utilise console.log et performance.now par défaut', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const clock = vi.spyOn(performance, 'now');

        await compose([logger()], (c) => { c.response = ok; })(makeFakeCtx());

        expect(clock).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenCalledOnce();
        expect(log.mock.calls[0]?.[0]).toContain('GET /v1/journeys?page=2 200');
    });
});
