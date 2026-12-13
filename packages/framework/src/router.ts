import { compilePattern, splitRequestPath } from './pattern.ts';
import { createNode, findRoute, insertRoute } from './trie.ts';
import type { Controller, Entry, GroupOptions, GroupScope, Registry, Segment, UrlParams, HttpMethod, RouteOptions, RouteHandle, RouteMatch, RouteNode, Target } from './types.ts';


const UNVERSIONED = "@unversioned"; // on veut pouvoir avoir des routes non versionnées, comme /health par exemple
const DEFAULT_VERSION = "@default";
const VERSION_PATTERN = /^v\d+$/; // les versions doivent etre de ce format : v1, v2, v10...
const VERSIONED_PATH = /^\/(v\d+)(\/.*)?$/; // les routes doivent etre de ce format : "/v1/users/42"


const registries = new Map<string, Registry>(); // la map qui contient tous les registry

// PILE DES GROUPES EN COURS DE DÉCLARATION
// Router.group empile le cumul (préfixes, middlewares, version) pendant qu'il exécute sa fonction de déclaration,
// puis le dépile. Chaque Router.get/post... lit le sommet de la pile pour compléter la route.
const ROOT_SCOPE: GroupScope = { prefix: "", namePrefix: "", middlewares: [], version: undefined };
const groupStack: GroupScope[] = [];

const currentScope = (): GroupScope => groupStack.at(-1) ?? ROOT_SCOPE;

// récupérer le registre depuis une clé, ou le créer si il n'existe pas
// UN REGISTRE N'EXISTE QU'A PARTIR DU MOMENT OU UNE ROUTE Y EST DECLAREE
// LA CLÉ C'EST LA VERSION
const registryFor = (key: string): Registry => {
    let registry = registries.get(key); // on récupère le registry avec la clé dans la map registries
    if (registry === undefined) { // si le registry associé à cette ckey n'existe pas alors on le crée et on l'ajoute dans registries
        registry = { staticRoutesMap: new Map(), dynamicRoutesRoot: createNode(), names: new Map() };
        registries.set(key, registry);
    }
    return registry;
}


// facilite les messages d'erreurs
// @DEFAULT devient default version
// @UNVERSIONED devient no version
const describe = (key: string): string => {
    if (key === UNVERSIONED) {
        return "no version";
    }
    if (key === DEFAULT_VERSION) {
        return "default version";
    }
    return key;
};





// vérifie le format d'une version ("v1", "v2"...). `where` sert à nommer la route ou le groupe fautif.
const checkVersion = (version: string | false | undefined, where: string): void => {
    if (typeof version === "string" && !VERSION_PATTERN.test(version)) {
        throw new Error(`${where}: invalid version "${version}" (expected v1, v2...)`);
    }
};


// colle le préfixe du groupe et le chemin de la route.
// "/" dans un groupe désigne la racine du groupe : préfixe "/journeys" + "/" → "/journeys"
const joinPath = (prefix: string, path: string): string => {
    if (path === "/") {
        return prefix === "" ? "/" : prefix;
    }
    return prefix + path;
};


// une fois la route bien enregistrée, on retient son nom pour refuser les doublons
const rememberName = (registry: Registry, name: string | undefined, path: string): void => {
    if (name !== undefined) {
        registry.names.set(name, compilePattern(path));
    }
};


// valide le nom d'une route et renvoie le nom entier avec prefixe + nom
// pour que le nom soit validé il ne doit pas etre vide ET ne doit pas déjà exister dans ce registre
const checkName = (registry: Registry, key: string, method: HttpMethod, path: string, namePrefix: string, name: string): string => {
    if (name.trim() === "") {
        throw new Error (`Route ${method} ${path}: name cannot be empty`)
    }

    const finalName = namePrefix + name;
    if (registry.names.has(finalName)) {
        throw new Error (`Route name ${finalName} already exists (${describe(key)}).`);
    }
    return finalName;
}


const makeHandle = (entry: Entry, registry: Registry, key: string, method: HttpMethod, path: string, namePrefix: string): RouteHandle => {
    const handle: RouteHandle = {
        name: (name) => {
            if (entry.name !== undefined) { // si il y a déjà une route
                throw new Error (`Route ${method} ${path} is already named : "${entry.name}"`);
            }
            const finalName = checkName(registry, key, method, path, namePrefix, name);
            entry.name = finalName;
            rememberName(registry, finalName, path);
            return handle;
        },
    };
    return handle;
}





// transforme une Entry trouvée en résultat "found" (même forme pour les routes statiques et dynamiques)
const found = (entry: Entry, params: Record<string, string>): RouteMatch => {
    return {
        kind: "found",
        controller: entry.controller,
        params: params,
        version: undefined, // la version est ajoutée plus tard par withVersion
        name: entry.name,
        middlewares: entry.middlewares,
    };
};


