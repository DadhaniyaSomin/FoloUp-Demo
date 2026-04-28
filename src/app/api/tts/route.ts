import { NextRequest, NextResponse } from "next/server";

const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
// Professional interviewer voices — change GROQ_TTS_VOICE in .env to override
// Male options  : Fritz-PlayAI, Atlas-PlayAI, Angelo-PlayAI, Hamilton-PlayAI
// Female options: Celeste-PlayAI, Aaliyah-PlayAI, Brianna-PlayAI, Eleanor-PlayAI
const GROQ_TTS_VOICE = process.env.GROQ_TTS_VOICE || "troy";

// Qwen3-TTS via HuggingFace Space (fallback when Groq is down)
function resolveSpaceUrl(src: string): string {
  if (src.startsWith("http")) return src.replace(/\/$/, "");
  return `https://${src.replace("/", "-").toLowerCase()}.hf.space`;
}
const SPACE_URL = resolveSpaceUrl(process.env.QWEN_TTS_URL || "Qwen/Qwen3-TTS");
const HF_TOKEN = process.env.HF_TOKEN || "";

// ─── Groq TTS (primary — free, fast) ─────────────────────────────────────────
async function ttsViaGroq(text: string): Promise<NextResponse> {
  if (!GROQ_API_KEY) throw new Error("GROQ_API_KEY not set");

  const res = await fetch("https://api.groq.com/openai/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${GROQ_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "canopylabs/orpheus-v1-english",
      input: text.trim(),
      voice: GROQ_TTS_VOICE,
      response_format: "wav",
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Groq TTS ${res.status}: ${err.slice(0, 200)}`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  return new NextResponse(buf, {
    headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
  });
}

// ─── Qwen3-TTS via HuggingFace Space (fallback) ───────────────────────────────
async function ttsViaQwen(text: string): Promise<NextResponse> {
  const authHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    ...(HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : {}),
  };

  const submitRes = await fetch(
    `${SPACE_URL}/gradio_api/call/generate_custom_voice`,
    {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ data: [text.trim(), "Auto", "Aiden", "", "0.6B"] }),
      signal: AbortSignal.timeout(12_000),
    }
  );
  if (!submitRes.ok) {
    throw new Error(`Submit ${submitRes.status}: ${(await submitRes.text()).slice(0, 200)}`);
  }
  const { event_id } = await submitRes.json();
  if (!event_id) throw new Error("No event_id");

  const pollRes = await fetch(
    `${SPACE_URL}/gradio_api/call/generate_custom_voice/${event_id}`,
    {
      headers: HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : {},
      signal: AbortSignal.timeout(60_000),
    }
  );
  if (!pollRes.ok || !pollRes.body) throw new Error(`Poll ${pollRes.status}`);

  const reader = pollRes.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let audioUrl = "";

  outer: while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    let eventType = "";
    for (const line of lines) {
      if (line.startsWith("event: ")) {
        eventType = line.slice(7).trim();
      } else if (line.startsWith("data: ") && eventType === "complete") {
        const payload = JSON.parse(line.slice(6));
        const fileData = Array.isArray(payload) ? payload[0] : payload;
        if (fileData?.url) audioUrl = fileData.url;
        else if (fileData?.path)
          audioUrl = `${SPACE_URL}/gradio_api/file=${fileData.path}`;
        break outer;
      } else if (line.startsWith("data: ") && eventType === "error") {
        throw new Error(`Gradio error: ${line.slice(6)}`);
      }
    }
  }
  if (!audioUrl) throw new Error("No audio URL");

  const audioRes = await fetch(audioUrl, {
    headers: HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : {},
    signal: AbortSignal.timeout(30_000),
  });
  if (!audioRes.ok) throw new Error(`Audio fetch ${audioRes.status}`);

  const buf = await audioRes.arrayBuffer();
  const ct = audioRes.headers.get("content-type") || "audio/wav";
  return new NextResponse(buf, {
    headers: { "Content-Type": ct, "Cache-Control": "no-store" },
  });
}

// ─── Handler ──────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const { text } = await req.json();
  if (!text?.trim()) {
    return NextResponse.json({ error: "No text provided" }, { status: 400 });
  }

  // 1. Groq TTS — free, fast, no voice restrictions
  if (GROQ_API_KEY) {
    try {
      return await ttsViaGroq(text);
    } catch (err: any) {
      console.error("[TTS] Groq failed, falling back to Qwen:", err?.message ?? err);
    }
  }

  // 2. Qwen3-TTS via HuggingFace Space — free but slower
  try {
    return await ttsViaQwen(text);
  } catch (err: any) {
    console.error("[TTS] Qwen failed:", err?.message ?? err);
    return NextResponse.json(
      { error: err?.message ?? "TTS failed" },
      { status: 502 }
    );
    // Browser SpeechSynthesis fallback is handled client-side
  }
}
