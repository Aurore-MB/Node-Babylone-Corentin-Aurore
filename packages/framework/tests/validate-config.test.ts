import { describe, it, expect } from 'vitest';
import { verifyConfig } from '../src/validate-config.ts';
import type { AppConfig } from '../src/types.ts';
import { makeTestConfig } from './helpers/fake-context.ts';

const positiveInteger = (field: string): string => `'${field}' must be a positive integer`;
const JWT_EXPIRES_IN = "'jwtExpiresIn' must be a positive integer or a non-empty string";
const PORT = "'port' must be an integer between 0 and 65535";
const HASH_COST = "'passwordHashCost' must be an integer between 4 and 31";
const HEADER_NAME = "a name of 'securityHeaders' cannot be empty nor contains invalid characters";
const HEADER_VALUE = "a value of 'securityHeaders' cannot be empty";

const invalidConfigs: [string, Partial<AppConfig>, string[]][] = [
    ['host vide', { host: '  ' }, ["'host' cannot be empty"]],
    ['port négatif', { port: -1 }, [PORT]],
    ['port trop grand', { port: 65536 }, [PORT]],
    ['port non entier', { port: 80.5 }, [PORT]],
    ['databaseUrl vide', { databaseUrl: '' }, ["'databaseUrl' cannot be empty"]],
    ['jwtSecret vide', { jwtSecret: ' ' }, ["'jwtSecret' cannot be empty"]],
    ['jwtExpiresIn chaîne vide', { jwtExpiresIn: ' ' }, [JWT_EXPIRES_IN]],
    ['jwtExpiresIn nul', { jwtExpiresIn: 0 }, [JWT_EXPIRES_IN]],
    ['jwtExpiresIn non entier', { jwtExpiresIn: 1.5 }, [JWT_EXPIRES_IN]],
    ['passwordHashCost trop petit', { passwordHashCost: 3 }, [HASH_COST]],
    ['passwordHashCost trop grand', { passwordHashCost: 32 }, [HASH_COST]],
    ['passwordHashCost non entier', { passwordHashCost: 10.5 }, [HASH_COST]],
    ['CORS activé sans origine', { corsEnabled: true, corsOrigins: [] }, ["'corsOrigins' cannot be empty if cors is enabled"]],
    ['CORS activé avec une origine vide', { corsEnabled: true, corsOrigins: ['https://app.test', ' '] }, ["An element of 'corsOrigins' cannot be empty if cors is enabled"]],
    ['uploadDir vide', { uploadDir: '' }, ["'uploadDir' cannot be empty"]],
    ['maxUploadSize nul', { maxUploadSize: 0 }, [positiveInteger('maxUploadSize')]],
    ['maxUploadSize non entier', { maxUploadSize: 1.5 }, [positiveInteger('maxUploadSize')]],
    ['maxBodySize négatif', { maxBodySize: -1 }, [positiveInteger('maxBodySize')]],
    ['maxBodySize non entier', { maxBodySize: 1.5 }, [positiveInteger('maxBodySize')]],
    ['allowedMimeTypes vide', { allowedMimeTypes: [] }, ["'allowedMimeTypes' cannot be empty"]],
    ['allowedMimeTypes avec un élément vide', { allowedMimeTypes: ['image/png', ''] }, ["An element of 'allowedMimeTypes' cannot be empty"]],
    ['nom de securityHeaders vide', { securityHeaders: { '': 'DENY' } }, [HEADER_NAME]],
    ['nom de securityHeaders avec un espace', { securityHeaders: { 'X Frame': 'DENY' } }, [HEADER_NAME]],
    ['valeur de securityHeaders vide', { securityHeaders: { 'X-Frame-Options': ' ' } }, [HEADER_VALUE]],
    ['nom et valeur de securityHeaders invalides', { securityHeaders: { 'X:Frame': '' } }, [HEADER_NAME, HEADER_VALUE]],
    ['rateLimitMax nul', { rateLimitMax: 0 }, [positiveInteger('rateLimitMax')]],
    ['rateLimitMax non entier', { rateLimitMax: 1.5 }, [positiveInteger('rateLimitMax')]],
    ['rateLimitWindowMs négatif', { rateLimitWindowMs: -1000 }, [positiveInteger('rateLimitWindowMs')]],
    ['rateLimitWindowMs non entier', { rateLimitWindowMs: 0.5 }, [positiveInteger('rateLimitWindowMs')]],
    ['defaultApiVersion sans le préfixe v', { defaultApiVersion: '1' }, ["'defaultApiVersion' must be in the following format : v[0-9]"]],
    ['defaultApiVersion sans numéro', { defaultApiVersion: 'version' }, ["'defaultApiVersion' must be in the following format : v[0-9]"]],
];

describe('verifyConfig — configuration valide', () => {
    it('ne signale aucun problème pour la configuration de test', () => {
        expect(verifyConfig(makeTestConfig())).toEqual([]);
    });

    it('accepte les valeurs limites, une durée en secondes, le CORS et les en-têtes bien formés', () => {
        expect(verifyConfig(makeTestConfig({ port: 0, passwordHashCost: 4 }))).toEqual([]);
        expect(verifyConfig(makeTestConfig({ port: 65535, passwordHashCost: 31, jwtExpiresIn: 3600 }))).toEqual([]);
        expect(verifyConfig(makeTestConfig({ corsEnabled: true, corsOrigins: ['https://app.test'] }))).toEqual([]);
        expect(verifyConfig(makeTestConfig({ securityHeaders: { 'X-Frame-Options': 'DENY' } }))).toEqual([]);
    });

    it('ignore les origines CORS quand le CORS est désactivé', () => {
        expect(verifyConfig(makeTestConfig({ corsEnabled: false, corsOrigins: [''] }))).toEqual([]);
    });
});

describe('verifyConfig — configuration invalide', () => {
    it.each(invalidConfigs)('%s', (_case, overrides, problems) => {
        expect(verifyConfig(makeTestConfig(overrides))).toEqual(problems);
    });

    it('cumule tous les problèmes, dans l\'ordre des vérifications', () => {
        expect(verifyConfig(makeTestConfig({ host: '', port: -1, uploadDir: '' }))).toEqual(["'host' cannot be empty", PORT, "'uploadDir' cannot be empty"]);
    });
});
