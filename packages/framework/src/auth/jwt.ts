import jwt from 'jsonwebtoken';
import type { SignOptions } from 'jsonwebtoken';
import type { AppConfig, AuthUser } from '../types.ts';
import { unauthorized } from '../errors.ts';

// jwt.sign : l'option expiresIn accepte que le format number | StringValue (ex: "2h", "30m", "7 days") 
type ExpiresIn = NonNullable<SignOptions['expiresIn']>;

const ALGORITHM = 'HS256';
const INVALID_TOKEN = 'Invalid or expired token';

// nombre de secondes, ou durée du type "2h", "30m", "7 days" -> format StringValue
const isExpiresIn = (value: string | number): value is ExpiresIn => {
    return typeof value === 'number' || /^\d+(\.\d+)?\s*[a-z]*$/i.test(value);
};


export const signToken = (user: AuthUser, config: AppConfig): string => {
    const expiresIn = config.jwtExpiresIn;
    // si la durée est mal formée, c'est une erreur du dev pas du client donc Error et pas HTTPError
    // l'errorHandler la transformera en 500 générique sans révéler le message au client.
    if (!isExpiresIn(expiresIn)) { 
        throw new Error(`Invalid 'jwtExpiresIn': ${expiresIn}`);
    }
    // jwt.sign : (payload, JWT_secret, [options, callback])
    return jwt.sign({ role: user.role }, config.jwtSecret, { subject: user.id, expiresIn, algorithm: ALGORITHM });
};



// vérifie signature + expiration ; toute anomalie devient un 401
export const verifyToken = (token: string, config: AppConfig): AuthUser => {
    let payload: unknown;
    try {
        payload = jwt.verify(token, config.jwtSecret, { algorithms: [ALGORITHM] }); // la liste des algos acceptés
    } catch {
        throw unauthorized(INVALID_TOKEN);
    }

    if (typeof payload !== 'object' || payload === null || !('sub' in payload) || !('role' in payload)) {
        throw unauthorized(INVALID_TOKEN);
    }

    // on sait que sub et role existent mais on ne sait pas leur type, donc on vérifie
    const { sub, role } = payload;
    if (typeof sub !== 'string' || typeof role !== 'string') {
        throw unauthorized(INVALID_TOKEN);
    }
    return { id: sub, role };
};
