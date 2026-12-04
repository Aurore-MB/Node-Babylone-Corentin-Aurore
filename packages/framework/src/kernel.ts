import type { AppConfig, ApiErrorResponse, Context, RouteMatch } from './types.ts';
import http from 'node:http'
import { Router } from './router.ts';
import { verifyConfig } from './validate-config.ts';

const SHUTDOWN_TIMEOUT = 8000; // en millisecondes


// La fonction le renvoie rien car elle agit direct sur la response
const sendJSON = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void => {
    if (res.headersSent) { // SI la réponse est déjà partie, on sort
        return;
    }

    const bodyInJSON = JSON.stringify(body); // convertir l'objet (le body) en string format JSON.

    const bodyLenght = Buffer.byteLength(bodyInJSON); // pas .lenght directement car certains caractères font + de 1 octet et ça lenght ne le voit pas. la réponse serait alors coupée. 

    res.writeHead(status, { "content-length": bodyLenght, "content-type": "application/json", ...headers }) // envoyer les en-tetes. ...headers copie chaque entrée de headers.

    res.end(bodyInJSON) // envoyer le body
}

export interface Kernel {
    start: () => Promise<void>; // fonction pour démarrer le serveur (renvoie une promesse)
    stop: () => Promise<void>; // fonction pour arreter le serveur (renvoie une promesse)
};

export const createKernel = (config: AppConfig): Kernel => { // créer l'objet Kernel
    let server: http.Server | undefined; // variable qui va stocker le serveur (accessible par le startServ mais aussi le stopServ)

    const startServ = async () => {
        const configErrors = verifyConfig(config); // on récupère la liste des problèmes de configuration repérés par verifyConfig
        if (!(configErrors.length === 0)) { // si le tableau renvoyé par verifyConfig n'est pas vide ça veut dire qu'il y a des erreurs de config
            throw new Error(`Invalid configuration:\n- ${configErrors.join("\n- ")}`); // on donne la liste de toutes le erreurs recensées dans le tableau d'erreurs
        }

        // TODO : Ouvrir la BDD ici (2.1 du sujet le demande)

        server = http.createServer(async (req, res) => {

            try {
                const method = req.method ?? "GET"; // si req.method n'existe pas alors on lui donne "GET" par défaut
                const url = req.url ?? "/"; // si req.url est n'existe pas alors on lui donne "/" par défaut
                const parsedURL = new URL(url, "http://localhost");

                const ip = req.socket.remoteAddress ?? "unknownIpAddress"; // Le Context veut un champ ip.
                // req.socket.remoteAdress vaut string OU undefined. Si c'est undefined on lui passe alors une string par défaut ("unknownIpAddress") 


                const match = Router.resolve(method, parsedURL.pathname, config.defaultApiVersion);

                // -----------------------------------------------------------------------
                // SI LA ROUTE RECHERCHEE N'EXISTE PAS (Router.resolve a renvoyé "not-found")
                // ON RENVOIE UNE ERREUR 404 ROUTE NOT FOUND
                if (match.kind === "not-found") {
                    const errorResponse: ApiErrorResponse = {
                        "error": {
                            status: 404,
                            message: "Route not found",
                            code: "NOT_FOUND"
                        }
                    };
                    sendJSON(res, errorResponse.error.status, errorResponse); // on envoie le status puis l'error en entière. 
                    return;
                }

                // SI LA ROUTE RECHERCHEE EXISTE MAIS PAS AVEC CETTE METHOD
                // ON RENVOIE UNE ERREUR 405 METHOD NOT ALLOWED
                //
                if (match.kind === "method-not-allowed") {
                    const errorResponse: ApiErrorResponse = {
                        "error": {
                            status: 405,
                            message: "Method not allowed",
                            code: "METHOD_NOT_ALLOWED"
                        }
                    };
                    sendJSON(res, errorResponse.error.status, errorResponse, {allow: match.allowed.join(", ")}); // on envoie le status puis l'error en entière. 
                    return;
                }

                const endpointController = match.controller; // ici la route avec la method est trouvée donc on récupère son controller.
                // -----------------------------------------------------------------------

                const context: Context = {
                    method: method,
                    url: parsedURL,
                    path: parsedURL.pathname,
                    headers: req.headers,
                    // -----
                    params: match.params,
                    query: parsedURL.searchParams,
                    body: undefined,
                    apiVersion: match.version ?? config.defaultApiVersion,
                    config: config,
                    db: {},
                    ip: ip,
                    rawReq: req,
                    rawRes: res
                };

                // on range le résultat de l'appel au Controller dans controllerResult
                const controllerResult = await endpointController(context);

                // on envoie la reponse grace à sendJSON
                sendJSON(res, controllerResult.status, controllerResult.body, controllerResult.headers);
            }
            catch (error: unknown) {
                const errorResponse: ApiErrorResponse = {
                    "error": {
                        status: 500,
                        message: "Internal Server Error", // on ne met pas le message d'erreir car il pourrait contenir un détail sensible de l'application que le client ne doit pas voir
                        code: "INTERNAL_ERROR"
                    }
                };
                console.error(error); // c'est ici qu'on l'affiche pour nous, pas dans le message envoyé au client
                sendJSON(res, errorResponse.error.status, errorResponse);
            }
        });

        await new Promise<void>((resolve, reject) => {
            server?.once('error', (error) => {
                reject(error)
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

        if (server === undefined) {
            return;
        }

        process.off("SIGTERM", onSignal);
        process.off("SIGINT", onSignal);

        const currentServer = server;

        // on met le server à undefined, 
        // comme ça si il y a deux appels simultanés à close, 
        // le premier fonctionne et le deuxieme passe dans le if undefined
        server = undefined;

        const forceCloseTimer = setTimeout(() => {
            console.warn("timeout : force close");
            currentServer.closeAllConnections();
        }, SHUTDOWN_TIMEOUT);

        /*try {

        }
        catch {

        }
        finally {
            // TODO : Fermer la BDD ici (2.12 du sujet le demande)
        }*/

        await new Promise<void>((resolve, reject) => {
            currentServer.close((err) => {
                clearTimeout(forceCloseTimer)
                if (err) {
                    reject(err);
                    return;
                }
                resolve();
                console.log("Server shutdown");
            });
        })
    };

    const onSignal = async (signal: NodeJS.Signals): Promise<void> => {
        console.log(`${signal} : server closing`)
        try {
            await stopServ();
            process.exitCode = 0;
        }
        catch (error: unknown) {
            console.error(error);
            process.exitCode = 1; // pour que docker sache que l'arret c'est mal passé. 
        }
    }

    return {
        start: startServ,
        stop: stopServ,
    }
};