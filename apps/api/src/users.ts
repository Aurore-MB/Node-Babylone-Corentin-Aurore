import { HttpError, serveFile, v } from "@node-project/framework";
import type { Controller } from "@node-project/framework";
import { id } from "./steps.ts";
import { readPage } from "./comments.ts";
import { toPublicUser } from "./auth.ts";

const paramsSchema = v.object({ userId: id });

// avatar public, servi en streaming
export const showAvatar: Controller = async (ctx) => {
    const { userId } = paramsSchema.parse(ctx.params);
    const user = await ctx.db.table("users").select("avatar_path").where("id", userId).first();
    if (user === undefined || typeof user.avatar_path !== "string") {
        throw new HttpError(404, "NOT_FOUND", "Avatar not found");
    }
    return serveFile(ctx.config.uploadDir, user.avatar_path);
};

// réservé aux admins (requireRole sur le groupe)
export const listUsers: Controller = async (ctx) => {
    const { limit, offset } = readPage(ctx);
    const total = await ctx.db.table("users").count().first();
    const rows = await ctx.db.table("users").select("id", "email", "display_name", "role", "avatar_path", "created_at", "updated_at")
        .orderBy("created_at").orderBy("id").limit(limit).offset(offset).get();
    return { status: 200, body: { users: rows.map(toPublicUser), total: Number(total?.count), limit, offset }, headers: {}, format: "json" };
};
