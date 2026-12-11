import type { ApiErrorResponse, MiddlewareFn, Response } from '../types.ts';
import { HttpError } from '../errors.ts';

export interface ErrorHandlerOptions {
    readonly log?: (error: unknown) => void;
}

// une HttpError (erreur voulue) devient une réponse au format d'erreur unique grace à ApiErrorResponse
export const fromHttpError = (error: HttpError): Response => {
    const body: ApiErrorResponse = {
        error: {
            status: error.status,
            message: error.message,
            code: error.code,
            ...(error.details !== undefined ? { details: [...error.details] } : {}), 
        },
    };
    return { status: error.status, body, headers: { ...error.headers }, format: 'json' };
};

// toute autre erreur : 500 générique
const internalError = (): Response => {
    const body: ApiErrorResponse = {
        error: { status: 500, message: 'Internal Server Error', code: 'INTERNAL_ERROR' },
    };
    return { status: 500, body, headers: {}, format: 'json' };
};

/**
 * C'est une FABRIQUE : errorHandler(options) renvoie le middleware.
 *
 * Fonctionnement en oignon : il entoure TOUTE la suite de la chaîne avec un try/catch.
 *   try { await next() }  
 *   catch (error)         ← n'importe quelle erreur levée dans la suite arrive ici :
 *                            - avant OU après un next() (compose propage les deux) ;
 *                            - synchrone OU asynchrone (promesse rejetée), grâce au await.
 *
 * Il ne relance pas l'erreur : il la transforme en ctx.response, que le kernel enverra une seule fois.
 */
export const errorHandler = (options: ErrorHandlerOptions = {}): MiddlewareFn => {
    const log = options.log ?? ((error: unknown): void => { console.error(error); });

    return async (ctx, next) => {
        try {
            await next();
        } catch (error: unknown) {
            // l'erreur est de type unknown : on VÉRIFIE ce que c'est avant de l'utiliser
            if (error instanceof HttpError) {
                if (error.status >= 500) {
                    log(error); // un 5xx voulu reste un problème serveur : on le garde dans les logs
                }
                ctx.response = fromHttpError(error);
                return;
            }

            log(error);
            ctx.response = internalError();
        }
    };
};
