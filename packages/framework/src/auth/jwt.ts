import jwt from 'jsonwebtoken';
import type { SignOptions } from 'jsonwebtoken';
import type { AppConfig } from '../types.ts';
import { HttpError } from '../errors.ts';

export interface AuthUser {
    readonly id: string;
    readonly role: string;
}

type ExpiresIn = NonNullable<SignOptions['expiresIn']>;

const ALGORITHM = 'HS256';

// nombre de secondes, ou durée du type "2h", "30m", "7 days"
const isExpiresIn = (value: string | number): value is ExpiresIn => {
    return typeof value === 'number' || /^\d+(\.\d+)?\s*[a-z]*$/i.test(value);
};

export const signToken = (user: AuthUser, config: AppConfig): string => {
    const expiresIn = config.jwtExpiresIn;
    if (!isExpiresIn(expiresIn)) {
        throw new Error(`Invalid 'jwtExpiresIn': ${expiresIn}`);
    }
    return jwt.sign({ role: user.role }, config.jwtSecret, { subject: user.id, expiresIn, algorithm: ALGORITHM });
};

const unauthorized = (): HttpError => {
    return new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired token', { headers: { 'www-authenticate': 'Bearer' } });
};

// vérifie signature + expiration ; toute anomalie devient un 401
export const verifyToken = (token: string, config: AppConfig): AuthUser => {
    let payload: unknown;
    try {
        payload = jwt.verify(token, config.jwtSecret, { algorithms: [ALGORITHM] }); // algo imposé, jamais lu dans le jeton
    } catch {
        throw unauthorized();
    }

    if (typeof payload !== 'object' || payload === null || !('sub' in payload) || !('role' in payload)) {
        throw unauthorized();
    }
    const { sub, role } = payload;
    if (typeof sub !== 'string' || typeof role !== 'string') {
        throw unauthorized();
    }
    return { id: sub, role };
};
