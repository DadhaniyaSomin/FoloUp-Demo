import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { randomUUID } from "crypto";

export async function POST(req: Request) {
  logger.info("register-call request received");

  const call_id = randomUUID();

  logger.info("Call registered successfully");

  return NextResponse.json(
    {
      registerCallResponse: {
        call_id,
        access_token: "local",
      },
    },
    { status: 200 },
  );
}
