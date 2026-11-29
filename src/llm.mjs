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

/**
 * Vision guardrail: checks whether an uploaded product photo matches the product title/description.
 * Prevents hybrid hallucinations when a seller accidentally attaches the wrong photo.
 * @param {{ title: string, description?: string, category?: string }} product
 * @param {string} imageDataUri
 * @returns {Promise<{ matches: boolean, detected: string, reason: string }>}
 */
export async function verifyPhotoMatchesProduct(product, imageDataUri) {
  const m = String(imageDataUri || "").match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return { matches: true, detected: "", reason: "" };

  try {
    const ai = getClient();
    const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
    const response = await ai.models.generateContent({
      model,
      contents: [
        { inlineData: { mimeType: m[1], data: m[2] } },
        {
          text: `Product listing:\nTitle: ${product.title}\nDescription: ${product.description || ""}\nCategory: ${product.category || ""}\n\nDoes this photo clearly show this isolated product? Return matches: false if it is a different item/country/edition OR if a human model/person's face dominates the photo instead of the product alone. Return JSON: {"matches": true|false, "detected": "short description of what is in the photo", "reason": "one short sentence"}`,
        },
      ],
      config: { temperature: 0, responseMimeType: "application/json" },
    });
    const text = (response.text || "").trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(text);
    return {
      matches: Boolean(parsed.matches),
      detected: String(parsed.detected || "").trim(),
      reason: String(parsed.reason || "").trim(),
    };
  } catch (err) {
    console.warn("verifyPhotoMatchesProduct skipped:", err.message);
    return { matches: true, detected: "", reason: "" };
  }
}

/**
 * Generates a short 2-5 word product title from a live camera snap photo using Gemini Vision.
 * @param {string} imageDataUri
 * @returns {Promise<string>}
 */
export async function identifySnappedProduct(imageDataUri) {
  const m = String(imageDataUri || "").match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return `Snap ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  try {
    const ai = getClient();
    const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
    const response = await ai.models.generateContent({
      model,
      contents: [
        { inlineData: { mimeType: m[1], data: m[2] } },
        { text: 'Name the main product or object in this photo in 2 to 5 concise words for a live-shopping overlay title. Return JSON: {"title": "..."}' },
      ],
      config: { temperature: 0.1, responseMimeType: "application/json" },
    });
    const text = (response.text || "").trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const title = String(JSON.parse(text)?.title || "").trim().slice(0, 48);
    return title || `Snap ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  } catch {
    return `Snap ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }
}
