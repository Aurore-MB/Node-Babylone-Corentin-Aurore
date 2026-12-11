import { describe, it, expect, afterEach } from 'vitest';
import { Readable } from 'node:stream';
import { serialize, registerFormat, resetFormats } from '../src/serialize.ts';
import type { Response } from '../src/types.ts';

const res = (body: unknown, format = 'json'): Response => ({ status: 200, body, headers: {}, format });

afterEach(() => {
    resetFormats(); // le registre des formats est global : chaque test repart des formats du framework
});

describe('serialize — formats du framework', () => {
    it('json (par défaut) : objet → texte JSON → octets UTF-8', () => {
        const out = serialize(res({ title: 'Pérou' }));

        expect(out.kind).toBe('bytes');
        expect(out.contentType).toBe('application/json; charset=utf-8');
        expect(out.data).toEqual(Buffer.from('{"title":"Pérou"}'));
        // "é" fait 2 octets : la taille mesurée est celle qui voyage réellement
        expect(out.kind === 'bytes' && out.data.length).toBe(18);
    });

    it.each([
        ['text', 'text/plain; charset=utf-8'],
        ['html', 'text/html; charset=utf-8'],
        ['xml', 'application/xml; charset=utf-8'],
    ])('%s : la chaîne du contrôleur est envoyée telle quelle avec son Content-Type', (format, contentType) => {
        const out = serialize(res('<b>salut</b>', format));

        expect(out).toEqual({ kind: 'bytes', data: Buffer.from('<b>salut</b>'), contentType });
    });

    it('text avec un objet : erreur explicite plutôt que "[object Object]"', () => {
        expect(() => serialize(res({ a: 1 }, 'text'))).toThrow('Response format "text" expects a string body');
    });

    it('pas de body : zéro octet (ex : 204)', () => {
        expect(serialize(res(undefined))).toEqual({ kind: 'bytes', data: Buffer.alloc(0), contentType: 'application/json; charset=utf-8' });
    });

    it('format inconnu : erreur qui nomme le format', () => {
        expect(() => serialize(res({}, 'yaml'))).toThrow('Unknown response format "yaml"');
    });
});

describe('serialize — body déjà prêt : pas de 2e sérialisation', () => {
    it('un Buffer est rendu tel quel (même objet), avec le Content-Type de son format', () => {
        const bytes = Buffer.from([1, 2, 3]);
        const out = serialize(res(bytes, 'json'));

        expect(out.kind).toBe('bytes');
        expect(out.data).toBe(bytes);
        expect(out.contentType).toBe('application/json; charset=utf-8');
    });

    it('un Buffer de format inconnu est envoyé comme octets bruts', () => {
        expect(serialize(res(Buffer.from('x'), 'binary')).contentType).toBe('application/octet-stream');
    });

    it('un stream est rendu tel quel, sans être lu', () => {
        const stream = Readable.from(['a', 'b']);
        const out = serialize(res(stream, 'text'));

        expect(out).toEqual({ kind: 'stream', data: stream, contentType: 'text/plain; charset=utf-8' });
        expect(serialize(res(stream, 'file')).contentType).toBe('application/octet-stream');
    });
});

describe('serialize — formats ajoutés par l\'application', () => {
    it('registerFormat : un format qui renvoie une chaîne, un Buffer ou un flux', async () => {
        registerFormat('csv', { contentType: 'text/csv', serialize: (body) => (Array.isArray(body) ? body.join(',') : '') });
        registerFormat('raw', { contentType: 'application/x-raw', serialize: () => Buffer.from([9]) });
        registerFormat('lines', { contentType: 'text/plain', serialize: () => Readable.from(['l1\n', 'l2\n']) });

        expect(serialize(res(['a', 'b'], 'csv'))).toEqual({ kind: 'bytes', data: Buffer.from('a,b'), contentType: 'text/csv' });
        expect(serialize(res(null, 'raw'))).toEqual({ kind: 'bytes', data: Buffer.from([9]), contentType: 'application/x-raw' });

        const lines = serialize(res(null, 'lines'));
        expect(lines.kind).toBe('stream');
        const chunks: string[] = [];
        for await (const chunk of lines.data) {
            chunks.push(String(chunk));
        }
        expect(chunks.join('')).toBe('l1\nl2\n');
    });

    it('un nom déjà pris est une erreur, pas un écrasement silencieux', () => {
        expect(() => registerFormat('json', { contentType: 'x', serialize: () => '' })).toThrow('Response format "json" is already registered');
    });

    it('resetFormats retire les formats ajoutés', () => {
        registerFormat('csv', { contentType: 'text/csv', serialize: () => '' });
        resetFormats();

        expect(() => serialize(res([], 'csv'))).toThrow('Unknown response format "csv"');
    });
});
