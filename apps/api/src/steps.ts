import { randomUUID } from "node:crypto";
import { HttpError, ValidationError, deleteFile, parseUpload, saveFile, v } from "@node-project/framework";
import type { Context, Controller, TransactionContext } from "@node-project/framework";

export const id = v.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const position = v.number().integer().min(1);
const stepSchema = v.object({
    journeyId: id,
    title: v.string().min(1).max(150),
    description: v.string().max(2000),
    position,
    date: v.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});
const moveParamsSchema = v.object({ journeyId: id, stepId: id });
const moveBodySchema = v.object({ position });

export function requireUser(ctx: Context): string {
    if (ctx.user === undefined) {
        throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
    }
    return ctx.user.id;
}

async function lockOwnJourney(tx: TransactionContext, journeyId: string, userId: string): Promise<void> {
    const journey = await tx.table("journeys").where("id", journeyId).update({ updated_at: new Date() }).returning("author_id").first();
    if (journey === undefined) {
        throw new HttpError(404, "NOT_FOUND", "Journey not found");
    }
    if (journey.author_id !== userId) {
        throw new HttpError(403, "FORBIDDEN", "You are not the owner of this journey");
    }
}

async function findStepIds(tx: TransactionContext, journeyId: string): Promise<string[]> {
    const steps = await tx.table("steps").select("id").where("journey_id", journeyId).orderBy("position").get();
    return steps.map((step) => String(step.id));
}

function checkMaxPosition(position: number, max: number): void {
    v.object({ position: v.number().max(max) }).parse({ position });
}

async function savePositions(tx: TransactionContext, stepIds: string[]): Promise<void> {
    for (const [index, stepId] of stepIds.entries()) {
        await tx.table("steps").where("id", stepId).update({ position: index + 1 }).execute();
    }
}

export const addStep: Controller = async (ctx) => {
    const userId = requireUser(ctx);
    const { fields, files } = await parseUpload(ctx);
    const input = stepSchema.parse({ ...fields, journeyId: ctx.params.journeyId, position: Number(fields.position) });
    const date = new Date(input.date);
    const photo = files.find((file) => file.field === "photo");
    if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(input.date)) {
        throw new ValidationError([{ field: "body.date", message: "Invalid date", code: "INVALID_FORMAT" }]);
    }
    if (photo === undefined) {
        throw new ValidationError([{ field: "body.photo", message: "A photo is required", code: "REQUIRED" }]);
    }

    const photoPath = await saveFile(ctx.config.uploadDir, photo);
    const step = { id: randomUUID(), journey_id: input.journeyId, title: input.title, description: input.description, photo_path: photoPath, position: input.position, date };
    try {
        await ctx.db.transaction(async (tx) => {
            await lockOwnJourney(tx, input.journeyId, userId);
            const stepIds = await findStepIds(tx, input.journeyId);
            checkMaxPosition(input.position, stepIds.length + 1);
            await tx.table("steps").insert(step).execute();
            stepIds.splice(input.position - 1, 0, step.id);
            await savePositions(tx, stepIds);
        });
    } catch (error: unknown) {
        await deleteFile(ctx.config.uploadDir, photoPath);
        throw error;
    }
    return { status: 201, body: { step }, headers: {}, format: "json" };
};

export const moveStep: Controller = async (ctx) => {
    const userId = requireUser(ctx);
    const { journeyId, stepId } = moveParamsSchema.parse(ctx.params);
    const { position } = moveBodySchema.parse(ctx.body);
    const steps = await ctx.db.transaction(async (tx) => {
        await lockOwnJourney(tx, journeyId, userId);
        const stepIds = await findStepIds(tx, journeyId);
        const currentIndex = stepIds.indexOf(stepId);
        if (currentIndex === -1) {
            throw new HttpError(404, "NOT_FOUND", "Step not found");
        }
        checkMaxPosition(position, stepIds.length);
        stepIds.splice(currentIndex, 1);
        stepIds.splice(position - 1, 0, stepId);
        await savePositions(tx, stepIds);
        return tx.table("steps").where("journey_id", journeyId).orderBy("position").get();
    });
    return { status: 200, body: { steps }, headers: {}, format: "json" };
};
