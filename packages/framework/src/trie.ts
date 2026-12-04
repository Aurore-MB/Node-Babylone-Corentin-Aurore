import type { Entry, Segment, RouteNode } from "./types.ts";

export const createNode = (): RouteNode => {
    return {
        literals: new Map(),
        params: new Map(),
        wildcard: undefined,
        handlers: new Map(),
    };
};


// on renvoie un boolean pour dire :
// true si la route est ajoutée correctement
// false si elle existait déjà.
// Comme ça, quand addRoute reçoit false c'est lui qui lève l'erreur parce que lui connait la route complète et peut l'afficher.
export const insertRoute = (root: RouteNode, segments: Segment[], method: string, entry: Entry): boolean => {
    let node = root; // noeud courant
    let target = node.handlers; // la map des methods

    for (const segment of segments) {
        if (segment.kind === "literal") {
            let nextNode = node.literals.get(segment.value);
            if (nextNode === undefined) {
                nextNode = createNode();
                node.literals.set(segment.value, nextNode);
            }
            node = nextNode;
            target = node.handlers;
        }

        else if(segment.kind === "param") {
            let nextNode = node.params.get(segment.suffix);
            if (nextNode === undefined) {
                nextNode = createNode();
                node.params.set(segment.suffix, nextNode);
            }
            node = nextNode;
            target = node.handlers;
        }

        else if(segment.kind = "wildcard") {
            if (node.wildcard === undefined) {
                node.wildcard = new Map();
            }
            target = node.wildcard;
            break;
        }
    }

    if (target.has(method)) {
        return false;
    }
    target.set(method, entry);
    return true;
}