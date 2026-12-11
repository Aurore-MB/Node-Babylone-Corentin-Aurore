import type { IncomingMessage } from 'node:http';
import type { MiddlewareFn } from '../types.ts';
import { HttpError } from '../errors.ts';

const tooLarge = (): HttpError => new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');

// valeur d'en-tête sous forme de string (undefined si absente ou multiple)
const single = (value: string | string[] | undefined): string | undefined => {
    return typeof value === 'string' ? value : undefined;
};

// lit le flux ; rejette en 413 dès que la limite est dépassée
export const readBody = (req: IncomingMessage, limit: number): Promise<Buffer> =>
    new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;

        const onData = (chunk: Buffer): void => {
            size += chunk.length;
            if (size > limit) {
                req.off('data', onData);
                req.resume(); // vide le reste sans le stocker (un throw détruirait la connexion)
                reject(tooLarge());
                return;
            }
            chunks.push(chunk);
        };

        req.on('data', onData);
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });

/**
 * Lit le corps JSON et le range dans ctx.body (unknown : le validateur le vérifiera).
 * À placer après errorHandler : ses 400/413/415 sortent au format d'erreur unique.
 */
export const bodyParser = (): MiddlewareFn => {
    return async (ctx, next) => {
        const contentLength = Number(single(ctx.headers['content-length']) ?? 0);
        const hasBody = contentLength > 0 || ctx.headers['transfer-encoding'] !== undefined;
        const mediaType = (single(ctx.headers['content-type']) ?? '').split(';')[0]?.trim().toLowerCase();

        // pas de corps, ou upload : le flux est laissé au module d'upload
        if (!hasBody || mediaType === 'multipart/form-data') {
            await next();
            return;
        }

        // taille annoncée trop grande : refus sans rien lire
        if (contentLength > ctx.config.maxBodySize) {
            throw tooLarge();
        }

        if (mediaType !== 'application/json') {
            throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json');
        }

        // Content-Length peut mentir ou manquer (chunked) : on recompte pendant la lecture
        const raw = await readBody(ctx.rawReq, ctx.config.maxBodySize);

        if (raw.length > 0) {
            try {
                const parsed: unknown = JSON.parse(raw.toString('utf8'));
                ctx.body = parsed;
            } catch {
                throw new HttpError(400, 'INVALID_JSON', 'Request body is not valid JSON');
            }
        }

        await next();
    };
};
