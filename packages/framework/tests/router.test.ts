import { describe, it, expect, beforeEach } from 'vitest';
import { Router } from '../src/router.ts';
import type { Controller, MiddlewareFn } from '../src/types.ts';

const controller: Controller = () => ({ status: 200, body: {}, headers: {}, format: 'json' });
const mwA: MiddlewareFn = (_ctx, next) => next();
const mwB: MiddlewareFn = (_ctx, next) => next();

beforeEach(() => {
    Router.clear(); // registre global : remis à zéro avant chaque test
});

describe('Router — nom et middlewares de route', () => {
    it("renvoie le nom et les middlewares d'une route statique", () => {
        Router.get('/journeys', controller, { name: 'journeys.index', middlewares: [mwA, mwB] });

        const match = Router.resolve('GET', '/v1/journeys', 'v1');

        expect(match.kind).toBe('found');
        if (match.kind === 'found') {
            expect(match.name).toBe('journeys.index');
            expect(match.middlewares).toEqual([mwA, mwB]); // même ordre que la déclaration
        }
    });

    it("renvoie le nom et les middlewares d'une route dynamique", () => {
        Router.get('/journeys/{id}', controller, { name: 'journeys.show', middlewares: [mwA] });

        const match = Router.resolve('GET', '/v1/journeys/7', 'v1');

        expect(match.kind).toBe('found');
        if (match.kind === 'found') {
            expect(match.name).toBe('journeys.show');
            expect(match.middlewares).toEqual([mwA]);
            expect(match.params).toEqual({ id: '7' });
        }
    });

    it('une route sans options a un nom undefined et zéro middleware', () => {
        Router.get('/ping', controller);
        Router.get('/users/{id}', controller);

        const staticMatch = Router.resolve('GET', '/v1/ping', 'v1');
        const dynamicMatch = Router.resolve('GET', '/v1/users/1', 'v1');

        for (const match of [staticMatch, dynamicMatch]) {
            expect(match.kind).toBe('found');
            if (match.kind === 'found') {
                expect(match.name).toBeUndefined();
                expect(match.middlewares).toEqual([]);
            }
        }
    });

    it('refuse un nom déjà utilisé dans la même version, au démarrage (pas d\'écrasement silencieux)', () => {
        Router.get('/journeys', controller, { name: 'journeys.index' });

        expect(() => Router.get('/journeys/{id}', controller, { name: 'journeys.index' }))
            .toThrow('Route name "journeys.index" already exists (default version).');
        expect(() => Router.post('/other', controller, { name: 'journeys.index' }))
            .toThrow('Route name "journeys.index" already exists (default version).');
    });

    it('le refus du nom en double ne range PAS la route', () => {
        Router.get('/a', controller, { name: 'dup' });

        expect(() => Router.get('/b', controller, { name: 'dup' })).toThrow();
        expect(Router.resolve('GET', '/v1/b', 'v1').kind).toBe('not-found');
    });

    it('autorise le même nom dans deux versions différentes (v1 et v2 coexistent)', () => {
        Router.get('/journeys', controller, { name: 'journeys.index', version: 'v1' });

        expect(() => Router.get('/journeys', controller, { name: 'journeys.index', version: 'v2' })).not.toThrow();
    });

    it('refuse un nom vide', () => {
        expect(() => Router.get('/ping', controller, { name: '  ' })).toThrow('Route GET /ping: name cannot be empty');
    });

    it('Router.clear() oublie aussi les noms', () => {
        Router.get('/ping', controller, { name: 'ping' });
        Router.clear();

        expect(() => Router.get('/ping', controller, { name: 'ping' })).not.toThrow();
    });
});

