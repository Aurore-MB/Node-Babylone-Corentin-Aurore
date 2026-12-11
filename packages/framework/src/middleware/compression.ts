import { pipeline } from 'node:stream';
import { promisify } from 'node:util';
import { createDeflate, createGzip, deflate, gzip } from 'node:zlib';
import type { Transform } from 'node:stream';
import type { MiddlewareFn, Response } from '../types.ts';
import { serialize } from '../serialize.ts';
import { getHeader, removeHeader, setHeader } from '../headers.ts';

export type Encoding = 'gzip' | 'deflate';

// gzip d'abord : le standard, rapide, compris par tous les clients. 
const SUPPORTED: readonly Encoding[] = ['gzip', 'deflate'];

// 204 (No Content) et 304 (Not Modified) n'ont jamais de corps : rien à compresser
const NO_BODY_STATUSES = new Set([204, 304]);

// la forme « callback » de zlib, transformée en promesse (zlib.promises n'existe pas) :
// le calcul se fait hors du thread principal, contrairement à gzipSync qui bloquerait toutes les autres requêtes
const compressors: Readonly<Record<Encoding, (data: Buffer) => Promise<Buffer>>> = {
    gzip: promisify(gzip),
    deflate: promisify(deflate),
};

// la forme « flux » : compresse morceau par morceau, la mémoire utilisée ne dépend pas de la taille
const streamCompressors: Readonly<Record<Encoding, () => Transform>> = {
    gzip: () => createGzip(),
    deflate: () => createDeflate(),
};

/**
 * Lit l'en-tête Accept-Encoding du client et choisit l'algorithme à utiliser (undefined = ne pas compresser).
 *
 *   "gzip, deflate, br"     → "gzip"
 *   "gzip;q=0, deflate"     → "deflate"    (q=0 veut dire « je refuse gzip »)
 *   "deflate;q=1, gzip;q=0.5" → "deflate"  (le poids q le plus haut gagne)
 *   "*"                     → "gzip"       (« n'importe lequel »)
 *   absent                  → undefined    (le client ne sait peut-être pas décompresser)
 *
 * Un simple includes("gzip") se tromperait sur "gzip;q=0" : on découpe donc chaque élément.
 */
export const negotiateEncoding = (acceptEncoding: string | string[] | undefined): Encoding | undefined => {
    if (acceptEncoding === undefined) {
        return undefined;
    }
    const header = Array.isArray(acceptEncoding) ? acceptEncoding.join(',') : acceptEncoding;

    // "gzip;q=0.5" → nom "gzip", poids 0.5. Sans q, le poids vaut 1. Un q illisible vaut 0 (refusé, par prudence)
    const weights = new Map<string, number>();
    for (const part of header.split(',')) {
        const [rawName, ...params] = part.split(';');
        const name = rawName.trim().toLowerCase();
        const qParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
        const q = qParam === undefined ? 1 : Number(qParam.slice(2));
        weights.set(name, Number.isNaN(q) ? 0 : q);
    }

    // un algorithme non cité prend le poids de "*" s'il existe, sinon il n'est pas accepté
    const weightOf = (encoding: Encoding): number => weights.get(encoding) ?? weights.get('*') ?? 0;

    // le plus gros poids gagne ; à égalité, on garde le premier de SUPPORTED (gzip)
    let best: Encoding | undefined;
    for (const encoding of SUPPORTED) {
        if (weightOf(encoding) > 0 && (best === undefined || weightOf(encoding) > weightOf(best))) {
            best = encoding;
        }
    }
    return best;
};

/**
 * Le type de contenu vaut-il la peine d'être compressé ?
 * On compresse le TEXTE (json, html, xml, css...)
 * On ne compresse PAS :
 *   - ce qui est déjà compressé (jpeg, png, mp4, zip...) : le résultat grossirait ;
 *   - text/event-stream (SSE) : gzip garde les données en réserve avant d'écrire, les événements
 *     « en direct » arriveraient en retard.
 * Liste blanche : un type inconnu n'est pas compressé (le choix le plus sûr).
 */
export const isCompressible = (contentType: string): boolean => {
    const mime = contentType.split(';')[0].trim().toLowerCase();
    if (mime === 'text/event-stream') {
        return false;
    }
    return mime.startsWith('text/') || mime.endsWith('json') || mime.endsWith('xml') || mime === 'application/javascript';
};

/**
 * Ajoute "Accept-Encoding" à l'en-tête Vary, sans écraser ce qui y est déjà (ex : "Origin" posé par le CORS).
 * Vary prévient les caches (CDN, proxy) : « ma réponse change selon l'Accept-Encoding du client ».
 * Sans lui, un cache pourrait resservir la version gzip à un client qui ne sait pas la lire.
 */
