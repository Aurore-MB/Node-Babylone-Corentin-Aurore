import type { MiddlewareFn } from '../types.ts';
import { HttpError, unauthorized } from '../errors.ts';
import { verifyToken } from '../auth/jwt.ts';

export interface AuthenticateOptions {
    readonly optional?: boolean; // true : sans jeton, la requête passe en anonyme
}

// middleware lit "Authorization: Bearer <jeton>", si c'est bon il rempli ctx.user
export const authenticate = (options: AuthenticateOptions = {}): MiddlewareFn => {
    return async (ctx, next) => {
        const header = ctx.headers['authorization'];

        // cas aucun jeton : si optionnel, on passe (next) en anonyme, sinon 401
        if (header === undefined) {
            if (!options.optional) {
                throw unauthorized('Authentication required');
            }
            await next();
            return;
        }

        // cas un jeton d'authent présent mais invalide : refusé, on ne le fait pas passer en anonyme
        if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
            throw unauthorized('Invalid authorization header');
        }
        ctx.user = verifyToken(header.slice('Bearer '.length), ctx.config); // slice pour enlever "Bearer " et garder juste le jeton
        await next();
    };
};

// middleware renvoie 401 si user non connecté, 403 si le rôle ne suffit pas
export const requireRole = (...roles: readonly string[]): MiddlewareFn => {
    return async (ctx, next) => {
        if (ctx.user === undefined) {
            throw unauthorized('Authentication required');
        }
        if (!roles.includes(ctx.user.role)) {
            throw new HttpError(403, 'FORBIDDEN', 'Insufficient role');
        }
        await next();
    };
};
