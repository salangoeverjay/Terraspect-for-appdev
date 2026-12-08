import { NextResponse } from "next/server";
import { GeminiClient } from "@/lib/core/gemini-client";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { handleMapInterpret, MapQueryInterpreterService } from "@/lib/places/map-query";
import { placesSource } from "@/lib/places/server";

/** POST /api/map/interpret: a natural-language question becomes validated map filters (Gemini structured output). Public, 30 per minute. */
export async function POST(request: Request) {
  try {
    return await handleMapInterpret(request, {
      service: async () => {
        const source = await placesSource();

        return new MapQueryInterpreterService(new GeminiClient(), source, new ReforestationStudyArea(source));
      },
    });
  } catch (error) {
    console.error(error);

    return NextResponse.json({ message: "Server Error" }, { status: 500 });
  }
}