describe('Router.group — groupes de routes (§2.3)', () => {
    // petit utilitaire : résout une route et renvoie le match "found" (ou échoue clairement)
    const resolveFound = (method: string, path: string) => {
        const match = Router.resolve(method, path, 'v1');
        if (match.kind !== 'found') {
            throw new Error(`expected ${method} ${path} to be found, got ${match.kind}`);
        }
        return match;
    };

    it('applique le préfixe de chemin, le préfixe de nom et les middlewares du groupe', () => {
        Router.group({ prefix: '/journeys', name: 'journeys.', middlewares: [mwA] }, () => {
            Router.get('/{id}', controller, { name: 'show', middlewares: [mwB] });
        });

        const match = resolveFound('GET', '/v1/journeys/7');

        expect(match.name).toBe('journeys.show');
        expect(match.params).toEqual({ id: '7' });
        expect(match.middlewares).toEqual([mwA, mwB]); // groupe AVANT route
    });

    it('"/" dans un groupe désigne la racine du groupe', () => {
        Router.group({ prefix: '/journeys', name: 'journeys.' }, () => {
            Router.get('/', controller, { name: 'index' });
        });

        expect(resolveFound('GET', '/v1/journeys').name).toBe('journeys.index');
    });

    it('imbrique les groupes : préfixes concaténés, middlewares du plus externe au plus interne', () => {
        const mwC: MiddlewareFn = (_ctx, next) => next();
        Router.group({ prefix: '/journeys', name: 'journeys.', middlewares: [mwA] }, () => {
            Router.group({ prefix: '/{journeyId}/steps', name: 'steps.', middlewares: [mwB] }, () => {
                Router.patch('/{stepId}/position', controller, { name: 'move', middlewares: [mwC] });
            });
        });

        const match = resolveFound('PATCH', '/v1/journeys/3/steps/9/position');

        expect(match.name).toBe('journeys.steps.move');
        expect(match.params).toEqual({ journeyId: '3', stepId: '9' });
        expect(match.middlewares).toEqual([mwA, mwB, mwC]);
    });

    it('un groupe sans préfixe sert seulement à partager des middlewares (ex : niveau d\'accès)', () => {
        Router.group({ middlewares: [mwA] }, () => {
            Router.get('/me', controller, { name: 'me' });
        });

        const match = resolveFound('GET', '/v1/me');
        expect(match.name).toBe('me');
        expect(match.middlewares).toEqual([mwA]);
    });

    it('une route sans nom reste sans nom, même dans un groupe nommé', () => {
        Router.group({ prefix: '/journeys', name: 'journeys.' }, () => {
            Router.get('/', controller);
        });

        expect(resolveFound('GET', '/v1/journeys').name).toBeUndefined();
    });

    it('le groupe fixe la version de ses routes ; une route peut la remplacer', () => {
        Router.group({ version: 'v2', prefix: '/journeys' }, () => {
            Router.get('/', controller, { name: 'v2.index' });
            Router.get('/legacy', controller, { name: 'legacy', version: 'v1' });
        });

        expect(Router.resolve('GET', '/v2/journeys', 'v1').kind).toBe('found');
        expect(Router.resolve('GET', '/v1/journeys', 'v1').kind).toBe('not-found');
        expect(Router.resolve('GET', '/v1/journeys/legacy', 'v1').kind).toBe('found');
    });

    it('un groupe interne hérite de la version du groupe externe', () => {
        Router.group({ version: false }, () => {
            Router.group({ prefix: '/internal' }, () => {
                Router.get('/health', controller);
            });
        });

        expect(Router.resolve('GET', '/internal/health', 'v1').kind).toBe('found');
    });

    it('les routes déclarées APRÈS le groupe ne reçoivent plus ses préfixes ni ses middlewares', () => {
        Router.group({ prefix: '/admin', name: 'admin.', middlewares: [mwA] }, () => {
            Router.get('/stats', controller, { name: 'stats' });
        });
        Router.get('/stats', controller, { name: 'stats' });

        const match = resolveFound('GET', '/v1/stats');
        expect(match.name).toBe('stats');
        expect(match.middlewares).toEqual([]);
    });

    it('referme le groupe même si une déclaration à l\'intérieur lève une erreur', () => {
        expect(() => Router.group({ prefix: '/broken', middlewares: [mwA] }, () => {
            Router.get('no-slash', controller);
        })).toThrow('Route no-slash must start with "/"');

        Router.get('/after', controller);
        expect(resolveFound('GET', '/v1/after').middlewares).toEqual([]);
    });

    it('refuse un nom calculé déjà utilisé, en citant le nom final', () => {
        Router.get('/journeys', controller, { name: 'journeys.index' });

        expect(() => Router.group({ prefix: '/trips', name: 'journeys.' }, () => {
            Router.get('/', controller, { name: 'index' });
        })).toThrow('Route name "journeys.index" already exists (default version).');
    });

    it('refuse un préfixe mal formé', () => {
        expect(() => Router.group({ prefix: 'journeys' }, () => {})).toThrow('Group prefix "journeys" must start with "/" and must not end with "/"');
        expect(() => Router.group({ prefix: '/journeys/' }, () => {})).toThrow('must not end with "/"');
    });

    it('refuse un préfixe de nom vide et une version invalide', () => {
        expect(() => Router.group({ prefix: '/a', name: ' ' }, () => {})).toThrow('Group "/a": name prefix cannot be empty');
        expect(() => Router.group({ prefix: '/a', version: 'version1' }, () => {})).toThrow('Group "/a": invalid version "version1"');
    });

    it('refuse une fonction de déclaration asynchrone (ses routes sortiraient du groupe)', async () => {
        const asyncRoutes = async (): Promise<void> => {};

        expect(() => Router.group({ prefix: '/a' }, asyncRoutes)).toThrow('the routes callback must be synchronous');
    });

    it('Router.clear() referme aussi un groupe resté ouvert', () => {
        Router.group({ prefix: '/outer', middlewares: [mwA] }, () => {
            Router.clear(); // cas extrême : vidage pendant une déclaration
            Router.get('/x', controller);
        });

        expect(resolveFound('GET', '/v1/x').middlewares).toEqual([]);
    });
});
