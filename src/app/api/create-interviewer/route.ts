import { logger } from "@/lib/logger";
import { InterviewerService } from "@/services/interviewers.service";
import { NextResponse, NextRequest } from "next/server";
import { INTERVIEWERS } from "@/lib/constants";

export async function GET(res: NextRequest) {
  logger.info("create-interviewer request received");

  try {
    const newInterviewer = await InterviewerService.createInterviewer({
      ...INTERVIEWERS.LISA,
    });

    const newSecondInterviewer = await InterviewerService.createInterviewer({
      ...INTERVIEWERS.BOB,
    });

    return NextResponse.json(
      { newInterviewer, newSecondInterviewer },
      { status: 200 },
    );
  } catch (error) {
    logger.error("Error creating interviewers:");

    return NextResponse.json(
      { error: "Failed to create interviewers" },
      { status: 500 },
    );
  }
}