// ajoute une route dans la map 'routes'.
const addRoute = (method: HttpMethod, path: string, controller: Controller, options: RouteOptions = {}): RouteHandle => {

    // ON REFUSE UN CHEMIN QUI NE COMMENCE PAS PAR "/""
    if (!path.startsWith("/")) { // si le chemin ne commence pas par /
        throw new Error(`Route ${path} must start with "/"`);
    }

    // LA ROUTE HÉRITE DE SES GROUPES : préfixe de chemin, préfixe de nom, middlewares, version
    // ON CALCULE LE CHEMIN COMPLET EN PRENANT EN COMPTE LE GROUPE COURANT
    const scope = currentScope();
    const fullPath = joinPath(scope.prefix, path);


    // la version de la route l'emporte sur celle du groupe ; sans les deux, c'est la version par défaut
    const version = options.version !== undefined ? options.version : scope.version;
    checkVersion(version, `Route ${method} ${fullPath}`);

    // ICI SI VERSION EST UNE STRING ELLE A FORCEMENT LE BON FORMAT
    // si version vaut false alors c'est unversioned
    // sinon c'est que c'est une string donc on garde notre version
    // SAUF SI C'EST undefined, dans ce cas la on prend la version par defaut
    const key = version === false ? UNVERSIONED : version ?? DEFAULT_VERSION


    // ON RECUPERE LE REGISTRY QUI CORREPOND A LA VERSION 
    const registry = registryFor(key);

    // LE NOM DE LA ROUTE (FACULTATIF) DOIT ETRE NON VIDE ET UNIQUE DANS SA VERSION
    // on vérifie AVANT d'enregistrer la route, pour ne rien ranger si le nom est refusé
    // le nom final = préfixes de nom des groupes + nom de la route (une route sans nom reste sans nom)
    const name = options.name === undefined ? undefined : checkName(registry, key, method, fullPath, scope.namePrefix, options.name);

    // ordre exigé : middlewares des groupes (externe → interne), puis ceux de la route
    const middlewares = [...scope.middlewares, ...(options.middlewares ?? [])];


    // MTN ON AJOUTE LA ROUTE   
    // D'ABORD SI ELLE EST DYNAMIQUE
    if (fullPath.includes("{") || fullPath.includes("}")) { // si la route contient { ou } alors c'est une route dynamique
        const segments = compilePattern(fullPath); // on découpe le path en différents segments

        // ici on stocke les parametres donc :
        // si c'est literal (donc pas un param) on met une liste vide
        // sinon on met son nom
        // et flatMap met ces listes bout à bout pour les avoir dand l'ordre.
        const paramNames = segments.flatMap((segment) => segment.kind === "literal" ? [] : [segment.name]);

        const entry: Entry = {controller, paramNames, name, middlewares};

        // range la route dans l'abre et renvoie flase si la route existe déjà
        const inserted = insertRoute(registry.dynamicRoutesRoot, segments, method, entry); 
        if (!inserted) {
            throw new Error(`Route ${method} ${fullPath} already exists (${describe(key)}).`);
        }
        rememberName(registry, name, fullPath);
        return makeHandle(entry, registry, key, method, fullPath, scope.namePrefix);
    }


    // ICI ON EST SUR QUE C'EST UNE ROUTE STATIQUE
    let methods = registry.staticRoutesMap.get(fullPath); // on recupere la Map des méthodes de ce chemin (undefined si il n'y en a pas)

    if (methods === undefined) { // si la route n'a aucune méthode associée dans la map de routes
        methods = new Map<string, Entry>(); // on en crée une vide
        registry.staticRoutesMap.set(fullPath, methods); // on range la map vide qu'on vient de créer, dans la map routes au niveau de la clé de la route 
    }

    // A PARTIR D'ICI LA ROUTE A FORCEMENT UNE MAP DE METHODES ASSOCIÉE (qui peut etre vide)
    if (methods.has(method)) { // si la route a déjà cette méthode dans sa map
        throw new Error(`Route ${method} ${fullPath} already exists (${describe(key)}).`); // on la refuse
    }

    const entry: Entry = { controller, paramNames: [], name, middlewares};
    methods.set(method, entry) // méthods n'est pas une copie de la Map de routes, mais bien une référence. Donc ici ça l'ajoute dans la Map route.
    rememberName(registry, name, fullPath);
    return makeHandle(entry, registry, key, method, fullPath, scope.namePrefix);
};





// Fonction qui cherche dans la route dans la map des routes statiques D'UN REGISTRE. 
// Renvoie not found si elle n'y est pas 
const lookupStatic = (registry: Registry, method: string, path: string): RouteMatch => {
    const methods = registry.staticRoutesMap.get(path); // on recupere la Map de methodes associée à la clé {path} dans la Map routes (car la map routes associe une string à une Map de methods) 

    if (methods === undefined) { // si pas de routes dans les routes statiques DE CE REGSITRE
        return {kind: "not-found"};
    }

    const entry = methods.get(method); // on récupère l'Entry associée à la méthode
    if (entry === undefined) { // si il n'y a pas d'entry associé (donc la route existe bien mais juste pas avec cette method)
        return { kind: "method-not-allowed", allowed: [...methods.keys()].sort() };
    }
    
    return found(entry, {}); // ici les params sont vides pour une route statique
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
    return found(entry, params);
}

const withVersion = (match: RouteMatch, version: string | undefined): RouteMatch => {
    return match.kind === 'found' ? {...match, version } : match;
}

