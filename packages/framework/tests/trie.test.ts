import { describe, it, expect } from 'vitest';
import { compilePattern } from '../src/pattern.ts';
import { createNode, findRoute, insertRoute } from '../src/trie.ts';
import type { Entry, RouteNode, Segment } from '../src/types.ts';

const entry: Entry = { controller: () => ({ status: 200, body: {}, headers: {}, format: 'json' }), paramNames: [], name: undefined, middlewares: [] };

const buildTree = (...paths: string[]): RouteNode => {
    const root = createNode();
    for (const path of paths) {
        insertRoute(root, compilePattern(path), 'GET', entry);
    }
    return root;
};

describe('insertRoute — range une route dans l\'arbre', () => {
    it('renvoie true pour une nouvelle route et false si la méthode existe déjà sur ce chemin', () => {
        const root = createNode();

        expect(insertRoute(root, compilePattern('/users/{id}'), 'GET', entry)).toBe(true);
        expect(insertRoute(root, compilePattern('/users/{id}'), 'DELETE', entry)).toBe(true);
        expect(insertRoute(root, compilePattern('/users/{userId}'), 'GET', entry)).toBe(false);
    });

    it('deux routes wildcard au même endroit partagent le même nœud, une méthode chacune', () => {
        const root = createNode();

        expect(insertRoute(root, compilePattern('/files/{path*}'), 'GET', entry)).toBe(true);
        expect(insertRoute(root, compilePattern('/files/{path*}'), 'DELETE', entry)).toBe(true);
        expect(insertRoute(root, compilePattern('/files/{rest*}'), 'GET', entry)).toBe(false);
        expect([...findRoute(root, ['files', 'a.png'])?.handlers.keys() ?? []]).toEqual(['GET', 'DELETE']);
    });

    it('ignore un segment de type inconnu : la route est rangée sur le nœud courant', () => {
        const segments: Segment[] = JSON.parse('[{ "kind": "literal", "value": "users" }, { "kind": "regex" }]');
        const root = createNode();

        expect(insertRoute(root, segments, 'GET', entry)).toBe(true);
        expect(findRoute(root, ['users'])?.handlers.get('GET')).toBe(entry);
    });
});

describe('findRoute — cherche un chemin dans l\'arbre', () => {
    it('renvoie les valeurs capturées dans l\'ordre des paramètres', () => {
        const root = buildTree('/journeys/{journeyId}/steps/{stepId}');

        expect(findRoute(root, ['journeys', '3', 'steps', '9'])?.captured).toEqual(['3', '9']);
    });

    it('renvoie undefined pour un nœud intermédiaire sans route, ou un chemin inconnu', () => {
        const root = buildTree('/users/{id}/posts');

        expect(findRoute(root, ['users'])).toBeUndefined();
        expect(findRoute(root, ['users', '7'])).toBeUndefined();
        expect(findRoute(root, ['unknown'])).toBeUndefined();
    });

    it('revient en arrière : si le littéral ne mène à rien, essaie le paramètre', () => {
        const root = buildTree('/users/me/settings', '/users/{id}/posts');

        expect(findRoute(root, ['users', 'me', 'posts'])?.captured).toEqual(['me']);
        expect(findRoute(root, ['users', 'me', 'settings'])?.captured).toEqual([]);
    });

    it('essaie le suffixe le plus long en premier et exige une valeur non vide devant le suffixe', () => {
        const root = buildTree('/files/{name}', '/files/{name}.json', '/files/{name}.tar.gz/info');

        expect(findRoute(root, ['files', 'report.json'])?.captured).toEqual(['report']);
        expect(findRoute(root, ['files', 'report.txt'])?.captured).toEqual(['report.txt']);
        expect(findRoute(root, ['files', '.json'])?.captured).toEqual(['.json']);
        expect(findRoute(root, ['files', 'backup.tar.gz'])?.captured).toEqual(['backup.tar.gz']);
        expect(findRoute(root, ['files', 'backup.tar.gz', 'info'])?.captured).toEqual(['backup']);
    });

    it('le wildcard capture toute la fin du chemin, mais pas une fin vide', () => {
        const root = buildTree('/uploads/{path*}');

        expect(findRoute(root, ['uploads', '2026', '05', 'photo.png'])?.captured).toEqual(['2026/05/photo.png']);
        expect(findRoute(root, ['uploads', ''])).toBeUndefined();
        expect(findRoute(root, ['uploads'])).toBeUndefined();
    });
});
