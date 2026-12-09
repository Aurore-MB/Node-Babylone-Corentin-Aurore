import { compilePattern, splitRequestPath } from './pattern.ts';
import { createNode, findRoute, insertRoute } from './trie.ts';
import type { Controller, Registry, HttpMethod, RouteOptions, RouteNode, RouteMatch, Target } from './types.ts';


const UNVERSIONED = "@unversioned"; // on veut pouvoir avoir des routes non versionnées, comme /health par exemple
const DEFAULT_VERSION = "@default";
const VERSION_PATTERN = /^v\d+$/; // les versions doivent etre de ce format : v1, v2, v10...
const VERSIONED_PATH = /^\/(v\d+)(\/.*)?$/; // les routes doivent etre de ce format : "/v1/users/42"


const registries = new Map<string, Registry>(); // la map qui contient tous les registry

// récupérer le registre depuis une clé, ou le créer si il n'existe pas
const registryFor = (key: string): Registry => {
    let registry = registries.get(key); // on récupère le registry avec la clé dans la map registries
    if (registry === undefined) { // si le registry associé à cette ckey n'existe pas alors on le crée et on l'ajoute dans registries
        registry = { staticRoutesMap: new Map(), dynamicRoutesRoot: createNode() };
        registries.set(key, registry);
    }
    return registry;
}


// facilite les messages d'erreurs
const describe = (key: string): string => {
    if (key === UNVERSIONED) {
        return "no version";
    }
    if (key === DEFAULT_VERSION) {
        return "default version";
    }
    return key;
};





// ajoute une route dans la map 'routes'.
const addRoute = (method: HttpMethod, path: string, controller: Controller, options: RouteOptions = {}): void => {

    if (!path.startsWith("/")) { // si le chemin ne commence pas par /
        throw new Error(`Route ${path} must start with "/"`);
    }

    const version = options.version; // on récupère la version

    if (typeof version === "string" && !VERSION_PATTERN.test(version)) { // si la version est une string mais qui ne respecte pas le format attendu pour une version on return une error
        throw new Error(`Route ${method} ${path}: invalid version "${version}" (expected v1, v2...)`);
    }

    // ICI SI VERSION EST UNE STRING ELLE A FORCEMENT LE BON FORMAT
    // si version vaut false alors c'est unversioned
    // sinon c'est que c'est une string donc on garde notre version
    // SAUF SI C'EST undefined, dans ce cas la on prend la version par defaut
    const key = version === false ? UNVERSIONED : version ?? DEFAULT_VERSION

    const registry = registryFor(key);

    if (path.includes("{") || path.includes("}")) { // si la route contient { ou } alors c'est une route dynamique
        const segments = compilePattern(path); // on découpe le path en différents segments

        // si c'est literal (donc pas un param) on met une liste vide
        // sinon on met son nom
        // et flatMap met ces listes bout à bout pour les avoir dand l'ordre.
        const paramNames = segments.flatMap((segment) => segment.kind === "literal" ? [] : [segment.name]);

        const inserted = insertRoute(registry.dynamicRoutesRoot, segments, method, { controller, paramNames }) // range la route dans l'abre et renvoie flase si la route existe déjà
        if (!inserted) {
            throw new Error(`Route ${method} ${path} already exists (${describe(key)}).`);
        }
        return;
    }

    let methods = registry.staticRoutesMap.get(path); // on recupere la Map des méthodes de ce chemin (undefined si il n'y en a pas)

    if (methods === undefined) { // si la route n'a aucune méthode associée dans la map de routes
        methods = new Map<string, Controller>(); // on en crée une vide
        registry.staticRoutesMap.set(path, methods); // on range la map vide qu'on vient de créer, dans la map routes au niveau de la clé de la route 
    }

    // A PARTIR D'ICI LA ROUTE A FORCEMENT UNE MAP DE METHODES ASSOCIÉE (qui peut etre vide)
    if (methods.has(method)) { // si la route a déjà cette méthode dans sa map
        throw new Error(`Route ${method} ${path} already exists (${describe(key)}).`); // on la refuse
    }

    methods.set(method, controller) // méthods n'est pas une copie de la Map de routes, mais bien une référence. Donc ici ça l'ajoute dans la Map route. 
};





// Fonction qui cherche dans la route dans la map des routes statiques D'UN REGISTRE. 
// Renvoie not found si elle n'y est pas 
const lookupStatic = (registry: Registry, method: string, path: string): RouteMatch => {
    const methods = registry.staticRoutesMap.get(path); // on recupere la Map de methodes associée à la clé {path} dans la Map routes (car la map routes associe une string à une Map de methods) 

    if (methods === undefined) { // si pas de routes dans les routes statiques DE CE REGSITRE
        return {kind: "not-found"};
    }

    const controller = methods.get(method); // on récupère le controller associée à la méthode
    if (controller === undefined) { // si il n'y a pas de controller associé (donc la route existe bien mais juste pas avec cette method)
        return { kind: "method-not-allowed", allowed: [...methods.keys()].sort() };
    }
    
    return { kind: "found", controller: controller, params: {}, version: undefined }; // ici les params sont vides pour une route statique
}


