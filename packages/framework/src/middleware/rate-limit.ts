import type { ApiErrorResponse, MiddlewareFn } from '../types.ts';

/**
 * Ce que renvoie la fabrique : le middleware ET de quoi le nettoyer.
 * Un MiddlewareFn est une simple fonction, il ne peut pas porter de close() : d'où cet objet.
 */
export interface RateLimiter {
    readonly middleware: MiddlewareFn;
    /** annule tous les minuteurs et oublie tous les compteurs (à appeler à l'arrêt du serveur) */
    readonly close: () => void;
}

/**
 * Middleware de limitation de débit, par adresse IP, en FENÊTRE GLISSANTE.
 *
 * Règle : au maximum `config.rateLimitMax` requêtes pendant `config.rateLimitWindowMs` millisecondes.
 *
 * Pour chaque IP, on garde les dates de ses requêtes encore dans la fenêtre :
 *   "1.2.3.4" → [1000, 1500, 4200]
 * À chaque requête :
 *   1. on oublie les dates sorties de la fenêtre (plus vieilles que now - windowMs) ;
 *   2. s'il en reste déjà `max` → 429 + Retry-After, sans appeler next (court-circuit) ;
 *   3. sinon on ajoute la date et on laisse passer (next).
 *
 * Nettoyage par ÉVÉNEMENT D'EXPIRATION (pas de setInterval qui réveille tout le processus) :
 * un seul setTimeout par IP, programmé pour l'instant où sa requête la plus récente sort de la fenêtre.
 * À ce moment, toutes ses dates ont expiré : on supprime l'entrée. Une nouvelle requête reprogramme le minuteur.
 * Les minuteurs sont unref() (ils n'empêchent pas Node de s'arrêter) et close() les annule tous.
 */
export const rateLimit = (): RateLimiter => {
    const hits = new Map<string, number[]>(); // IP → dates des requêtes encore dans la fenêtre
    const timers = new Map<string, NodeJS.Timeout>(); // IP → minuteur qui supprimera son entrée

    const scheduleExpiry = (ip: string, delayMs: number): void => {
        clearTimeout(timers.get(ip)); // on remplace l'ancien minuteur de cette IP (clearTimeout(undefined) ne fait rien)
        const timer = setTimeout(() => {
            hits.delete(ip);
            timers.delete(ip);
        }, delayMs);
        timer.unref();
        timers.set(ip, timer);
    };

    const middleware: MiddlewareFn = async (ctx, next) => {
        const max = ctx.config.rateLimitMax;
        const windowMs = ctx.config.rateLimitWindowMs;
        const currentTime = Date.now(); // en test, vi.useFakeTimers() simule Date.now

        // 1. fenetre glissante : on ne garde que les requêtes des `windowMs` dernières millisecondes
        const recent = (hits.get(ctx.ip) ?? []).filter((date) => date > currentTime - windowMs);

        // 2. limite atteinte : on répond 429 SANS appeler next
        if (recent.length >= max) {
            hits.set(ctx.ip, recent);
            // la plus ancienne requête comptée (recent[0]) libère une place à recent[0] + windowMs.
            // recent[0] existe toujours ici : recent.length >= max, et verifyConfig garantit max >= 1
            const oldest = recent[0];
            const retryAfterSeconds = Math.ceil((oldest + windowMs - currentTime) / 1000);
            const body: ApiErrorResponse = {
                error: { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Too Many Requests' },
            };
            ctx.response = {
                status: 429,
                body,
                headers: { 'Retry-After': String(retryAfterSeconds) },
                format: 'json',
            };
            return; // pas de next() → court-circuit
        }

        recent.push(currentTime); // 3. on compte cette requête,
        hits.set(ctx.ip, recent); 
        scheduleExpiry(ctx.ip, windowMs); // on reprogramme l'expiration de l'IP

        await next(); // et on laisse passer
    };

    const close = (): void => {
        for (const timer of timers.values()) {
            clearTimeout(timer);
        }
        timers.clear();
        hits.clear();
    };

    return { middleware, close };
};
