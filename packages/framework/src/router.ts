import { compilePattern, splitRequestPath } from './pattern.ts';
import { createNode, findRoute, insertRoute } from './trie.ts';
import type { Controller, HttpMethod, RouteOptions, RouteNode, RouteMatch } from './types.ts';

// Double map pour gérer le cas d'erreur 405 si mauvaise methode
// La première clé string c'est le chemin. Puis la valeur c'est une map dont la clé string est la méthode.
// Donc pour chasue chemin on a toutes ses méthodes
const routes = new Map<string, Map<string, Controller>>(); // map qui va contenir les routes définies dans l'app

let dynamicRoot = createNode(); // arbre des routes dynamiques 





// ajoute une route dans la map 'routes'.
const addRoute = (method: HttpMethod, path: string, controller: Controller): void => {

    if(!path.startsWith("/")) { // si le chemin ne commence pas par /
        throw new Error(`Route ${path} must start with "/"`);
    }

    if(path.includes("{") || path.includes("}")) { // si la route contient { ou } alors c'est une route dynamique
        const segments = compilePattern(path); // on découpe le path en différents segments

        // si c'est literal (donc pas un param) on met une liste vide
        // sinon on met son nom
        // et flatMap met ces listes bout à bout pour les avoir dand l'ordre.
        const paramNames = segments.flatMap((segment) => segment.kind === "literal" ? [] : [segment.name]); 

        const inserted = insertRoute(dynamicRoot, segments, method, {controller, paramNames}) // range la route dans l'abre et renvoie flase si la route existe déjà
        if (!inserted) {
            throw new Error (`Route ${method} ${path} already exists`);
        }
        return;
    }

    let methods = routes.get(path); // on recupere la Map des méthodes de ce chemin (undefined si il n'y en a pas)

    if (methods === undefined) { // si la route n'a aucune méthode associée dans la map de routes
        methods = new Map<string, Controller>(); // on en crée une vide
        routes.set(path, methods); // on range la map vide qu'on vient de créer, dans la map routes au niveau de la clé de la route 
    }

    // A PARTIR D'ICI LA ROUTE A FORCEMENT UNE MAP DE METHODES ASSOCIÉE (qui peut etre vide)
    if (methods.has(method)) { // si la route a déjà cette méthode dans sa map
        throw new Error(`Route ${method} ${path} already declared.`); // on la refuse
    }

    methods.set(method, controller) // méthods n'est pas une copie de la Map de routes, mais bien une référence. Donc ici ça l'ajoute dans la Map route. 
};





const resolveRoute = (method: string, path: string): RouteMatch => { // cette fonction renvoie un RouteMatch

// D'ABORD LES ROUTES STATIQUES CAR ELLES DOIVENT TOUJOURS L'EMPORTER SUR LES ROUTES DYNAMIQUES
// ON NE MET PAS DE ROUTE NOT FOUND ICI CAR SI ON NE TROUVE PAS LA ROUTE STATIQUE ON VA VOPIR SI C'EST UNE ROUTE DYNAMIQUE
    const methods = routes.get(path); // on recupere la Map de methodes associée à la clé {path} dans la Map routes (car la map routes associe une string à une Map de methods) 

    if (methods !== undefined) { // si il y a des methods associées à cette route
        const controller = methods.get(method) // on récupère le controller associée à la méthode
        if (controller === undefined) { // si il n'y a pas de controller associé (donc la route existe bien mais juste pas avec cette method)
            return {kind: "method-not-allowed", allowed: [...methods.keys()].sort()};
        }
        return {kind: "found", controller: controller, params: {}}; // ici les params sont vides pour une route statique
    }

// MAINTENANT LES ROUTES DYNAMIQUES SI IL N'Y A PAS EU DE ROUTE STATIQUE
    const segments = splitRequestPath(path); // renvoie undefined si le décoadage à eu un problèle
    if (segments === undefined) { // si le décodage a eu un problème alors c'est un 404 route not found
        return {kind: "not-found"};
    }

    const hit = findRoute(dynamicRoot, segments); // cherche dans l'abre des routes dynamiques
    if (hit === undefined) { // si la route n'est pas dans l'arbre dynamique
        return {kind: "not-found"};
    } 

    const entry = hit.handlers.get(method);
    // ici la route existe forcément dans l'arbre.
    // Donc si entry est undefined (la methode n'existe pas pour cette route)
    // on renvoie un 405 avec la liste des methods qui existent
    if (entry === undefined) {
        return {kind: "method-not-allowed", allowed: [...hit.handlers.keys()].sort()};
    }

    // Sinon on crée un objet params avec avec :
    // les noms des parametres donnés par entry.paramNames
    // et les valeurs des parametres données par hit.captured
    // (les deux sont prévus pour renvoyer leurs infos dans l'ordre) 

    const params = Object.fromEntries(entry.paramNames.map((name, index): [string, string] => [name, hit.captured[index]]));
    return {kind: "found", controller: entry.controller, params: params}
}




// fonction pour vider la map de routes. C'est pour les tests car chaque test doit etre indépendant.
const clearRoutes = (): void => { 
    routes.clear();
    dynamicRoot = createNode();
}



// les 7 méthodes que l'app peut appeler :
// .clear --> Vide la Map de Routes
// .resolve --> Récupère un controller à partir d'une association de méthode/route
// .get --> ajoute une Route de method GET
// .post --> ajoute une Route de method POST
// .put --> ajoute une Route de method PUT
// .patch --> ajoute une Route de method PATCH
// .delete --> ajoute une Route de method DELETE
export const Router = {
    clear: clearRoutes,
    resolve: resolveRoute,
    get: (path: string, controller: Controller): void => addRoute('GET', path, controller),
    post: (path: string, controller: Controller): void => addRoute('POST', path, controller),
    put: (path: string, controller: Controller): void => addRoute('PUT', path, controller),
    patch: (path: string, controller: Controller): void => addRoute('PATCH', path, controller),
    delete: (path: string, controller: Controller): void => addRoute('DELETE', path, controller)
};