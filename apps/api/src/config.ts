import type { AppConfig } from "@node-project/framework";

const readString = (name: string, defaultValue: string = ""): string => {
    return process.env[name] ?? defaultValue;
}

const readNumber = (name: string, defaultValue: number): number => {
    const envVar = process.env[name];

    if (envVar === undefined) {
        return defaultValue;
    }

    if (envVar.trim() === "") {
        return NaN; // Not a Number (pas la defuaktValue pour prévenir qu'il y a eu un problème dans la config, et pas juste qu'on veut lancer l'app avec une valeur par défaut)
    }

    return Number(envVar);
}

const readBoolean = (name: string, defaultValue: boolean): boolean => {
    const envVar = process.env[name];

    if (envVar === undefined) {
        return defaultValue;
    }

    if (envVar === "true") {
        return true;
    }
    return false;
}

const readList = (name: string, defaultValue: string[] = []): string[] => {
    const envVar = process.env[name];

    if (envVar === undefined) {
        return defaultValue;
    }

    return envVar
        .split(",") // coupe le texte à chaque virgule
        .map((item) => item.trim()) // retire les espaces autour de chaque élément
        .filter((item) => item !== ""); // garde seulement les éléments non vides
}

export const config: AppConfig = {
    host: readString("HOST", "127.0.0.1"),
    port: readNumber("PORT", 8000),
    databaseUrl: readString("DATABASE_URL"), // pas de default car secret
    jwtSecret: readString("JWT_SECRET"), // pas de default car secret
    jwtExpiresIn: readString("JWT_EXPIRES_IN", "2h"),
    passwordHashCost: readNumber("PASSWORD_HASH_COST", 10),
    corsEnabled: readBoolean("CORS_ENABLED", false),
    corsOrigins: readList("CORS_ORIGINS"), // liste vide par défaut
    uploadDir: readString("UPLOAD_DIR", "./uploads"),
    maxUploadSize: readNumber("MAX_UPLOAD_SIZE", 5 * 1024 * 1024), // 5 Mo en octets
    maxBodySize: readNumber("MAX_BODY_SIZE", 1024 * 1024), // 1 Mo : taille max d'un corps JSON
    allowedMimeTypes: readList("ALLOWED_MIME_TYPES", ["image/jpeg", "image/png", "image/webp"]),
    // ne dépendent pas de l'environnement : écrits directement ici
    securityHeaders: {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Strict-Transport-Security": "max-age=31536000",
    },
    rateLimitMax: readNumber("RATE_LIMIT_MAX", 100),
    rateLimitWindowMs: readNumber("RATE_LIMIT_WINDOW_MS", 60000),
    defaultApiVersion: readString("DEFAULT_API_VERSION", "v1"),
    loggerEnabled: readBoolean("LOGGER_ENABLED", true),
    trustProxy: readBoolean("TRUST_PROXY", false), // false par défaut : l'option sûre (on ne croit pas X-Forwarded-For)
    compressionEnabled: readBoolean("COMPRESSION_ENABLED", true),
    compressionThreshold: readNumber("COMPRESSION_THRESHOLD", 1024), // 1 Ko
}