// renvoie un tableau car pour les routes avec la version par défaut il faut chercher dans deux registres
// Si la version par défaut c'est v1 alors on cherche dans le registre DEFAULT et le registre v1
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
    const unversionedTargets: Target[] = unversionedRegistry === undefined ? [] : [{registry: unversionedRegistry, path: path, version: undefined}];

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



const buildPath = (name: string, segments: Segment[], params: UrlParams): string => {
    if (segments.length === 0) { // si la route n'a aucun segments c'est que c'est la racine
        return "/";
    }

    const parts = segments.map((segment) => {
        if (segment.kind === "literal") {
            return encodeURIComponent(segment.value);
        }

        const raw = Object.hasOwn(params, segment.name) ? params[segment.name] : undefined
        if (raw === undefined || String(raw) === "") { // si raw est vide
            throw new Error(`Missing parameter "${segment.name}" for route: "${name}"`)
        }
        const value = String(raw);


        if(segment.kind === "param") {
            return encodeURIComponent(value + segment.suffix);
        }
        return value.split("/").map(encodeURIComponent).join("/"); 
    })

    return "/" + parts.join("/");
}


// cherche l'url d'une route depuis son nom, ses params et sa version
const urlFor = (name: string, params: UrlParams, defaultVersion: string, version: string = defaultVersion): string => {
    const possibleRegistries = [
        {registry: registries.get(version), prefix: "/" + version},
        {registry: version === defaultVersion ? registries.get(DEFAULT_VERSION) : undefined, prefix: "/" + version},
        {registry: registries.get(UNVERSIONED), prefix: ""},
    ];

    for (const {registry, prefix} of possibleRegistries) {
        const segments = registry?.names.get(name);
        if (segments !== undefined) {
            const path = buildPath(name, segments, params);
            return path === "/" ? (prefix === "" ? "/" : prefix) : prefix + path;
        }
    }
    throw new Error(`Unknown route name "${name}"`); 
};




// fonction pour vider les registries qui stockent les routes. C'est pour les tests car chaque test doit etre indépendant.
const clearRoutes = (): void => {
    registries.clear();
    groupStack.length = 0; // par sécurité : aucun groupe ne reste ouvert d'un test à l'autre
};


// Router.group(options, () => { ...déclarations... })
// Toutes les routes déclarées PENDANT l'exécution de `routes` reçoivent le préfixe de chemin, le préfixe de nom,
// les middlewares et la version du groupe. Les groupes s'imbriquent : tout se cumule du plus externe au plus interne.
const addGroup = (options: GroupOptions, routes: () => void): void => {
    const prefix = options.prefix ?? "";
    if (prefix !== "" && (!prefix.startsWith("/") || prefix.endsWith("/"))) {
        throw new Error(`Group prefix "${prefix}" must start with "/" and must not end with "/"`);
    }
    if (options.name !== undefined && options.name.trim() === "") {
        throw new Error(`Group "${prefix}": name prefix cannot be empty`);
    }
    checkVersion(options.version, `Group "${prefix}"`);

    const parent = currentScope();
    groupStack.push({
        prefix: parent.prefix + prefix,
        namePrefix: parent.namePrefix + (options.name ?? ""),
        middlewares: [...parent.middlewares, ...(options.middlewares ?? [])],
        version: options.version !== undefined ? options.version : parent.version,
    });

    try {
        const result: unknown = routes();
        // une fonction async rendrait la main avant d'avoir déclaré ses routes : celles déclarées après un await
        // seraient rangées HORS du groupe (sans préfixe ni middlewares, donc potentiellement sans authentification).
        if (result instanceof Promise) {
            throw new Error(`Group "${prefix}": the routes callback must be synchronous (no async / await)`);
        }
    } finally {
        groupStack.pop(); // toujours dépilé, même si une déclaration a levé une erreur
    }
};

// declare("GET")
// RENVOIE UNE FONCTION AVEC (path, controller, options)
// QUI APPELLE addRoute("GET"........)
const declare = (method: HttpMethod) => 
    (path: string, controller: Controller, options?: RouteOptions): RouteHandle => 
        addRoute(method, path, controller, options)


// les 7 méthodes que l'app peut appeler :
// .clear   --> Vide les registres qui contiennent les routes
// .group   --> Regroupe des routes sous un préfixe de chemin, un préfixe de nom, des middlewares et une version
// .resolve --> Trouve la route d'une requete et renvoie un RouteMatch avec son Controller et ses params ou bien 404 ou 405.
// .url     --> Génère l'URL d'une route à partir de son nom et de ses paramètres
// .get     --> ajoute une Route de method GET
// .post    --> ajoute une Route de method POST
// .put     --> ajoute une Route de method PUT
// .patch   --> ajoute une Route de method PATCH
// .delete  --> ajoute une Route de method DELETE
export const Router = {
    clear: clearRoutes,
    group: addGroup,
    resolve: resolveRoute,
    url: urlFor,
    get: declare("GET"),
    post: declare("POST"),
    put: declare("PUT"),
    patch: declare("PATCH"),
    delete: declare("DELETE"),
};