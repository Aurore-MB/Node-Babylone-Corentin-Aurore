import { describe, it, expect } from 'vitest';
import { getClientIp } from '../src/client-ip.ts';

describe('getClientIp', () => {
    it('sans proxy de confiance : IP de la connexion, X-Forwarded-For ignoré (sinon un client choisirait son IP)', () => {
        expect(getClientIp('82.10.1.1', '1.2.3.4', false)).toBe('82.10.1.1');
    });

    it('derrière un proxy de confiance : IP ajoutée par le proxy', () => {
        expect(getClientIp('172.18.0.2', '82.10.1.1', true)).toBe('82.10.1.1');
    });

    it('prend la valeur la PLUS À DROITE : les valeurs de gauche ont pu être inventées par le client', () => {
        expect(getClientIp('172.18.0.2', '1.2.3.4, 9.9.9.9,82.10.1.1', true)).toBe('82.10.1.1');
    });

    it('accepte un en-tête en plusieurs exemplaires', () => {
        expect(getClientIp('172.18.0.2', ['1.2.3.4', '82.10.1.1'], true)).toBe('82.10.1.1');
    });

    it('proxy de confiance mais en-tête absent : IP de la connexion', () => {
        expect(getClientIp('172.18.0.2', undefined, true)).toBe('172.18.0.2');
    });

    it('en-tête vide ou mal formé : IP de la connexion', () => {
        expect(getClientIp('172.18.0.2', ' , ,', true)).toBe('172.18.0.2');
    });

    it('retire le préfixe IPv6 "::ffff:" d\'une IPv4', () => {
        expect(getClientIp('::ffff:82.10.1.1', undefined, false)).toBe('82.10.1.1');
        expect(getClientIp('172.18.0.2', '::ffff:82.10.1.1', true)).toBe('82.10.1.1');
    });

    it('garde une vraie IPv6 telle quelle', () => {
        expect(getClientIp('2001:db8::1', undefined, false)).toBe('2001:db8::1');
    });

    it('connexion sans adresse (socket déjà fermée) : valeur explicite', () => {
        expect(getClientIp(undefined, undefined, false)).toBe('unknownIpAddress');
    });
});