const addVary = (headers: Response['headers']): Record<string, string> => {
    const current = getHeader(headers, 'vary');
    if (current === undefined || current.trim() === '') {
        return setHeader(headers, 'vary', 'Accept-Encoding');
    }
    const values = current.split(',').map((v) => v.trim().toLowerCase());
    // "*" veut déjà dire « dépend de tout » ; et on ne l'ajoute pas deux fois
    if (values.includes('*') || values.includes('accept-encoding')) {
        return { ...headers };
    }
    return setHeader(headers, 'vary', `${current}, Accept-Encoding`);
};

/**
 * Branche le flux source sur un compresseur, SANS le démarrer : c'est le pipeline du kernel qui lancera l'envoi.
 * pipeline (et pas .pipe) : si la source plante (fichier illisible...), l'erreur détruit aussi le compresseur,
 * donc le pipeline du kernel la voit ; et si le client se déconnecte, la source est fermée (pas de descripteur qui fuit).
 * Le callback ne fait rien car l'erreur est déjà transmise au compresseur, et le kernel s'en occupe.
 */
const compressStream = (source: NodeJS.ReadableStream, encoding: Encoding): Transform => {
    const compressor = streamCompressors[encoding]();
    pipeline(source, compressor, () => undefined);
    return compressor;
};

/**
 * C'est une FABRIQUE : compression() renvoie le middleware.
 *
 * Il agit APRÈS next() (fonctionnement en oignon) : on ne peut compresser qu'une réponse qui existe.
 *   1. on laisse la suite produire ctx.response ;
 *   2. on écarte les cas sans intérêt (désactivé, pas de corps, déjà compressé) ;
 *   3. on pose Vary: Accept-Encoding, TOUJOURS, même si on ne compresse pas au final ;
 *   4. on négocie l'algorithme avec le client (Accept-Encoding) ;
 *   5. on sérialise (objet → octets) pour pouvoir mesurer et compresser ;
 *   6. on compresse si le type s'y prête et si la taille dépasse le seuil de la config ;
 *   7. on remplace ctx.response : le body devient des octets (ou un flux) que le kernel enverra tels quels.
  */
export const compression = (): MiddlewareFn => {
    return async (ctx, next) => {
        await next();

        const response = ctx.response;
        if (!ctx.config.compressionEnabled || response === undefined) {
            return;
        }
        if (NO_BODY_STATUSES.has(response.status) || getHeader(response.headers, 'content-encoding') !== undefined) {
            return;
        }

        const withVary: Response = { ...response, headers: addVary(response.headers) };
        ctx.response = withVary;

        const encoding = negotiateEncoding(ctx.headers['accept-encoding']);
        if (encoding === undefined) {
            return; // le client n'accepte aucun de nos algorithmes : réponse en clair (le kernel la sérialisera)
        }

        const payload = serialize(withVary);
        // à partir d'ici la réponse est sérialisée : on garde les octets dans le body (avec leur Content-Type)
        // pour que le kernel n'ait PAS à refaire le travail, même si finalement on ne compresse pas
        // un Content-Type choisi par le contrôleur l'emporte sur celui du format
        const contentType = getHeader(withVary.headers, 'content-type') ?? payload.contentType;
        const headers = setHeader(withVary.headers, 'content-type', contentType);

        if (payload.kind === 'stream') {
            // taille inconnue en général : on ne peut appliquer le seuil que si le contrôleur a donné un Content-Length
            const announced = Number(getHeader(headers, 'content-length') ?? Infinity);
            if (!isCompressible(contentType) || announced < ctx.config.compressionThreshold) {
                return;
            }
            // le Content-Length annoncé était celui du fichier d'origine : faux une fois compressé, on le retire.
            // Le flux partira en "Transfer-Encoding: chunked" (taille découverte au fil de l'envoi)
            ctx.response = {
                ...withVary,
                body: compressStream(payload.data, encoding),
                headers: setHeader(removeHeader(headers, 'content-length'), 'content-encoding', encoding),
            };
            return;
        }

        if (!isCompressible(contentType) || payload.data.length < ctx.config.compressionThreshold) {
            ctx.response = { ...withVary, body: payload.data, headers };
            return;
        }

        const compressed = await compressors[encoding](payload.data);
        // Content-Encoding dit au client : « ces octets sont compressés, décompresse-les avec cet algorithme ».
        // Le Content-Length sera calculé par le kernel sur les octets COMPRESSÉS, ceux qui voyagent réellement
        ctx.response = { ...withVary, body: compressed, headers: setHeader(headers, 'content-encoding', encoding) };
    };
};
