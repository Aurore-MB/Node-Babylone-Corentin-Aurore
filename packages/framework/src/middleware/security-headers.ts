import type { MiddlewareFn } from '../types.ts';
import { getHeader, setHeader } from '../headers.ts';

/**
 * Fabrique : securityHeaders() renvoie le middleware.
 * Ajoute les en-têtes de config.securityHeaders à la réponse, APRÈS next() (la réponse doit exister).
 * Un en-tête déjà posé par le contrôleur est conservé : la config ne fait que compléter.
 */
export const securityHeaders = (): MiddlewareFn => {
    return async (ctx, next) => {
        await next();

        const response = ctx.response;
        if (response === undefined) {
            return;
        }

        let headers = response.headers;
        for (const [name, value] of Object.entries(ctx.config.securityHeaders)) {
            if (getHeader(headers, name) === undefined) { // getHeader : insensible à la casse
                headers = setHeader(headers, name, value); // setHeader renvoie une copie
            }
        }
        ctx.response = { ...response, headers };
    };
};
