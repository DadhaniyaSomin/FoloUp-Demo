import { logger } from "@/lib/logger";
import { generateInterviewAnalytics } from "@/services/analytics.service";
import { ResponseService } from "@/services/responses.service";
import { Response } from "@/types/response";
import { NextResponse } from "next/server";

export async function POST(req: Request, res: Response) {
  logger.info("get-call request received");
  const body = await req.json();

  const callDetails: Response = await ResponseService.getResponseByCallId(
    body.id,
  );

  if (!callDetails) {
    return NextResponse.json({ error: "Call not found" }, { status: 404 });
  }

  const callResponse = callDetails.details;

  if (callDetails.is_analysed) {
    return NextResponse.json(
      { callResponse, analytics: callDetails.analytics },
      { status: 200 },
    );
  }

  const transcript = callResponse?.transcript || "";

  if (!transcript) {
    return NextResponse.json(
      { callResponse, analytics: null },
      { status: 200 },
    );
  }

  const payload = {
    callId: body.id,
    interviewId: callDetails.interview_id,
    transcript,
  };
  const result = await generateInterviewAnalytics(payload);
  const analytics = result.analytics;

  await ResponseService.saveResponse(
    {
      is_analysed: true,
      duration: callDetails.duration || 0,
      analytics,
    },
    body.id,
  );

  logger.info("Call analysed successfully");

  return NextResponse.json({ callResponse, analytics }, { status: 200 });
}
