import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/auth/password.ts';

describe('password', () => {
    it('hache avec le coût demandé et un sel différent à chaque fois', async () => {
        const first = await hashPassword('azerty123', 4);
        const second = await hashPassword('azerty123', 4);

        expect(first).toMatch(/^\$2[aby]\$04\$/);
        expect(first).not.toContain('azerty123');
        expect(first).not.toBe(second);
    });

    it('accepte le bon mot de passe et refuse un mauvais', async () => {
        const hash = await hashPassword('azerty123', 4);

        expect(await verifyPassword('azerty123', hash)).toBe(true);
        expect(await verifyPassword('azerty124', hash)).toBe(false);
    });
});
