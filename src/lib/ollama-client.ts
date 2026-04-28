import { OpenAI } from "openai";

export const ollamaClient = new OpenAI({
  apiKey: "ollama",
  baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
  maxRetries: 5,
  dangerouslyAllowBrowser: true,
});

export const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "gemma4:31b";
