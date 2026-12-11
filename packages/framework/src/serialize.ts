import { Readable } from 'node:stream';
import type { Response, ResponseFormat } from './types.ts';

/**
 * SÉRIALISER = transformer le body (un objet JS en mémoire) en octets qu'on peut envoyer sur le réseau.
 *
 * serialize(response) est le SEUL endroit qui fait ce travail. Il est appelé :
 *   - par le middleware de compression (il a besoin des octets pour les mesurer et les compresser) ;
 *   - par le kernel, juste avant l'envoi.
 * Si le body est déjà des octets (Buffer) ou un flux (stream), il est rendu tel quel :
 * c'est ce qui évite de sérialiser deux fois.
 */

/** Résultat de serialize : soit des octets en mémoire (taille connue), soit un flux (taille inconnue). */
export type SerializedBody =
    | { readonly kind: 'bytes'; readonly data: Buffer; readonly contentType: string }
    | { readonly kind: 'stream'; readonly data: NodeJS.ReadableStream; readonly contentType: string };

// type par défaut d'un stream ou d'un Buffer dont le format est inconnu : « des octets, sans plus de précision »
const OCTET_STREAM = 'application/octet-stream';

// text, html, xml : le framework ne fabrique pas le texte lui-même
// Une autre valeur (ex : un objet) donnerait "[object Object]" : on préfère une erreur explicite.
const stringFormat = (name: string, contentType: string): ResponseFormat => ({
    contentType,
    serialize: (body) => {
        if (typeof body !== 'string') {
            throw new TypeError(`Response format "${name}" expects a string body`);
        }
        return body;
    },
});

// formats fournis par le framework. JSON est le format par défaut 
const builtInFormats = (): Map<string, ResponseFormat> => new Map<string, ResponseFormat>([
    ['json', { contentType: 'application/json; charset=utf-8', serialize: (body) => JSON.stringify(body) }],
    ['text', stringFormat('text', 'text/plain; charset=utf-8')],
    ['html', stringFormat('html', 'text/html; charset=utf-8')],
    ['xml', stringFormat('xml', 'application/xml; charset=utf-8')],
]);

// registre global des formats (comme le registre de routes)
let formats = builtInFormats();

/**
 * Ajoute un format, sans que le framework ait à le développer lui-même. Ex : CSV, YAML, MessagePack...
 * Un nom déjà pris est une erreur, pas un écrasement silencieux. 
 * */
export const registerFormat = (name: string, format: ResponseFormat): void => {
    if (formats.has(name)) {
        throw new Error(`Response format "${name}" is already registered`);
    }
    formats.set(name, format);
};

/** Revient aux seuls formats du framework (remet à zéro pour les tests). */
export const resetFormats = (): void => {
    formats = builtInFormats();
};

export const serialize = (response: Response): SerializedBody => {
    const format = formats.get(response.format);
    const body = response.body;

    // déjà un flux (ex : fichier lu avec createReadStream) : on ne le lit pas, il sera envoyé morceau par morceau
    if (body instanceof Readable) {
        return { kind: 'stream', data: body, contentType: format?.contentType ?? OCTET_STREAM };
    }

    // déjà des octets (ex : déjà compressé par le middleware) : surtout pas de 2e sérialisation
    if (Buffer.isBuffer(body)) {
        return { kind: 'bytes', data: body, contentType: format?.contentType ?? OCTET_STREAM };
    }

    if (format === undefined) {
        throw new Error(`Unknown response format "${response.format}"`);
    }

    // pas de body (ex : 204 No Content) : zéro octet. JSON.stringify(undefined) renverrait undefined, pas une chaîne
    if (body === undefined) {
        return { kind: 'bytes', data: Buffer.alloc(0), contentType: format.contentType };
    }

    const output = format.serialize(body);
    if (typeof output === 'string') {
        // Buffer.from encode en UTF-8 : un "é" devient 2 octets, c'est bien la taille réelle envoyée
        return { kind: 'bytes', data: Buffer.from(output), contentType: format.contentType };
    }
    if (Buffer.isBuffer(output)) {
        return { kind: 'bytes', data: output, contentType: format.contentType };
    }
    // un format peut aussi produire un flux (ex : un gros export CSV écrit ligne par ligne)
    return { kind: 'stream', data: output, contentType: format.contentType };
};
