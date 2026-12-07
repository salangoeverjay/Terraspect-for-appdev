/** Port of AhpController compute and apply. */
import { phpRound } from "@/lib/core/php";
import { AhpInputError, AhpService, type PhpArray } from "../ahp";
import type { CriterionWeightUpdate } from "../store";
import { validate, type Input } from "../validation";
import { ANALYSIS_TYPE_RULE, num, ok, timestamp, type ApiResult, type SuitabilityContext } from "./shared";

const MATRIX_VALUE_RULES = ["required", "numeric", "min:0.0001", "max:9"];

/** POST /api/admin/ahp/compute: weights, λmax, CI and CR of a full n×n matrix; nothing is saved. */
export async function ahpCompute(input: Input): Promise<ApiResult> {
  const failed = await validate(input, {
    matrix: ["required", "array", "min:2"],
    "matrix.*": ["required", "array"],
    "matrix.*.*": MATRIX_VALUE_RULES,
  });
  if (failed) {
    return { status: 422, body: failed };
  }

  try {
    return ok(new AhpService().compute(input.matrix as PhpArray<PhpArray<unknown>>));
  } catch (error) {
    if (error instanceof AhpInputError) {
      return { status: 422, body: { message: error.message } };
    }
    throw error;
  }
}

/**
 * POST /api/admin/ahp/apply: checks CR < 0.10, then saves the derived weights to the analysis type's
 * column of suitability_criteria (commercial weights also become the defaults).
 */
export async function ahpApply(ctx: SuitabilityContext, input: Input): Promise<ApiResult> {
  // One row and one column per criterion: a smaller matrix would leave the other weights unchanged
  // and the column would no longer sum to 1
  const criteriaCount = await ctx.store.criteriaCount();

  const failed = await validate(
    input,
    {
      analysis_type: ["required", ANALYSIS_TYPE_RULE],
      matrix: ["required", "array", `size:${criteriaCount}`],
      "matrix.*": ["required", "array", `size:${criteriaCount}`],
      "matrix.*.*": MATRIX_VALUE_RULES,
    },
    {
      messages: {
        "matrix.size": `The matrix must have one row per criterion (${criteriaCount}).`,
        "matrix.*.size": `Each matrix row must have one value per criterion (${criteriaCount}).`,
      },
    },
  );
  if (failed) {
    return { status: 422, body: failed };
  }

  let result;
  try {
    result = new AhpService().compute(input.matrix as PhpArray<PhpArray<unknown>>);
  } catch (error) {
    if (error instanceof AhpInputError) {
      return { status: 422, body: { message: error.message } };
    }
    throw error;
  }

  if (!result.valid) {
    return {
      status: 422,
      body: {
        message: `Consistency Ratio ${num(result.cr_pct)}% is not below 10%. Adjust the pairwise comparisons until CR < 10%.`,
        cr: result.cr,
        cr_pct: result.cr_pct,
        valid: false,
      },
    };
  }

  const type = input.analysis_type as string;
  const typeKey = `${type}_weight` as keyof CriterionWeightUpdate["values"];
  const criteria = await ctx.core.criteria();

  // All weights of the column change together or not at all
  const updates: CriterionWeightUpdate[] = criteria.map((criterion, index) => {
    const weight = phpRound(result.weights[index], 6);

    // Commercial is the primary type, so its weights also become the defaults
    return { criterion, values: type === "commercial" ? { [typeKey]: weight, default_weight: weight } : { [typeKey]: weight } };
  });
  await ctx.store.updateCriteriaWeights(updates, timestamp(ctx));

  return ok({
    message: `AHP weights applied to ${type} analysis.`,
    analysis_type: type,
    criteria_count: criteria.length,
    weights: result.weights,
    lambda_max: result.lambda_max,
    ci: result.ci,
    cr: result.cr,
    cr_pct: result.cr_pct,
  });
}
