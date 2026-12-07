import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { confirmFailedUrl } from "@/lib/confirm-notice";
import { safeRedirectUrl } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

/** Finishes email confirmation links sent by Supabase Auth. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeRedirectUrl(searchParams.get("next"), origin);
  const supabase = await createClient();

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { error: new Error("Missing confirmation code") };

  // A failed link shows CONFIRM_FAILED_NOTICE in the shell's sign-in dialog
  return NextResponse.redirect(error ? confirmFailedUrl(origin) : next);
}
