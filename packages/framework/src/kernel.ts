import type { AppConfig, ApiErrorResponse, Context, DatabaseAccess, MiddlewareFn, Response } from './types.ts';
import http from 'node:http';
import { Router } from './router.ts';
import { verifyConfig } from './validate-config.ts';
import { compose } from './middleware/compose.ts';
import { getClientIp } from './client-ip.ts';
import { DatabaseClient } from './database/client.ts';
import { serialize } from './serialize.ts';
import { lowerCaseHeaders } from './headers.ts';
import { pipeline } from 'node:stream/promises';

const SHUTDOWN_TIMEOUT = 8000; // en millisecondes

export interface KernelOptions {
    readonly middlewares?: readonly MiddlewareFn[];
    readonly onStop?: readonly (() => void)[]; // fonctions de nettoyage appelées par stop(), après la fermeture du serveur (ex : limiter.close)
}

// Si le body est déjà des octets (Buffer), on l'envoie tel quel. Sinon, on le sérialise selon format. 
// Si le body est un stream → pipeline(body, res), sans content-length
// C'est le SEUL endroit qui écrit la réponse sur le réseau.
const sendResponse = async (res: http.ServerResponse, response: Response): Promise<void> => {
    if (res.headersSent) { // SI la réponse est déjà partie, on sort
        return;
    }
    const payload = serialize(response); // objet → octets ; un Buffer ou un stream est rendu tel quel (pas de 2e sérialisation)
    // en-têtes en minuscules : un "Content-Type" du contrôleur remplace bien notre "content-type" au lieu de s'y ajouter
    const headers = { "content-type": payload.contentType, ...lowerCaseHeaders(response.headers) };

    if (payload.kind === "stream") {
        // taille inconnue : pas de content-length calculé, Node envoie en "Transfer-Encoding: chunked".
        // pipeline lit le flux morceau par morceau (jamais tout en mémoire) et propage ses erreurs.
        // Si le flux plante en cours de route, les en-têtes sont déjà partis : impossible d'envoyer un 500,
        // pipeline coupe alors la connexion (le client voit une réponse incomplète, pas une fausse réussite).
        res.writeHead(response.status, headers);
        await pipeline(payload.data, res);
        return;
    }

    // payload.data.length = nombre d'OCTETS (compressés s'il y a eu compression), donc la taille réelle envoyée
    res.writeHead(response.status, { ...headers, "content-length": payload.data.length });
    res.end(payload.data);
};

// fabrique une Response au format d'erreur unique
const errorResponse = (status: number, code: string, message: string, headers: Record<string, string> = {}): Response => {
    const body: ApiErrorResponse = { error: { status, message, code } };
    return { status, body, headers, format: "json" };
};

/**
 * on construit le contexte AVANT de consulter le routeur.
 * Ce qu'on ne connaît pas encore (params, version, nom de la route) reçoit une valeur provisoire,
 * remplacée par routeRequest si une route est trouvée. C'est pour ça que params, apiVersion et
 * routeName ne sont pas readonly dans Context : on les complète dans le MÊME objet, pour que les
 * middlewares globaux (ex : le logger...) voient ces valeurs.
 */
const createContext = (req: http.IncomingMessage, res: http.ServerResponse, config: AppConfig, db: DatabaseAccess): Context => {
    const parsedURL = new URL(req.url ?? "/", "http://localhost");
    return {
        method: req.method ?? "GET",
        url: parsedURL,
        path: parsedURL.pathname,
        headers: req.headers,
        params: {},  // provisoire : rempli après le routage
        query: parsedURL.searchParams,
        body: undefined,  // TODO : body parser
        apiVersion: config.defaultApiVersion,  // provisoire : remplacé par la version de la route trouvée
        config: config,
        db,
        ip: getClientIp(req.socket.remoteAddress, req.headers["x-forwarded-for"], config.trustProxy), // la vraie IP du client, même derrière Traefik
        rawReq: req,
        rawRes: res,
    };
};

/**
 * le routage est la dernière étape de la chaîne GLOBALE de middleware.
 */
const routeRequest = async (ctx: Context): Promise<void> => {
    const match = Router.resolve(ctx.method, ctx.path, ctx.config.defaultApiVersion);

    if (match.kind === "not-found") {
        ctx.response = errorResponse(404, "NOT_FOUND", "Route not found");
        return;
    }

    if (match.kind === "method-not-allowed") {
        ctx.response = errorResponse(405, "METHOD_NOT_ALLOWED", "Method not allowed", { allow: match.allowed.join(", ") });
        return;
    }

    // la route est trouvée : on complète le MÊME objet ctx (pas de copie {...ctx})
    ctx.params = match.params;
    ctx.apiVersion = match.version ?? ctx.config.defaultApiVersion;
    ctx.routeName = match.name;

    // on exécute les middlewares propres à la route, puis le contrôleur, dans UNE SEULE chaîne.
    // Le contrôleur est exécuté APRÈS tous les middlewares, et son résultat est rangé dans ctx.response.
    const controller = match.controller;
    await compose(match.middlewares, async (routeCtx) => {
        routeCtx.response = await controller(routeCtx); 
    })(ctx);
};

