import type { MiddlewareFn } from '../types.ts';
import { getHeader } from '../headers.ts';

export interface MetricsSnapshot {
    readonly uptimeSeconds: number;
    readonly requests: number;
    readonly byStatus: Readonly<Record<string, number>>;
    readonly rateLimited: number; // réponses 429
    readonly compressed: number; // réponses avec Content-Encoding
    readonly averageDurationMs: number;
    readonly maxDurationMs: number;
}

export interface Metrics {
    readonly middleware: MiddlewareFn;
    readonly snapshot: () => MetricsSnapshot;
}

const round = (value: number): number => Math.round(value * 100) / 100;

// compteurs en mémoire ; à placer en premier pour voir la réponse finale (compressée ou 429)
export const metrics = (): Metrics => {
    const startedAt = performance.now();
    const byStatus = new Map<string, number>();
    let requests = 0;
    let compressed = 0;
    let totalDurationMs = 0;
    let maxDurationMs = 0;

    const middleware: MiddlewareFn = async (ctx, next) => {
        const start = performance.now();
        let failed = false;
        try {
            await next();
        } catch (error: unknown) {
            failed = true;
            throw error;
        } finally {
            const duration = performance.now() - start;
            const status = failed ? '500' : String(ctx.response?.status ?? '-');
            requests += 1;
            totalDurationMs += duration;
            maxDurationMs = Math.max(maxDurationMs, duration);
            byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
            if (!failed && ctx.response !== undefined && getHeader(ctx.response.headers, 'content-encoding') !== undefined) {
                compressed += 1;
            }
        }
    };

    const snapshot = (): MetricsSnapshot => ({
        uptimeSeconds: round((performance.now() - startedAt) / 1000),
        requests,
        byStatus: Object.fromEntries(byStatus),
        rateLimited: byStatus.get('429') ?? 0,
        compressed,
        averageDurationMs: requests === 0 ? 0 : round(totalDurationMs / requests),
        maxDurationMs: round(maxDurationMs),
    });

    return { middleware, snapshot };
};
