import { randomUUID } from "node:crypto";
import { HttpError, v } from "@node-project/framework";
import type { Context, Controller, DatabaseRow } from "@node-project/framework";
import { id, requireUser } from "./steps.ts";

export const MAX_PAGE_SIZE = 50;
const journeyParamsSchema = v.object({ journeyId: id });
const commentParamsSchema = v.object({ journeyId: id, commentId: id });
const commentSchema = v.object({ content: v.string().max(2000).regex(/\S/) });
const pageSchema = v.object({
    limit: v.number().integer().min(1).default(20),
    offset: v.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).default(0)
});

function escapeHtml(text: string): string {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function toNumber(value: string | null): number | undefined {
    return value === null ? undefined : Number(value);
}

export function readPage(ctx: Context): { limit: number; offset: number } {
    const page = pageSchema.parse({ limit: toNumber(ctx.query.get("limit")), offset: toNumber(ctx.query.get("offset")) });
    return { limit: Math.min(page.limit, MAX_PAGE_SIZE), offset: page.offset };
}

export async function findReadableJourney(ctx: Context, journeyId: string): Promise<DatabaseRow> {
    const journey = await ctx.db.table("journeys").select("author_id", "visibility", "cover_path").where("id", journeyId).first();
    if (journey === undefined || (journey.visibility !== "public" && journey.author_id !== ctx.user?.id)) {
        throw new HttpError(404, "NOT_FOUND", "Journey not found");
    }
    return journey;
}

export async function findComments(ctx: Context, journeyId: string, limit: number, offset: number): Promise<{ comments: DatabaseRow[]; total: number }> {
    const visible = ctx.db.table("comments").where("journey_id", journeyId).where("deleted_at", null);
    const total = await visible.count().first();
    const rows = await visible.select("id", "journey_id", "author_id", "content", "created_at").orderBy("created_at").orderBy("id").limit(limit).offset(offset).get();
    const comments = rows.map((row) => ({ ...row, content: escapeHtml(String(row.content)) }));
    return { comments, total: Number(total?.count) };
}

export const addComment: Controller = async (ctx) => {
    const userId = requireUser(ctx);
    const { journeyId } = journeyParamsSchema.parse(ctx.params);
    const { content } = commentSchema.parse(ctx.body);
    await findReadableJourney(ctx, journeyId);
    const comment = { id: randomUUID(), journey_id: journeyId, author_id: userId, content, created_at: new Date() };
    await ctx.db.table("comments").insert(comment).execute();
    return { status: 201, body: { comment: { ...comment, content: escapeHtml(content) } }, headers: {}, format: "json" };
};

export const listComments: Controller = async (ctx) => {
    const { journeyId } = journeyParamsSchema.parse(ctx.params);
    const { limit, offset } = readPage(ctx);
    await findReadableJourney(ctx, journeyId);
    const { comments, total } = await findComments(ctx, journeyId, limit, offset);
    return { status: 200, body: { comments, total, limit, offset }, headers: {}, format: "json" };
};

export const deleteComment: Controller = async (ctx) => {
    const userId = requireUser(ctx);
    const { journeyId, commentId } = commentParamsSchema.parse(ctx.params);
    const journey = await findReadableJourney(ctx, journeyId);
    const visible = ctx.db.table("comments").where("id", commentId).where("journey_id", journeyId).where("deleted_at", null);
    const comment = await visible.select("author_id").first();
    if (comment === undefined) {
        throw new HttpError(404, "NOT_FOUND", "Comment not found");
    }
    if (comment.author_id !== userId && journey.author_id !== userId) {
        throw new HttpError(403, "FORBIDDEN", "You cannot delete this comment");
    }
    await visible.update({ deleted_at: new Date() }).execute();
    return { status: 200, body: { deleted: true }, headers: {}, format: "json" };
};
