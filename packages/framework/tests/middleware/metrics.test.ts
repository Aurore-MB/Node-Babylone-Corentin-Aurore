import { describe, it, expect, afterEach, vi } from 'vitest';
import { metrics } from '../../src/middleware/metrics.ts';
import type { Response } from '../../src/types.ts';
import { makeFakeCtx } from '../helpers/fake-context.ts';

const respond = (status: number, headers: Record<string, string> = {}): Response => ({ status, body: {}, headers, format: 'json' });

afterEach(() => {
    vi.useRealTimers();
});

describe('metrics', () => {
    it('part de zéro', () => {
        expect(metrics().snapshot()).toMatchObject({ requests: 0, byStatus: {}, rateLimited: 0, compressed: 0, averageDurationMs: 0, maxDurationMs: 0 });
    });

    it('compte les statuts, les 429, les réponses compressées et les durées', async () => {
        vi.useFakeTimers();
        const { middleware, snapshot } = metrics();
        const run = async (response: Response | undefined, durationMs: number): Promise<void> => {
            const ctx = makeFakeCtx();
            await middleware(ctx, async () => {
                vi.advanceTimersByTime(durationMs);
                ctx.response = response;
            });
        };

        await run(respond(200, { 'Content-Encoding': 'gzip' }), 10);
        await run(respond(429), 30);
        await run(undefined, 20);

        expect(snapshot()).toMatchObject({
            requests: 3,
            byStatus: { '200': 1, '429': 1, '-': 1 },
            rateLimited: 1,
            compressed: 1,
            averageDurationMs: 20,
            maxDurationMs: 30,
        });
    });

    it('compte une exception comme un 500 et la relance', async () => {
        const { middleware, snapshot } = metrics();

        await expect(middleware(makeFakeCtx(), async () => { throw new Error('boom'); })).rejects.toThrow('boom');
        expect(snapshot().byStatus).toEqual({ '500': 1 });
    });
});