// Fonction qui cherche dans l'arbre des routes dynamiques D'UN REGISTRE. 
const lookupDynamic = (registry: Registry, method: string, path: string): RouteMatch => {
    const segments = splitRequestPath(path); // renvoie undefined si le décoadage à eu un problèle

    if (segments === undefined) { // si le décodage a eu un problème alors c'est un 404 route not found
        return { kind: "not-found" };
    }

    const hit = findRoute(registry.dynamicRoutesRoot, segments); // cherche dans l'abre des routes dynamiques
    if (hit === undefined) { // si la route n'est pas dans l'arbre dynamique
        return { kind: "not-found" };
    }

    const entry = hit.handlers.get(method);
    // ici la route existe forcément dans l'arbre.
    // Donc si entry est undefined (la methode n'existe pas pour cette route)
    // on renvoie un 405 avec la liste des methods qui existent
    if (entry === undefined) {
        return { kind: "method-not-allowed", allowed: [...hit.handlers.keys()].sort() };
    }

    // Sinon on crée un objet params avec avec :
    // les noms des parametres donnés par entry.paramNames
    // et les valeurs des parametres données par hit.captured
    // (les deux sont prévus pour renvoyer leurs infos dans l'ordre) 
    const params = Object.fromEntries(entry.paramNames.map((name, index): [string, string] => [name, hit.captured[index]]));
    return { kind: "method-not-allowed", allowed: [...hit.handlers.keys()].sort()};
}


// Fonction qui cherche la route dans la map de routes statiques PUIS dans l'arbre des routes dynamiques. DANS LE REGISTRY QU'ON LUI DONNE
const lookup = (registry: Registry, method: string, path: string): RouteMatch => { // cette fonction renvoie un RouteMatch

    // D'ABORD LES ROUTES STATIQUES CAR ELLES DOIVENT TOUJOURS L'EMPORTER SUR LES ROUTES DYNAMIQUES
    // ON NE MET PAS DE ROUTE NOT FOUND ICI CAR SI ON NE TROUVE PAS LA ROUTE STATIQUE ON VA VOPIR SI C'EST UNE ROUTE DYNAMIQUE
    const methods = registry.staticRoutesMap.get(path); // on recupere la Map de methodes associée à la clé {path} dans la Map routes (car la map routes associe une string à une Map de methods) 

    if (methods !== undefined) { // si il y a des methods associées à cette route
        const controller = methods.get(method) // on récupère le controller associée à la méthode
        if (controller === undefined) { // si il n'y a pas de controller associé (donc la route existe bien mais juste pas avec cette method)
            return { kind: "method-not-allowed", allowed: [...methods.keys()].sort() };
        }
        return { kind: "found", controller: controller, params: {}, version: undefined }; // ici les params sont vides pour une route statique
    }

    // MAINTENANT LES ROUTES DYNAMIQUES SI IL N'Y A PAS EU DE ROUTE STATIQUE
    const segments = splitRequestPath(path); // renvoie undefined si le décoadage à eu un problèle
    if (segments === undefined) { // si le décodage a eu un problème alors c'est un 404 route not found
        return { kind: "not-found" };
    }

    const hit = findRoute(registry.dynamicRoutesRoot, segments); // cherche dans l'abre des routes dynamiques
    if (hit === undefined) { // si la route n'est pas dans l'arbre dynamique
        return { kind: "not-found" };
    }

    const entry = hit.handlers.get(method);
    // ici la route existe forcément dans l'arbre.
    // Donc si entry est undefined (la methode n'existe pas pour cette route)
    // on renvoie un 405 avec la liste des methods qui existent
    if (entry === undefined) {
        return { kind: "method-not-allowed", allowed: [...hit.handlers.keys()].sort() };
    }

    // Sinon on crée un objet params avec avec :
    // les noms des parametres donnés par entry.paramNames
    // et les valeurs des parametres données par hit.captured
    // (les deux sont prévus pour renvoyer leurs infos dans l'ordre) 

    const params = Object.fromEntries(entry.paramNames.map((name, index): [string, string] => [name, hit.captured[index]]));
    return { kind: "found", controller: entry.controller, params: params, version: undefined }
}



const withVersion = (match: RouteMatch, version: string | undefined): RouteMatch => {
    return match.kind === 'found' ? {...match, version } : match;
}


const versionedTargets = (path: string, defaultVersion: string): Target[] => {
    // exec renvoie un tableau :
    // parts[0] vaut la chaine entière sans le découpage
    // parts[1] vaut le 1er groupe entre parenthèses de la REGEX, donc ici la version (v1 par exemple)
    // parts[2] vaut le 2eme groupe entre parenthèses de la REGEX, donc ici le path (/users/77 par exemple) 
    const parts = VERSIONED_PATH.exec(path); // on découpe la route en : v1 d'un coté et /route/param/etc de l'autre
    
    if (parts === null) { // le chemoin ne commence pas par v1 ....
        return [];
    }

    const version = parts[1];
    const restOfPath = parts[2] ?? "/"; // si il n'y a rien dans parts[2] c'est qu'on cherche la route racine "/"

    return [
        registries.get(version), 
        version === defaultVersion ? registries.get(DEFAULT_VERSION) : undefined,
    ]
    .filter((registry): registry is Registry => registry !== undefined) // retire tous les undefined
    .map((registry) => ({registry: registry, path: restOfPath, version: version}));
}

