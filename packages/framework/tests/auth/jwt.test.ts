import { describe, it, expect, afterEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { signToken, verifyToken } from '../../src/auth/jwt.ts';
import { HttpError } from '../../src/errors.ts';
import { makeTestConfig } from '../helpers/fake-context.ts';

const config = makeTestConfig();
const user = { id: '42', role: 'user' };

// vérifie que verifyToken lève bien un 401
const expect401 = (token: string): void => {
    try {
        verifyToken(token, config);
        expect.unreachable();
    } catch (error: unknown) {
        expect(error).toBeInstanceOf(HttpError);
        if (error instanceof HttpError) {
            expect(error.status).toBe(401);
            expect(error.headers['www-authenticate']).toBe('Bearer');
        }
    }
};

describe('jwt', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('signe puis vérifie : on retrouve id et rôle', () => {
        expect(verifyToken(signToken(user, config), config)).toEqual(user);
        expect(verifyToken(signToken(user, makeTestConfig({ jwtSecret: config.jwtSecret, jwtExpiresIn: 60 })), config)).toEqual(user);
    });

    it('refuse un jeton signé avec un autre secret', () => {
        expect401(signToken(user, makeTestConfig()));
    });

    it('refuse un jeton dont le contenu a été modifié', () => {
        const [header, , signature] = signToken(user, config).split('.');
        const forged = Buffer.from(JSON.stringify({ sub: '42', role: 'admin' })).toString('base64url');

        expect401(`${header}.${forged}.${signature}`);
    });

    it('refuse un jeton expiré', () => {
        vi.useFakeTimers();
        const token = signToken(user, makeTestConfig({ jwtSecret: config.jwtSecret, jwtExpiresIn: '1s' }));
        vi.advanceTimersByTime(2000);

        expect401(token);
    });

    it('refuse un jeton sans sub ou avec un rôle non textuel', () => {
        expect401(jwt.sign({ role: 'user' }, config.jwtSecret));
        expect401(jwt.sign({ sub: '42', role: 1 }, config.jwtSecret));
        expect401(jwt.sign('just-a-string', config.jwtSecret));
    });

    it('refuse une durée de vie mal formée', () => {
        expect(() => signToken(user, makeTestConfig({ jwtExpiresIn: 'deux heures' }))).toThrow("Invalid 'jwtExpiresIn'");
    });
});
