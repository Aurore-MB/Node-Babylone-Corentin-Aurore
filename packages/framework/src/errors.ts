import type { ApiErrorDetail } from './types.ts';

export interface HttpErrorOptions {
    readonly details?: readonly ApiErrorDetail[]; // détail champ par champ (ex : erreurs de validation 422)
    readonly headers?: Readonly<Record<string, string>>; // en-têtes à ajouter à la réponse (ex : WWW-Authenticate pour un 401)
}

/**
 * Erreur HTTP « voulue » : le code qui la lance (contrôleur, middleware, validateur...)
 * choisit le statut, le code et le message, et accepte qu'ils soient envoyés au client.
 *
 *   throw new HttpError(404, 'NOT_FOUND', 'Journey not found');
 *
 * Toute AUTRE erreur (bug, erreur du pilote de base de données...) est considérée comme interne :
 * l'errorHandler la remplace par un 500 générique, sans jamais révéler son message.
 */
export class HttpError extends Error {
    readonly status: number;
    readonly code: string;
    readonly details: readonly ApiErrorDetail[] | undefined;
    readonly headers: Readonly<Record<string, string>>;

    constructor(status: number, code: string, message: string, options: HttpErrorOptions = {}) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
        this.code = code;
        this.details = options.details;
        this.headers = options.headers ?? {};
    }
}

// 401 standard : WWW-Authenticate indique au client d'envoyer un jeton Bearer
export const unauthorized = (message: string): HttpError => {
    return new HttpError(401, 'UNAUTHORIZED', message, { headers: { 'www-authenticate': 'Bearer' } });
};
