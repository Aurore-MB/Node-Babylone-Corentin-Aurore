import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Contexte reçu par un contrôleur et un middleware 
 */
export interface Context {
    // Infos de la requête HTTP
    readonly method: string; 
    readonly url: URL; 
    readonly path: string; 
    readonly headers: Record<string, string | string[] | undefined>;

    // Paramètres extraits par le routeur et le parser
    readonly params: Record<string, string>;
    readonly query: URLSearchParams;
    readonly body: unknown;

    readonly routeName?: string; // log du middleware 
    readonly apiVersion: string; // adapter le format de la réponse selon la version de l'API, si aucune version n'est précisée dans la route, le framework applique la version par défaut dans config
    user?: { 
        id: string; 
        role: string; 
    };

    readonly config: AppConfig;
    readonly db: DatabaseClient;
    readonly ip: string;

    // Réponse en cours de construction (utile pour les middlewares au retour)
    response?: Response;

    // Accès aux objets bruts Node.js si besoin (ex: streaming de fichiers ou SSE)
    readonly rawReq: IncomingMessage;    
    readonly rawRes: ServerResponse;
}

export interface AppConfig {
    readonly host: string;
    readonly port: number;
    readonly databaseUrl: string;
    readonly jwtSecret: string;
    readonly jwtExpiresIn: string | number;
    readonly passwordHashCost: number;
    readonly corsEnabled: boolean;
    readonly corsOrigins: readonly string[];
    readonly uploadDir: string;
    readonly maxUploadSize: number;
    readonly allowedMimeTypes: readonly string[];
    readonly securityHeaders: Readonly<Record<string, string>>;
    readonly rateLimitMax: number;
    readonly rateLimitWindowMs: number;
    readonly defaultApiVersion: string;
}

// TODO: définir les méthodes de la base de données (ex: table, transaction, etc.)
export interface DatabaseClient {
    // table<T extends Record<string, unknown>>(tableName: string): QueryBuilder<T>;
    // transaction<T>(callback: (trx: DatabaseClient) => Promise<T>): Promise<T>;
}

/**
 * réponse qu'un contrôleur renvoie : un statut et un corps.
 */
export interface Response {
    readonly status: number;
    readonly body: unknown;
    readonly headers: Record<string, string>;
    readonly format: string;
}

export type ResponseSerializer = (body: unknown) => string | Buffer | NodeJS.ReadableStream;

/**
 * fonctions partagées par les middlewares et les contrôleurs pour construire la réponse HTTP
 */
export type NextFunction = () => Promise<void>;

export type MiddlewareFn = (ctx: Context, next: NextFunction) => Promise<void> | void;

export type Controller = (context: Context) => Response | Promise<Response>;

/**
 * Format d'erreur unique 
 */
export interface ApiErrorDetail { 
    readonly field?: string; 
    readonly message: string; 
    readonly code?: string; 
} 
    
export interface ApiErrorResponse {
    readonly error: { 
        readonly status: number; 
        readonly message: string; 
        readonly code: string; // Ex: 'VALIDATION_ERROR', 'NOT_FOUND', 'UNAUTHORIZED' 
        readonly details?: ApiErrorDetail[]; 
    }; 
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type RouteMatch = 
    | {kind: "found"; controller: Controller; params: Record<string, string>; version: string | undefined}
    | {kind: "method-not-allowed"; allowed: string[]}
    | {kind: "not-found"};


export type Segment =  // un segment peut etre de l'un de ces trois types
    | {kind: "literal"; value: string} // le plus simple, pas de parametres etc. Par exemple users dans /users/{id} c'est litteral
    | {kind: "param"; name: string; suffix: string} // ici c'est le parametre justement, donc {id} dans users/id. Il peut avoir un suffixe genre .json dans {fileName}.json
    | {kind: "wildcard"; name: string}; // c'est la fin de chemin entière. La syntaxe c'est : {path*}. (une * juste avant de fermer les accolades)

/* 
    wildcard ou fin de chemin entière exemple :

    Si on décalre la route GET /uploads/{path*}
    ALORS quand un user va faire la requete : GET /uploads/2026/05/UseCaseDiagram.pdf
    le parametre path va contenir tout le reste de l'URL : 2026/05/UseCaseDiagram.pdf
    
    Alors qu'avec un param normal ({path} sans le *), le paramètre path aurait contenu seulement 2026
*/

export interface Entry {
    controller: Controller;
    paramNames: string[]; // on garde les paramètres de la route dans un tableau, dans l'ordre
}

export interface RouteNode {
    literals: Map<string, RouteNode>;
    params: Map<string, RouteNode>;
    wildcard: Map<string, Entry> | undefined;
    handlers: Map<string, Entry>;
}

export interface Hit {
    handlers: Map<string, Entry>; // les routes de ce chemin par methods
    captured: string[]; // les valeurs capturées dans 'lordre
}

export interface RouteOptions {
    readonly version?: string | false
}


// un registre contient les route D'UNE SEULE VERSION
export interface Registry {
// Double map pour gérer le cas d'erreur 405 si mauvaise methode
// La première clé string c'est le chemin. Puis la valeur c'est une map dont la clé string est la méthode.
// Donc pour chasue chemin on a toutes ses méthodes
    staticRoutesMap: Map<string, Map<string, Controller>>;

// arbre des routes dynamiques
    dynamicRoutesRoot: RouteNode;
}

export interface Target {
    registry: Registry;
    path: string;
    version: string | undefined;
}