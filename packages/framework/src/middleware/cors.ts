import type { MiddlewareFn, Response } from '../types.ts';
import { getHeader, setHeader } from '../headers.ts';
import { HttpError } from '../errors.ts';
import { fromHttpError } from './error-handler.ts';

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE';
const ALLOWED_HEADERS = 'Content-Type, Authorization';
const MAX_AGE_SECONDS = '600'; // cache du preflight côté navigateur

// ajoute Origin à Vary sans écraser l'existant (ex : Accept-Encoding)
const addVaryOrigin = (headers: Readonly<Record<string, string>>): Record<string, string> => {
    const vary = getHeader(headers, 'vary');
    return setHeader(headers, 'vary', vary === undefined ? 'Origin' : `${vary}, Origin`);
};

/**
 * À placer AVANT errorHandler : il voit ainsi aussi les réponses d'erreur.
 * Ne lève jamais d'erreur : il produit lui-même ses réponses (403, 204).
 */
export const cors = (): MiddlewareFn => {
    return async (ctx, next) => {
        const origin = ctx.headers['origin'];

        // CORS inactif, ou requête sans Origin (même origine, curl...)
        if (!ctx.config.corsEnabled || typeof origin !== 'string') {
            await next();
            return;
        }

        if (!ctx.config.corsOrigins.includes(origin)) {
            const denied = fromHttpError(new HttpError(403, 'CORS_ORIGIN_DENIED', 'Origin not allowed'));
            ctx.response = { ...denied, headers: addVaryOrigin(denied.headers) };
            return;
        }

        // preflight : on répond sans aller jusqu'au routeur
        if (ctx.method === 'OPTIONS' && ctx.headers['access-control-request-method'] !== undefined) {
            const preflight: Response = {
                status: 204,
                body: undefined,
                format: 'json',
                headers: addVaryOrigin({
                    'access-control-allow-origin': origin,
                    'access-control-allow-methods': ALLOWED_METHODS,
                    'access-control-allow-headers': ALLOWED_HEADERS,
                    'access-control-max-age': MAX_AGE_SECONDS,
                }),
            };
            ctx.response = preflight;
            return;
        }

        await next();

        const response = ctx.response;
        if (response === undefined) {
            return;
        }
        const headers = setHeader(response.headers, 'access-control-allow-origin', origin);
        ctx.response = { ...response, headers: addVaryOrigin(headers) };
    };
};
