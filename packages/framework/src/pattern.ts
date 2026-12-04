import type { Segment } from "./types.ts";

/* ON DECLARE DES REGEX POUR LE TYPE DE SEGMENT */
const WILDCARD = /^\{([A-Za-z_][A-Za-z0-9_]*)\*\}$/;
const PARAM = /^\{([A-Za-z_][A-Za-z0-9_]*)\}([^{}]*)$/;

export const compilePattern = (path: string): Segment[] => {
    if (path === "/") { // aucun segment
        return [];
    }

    const segements: Segment[] = []; // on l'initialise à vide pour le remplir ensuite
    
    const rawSegments = path.slice(1).split("/");

    const names = new Set<string>(); // on enregsitre les noms de params qu'on a déjà vu pour éviter les doublons

    // ----------------------------------------------------
    // ON DECLARE UNE FONCTION DANS LA FONCTION CAR ELLE DOIT LIRE path ET names. ON L'UTILISE 2 FOIS.

    const declareName = (name: string): void => {
        if(names.has(name)) {
            throw new Error(`Invalid route pattern "${path}": parameter "${name}" is used twice`);
        }
        names.add(name);
    };
    // ----------------------------------------------------

    for(const [index, raw] of rawSegments.entries()) {
        if (raw === "") {
            throw new Error(`Invalid route pattern "${path}": empty segment`);
        }

        const wildcardMatch = raw.match(WILDCARD); // est ce que le segment correspond à la REGEX WILDCARD
        // RENVOIE SOIT UN TABLEAU, SOIT null
        if (wildcardMatch !== null) {
            const name = wildcardMatch[1];
            if (index !== rawSegments.length - 1) {
                throw new Error(`Invalid route pattern "${path}": "{${name}*}" must be the last segment`);
            }
            declareName(name);
            segements.push({kind: "wildcard", name});
            continue;
        }

        const paramMatch = raw.match(PARAM); // est ce que le segment correspond à la REGEX PARAM
        if (paramMatch !== null) {
            const name = paramMatch[1];
            const suffix = paramMatch[2]; // exemple de suffixe : .json dans {fileName}.json
            declareName(name);
            segements.push({kind: "param", name, suffix});
            continue;
        }

        // ICI ON SAIT QUE LE SEGMENT N'EST PAS UNE FIN DE CHEMIN (WILDCARD) NI UN PARAM VALIDE
        // DONC SI IL A QUAND MEME UNE ACCOLADE ON DOIT LE REFUSER (car c'est des accolades mal formés genre : {id, lenght})
        // MAIS SI IL N'A PAS D'ACCOLADES C'EST QUE C'EST UN literal
        if(raw.includes("{") || raw.includes("}")) {
            throw new Error (`Invalid route pattern "${path}": malformed segment "${raw}"`);
        }
        segements.push({kind: "literal", value: raw});
    }
    return segements;
}

// FONCTION QUI PERMET DE DÉCODER LA REQUETE
// PAR EXEMPLE DE TRANSFORMER LES %20 EN ESPACE, etc....
export const splitRequestPath = (path: string): string[] | undefined => {
    if (path === "/") {
        return [];
    }

    const rawSegments = path.slice(1).split("/");

// LA FONCTION DECODEURICOMPONENT RENVOIE UNE ERREUR QUAND LE TEXTE QU'ON LUI DONNE CONTIENT UN % MAL FORMÉ
// DONC DES QUE QU'IL Y A UNE ERREUR ON PASSE DANS LE CATCH POUR RENVOYER UNEDEFINED AU LIEU QUE CA CRASH 
    try {
        return rawSegments.map((segment) => decodeURIComponent(segment));
    } catch {
        return undefined; // si il y a une erreur dans le décodafe alors on renvoie undefined pour que ça devienne un ROUTE NOT FOUND 404
    }
}