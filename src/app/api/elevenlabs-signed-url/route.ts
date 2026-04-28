import { NextResponse } from "next/server";

export async function GET() {
  const agentId = process.env.ELEVENLABS_AGENT_ID;
  const apiKey = process.env.ELEVENLABS_API_KEY;

  if (!agentId || !apiKey) {
    return NextResponse.json(
      { error: "ElevenLabs credentials not configured" },
      { status: 500 },
    );
  }

  const response = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${agentId}`,
    {
      headers: { "xi-api-key": apiKey },
    },
  );

  if (!response.ok) {
    const text = await response.text();
    console.error("ElevenLabs token error:", text);
    return NextResponse.json(
      { error: "Failed to get conversation token from ElevenLabs" },
      { status: 502 },
    );
  }

  const { token } = await response.json();
  return NextResponse.json({ conversationToken: token });
}
