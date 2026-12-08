/**
 * Port of App\Services\AnalysisTypeDetector. One detector serves the chat and POST /api/suitability/nlp:
 * the chat imports it from here, the implementation lives in the suitability domain.
 */
export { AnalysisTypeDetector } from "@/lib/suitability/analysis-type-detector";