const combine = (results: RouteMatch[]): RouteMatch => {
    // .find pour trouver le PREMIER élément du tableau. (undefined si il n'y en a aucun)
    // donc icic on chercher le premier "found" du tableau
    const found = results.find((match) => match.kind === "found");

    if (found !== undefined) { // si un élément a été trouvé
        return found; // on le return
    }

    // si on a des methodes not allowed on prend leurs méthodes autorisées
    const allowed = results.flatMap((match) => match.kind === "method-not-allowed" ? match.allowed : []);
    if (allowed.length > 0) { // si au moins une méthode autorisée est trouvée
        return {kind: "method-not-allowed", allowed: [...new Set(allowed)].sort()}; // on retire les doublons avec new Set, on en fait un tableau et on le trie.
    }

    return {kind: "not-found"};
}


const resolveRoute = (method: string, path: string, defaultVersion: string): RouteMatch => {
    const unversionedRegistry = registries.get(UNVERSIONED);
    const unversionedTargets: Target[] = unversionedRegistry === undefined ? [] : [{registry: unversionedRegistry, path: path, version: path}];

    const versioned = versionedTargets(path, defaultVersion);


    // ON CHERCHE D'ABORD LES ROUTES STATIQUES
    const statics = combine([...unversionedTargets, ...versioned].map((target) => 
        withVersion(lookupStatic(target.registry, method, target.path), target.version)));
    if (statics.kind !== "not-found") { // SI on trouve une route statique on la return direct
        return statics;
    }
    // SINON

    // ON CHERCHE ENSUITE LES ROUTES DYNAMIQUES
    return combine([...versioned, ...unversionedTargets].map((target) => 
        withVersion(lookupDynamic(target.registry, method, target.path), target.version)));
};




const OLDresolveRoute = (method: string, path: string, defaultVersion: string): RouteMatch => {
    // ON COMMENCE PAR CHERCHER DANS LES ROUTES SANS VERISONS
    const unversioned = registries.get(UNVERSIONED);
    if (unversioned !== undefined) { // si il existe un Registry pour unversioned
        const match = lookup(unversioned, method, path); // alors on cherche la route dedans
        if (match.kind !== "not-found") { // si on trouve la route
            return match;
        }
    }

    // exec renvoie un tableau :
    // parts[0] vaut la chaine entière sans le découpage
    // parts[1] vaut le 1er groupe entre parenthèses de la REGEX, donc ici la version (v1 par exemple)
    // parts[2] vaut le 2eme groupe entre parenthèses de la REGEX, donc ici le path (/users/77 par exemple) 
    const parts = VERSIONED_PATH.exec(path); // on découpe la route en : v1 d'un coté et /route/param/etc de l'autre
    if (parts === null) {
        return {kind: "not-found"};
    }

    const version = parts[1];
    const rest = parts[2] ?? "/"; // si il n'y a rien dans parts[2] c'est qu'on cherche la route racine "/"

    const results = [
        registries.get(version),
        version === defaultVersion ? registries.get(DEFAULT_VERSION) : undefined,
    ]
    .filter((registry): registry is Registry => registry !== undefined)
    .map((registry) => lookup(registry, method, rest));

    const found = results.find((match) => match.kind === "found");
    if (found !== undefined) {
        return withVersion(found, version);
    }

    const allowed = results.flatMap((match) => match.kind === "method-not-allowed" ? match.allowed : []);
    if (allowed.length > 0) {
        return {kind: "method-not-allowed", allowed: [...new Set(allowed)].sort()};
    }
    return {kind: "not-found"};
};





// fonction pour vider les registries qui stockent les routes. C'est pour les tests car chaque test doit etre indépendant.
const clearRoutes = (): void => {
    registries.clear();
};


const declare = (method: HttpMethod) => 
    (path: string, controller: Controller, options?: RouteOptions): void => 
        addRoute(method, path, controller, options)


// les 7 méthodes que l'app peut appeler :
// .clear --> Vide les registres qui contiennent les routes
// .resolve --> Trouve la route d'une requete et renvoie un RouteMatch avec son Controller et ses params ou bien 404 ou 405.
// .get --> ajoute une Route de method GET
// .post --> ajoute une Route de method POST
// .put --> ajoute une Route de method PUT
// .patch --> ajoute une Route de method PATCH
// .delete --> ajoute une Route de method DELETE
export const Router = {
    clear: clearRoutes,
    resolve: resolveRoute,
    get: declare("GET"),
    post: declare("POST"),
    put: declare("PUT"),
    patch: declare("PATCH"),
    delete: declare("DELETE"),
};