import { GoogleGenAI } from "@google/genai";

let cachedClient = null;

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set in .env");
  if (!cachedClient) cachedClient = new GoogleGenAI({ apiKey });
  return cachedClient;
}

/**
 * Generates structured JSON from Gemini using responseMimeType: "application/json".
 * @param {{ system: string, prompt: string, temperature?: number }} opts
 * @returns {Promise<any>}
 */
export async function generateJson({ system, prompt, temperature = 0.2 }) {
  const ai = getClient();
  const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: system,
      temperature,
      responseMimeType: "application/json",
    },
  });

  const text = (response.text || "").trim();
  const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  return JSON.parse(cleaned);
}
