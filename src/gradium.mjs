const DEFAULT_ASR_URL = "wss://api.gradium.ai/api/speech/asr";
const CHUNK_BYTES = 3840; // 80ms of 24kHz 16-bit mono PCM

/**
 * Checks whether GRADIUM_API_KEY is configured in process.env.
 * @returns {boolean}
 */
export function isGradiumConfigured() {
  return Boolean(process.env.GRADIUM_API_KEY?.trim());
}

/**
 * Transcribes 24kHz 16-bit signed LE mono PCM audio via Gradium's Realtime STT WebSocket API.
 * Never exposes GRADIUM_API_KEY to the browser.
 * @param {string} pcmBase64 Base64-encoded raw 24kHz 16-bit mono PCM bytes.
 * @param {{ language?: string }} [opts]
 * @returns {Promise<{ ok: boolean, transcript?: string, reason?: string }>}
 */
export async function transcribeGradiumAudio(pcmBase64, opts = {}) {
  const apiKey = process.env.GRADIUM_API_KEY?.trim() || "";
  if (!apiKey) {
    return { ok: false, reason: "GRADIUM_API_KEY is not set in .env." };
  }

  const pcmBuf = Buffer.from(String(pcmBase64 || ""), "base64");
  if (pcmBuf.byteLength < 1600) {
    return { ok: false, reason: "Recording too short — speak for at least 1 second." };
  }

  const endpoint = process.env.GRADIUM_ASR_URL?.trim() || DEFAULT_ASR_URL;
  const language = opts.language === "de" ? "de" : "en";
  const keywords = Array.isArray(opts.keywords)
    ? [...new Set(opts.keywords.map((w) => String(w || "").trim()).filter((w) => w.length >= 3))].slice(0, 20)
    : [];
  const jsonCfg = keywords.length ? { language, keywords: { words: keywords, boost: 3 } } : { language };

  return new Promise((resolve) => {
    const pieces = [];
    let settled = false;
    const finish = (out) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      resolve(out);
    };

    const timer = setTimeout(() => {
      const text = pieces.join(" ").replace(/\s+/g, " ").trim();
      if (text) finish({ ok: true, transcript: text });
      else finish({ ok: false, reason: "Gradium STT timed out waiting for transcript." });
    }, 20_000);

    let ws;
    try {
      ws = new WebSocket(endpoint, { headers: { "x-api-key": apiKey } });
    } catch (err) {
      return finish({ ok: false, reason: `WebSocket init failed: ${err.message}` });
    }

    ws.addEventListener("open", () => {
      ws.send(
        JSON.stringify({
          type: "setup",
          model_name: "default",
          input_format: "pcm",
          json_config: JSON.stringify(jsonCfg),
        })
      );

      for (let offset = 0; offset < pcmBuf.byteLength; offset += CHUNK_BYTES) {
        const slice = pcmBuf.subarray(offset, offset + CHUNK_BYTES);
        ws.send(JSON.stringify({ type: "audio", audio: slice.toString("base64") }));
      }
      ws.send(JSON.stringify({ type: "end_of_stream" }));
    });

    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(String(event.data || "{}"));
        if (msg.type === "text" && msg.text) {
          pieces.push(String(msg.text).trim());
        } else if (msg.type === "error") {
          finish({ ok: false, reason: msg.message || msg.error || "Gradium ASR error" });
        } else if (msg.type === "end_of_stream") {
          const transcript = pieces.join(" ").replace(/\s+/g, " ").trim();
          if (transcript) finish({ ok: true, transcript });
          else finish({ ok: false, reason: "No speech detected in recording." });
        }
      } catch {
        // ignore non-JSON frames
      }
    });

    ws.addEventListener("error", () => {
      finish({ ok: false, reason: "Gradium WebSocket connection error." });
    });

    ws.addEventListener("close", () => {
      const transcript = pieces.join(" ").replace(/\s+/g, " ").trim();
      if (transcript) finish({ ok: true, transcript });
      else finish({ ok: false, reason: "Gradium STT closed without transcript." });
    });
  });
}
