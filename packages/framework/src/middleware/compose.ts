import type { Context, MiddlewareFn, NextFunction } from '../types.ts';

/**
 * Assemble une liste de middlewares et une étape finale en UNE seule fonction : l'oignon.
 *
 *   compose([a, b], final)(ctx)
 *
 *   a AVANT → b AVANT → final → b APRÈS → a APRÈS
 *
 * - Chaque middleware reçoit (ctx, next). Appeler `await next()` exécute TOUT le reste de la chaîne,
 *   puis rend la main au middleware, qui peut donc agir après.
 * - Ne pas appeler next() = court-circuit : la suite (et le contrôleur) ne s'exécute pas.
 * - Une erreur levée n'importe où (avant OU après next) remonte la chaîne de promesses
 *   jusqu'au premier middleware qui l'attrape (ou jusqu'au kernel).
 * - Appeler next() deux fois dans le même middleware est un bug : on lève une erreur explicite
 *   plutôt que d'exécuter le contrôleur deux fois.
 *
 * C'est le MÊME objet ctx qui traverse toute la chaîne : on ne le copie jamais.
 */
export const compose = (middlewares: readonly MiddlewareFn[], final: (ctx: Context) => Promise<void> | void): ((ctx: Context) => Promise<void>) => {
    return (ctx: Context): Promise<void> => {
        const dispatch = async (index: number): Promise<void> => {
            // plus de middleware : on exécute l'étape finale (le routage, ou le contrôleur)
            if (index >= middlewares.length) {
                await final(ctx);
                return;
            }

            const middleware = middlewares[index];
            let nextCalled = false;

            // "next" = lancer le middleware suivant (index + 1)
            const next: NextFunction = async () => {
                if (nextCalled) {
                    throw new Error(`next() called multiple times in middleware #${index}`);
                }
                nextCalled = true;
                await dispatch(index + 1);
            };

            // await : un middleware synchrone ou asynchrone est traité pareil,
            // et toute erreur (même asynchrone) est capturée dans la promesse retournée.
            await middleware(ctx, next);
        };

        return dispatch(0);
    };
};