/**
 * La fonction appelée à chaque requête HTTP. Séparée de createKernel pour pouvoir
 * la tester avec un vrai serveur HTTP sans démarrer tout le kernel.
 */
export const createRequestHandler = (config: AppConfig, db: DatabaseAccess, globalMiddlewares: readonly MiddlewareFn[] = []) => {
    // la chaîne est assemblée UNE fois, au démarrage, puis réutilisée pour chaque requête
    const runChain = compose(globalMiddlewares, routeRequest);

    return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
        try {
            const ctx = createContext(req, res, config, db);

            await runChain(ctx);

            // UN SEUL envoi, après que toute la chaîne est revenue.
            // Si personne n'a produit de réponse (un middleware n'a ni répondu ni appelé next),
            // c'est un bug du serveur : 500.
            const response = ctx.response ?? errorResponse(500, "INTERNAL_ERROR", "Internal Server Error");
            await sendResponse(res, response);
        }
        catch (error: unknown) {
            // dernier filet. Plus tard, l'errorHandler (middleware) gérera les erreurs
            // normales ; on n'arrivera ici que si un middleware placé AVANT lui plante.
            console.error(error);
            const response = errorResponse(500, "INTERNAL_ERROR", "Internal Server Error");
            await sendResponse(res, response);
        }
    };
};

export interface Kernel {
    start: () => Promise<void>;
    stop: () => Promise<void>;
}

// createKernel reçoit un 2e paramètre facultatif (pour les middlewares globaux) 
// pour pouvoir tester le kernel avec un vrai serveur HTTP sans démarrer tout le kernel.
export const createKernel = (config: AppConfig, options: KernelOptions = {}): Kernel => {
    let server: http.Server | undefined; // variable qui va stocker le serveur (accessible par le startServ mais aussi le stopServ)
    let db: DatabaseClient | undefined;

    const startServ = async () => {
        const configErrors = verifyConfig(config); // on récupère la liste des problèmes de configuration repérés par verifyConfig
        if (configErrors.length !== 0) { // si ce tableau n'est pas vide = erreurs de config
            throw new Error(`Invalid configuration:\n- ${configErrors.join("\n- ")}`);
        }

        db = new DatabaseClient({ connectionString: config.databaseUrl });
        await db.connect();

        server = http.createServer(createRequestHandler(config, db, options.middlewares));

        await new Promise<void>((resolve, reject) => {
            server?.once('error', (error) => {
                reject(error);
            });
            server?.listen(config.port, config.host, () => {
                resolve();
                console.log(`listening on http://${config.host}:${config.port}`);
            });
        });

        // process.once et pas .on car on veut que ça se déclance qu'une fois puisque c'est pour stopper ler serveur.
        process.once("SIGTERM", onSignal);
        process.once("SIGINT", onSignal);
    };

    const stopServ = async () => {
        if (server === undefined || db === undefined) {
            return;
        }

        process.off("SIGTERM", onSignal);
        process.off("SIGINT", onSignal);

        const currentServer = server;
        const currentDb = db;

        // on met le server à undefined, 
        // comme ça si il y a deux appels simultanés à close, 
        // le premier fonctionne et le deuxieme passe dans le if undefined
        server = undefined;
        db = undefined;

        const forceCloseTimer = setTimeout(() => {
            console.warn("timeout : force close");
            currentServer.closeAllConnections();
        }, SHUTDOWN_TIMEOUT);

        try {
            await new Promise<void>((resolve, reject) => {
                currentServer.close((err) => {
                    clearTimeout(forceCloseTimer);
                    if (err) {
                        reject(err);
                        return;
                    }
                    resolve();
                    console.log("Server shutdown");
                });
            });
        }
        finally {
            // nettoyage des middlewares (ex : minuteurs du rate limit), APRÈS la fermeture :
            // les requêtes en cours ont fini, plus aucune ne peut recréer de minuteur.
            // finally : on nettoie même si la fermeture du serveur a échoué.
            options.onStop?.forEach((cleanup) => { cleanup(); });
            await currentDb.close();
        }
    };

    const onSignal = async (signal: NodeJS.Signals): Promise<void> => {
        console.log(`${signal} : server closing`);
        try {
            await stopServ();
            process.exitCode = 0;
        }
        catch (error: unknown) {
            console.error(error);
            process.exitCode = 1; // pour que docker sache que l'arret c'est mal passé. 
        }
    };

    return {
        start: startServ,
        stop: stopServ,
    };
};
