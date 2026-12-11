/**
 * Petits outils pour les en-têtes d'une Response.
 *
 * En HTTP, le nom d'un en-tête ne tient pas compte de la casse : "Content-Type" et "content-type"
 * sont le MÊME en-tête. Un contrôleur peut écrire l'un ou l'autre : ces fonctions évitent
 * d'avoir les deux en double dans l'objet (et donc deux en-têtes envoyés).
 * Elles ne modifient jamais l'objet reçu : elles en renvoient un nouveau.
 */

type Headers = Readonly<Record<string, string>>;

// vrai si les deux noms désignent le même en-tête ("Content-Type" et "content-type" → vrai)
const isSameHeaderName = (nameA: string, nameB: string): boolean => {
    return nameA.toLowerCase() === nameB.toLowerCase();
};

// lit un en-tête, quelle que soit la casse de son nom
export const getHeader = (headers: Headers, name: string): string | undefined => {
    for (const [currentName, value] of Object.entries(headers)) {
        if (isSameHeaderName(currentName, name)) {
            return value;
        }
    }
    return undefined; // en-tête absent
};

// renvoie une copie sans cet en-tête (toutes les casses sont retirées)
export const removeHeader = (headers: Headers, name: string): Record<string, string> => {
    const result: Record<string, string> = {};

    for (const [currentName, value] of Object.entries(headers)) {
        if (!isSameHeaderName(currentName, name)) {
            result[currentName] = value; // on recopie tous les en-têtes, sauf celui à retirer
        }
    }
    return result;
};

// renvoie une copie où l'en-tête vaut `value` (l'ancienne valeur, quelle que soit sa casse, est remplacée)
export const setHeader = (headers: Headers, name: string, value: string): Record<string, string> => {
    const result = removeHeader(headers, name); // 1. on enlève l'ancienne version ("Content-Type", "content-type"...)
    result[name.toLowerCase()] = value;         // 2. on ajoute la nouvelle, toujours en minuscules
    return result;
};

// renvoie une copie avec tous les noms en minuscules (forme unique avant l'envoi)
export const lowerCaseHeaders = (headers: Headers): Record<string, string> => {
    const result: Record<string, string> = {};

    for (const [currentName, value] of Object.entries(headers)) {
        result[currentName.toLowerCase()] = value;
    }
    return result;
};
