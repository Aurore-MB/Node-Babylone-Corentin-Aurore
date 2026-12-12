import { randomUUID } from "node:crypto";
import { HttpError, deleteFile, hashPassword, parseUpload, saveFile, signToken, v, verifyPassword } from "@node-project/framework";
import type { Context, Controller, DatabaseRow } from "@node-project/framework";
import { requireUser } from "./steps.ts";

const PUBLIC_COLUMNS = ["id", "email", "display_name", "role", "avatar_path", "created_at", "updated_at"];

const email = v.string().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
const password = v.string().min(8).max(72); // bcrypt ignore tout au-delà de 72 octets
const displayName = v.string().min(1).max(50).regex(/\S/);

const registerSchema = v.object({ email, password, displayName: displayName.optional() });
const loginSchema = v.object({ email, password: v.string().max(72) });
const profileSchema = v.object({ displayName: displayName.optional() });

// hash factice : un login sur compte inexistant coûte autant qu'un mauvais mot de passe
let dummyHash: Promise<string> | undefined;

const isUniqueViolation = (error: unknown): boolean => {
    // PostgreSQL : code d'erreur 23505 = violation de contrainte d'unicité => email déjà utilisé
    return error instanceof Error && "code" in error && error.code === "23505";
};

// remplace le chemin disque de l'avatar par son URL publique (password_hash est exclu par PUBLIC_COLUMNS)
export const toPublicUser = (row: DatabaseRow): DatabaseRow => {
    const { avatar_path: avatarPath, ...user } = row;
    return { ...user, avatar_url: avatarPath === null ? null : `/v1/users/${String(row.id)}/avatar` };
};

// lit les colonnes publiques d'un utilisateur, lève 404 si inexistant
const findPublicUser = async (ctx: Context, userId: string): Promise<DatabaseRow> => {
    const user = await ctx.db.table("users").select(...PUBLIC_COLUMNS).where("id", userId).first();
    if (user === undefined) {
        throw new HttpError(404, "NOT_FOUND", "User not found");
    }
    return user;
};

export const register: Controller = async (ctx) => {
    const input = registerSchema.parse(ctx.body);
    const now = new Date();
    const user = {
        id: randomUUID(),
        email: input.email.toLowerCase(),
        password_hash: await hashPassword(input.password, ctx.config.passwordHashCost),
        display_name: input.displayName ?? input.email.split("@")[0].slice(0, 50), // par défaut : la partie avant le @
        role: "user", // jamais lu depuis le corps
        created_at: now,
        updated_at: now
    };
    try {
        await ctx.db.table("users").insert(user).execute();
    } catch (error: unknown) {
        if (isUniqueViolation(error)) {
            // l'erreur ne révèle pas si le compte existe déjà
            throw new HttpError(409, "REGISTRATION_FAILED", "Unable to register with these credentials");
        }
        throw error;
    }
    return { status: 201, body: { user: toPublicUser(await findPublicUser(ctx, user.id)) }, headers: {}, format: "json" };
};

export const login: Controller = async (ctx) => {
    const input = loginSchema.parse(ctx.body);
    const user = await ctx.db.table("users").select("id", "role", "password_hash").where("email", input.email.toLowerCase()).first();

    // si le compte n'existe pas, on fait un hash factice pour que le temps de réponse soit le même que pour un mauvais mot de passe
    if (user === undefined) {
        dummyHash ??= hashPassword(randomUUID(), ctx.config.passwordHashCost);
        await verifyPassword(input.password, await dummyHash);
    }
    // si le compte n'existe pas ou le mot de passe ou l'email est invalide : 401
    if (user === undefined || !(await verifyPassword(input.password, String(user.password_hash)))) {
        throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password"); // même réponse dans les deux cas
    }

    const token = signToken({ id: String(user.id), role: String(user.role) }, ctx.config);
    return { status: 200, body: { token, token_type: "Bearer" }, headers: {}, format: "json" };
};

export const showProfile: Controller = async (ctx) => {
    const user = await findPublicUser(ctx, requireUser(ctx));
    return { status: 200, body: { user: toPublicUser(user) }, headers: {}, format: "json" };
};

// multipart : displayName et/ou fichier "avatar"
export const updateProfile: Controller = async (ctx) => {
    const userId = requireUser(ctx);
    const { fields, files } = await parseUpload(ctx);
    const input = profileSchema.parse(fields);
    const avatar = files.find((file) => file.field === "avatar");
    const current = await findPublicUser(ctx, userId);

    const avatarPath = avatar === undefined ? undefined : await saveFile(ctx.config.uploadDir, avatar);
    const changes = {
        updated_at: new Date(),
        ...(input.displayName === undefined ? {} : { display_name: input.displayName }),
        ...(avatarPath === undefined ? {} : { avatar_path: avatarPath })
    };
    try {
        await ctx.db.table("users").where("id", userId).update(changes).execute();
    } catch (error: unknown) {
        if (avatarPath !== undefined) {
            await deleteFile(ctx.config.uploadDir, avatarPath);
        }
        throw error;
    }
    if (avatarPath !== undefined && typeof current.avatar_path === "string") {
        await deleteFile(ctx.config.uploadDir, current.avatar_path); // l'ancien avatar n'est plus référencé
    }
    return { status: 200, body: { user: toPublicUser(await findPublicUser(ctx, userId)) }, headers: {}, format: "json" };
};
