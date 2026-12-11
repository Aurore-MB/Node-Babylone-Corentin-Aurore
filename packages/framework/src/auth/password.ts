import bcrypt from 'bcryptjs';

// bcrypt génère un sel aléatoire et l'inclut dans le hash
export const hashPassword = (password: string, cost: number): Promise<string> => {
    return bcrypt.hash(password, cost);
};

// rehache avec le sel et le coût lus dans `hash`, puis compare
export const verifyPassword = (password: string, hash: string): Promise<boolean> => {
    return bcrypt.compare(password, hash);
};
