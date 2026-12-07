/** Port of SuitabilityController compare and sensitivity (four-method comparison, weight sensitivity). */
import { METHODS, SuitabilityComparisonService } from "../comparison";
import { SuitabilitySensitivityService } from "../sensitivity";
import { validate, type Input } from "../validation";
import { ANALYSIS_TYPE_RULE, ok, services, studyAreaNote, type ApiResult, type SuitabilityContext } from "./shared";

/**
 * GET /api/suitability/compare?analysis_type=residential: AHP-WLC, AHP-TOPSIS, EWM-WLC and EWM-TOPSIS on
 * the same data (not persisted).
 */
export async function compare(ctx: SuitabilityContext, input: Input): Promise<ApiResult> {
  const failed = await validate(input, { analysis_type: ["required", ANALYSIS_TYPE_RULE] });
  if (failed) {
    return { status: 422, body: failed };
  }
  const type = input.analysis_type as string;
  const { studyArea, scorer } = services(ctx);

  return ok({
    data: await new SuitabilityComparisonService(scorer).compare(type),
    methods: METHODS,
    study_area: await studyAreaNote(studyArea, type),
  });
}

/** GET /api/suitability/sensitivity?analysis_type=residential: one-at-a-time ±10/20% weight sensitivity. */
export async function sensitivity(ctx: SuitabilityContext, input: Input): Promise<ApiResult> {
  const failed = await validate(input, { analysis_type: ["required", ANALYSIS_TYPE_RULE] });
  if (failed) {
    return { status: 422, body: failed };
  }
  const type = input.analysis_type as string;
  const { studyArea, scorer } = services(ctx);

  return ok({
    data: await new SuitabilitySensitivityService(new SuitabilityComparisonService(scorer)).analyze(type),
    study_area: await studyAreaNote(studyArea, type),
  });
}
