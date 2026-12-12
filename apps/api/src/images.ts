import {HttpError, serveFile, v} from "@node-project/framework";
import {id} from "./steps.ts";
import type {Controller} from "@node-project/framework"
import { findReadableJourney } from "./comments.ts";

const coverParamsScheam = v.object({journeyId: id})
const photoParamsScheam = v.object({journeyId: id, stepId: id});

export const showCover: Controller = async (ctx) => {
    const { journeyId } = coverParamsScheam.parse(ctx.params);
    const journey = await findReadableJourney(ctx, journeyId);

    if (typeof journey.cover_path !== "string") {
        throw new HttpError(404, "NOT_FOUND", "COver not found");
    }

    return serveFile(ctx.config.uploadDir, journey.cover_path);
};


export const showStepPhoto: Controller = async (ctx) => {
    const { journeyId, stepId } = photoParamsScheam.parse(ctx.params);
    await findReadableJourney(ctx, journeyId);
    const step = await ctx.db.table("steps").select("photo_path").where("id", stepId).where("journey_id", journeyId).first();

    if (step === undefined) {
        throw new HttpError(404, "NOT_FOUND", "Step not found");
    }

    return serveFile(ctx.config.uploadDir, String(step.photo_path));
};