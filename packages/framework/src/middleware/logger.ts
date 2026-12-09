import type { Context, MiddlewareFn } from '../types.ts';

/**
 * Options du logger. Les deux sont facultatives : en production on garde les valeurs par défaut,
 * en test on les remplace pour capturer les lignes et contrôler le temps.
 */
export interface LoggerOptions {
    /** où écrire la ligne (par défaut : console.log) */
    readonly write?: (line: string) => void;
    /** horloge en millisecondes (par défaut : performance.now, insensible aux changements d'heure système) */
    readonly now?: () => number;
}

const NONE = '-';

// l'en-tête peut être absent, une chaîne, ou (en théorie) un tableau : on gère les trois cas sans conversion forcée
const readUserAgent = (headers: Context['headers']): string => {
    const value = headers['user-agent'];
    if (Array.isArray(value)) {
        return value.join(', ');
    }
    return value ?? NONE;
};

/**
 * Construit la ligne de log avec les 6 informations :
 * durée, IP, URL, user-agent, statut, nom de la route.
 *
 *   GET /v1/journeys?page=2 200 4.2ms ip=127.0.0.1 route=journeys.index ua="curl/8.5.0"
 *
 * Le user-agent est passé dans JSON.stringify : il est fourni par le client, donc on échappe
 * guillemets et caractères de contrôle pour qu'il ne puisse pas fabriquer de fausses lignes de log.
 * On ne logge JAMAIS le corps ni l'en-tête Authorization (mot de passe, jeton).
 */
export const formatLogLine = (ctx: Context, status: number | string, durationMs: number): string => {
    const url = `${ctx.url.pathname}${ctx.url.search}`;
    const route = ctx.routeName ?? NONE;
    const userAgent = JSON.stringify(readUserAgent(ctx.headers));
    return `${ctx.method} ${url} ${status} ${durationMs.toFixed(1)}ms ip=${ctx.ip} route=${route} ua=${userAgent}`;
};

/**
 * Middleware de journalisation.
 *
 * C'est une FABRIQUE : logger(options) renvoie le middleware.
 *
 * Fonctionnement en oignon :
 *   1. AVANT next() : on note l'heure de départ ;
 *   2. next() exécute toute la suite (autres middlewares, routage, contrôleur) ;
 *   3. APRÈS next() : la réponse est connue (ctx.response), on calcule la durée et on écrit la ligne.
 *
 * Activation : le logger lit `ctx.config.loggerEnabled` (fichier de configuration).
 * S'il vaut false, il laisse simplement passer la requête (`next()`) sans rien écrire.
 *
 * Le `finally` garantit qu'une ligne est écrite même si une exception traverse le logger.
 * Dans ce cas on logge 500 (c'est ce que le kernel enverra) et on RELANCE l'erreur pour que le kernel la gère.
 */
export const logger = (options: LoggerOptions = {}): MiddlewareFn => {
    const write = options.write ?? ((line: string): void => { console.log(line); });
    const now = options.now ?? ((): number => performance.now());

    return async (ctx, next) => {
        if (!ctx.config.loggerEnabled) {
            await next();
            return;
        }

        const start = now();
        let failed = false;

        try {
            await next();
        } catch (error: unknown) {
            failed = true;
            throw error;
        } finally {
            const status = failed ? 500 : ctx.response?.status ?? NONE;
            write(formatLogLine(ctx, status, now() - start));
        }
    };
};
