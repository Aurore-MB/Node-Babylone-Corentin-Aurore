import type { AppConfig } from "./types.ts";

const isStringEmpty = (string: string): boolean => {
    if (string.trim() === "") {
        return true;
    }
    return false;
}

const isNumberBetween = (number: number, minThreshold: number, maxThreshold: number): boolean => {
    if (number < minThreshold) {
        return false;
    }
    if (number > maxThreshold) {
        return false;
    }
    return true;
}

export const verifyConfig = (config: AppConfig): string[] => {
    const configProblems: string[] = []; // on initialise un tableau qui stockera tous les problèmes de configuration détéctés

    // HOST NE DOIT PAS ETRE VIDE
    if (isStringEmpty(config.host)) {
        configProblems.push("'host' cannot be empty");
    }

    // PORT DOIT ETRE UN NOMBRE ENTIER COMPRIS ENTRE 0 et 65535
    if (!Number.isInteger(config.port) || !isNumberBetween(config.port, 0, 65535)) {
        configProblems.push("'port' must be an integer between 0 and 65535")
    }

    // DATABASEURL NE DOIT PAS ETRE VIDE
    if (isStringEmpty(config.databaseUrl)) {
        configProblems.push("'databaseUrl' cannot be empty");
    }

    // JWTSECRET NE DOIT PAS ETRE VIDE
    if (isStringEmpty(config.jwtSecret)) {
        configProblems.push("'jwtSecret' cannot be empty");
    }

    // JWTEXPIRESIN DOIT ETRE UNE STRING NON VIDE OU UN ENTIER POSITIF 
    if (typeof config.jwtExpiresIn === "number") {
        if (!Number.isInteger(config.jwtExpiresIn) || config.jwtExpiresIn <= 0) {
            configProblems.push("'jwtExpiresIn' must be a positive integer or a non-empty string");
        }
    }
    else {
        if (isStringEmpty(config.jwtExpiresIn)) {
            configProblems.push("'jwtExpiresIn' must be a positive integer or a non-empty string");
        }
    }

    // PASSWORDHASHCOST DOIT ETRE UN NOMBRE ENTIER COMPRIS ENTRE 4 et 31
    if (!Number.isInteger(config.passwordHashCost) || !isNumberBetween(config.passwordHashCost, 4, 31)) {
        configProblems.push("'passwordHashCost' must be an integer between 4 and 31")
    }

    // CORSORIGINS NE PEUT PAS ETRE VIDE SI CORSENABLED EST TRUE
    if (config.corsEnabled && config.corsOrigins.length === 0) {
        configProblems.push("'corsOrigins' cannot be empty if cors is enabled")
    }

    // CORSORIGINS NE DOIT CONTENIR AUCUN ELEMENT VIDE SI CORSENABLED EST TRUE
    if (config.corsEnabled && config.corsOrigins.some((origin) => origin.trim() === "")) {
        configProblems.push("An element of 'corsOrigins' cannot be empty if cors is enabled")
    }

    // UPLOADDIR NE DOIT PAS ETRE VIDE
    if (isStringEmpty(config.uploadDir)) {
        configProblems.push("'uploadDir' cannot be empty");
    }

    // MAXUPLOADSIZE DOIT ETRE UN ENTIER POSITIF
    if (!Number.isInteger(config.maxUploadSize) || config.maxUploadSize <= 0) {
        configProblems.push("'maxUploadSize' must be a positive integer");
    }

    // MAXBODYSIZE DOIT ETRE UN ENTIER POSITIF
    if (!Number.isInteger(config.maxBodySize) || config.maxBodySize <= 0) {
        configProblems.push("'maxBodySize' must be a positive integer");
    }

    // ALLOWEDMIMETYPES NE PEUT PAS ETRE VIDE
    if (config.allowedMimeTypes.length === 0) {
        configProblems.push("'allowedMimeTypes' cannot be empty")
    }

    // ALLOWEDMIMETYPES NE DOIT CONTENIR AUCUN ELEMENT VIDE
    if (config.allowedMimeTypes.some((type) => type.trim() === "")) {
        configProblems.push("An element of 'allowedMimeTypes' cannot be empty")
    }

    // SECURITYHEADERS
    for (const [name, value] of Object.entries(config.securityHeaders)) {
        // UN NOM NE PEUT PAS ETRE VIDE ET NE PEUT PAS CONTENIR D'ESPACES OU DE CARACTERES INTERFITES PAR NODE
        if (isStringEmpty(name) || !/^[A-Za-z0-9-]+$/.test(name)) {
            configProblems.push("a name of 'securityHeaders' cannot be empty nor contains invalid characters");
        } 

        // UNE VALEUR NE PAS ETRE VIDE
        if (isStringEmpty(value)) {
            configProblems.push("a value of 'securityHeaders' cannot be empty");
        }
    }

    // RATELIMITMAX DOIT ETRE UN ENTIER POSITIF
    if (!Number.isInteger(config.rateLimitMax) || config.rateLimitMax <= 0) {
        configProblems.push("'rateLimitMax' must be a positive integer");
    }

    // RATELIMITWINDOWSMS DOIT ETRE UN ENTIER POSITIF
    if (!Number.isInteger(config.rateLimitWindowMs) || config.rateLimitWindowMs <= 0) {
        configProblems.push("'rateLimitWindowMs' must be a positive integer");
    }

    // DEFAULTAPIVERSION DOIT ETRE SOUS LA FORME v[0-9]
    if (!/^v\d+$/.test(config.defaultApiVersion)) {
        configProblems.push("'defaultApiVersion' must be in the following format : v[0-9]");
    }

    // COMPRESSIONTHRESHOLD DOIT ETRE UN ENTIER POSITIF OU NUL (0 = tout compresser)
    if (!Number.isInteger(config.compressionThreshold) || config.compressionThreshold < 0) {
        configProblems.push("'compressionThreshold' must be a non-negative integer");
    }

    return configProblems;
}