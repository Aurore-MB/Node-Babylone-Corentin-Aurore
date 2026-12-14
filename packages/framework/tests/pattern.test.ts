import { describe, it, expect } from 'vitest';
import { compilePattern, splitRequestPath } from '../src/pattern.ts';

describe('compilePattern — découpe un chemin de route en segments', () => {
    it('la racine "/" n\'a aucun segment', () => {
        expect(compilePattern('/')).toEqual([]);
    });

    it('reconnaît les segments literal, param (avec suffixe) et wildcard', () => {
        expect(compilePattern('/files/{name}.json/{path*}')).toEqual([
            { kind: 'literal', value: 'files' },
            { kind: 'param', name: 'name', suffix: '.json' },
            { kind: 'wildcard', name: 'path' },
        ]);
    });

    it.each([
        ['/users//{id}', 'Invalid route pattern "/users//{id}": empty segment'],
        ['/users/', 'Invalid route pattern "/users/": empty segment'],
        ['/{id}/steps/{id}', 'Invalid route pattern "/{id}/steps/{id}": parameter "id" is used twice'],
        ['/{path}/{path*}', 'Invalid route pattern "/{path}/{path*}": parameter "path" is used twice'],
        ['/{path*}/edit', 'Invalid route pattern "/{path*}/edit": "{path*}" must be the last segment'],
        ['/users/{id', 'Invalid route pattern "/users/{id": malformed segment "{id"'],
        ['/users/id}', 'Invalid route pattern "/users/id}": malformed segment "id}"'],
        ['/users/{1id}', 'Invalid route pattern "/users/{1id}": malformed segment "{1id}"'],
    ])('refuse le chemin %s', (path, message) => {
        expect(() => compilePattern(path)).toThrow(message);
    });
});

describe('splitRequestPath — découpe et décode le chemin d\'une requête', () => {
    it('la racine "/" n\'a aucun segment', () => {
        expect(splitRequestPath('/')).toEqual([]);
    });

    it('décode chaque segment (%20 devient un espace, %2F un slash)', () => {
        expect(splitRequestPath('/files/mon%20carnet/a%2Fb')).toEqual(['files', 'mon carnet', 'a/b']);
    });

    it('renvoie undefined si un % est mal formé, au lieu de planter', () => {
        expect(splitRequestPath('/files/%E0%A4%A')).toBeUndefined();
    });
});
