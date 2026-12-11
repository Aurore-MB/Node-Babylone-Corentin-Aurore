import { describe, it, expect } from 'vitest';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { bodyParser } from '../../src/middleware/body-parser.ts';
import { HttpError } from '../../src/errors.ts';
import { verifyConfig } from '../../src/validate-config.ts';
import type { Context } from '../../src/types.ts';
import { makeFakeCtx, makeTestConfig } from '../helpers/fake-context.ts';

// faux flux de requête contenant `body`
const makeReq = (body: string): IncomingMessage => {
    const req = new IncomingMessage(new Socket());
    if (body !== '') {
        req.push(Buffer.from(body));
    }
    req.push(null);
    return req;
};

const run = async (
    body: string,
    headers: Context['headers'],
): Promise<{ ctx: Context; called: boolean }> => {
    const rawReq = makeReq(body);
    const ctx = makeFakeCtx({ rawReq, headers });
    let called = false;
    await bodyParser()(ctx, async () => {
        called = true;
    });
    return { ctx, called };
};

const json = (body: string): Context['headers'] => ({
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(body)),
});

// vérifie que la promesse rejette avec ce statut et ce code
const expectHttpError = async (promise: Promise<unknown>, status: number, code: string): Promise<void> => {
    const error: unknown = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    if (error instanceof HttpError) {
        expect(error.status).toBe(status);
        expect(error.code).toBe(code);
    }
};

describe('bodyParser', () => {
    it('range le JSON dans ctx.body puis appelle la suite', async () => {
        const body = '{"title":"Lyon"}';
        const { ctx, called } = await run(body, json(body));

        expect(ctx.body).toEqual({ title: 'Lyon' });
        expect(called).toBe(true);
    });

    it('sans corps, ctx.body reste undefined', async () => {
        const { ctx, called } = await run('', {});

        expect(ctx.body).toBeUndefined();
        expect(called).toBe(true);
    });

    it('corps chunked vide : ctx.body reste undefined', async () => {
        const { ctx } = await run('', { 'content-type': 'application/json', 'transfer-encoding': 'chunked' });

        expect(ctx.body).toBeUndefined();
    });

    it('JSON invalide → 400', async () => {
        const body = '{"title":';
        await expectHttpError(run(body, json(body)), 400, 'INVALID_JSON');
    });

    it('Content-Length annoncé trop grand → 413', async () => {
        await expectHttpError(run('', { 'content-type': 'application/json', 'content-length': '5000' }), 413, 'PAYLOAD_TOO_LARGE');
    });

    it('corps réel trop grand sans Content-Length (chunked) → 413', async () => {
        const body = JSON.stringify({ text: 'x'.repeat(2000) }); // > maxBodySize (1024)
        await expectHttpError(
            run(body, { 'content-type': 'application/json', 'transfer-encoding': 'chunked' }),
            413,
            'PAYLOAD_TOO_LARGE',
        );
    });

    it('type non JSON → 415', async () => {
        await expectHttpError(run('hello', { 'content-type': 'text/plain', 'content-length': '5' }), 415, 'UNSUPPORTED_MEDIA_TYPE');
    });

    it('multipart : appelle la suite sans consommer le flux', async () => {
        const rawReq = makeReq('--boundary...');
        const ctx = makeFakeCtx({ rawReq, headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': '13' } });
        await bodyParser()(ctx, async () => undefined);

        expect(ctx.body).toBeUndefined();
        expect(rawReq.readableLength).toBeGreaterThan(0); // octets toujours dans le flux
    });

    it("la config refuse un maxBodySize qui n'est pas un entier positif", () => {
        expect(verifyConfig(makeTestConfig({ maxBodySize: 0 }))).toContain("'maxBodySize' must be a positive integer");
        expect(verifyConfig(makeTestConfig({ maxBodySize: 1.5 }))).toContain("'maxBodySize' must be a positive integer");
    });
});
