import type { Controller, HttpMethod, RouteMatch } from './types.ts';

// Double map pour gérer le cas d'erreur 405 si mauvaise methode
// La première clé string c'est le chemin. Puis la valeur c'est une map dont la clé string est la méthode.
// Donc pour chasue chemin on a toutes ses méthodes
const routes = new Map<string, Map<string, Controller>>(); // map qui va contenir les routes définies dans l'app


// ajoute une route dans la map 'routes'.
const addRoute = (method: HttpMethod, path: string, controller: Controller): void => {

    if(!path.startsWith("/")) { // si le chemin ne commence pas par /
        throw new Error(`Route ${path} must start with "/"`);
    }

    if(path.includes("{") || path.includes("}")) { // si la route contient { ou }
        throw new Error(`${path} : Dynamic path not supported yet`);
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
    const methods = routes.get(path); // on recupere la Map de methodes associée à la clé {path} dans la Map routes (car la map routes associe une string à une Map de methods) 

    if (methods === undefined) {
        return {kind: "not-found"}; // si c'est undefined alors il n'y a aucune methods donc la route n'existe pas
    }

    const controller = methods.get(method); // on cherche dans la Map de methods, la bonne method associée

    if (controller === undefined) { // le chemin existe mais pas pour cette method (erreur 405)
        return {kind: "method-not-allowed", allowed: [...methods.keys()].sort()}; // si elle n'y est pas alors on return not-allowed avec les methods qui existent pour cette route
    }

    return {kind: "found", controller: controller}; // on a trouvé la route donc on renvoie son controller
}

// fonction pour vider la map de routes. C'est pour les tests car chaque test doit etre indépendant.
const clearRoutes = (): void => { 
    routes.clear();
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