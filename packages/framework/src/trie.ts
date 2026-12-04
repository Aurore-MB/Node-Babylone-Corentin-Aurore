import type { Entry, Segment, RouteNode, Hit } from "./types.ts";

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

        else if(segment.kind === "wildcard") {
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


export const findRoute = (root: RouteNode, segments: string[]) : Hit | undefined => {
    const walk = (node: RouteNode, index: number, captured: string[]): Hit | undefined => {
        if (index === segments.length) { // tous les segments ont été traités, donc le node courant est la fin du path
            if (node.handlers.size > 0) { // est ce que ce node a des routes ?
                return  {handlers: node.handlers, captured};
            }
            return undefined;
        }

        const segment = segments[index];
        
        const literalNode = node.literals.get(segment);
        if (literalNode !== undefined) {
            const hit = walk(literalNode, index + 1, captured);
            if (hit !== undefined) {
                return hit;
            }
        }

        const paramEntries = [...node.params].sort((a, b) => b[0].length - a[0].length);
        for (const [suffix, child] of paramEntries) {
            if (segment.length > suffix.length && segment.endsWith(suffix)) {
                const value = segment.slice(0, segment.length - suffix.length);
                const hit = walk(child, index+1, [...captured, value]);

                if (hit !== undefined) {
                    return hit;
                }
            }
        }

        if (node.wildcard !== undefined) {
            const value = segments.slice(index).join("/");
            if (value !== "") {
                return {handlers: node.wildcard, captured: [...captured, value]};
            }
        }
        return undefined;
    };

    return walk(root, 0, []);
};