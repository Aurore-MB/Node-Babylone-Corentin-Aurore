import { describe, it, expect } from 'vitest';
import * as framework from '../src/index.ts';
import { Router } from '../src/router.ts';
import { createKernel } from '../src/kernel.ts';
import { v } from '../src/validation/validators.ts';

const publicExports = [
    'compose', 'logger', 'rateLimit', 'metrics', 'errorHandler', 'compression', 'securityHeaders', 'cors', 'bodyParser',
    'authenticate', 'requireRole', 'signToken', 'verifyToken', 'hashPassword', 'verifyPassword',
    'serialize', 'registerFormat', 'resetFormats', 'HttpError', 'unauthorized', 'Schema', 'ValidationError', 'v',
    'DatabaseClient', 'parseUpload', 'saveFile', 'deleteFile', 'serveFile', 'safePath', 'Router', 'createKernel',
];

describe('index — API publique du framework', () => {
    it('exporte exactement les éléments prévus, ni plus ni moins', () => {
        expect(Object.keys(framework).sort()).toEqual([...publicExports].sort());
    });

    it('réexporte les mêmes objets que les modules d\'origine', () => {
        expect(framework.Router).toBe(Router);
        expect(framework.createKernel).toBe(createKernel);
        expect(framework.v).toBe(v);
    });

    it('les erreurs exportées sont de vraies classes d\'erreur', () => {
        expect(new framework.HttpError(404, 'NOT_FOUND', 'Route not found')).toBeInstanceOf(Error);
        expect(framework.unauthorized('Missing token')).toBeInstanceOf(framework.HttpError);
    });
});
