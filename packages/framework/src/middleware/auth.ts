import type { MiddlewareFn } from '../types.ts';
import { HttpError } from '../errors.ts';
import { verifyToken } from '../auth/jwt.ts';

export interface AuthenticateOptions {
    readonly optional?: boolean; // true : sans jeton, la requête passe en anonyme
}

const WWW_AUTHENTICATE = { 'www-authenticate': 'Bearer' };

const unauthorized = (message: string): HttpError => {
    return new HttpError(401, 'UNAUTHORIZED', message, { headers: WWW_AUTHENTICATE });
};

// remplit ctx.user depuis "Authorization: Bearer <jeton>" ; à placer après errorHandler
export const authenticate = (options: AuthenticateOptions = {}): MiddlewareFn => {
    return async (ctx, next) => {
        const header = ctx.headers['authorization'];

        if (header === undefined) {
            if (!options.optional) {
                throw unauthorized('Authentication required');
            }
            await next();
            return;
        }

        // un jeton présent mais invalide est refusé, même en mode optional
        if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
            throw unauthorized('Invalid authorization header');
        }
        ctx.user = verifyToken(header.slice('Bearer '.length), ctx.config);
        await next();
    };
};

// 401 si non connecté, 403 si le rôle ne suffit pas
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
