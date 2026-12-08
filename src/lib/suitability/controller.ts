/**
 * Port of App\Http\Controllers\SuitabilityController and AhpController. Each handler takes the request
 * input and the data sources and returns the status and JSON body Laravel sends; the route handlers in
 * src/app/api/** only wire in the Supabase client and the signed-in user (see ./server).
 */
export { laravelDate, routeNotFound, type ApiResult, type SuitabilityContext } from "./handlers/shared";
export { breakdown, index, rankings, show, summary } from "./handlers/reads";
export { compare, sensitivity } from "./handlers/methods";
export { calculate, fromNlp } from "./handlers/analyses";
export { ahpApply, ahpCompute } from "./handlers/ahp";
