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
            .toThrow('Route name journeys.index already exists (default version).');
        expect(() => Router.post('/other', controller, { name: 'journeys.index' }))
            .toThrow('Route name journeys.index already exists (default version).');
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
        })).toThrow('Route name journeys.index already exists (default version).');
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

describe('Router — déclaration et recherche des routes', () => {
    it('la route "/" répond à la racine de sa version', () => {
        Router.get('/', controller, { name: 'home' });

        expect(Router.resolve('GET', '/v1', 'v1')).toMatchObject({ kind: 'found', name: 'home', version: 'v1' });
        expect(Router.resolve('GET', '/v1/', 'v1')).toMatchObject({ kind: 'found', name: 'home' });
        expect(Router.resolve('GET', '/', 'v1').kind).toBe('not-found');
    });

    it.each([
        [undefined, 'default version'],
        ['v2', 'v2'],
        [false, 'no version'],
    ] as const)('refuse une route statique ou dynamique déjà déclarée (version : %s)', (version, label) => {
        Router.get('/ping', controller, { version });
        Router.get('/users/{id}', controller, { version });

        expect(() => Router.get('/ping', controller, { version })).toThrow(`Route GET /ping already exists (${label}).`);
        expect(() => Router.get('/users/{userId}', controller, { version })).toThrow(`Route GET /users/{userId} already exists (${label}).`);
        expect(() => Router.post('/ping', controller, { version })).not.toThrow();
    });

    it('refuse une version de route mal formée', () => {
        expect(() => Router.get('/ping', controller, { version: '2' })).toThrow('Route GET /ping: invalid version "2" (expected v1, v2...)');
    });

    it('405 sur une route dynamique : liste les méthodes autorisées, triées', () => {
        Router.put('/users/{id}', controller);
        Router.get('/users/{id}', controller);

        expect(Router.resolve('DELETE', '/v1/users/7', 'v1')).toEqual({ kind: 'method-not-allowed', allowed: ['GET', 'PUT'] });
    });

    it('404 si le chemin de la requête contient un % mal formé', () => {
        Router.get('/files/{name}', controller);

        expect(Router.resolve('GET', '/v1/files/%E0%A4%A', 'v1')).toEqual({ kind: 'not-found' });
    });
});

describe('Router — nommer une route après sa déclaration avec .name()', () => {
    it('nomme la route, en appliquant le préfixe de nom du groupe', () => {
        Router.get('/ping', controller).name('ping');
        Router.group({ prefix: '/journeys', name: 'journeys.' }, () => {
            Router.get('/{id}', controller).name('show');
        });

        expect(Router.resolve('GET', '/v1/ping', 'v1')).toMatchObject({ kind: 'found', name: 'ping' });
        expect(Router.resolve('GET', '/v1/journeys/7', 'v1')).toMatchObject({ kind: 'found', name: 'journeys.show' });
        expect(Router.url('journeys.show', { id: 7 }, 'v1')).toBe('/v1/journeys/7');
    });

    it('renvoie le même objet, pour enchaîner les appels', () => {
        const handle = Router.get('/ping', controller);

        expect(handle.name('ping')).toBe(handle);
    });

    it('refuse de nommer deux fois la même route', () => {
        const handle = Router.get('/ping', controller, { name: 'ping' });

        expect(() => handle.name('pong')).toThrow('Route GET /ping is already named : "ping"');
    });

    it('refuse un nom vide ou déjà utilisé', () => {
        Router.get('/ping', controller, { name: 'ping' });
        const handle = Router.get('/pong', controller);

        expect(() => handle.name(' ')).toThrow('Route GET /pong: name cannot be empty');
        expect(() => handle.name('ping')).toThrow('Route name ping already exists (default version).');
    });
});

describe('Router.url — génère une URL depuis le nom d\'une route', () => {
    it('route statique : ajoute la version et encode les caractères spéciaux', () => {
        Router.get('/journeys', controller, { name: 'journeys.index' });
        Router.get('/mes carnets', controller, { name: 'notebooks' });

        expect(Router.url('journeys.index', {}, 'v1')).toBe('/v1/journeys');
        expect(Router.url('notebooks', {}, 'v1')).toBe('/v1/mes%20carnets');
    });

    it('route dynamique : remplace les paramètres (texte ou nombre) et les encode', () => {
        Router.get('/journeys/{journeyId}/steps/{stepId}', controller, { name: 'steps.show' });
        Router.get('/exports/{name}.json', controller, { name: 'exports.show' });

        expect(Router.url('steps.show', { journeyId: 3, stepId: '9' }, 'v1')).toBe('/v1/journeys/3/steps/9');
        expect(Router.url('exports.show', { name: 'mon carnet' }, 'v1')).toBe('/v1/exports/mon%20carnet.json');
    });

    it('wildcard : garde les "/" de la valeur et encode chaque morceau', () => {
        Router.get('/uploads/{path*}', controller, { name: 'uploads.show' });

        expect(Router.url('uploads.show', { path: '2026/05/ma photo.png' }, 'v1')).toBe('/v1/uploads/2026/05/ma%20photo.png');
    });

    it('route racine : "/" sans version, "/v1" avec version', () => {
        Router.get('/', controller, { name: 'home' });
        Router.get('/', controller, { name: 'root', version: false });
        Router.get('/health', controller, { name: 'health', version: false });

        expect(Router.url('home', {}, 'v1')).toBe('/v1');
        expect(Router.url('root', {}, 'v1')).toBe('/');
        expect(Router.url('health', {}, 'v1')).toBe('/health');
    });

    it('utilise la version par défaut, ou celle demandée en 4e argument', () => {
        Router.get('/journeys', controller, { name: 'journeys.index' });
        Router.get('/trips', controller, { name: 'journeys.index', version: 'v2' });

        expect(Router.url('journeys.index', {}, 'v1')).toBe('/v1/journeys');
        expect(Router.url('journeys.index', {}, 'v1', 'v2')).toBe('/v2/trips');
        expect(Router.url('journeys.index', {}, 'v2')).toBe('/v2/trips');
    });

    it('refuse un paramètre manquant ou vide', () => {
        Router.get('/journeys/{id}', controller, { name: 'journeys.show' });

        expect(() => Router.url('journeys.show', {}, 'v1')).toThrow('Missing parameter "id" for route: "journeys.show"');
        expect(() => Router.url('journeys.show', { id: '' }, 'v1')).toThrow('Missing parameter "id" for route: "journeys.show"');
    });

    it('refuse un nom inconnu, ou connu seulement dans une autre version', () => {
        Router.get('/journeys', controller, { name: 'journeys.index' });

        expect(() => Router.url('nope', {}, 'v1')).toThrow('Unknown route name "nope"');
        expect(() => Router.url('journeys.index', {}, 'v1', 'v2')).toThrow('Unknown route name "journeys.index"');
    });
});
