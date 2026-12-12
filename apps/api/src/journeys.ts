import { HttpError, deleteFile, parseUpload, v, saveFile } from "@node-project/framework";
import type { Controller, TransactionContext, DatabaseRow, Context } from "@node-project/framework";
import { id, requireUser } from "./steps.ts";
import { MAX_PAGE_SIZE, findComments, findReadableJourney, readPage } from "./comments.ts";
import { randomUUID } from "crypto";
import { error } from "console";


const LIST_V1 = ["journeys.id", "journeys.title", "journeys.summary", "journeys.created_at", "journey_stats.steps_count"];
const LIST_V2 = [...LIST_V1, "journeys.author_id", "journeys.cover_path", "journey_stats.tags", "journeys.updated_at"];
const DETAIL = [...LIST_V2, "journeys.visibility", "journey_stats.comments_count"];
const STEPS_V1 = ["id", "title", "position"];
const STEPS_V2 = [...STEPS_V1, "description", "photo_path", "date"];
const SORT_COLUMNS = { date: "journeys.created_at", steps: "journey_stats.steps_count", comments: "journey_stats.comments_count" };

const paramsSchema = v.object({ journeyId: id });
const filtersSchema = v.object({
    author: id.optional(),
    visibility: v.enumeration(["public", "private"]).optional(),
    search: v.string().min(1).max(100).optional(),
    sort: v.enumeration(["date", "steps", "comments"]).default("date")
});

export const listJourneys: Controller = async (ctx) => {
    const filters = filtersSchema.parse(Object.fromEntries(ctx.query));
    const { limit, offset } = readPage(ctx);
    const userId = ctx.user?.id;
    let query = ctx.db.table("journeys").innerJoin("journey_stats", "journey_stats.journey_id", "journeys.id");
    if (userId === undefined) {
        query = query.where("journeys.visibility", "public");
    } else {
        query = query.whereGroup((group) => group.where("journeys.visibility", "public").orWhere("journeys.author_id", userId));
    }
    if (filters.author !== undefined) {
        query = query.where("journeys.author_id", filters.author);
    }
    if (filters.visibility !== undefined) {
        query = query.where("journeys.visibility", filters.visibility);
    }
    if (filters.search !== undefined) {
        query = query.whereFullText(["journeys.title", "journeys.summary"], filters.search);
    }
    const total = await query.count().first();
    if (ctx.apiVersion === "v2") {
        query = query.innerJoin("users", "users.id", "journeys.author_id").select(...LIST_V2).selectAs("users.display_name", "author_name");
    } else {
        query = query.select(...LIST_V1);
    }
    const journeys = await query.orderBy(SORT_COLUMNS[filters.sort], "desc").orderBy("journeys.id").limit(limit).offset(offset).get();
    return { status: 200, body: { journeys, total: Number(total?.count), limit, offset }, headers: {}, format: "json" };
};

export const showJourney: Controller = async (ctx) => {
    const { journeyId } = paramsSchema.parse(ctx.params);
    await findReadableJourney(ctx, journeyId);
    const isV2 = ctx.apiVersion === "v2";
    const journey = await ctx.db.table("journeys")
        .innerJoin("journey_stats", "journey_stats.journey_id", "journeys.id")
        .innerJoin("users", "users.id", "journeys.author_id")
        .select(...DETAIL).selectAs("users.display_name", "author_name").where("journeys.id", journeyId).first();
    const steps = await ctx.db.table("steps").select(...(isV2 ? STEPS_V2 : STEPS_V1)).where("journey_id", journeyId).orderBy("position").get();
    if (!isV2) {
        return { status: 200, body: { journey, steps }, headers: {}, format: "json" };
    }
    const { comments } = await findComments(ctx, journeyId, MAX_PAGE_SIZE, 0);
    return { status: 200, body: { journey, steps, comments }, headers: {}, format: "json" };
};




const tag = v.string().min(1).max(30).regex(/^[\p{L}\p{N}_-]+$/u); // 30 caracteères max,, lettres, choffres, _ et -
const tagsSchema = v.array(tag).max(10);

const title = v.string().min(1).max(100).regex(/\S/);

const summary = v.string().max(2000)

const visibility = v.enumeration(["public", "private"]);

const createSchema = v.object({title, summary, visibility: visibility.default("public")});
const updateSchema = v.object({title: title.optional(), summary: summary.optional(), visibility: visibility.optional()});


