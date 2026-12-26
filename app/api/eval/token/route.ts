import { NextRequest, NextResponse } from "next/server";
import {
  createEvalSupabaseClients,
  createEvalUserAndToken,
  EvalTokenConfigError,
  EvalTokenServiceError,
  EvalTokenValidationError,
  parseEvalTokenRequest,
} from "@/lib/eval/token-service";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const input = parseEvalTokenRequest(body);

    const { adminClient, anonClient } = createEvalSupabaseClients();
    const { token } = await createEvalUserAndToken({
      input,
      adminClient,
      anonClient,
    });

    return NextResponse.json({ token }, { status: 200 });
  } catch (error) {
    if (
      error instanceof EvalTokenValidationError ||
      error instanceof EvalTokenConfigError ||
      error instanceof EvalTokenServiceError
    ) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }

    console.error("Eval token error:", error);
    return NextResponse.json(
      { error: "Failed to create evaluation token." },
      { status: 500 },
    );
  }
}
