const UNKNOWN_IP = "unknownIpAddress";
const IPV4_MAPPED_PREFIX = "::ffff:"; // Node écrit parfois une IPv4 sous forme IPv6 : "::ffff:82.10.1.1"

const normalizeIp = (ip: string): string => {
    if (ip.startsWith(IPV4_MAPPED_PREFIX)) {
        return ip.slice(IPV4_MAPPED_PREFIX.length);
    }
    return ip;
};

/**
 * Détermine l'adresse IP du client, utilisée par le rate limit et le logger (via ctx.ip).
 *
 * - remoteAddress : l'IP de la connexion TCP (req.socket.remoteAddress).
 *   Derrière un reverse-proxy (Traefik), c'est l'IP DU PROXY, pas celle du client.
 * - forwardedFor : l'en-tête X-Forwarded-For, où le proxy AJOUTE À LA FIN l'IP du client qu'il a vu :
 *     X-Forwarded-For: <ce que le client a pu écrire lui-même>, <IP ajoutée par notre proxy>
 * - trustProxy : true seulement si l'app n'est joignable QUE par un proxy de confiance (config TRUST_PROXY).
 *
 * Règles de sécurité :
 * - trustProxy = false → on ignore totalement l'en-tête (sinon n'importe quel client choisit son IP
 *   et contourne le rate limit) ;
 * - trustProxy = true → on prend la valeur la PLUS À DROITE : la seule écrite par notre proxy,
 *   tout ce qui est à gauche a pu être inventé par le client.
 */
export const getClientIp = (
    remoteAddress: string | undefined,
    forwardedFor: string | string[] | undefined,
    trustProxy: boolean,
): string => {
    const socketIp = normalizeIp(remoteAddress ?? UNKNOWN_IP);

    if (!trustProxy || forwardedFor === undefined) {
        return socketIp;
    }

    // l'en-tête peut (en théorie) arriver en plusieurs exemplaires : on les met bout à bout
    const header = Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor;
    const ips = header
        .split(",")
        .map((ip) => ip.trim())
        .filter((ip) => ip !== "");
    const lastIp = ips.at(-1);

    // en-tête vide ou mal formé : on retombe sur l'IP de la connexion
    if (lastIp === undefined) {
        return socketIp;
    }
    return normalizeIp(lastIp);
};