// on permet 10 tags au max
// SI on donne "Moto, Irlande, Dublin, ferry" 
// ALORS on a ["dublin", "ferry", "irlande", "moto"]
const readTags = (fields: Record<string, string>): string[] | undefined => {
    if (fields.tag === undefined) {
        return undefined;
    }
    const names = [...new Set(fields.tags.split(",").map((name) => name.trim().toLowerCase()).filter((name) => name !== ""))];
    return tagsSchema.parse(names);
};

 
// on fait un INSERT de tous les tags (sauf si il n'y en a pas)
const saveTags = async (tx: TransactionContext, journeyId: string, tags: string[]): Promise<void> => {
    if (tags.length > 0) { // si les tags ne sont pas vides
        await tx.table("journey_tags").insert(tags.map((name) => ({ journey_id: journeyId, tag: name}))).execute();
    };
};



const loadJourney = async (ctx: Context, journeyId: string): Promise<DatabaseRow> => {
    const journey = await ctx.db.table("journeys").where("id", journeyId).first();
    const tags = await ctx.db.table("journeys_tags").select("tag").where("journey_id", journeyId).orderBy("tag").get();
    return { ...journey, tags: tags.map((row) => String(row.tag)) };
};


const findOwnJourney = async (ctx: Context, journeyId: string, userId: string): Promise<DatabaseRow> => {
    const journey = await findReadableJourney(ctx, journeyId);
    if (journey.author_id !== userId) { // si on est pas l'auteur du journey
        throw new HttpError(403, "FORBIDDEN", "You are not the owner of this journey");
    }
    return journey;
}

export const createJourney: Controller = async (ctx) => {
    const userId = requireUser(ctx);
    const {fields, files} = await parseUpload(ctx);
    const input = createSchema.parse(fields); 
    const tags = readTags(fields) ?? [];
    const cover = files.find((file) => file.field === "cover");

    const coverPath = cover === undefined ? null : await saveFile(ctx.config.uploadDir, cover);
    const now = new Date();
    
    const journey = { 
        id: randomUUID(), 
        author_id: userId, 
        title: input.title, 
        summary: input.summary, 
        cover_path: coverPath,
        visibility: input.visibility, 
        created_at: now, 
        updated_at: now
    };

    try {
        await ctx.db.transaction(async (tx) => {
            await tx.table("journeys").insert(journey).execute();
            await saveTags(tx, journey.id, tags);
        });
    } catch (err: unknown) {
        if (coverPath !== null) {
            await deleteFile(ctx.config.uploadDir, coverPath); // on ne veut pas que le fichier existe si l'INSERt à écouher
        }
        throw error;
    }

    return {status: 201, body: {journey: await loadJourney(ctx, journey.id)}, headers: {}, format: "json"};
};


export const deleteJourney: Controller = async (ctx) => {
    const userId = requireUser(ctx);
    const { journeyId } = paramsSchema.parse(ctx.params);
    const current = await findOwnJourney(ctx, journeyId, userId);
    const steps = await ctx.db.table("steps").select("photo_path").where("journey_id", journeyId).get();

    await ctx.db.table("journeys").where("id", journeyId).delete().execute();

    // on supprime les fichiers associés au journey
    for (const file of [current.cover_path, ...steps.map((step) => step.photo_path)]) {
        if (typeof file === "string") {
            await deleteFile(ctx.config.uploadDir, file);
        }
    }
    return {status: 204, body: undefined, headers: {}, format: "json"};
} 

export const updateJourney: Controller = async (ctx) => {
    const userId = requireUser(ctx);
    const {fields, files} = await parseUpload(ctx);
    const input = updateSchema.parse(fields); 
    const tags = readTags(fields) ?? [];
    const cover = files.find((file) => file.field === "cover");
    const { journeyId } = paramsSchema.parse(fields);

    const current = await findOwnJourney(ctx, journeyId, userId);

    const coverPath = cover === undefined ? undefined : await saveFile(ctx.config.uploadDir, cover);
    const now = new Date();
    
    const changes = {
        ...(input.title === undefined ? {} : {title: input.title}),
        ...(input.summary === undefined ? {} : {summary: input.summary}),
        ...(input.visibility === undefined ? {} : {visibility: input.visibility}),
        ...(coverPath === undefined ? {} : {cover_path: coverPath}),
        updated_at: now,
    };

    try {
        await ctx.db.transaction(async (tx) => {
            await tx.table("journeys").where("id", journeyId).update(changes).execute();
            // si on a des tags, ils remplacent les anciens
            if (tags !== undefined) {
                await tx.table("journey_tags").where("jouerney_id", journeyId).delete().execute() // on supprime les anciens tags
                await saveTags(tx, journeyId, tags);
            }
        });
    } catch (err: unknown) {
        if (coverPath !== undefined) {
            await deleteFile(ctx.config.uploadDir, coverPath);
        }
        throw error;
    }

    if (coverPath !== undefined && typeof current.cover_path === "string") {
        await deleteFile(ctx.config.uploadDir, coverPath); // on supprime l'ancienne cover
    }
    return {status: 200, body: {journey: await loadJourney(ctx, journey.id)}, headers: {}, format: "json"};
};