import { NextRequest } from "next/server";
import OpenAI from "openai";

const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "llama3.2:3b";

function getClient(): { client: OpenAI; model: string } {
  if (GROQ_API_KEY) {
    return {
      client: new OpenAI({
        apiKey: GROQ_API_KEY,
        baseURL: "https://api.groq.com/openai/v1",
      }),
      model: "llama-3.1-8b-instant",
    };
  }
  return {
    client: new OpenAI({ apiKey: "ollama", baseURL: OLLAMA_BASE_URL }),
    model: OLLAMA_MODEL,
  };
}

export async function POST(req: NextRequest) {
  const { messages, systemPrompt } = await req.json();
  const { client, model } = getClient();

  const stream = await client.chat.completions.create({
    model,
    messages: [{ role: "system", content: systemPrompt }, ...messages],
    stream: true,
  });

  const encoder = new TextEncoder();
  const readable = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of stream) {
          const text = chunk.choices[0]?.delta?.content || "";
          if (text) controller.enqueue(encoder.encode(text));
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(readable, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
