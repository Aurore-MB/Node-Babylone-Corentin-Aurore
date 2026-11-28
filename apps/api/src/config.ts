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

