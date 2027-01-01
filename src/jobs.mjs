import { callEspresso } from "./f13.mjs";
import { mapFactsToLabels, selectKeyLabels } from "./requestWriter.mjs";
import {
  broadcast,
  getShow,
  makeId,
  saveCardPhoto,
  saveCardSvg,
  saveShow,
  state,
} from "./store.mjs";

const queue = [];
const MAX_CONCURRENT = 2;
let activeCount = 0;

function processQueue() {
  while (activeCount < MAX_CONCURRENT && queue.length > 0) {
    const task = queue.shift();
    activeCount++;
    runJob(task).finally(() => {
      activeCount--;
      processQueue();
    });
  }
}

async function runJob(task) {
  const job = state.jobs.find((j) => j.id === task.jobId);
  if (!job) return;
  job.status = "drawing";
  job.startedAt = Date.now();
  updateCardStatus(task.cardId, task.lotId, "drawing");
  broadcast();

  const res = await callEspresso({
    request: task.request,
    labels: task.labels,
    language: task.language,
    photo: task.photo,
    image: task.image,
  });

  if (!res.ok) {
    job.status = "failed";
    job.error =
      res.code === "unsupported_request"
        ? "Nothing drawable in that prompt — try naming a product, chart, or map."
        : `${res.code || "error"}: ${res.message || "Failed"}`;
    job.finishedAt = Date.now();
    updateCardStatus(task.cardId, task.lotId, "failed", { error: job.error });
    broadcast();
    return;
  }

  const svgPath = saveCardSvg(task.cardId, res.svg);
  const photoPath = res.photo ? saveCardPhoto(task.cardId, res.photo) : null;
  const labels = res.labels || [];

  let factLabelMap = {};
  if (task.facts?.length && labels.length) {
    try {
      factLabelMap = await mapFactsToLabels(task.facts, labels);
    } catch (err) {
      console.warn("mapFactsToLabels failed:", err.message);
    }
  }

  // Pick the 4-5 most relevant visible labels (while keeping ALL F13 labels/components for Iron Man assemble & flaw marking)
  let keyLabels = labels;
  if ((task.kind === "drawing" || task.kind === "diagram") && labels.length > 5) {
    const mapped = [...new Set(Object.values(factLabelMap).filter(Boolean))];
    const picked = await selectKeyLabels(task.title || task.request || "Product", labels, task.facts || []);
    keyLabels = [...new Set([...mapped, ...picked])].slice(0, 5);
  }

  job.status = "ready";
  job.drawMs = res.ms;
  job.finishedAt = Date.now();

  updateCardStatus(task.cardId, task.lotId, "ready", {
    svgPath,
    photoPath,
    labels,
    keyLabels,
    factLabelMap,
    drawMs: res.ms,
    error: null,
  });

  if (task.addToTray) {
    const trayItem = state.tray.find((t) => t.id === task.cardId);
    if (trayItem) {
      Object.assign(trayItem, { status: "ready", svgPath, photoPath, labels, keyLabels, drawMs: res.ms });
    }
  }

  broadcast();
}

function updateCardStatus(cardId, lotId, status, patch = {}) {
  const show = getShow();
  if (show && lotId) {
    const card = show.cards?.[cardId];
    if (card) {
      Object.assign(card, { status, ...patch });
      saveShow(show);
    }
  }
  const trayItem = state.tray.find((t) => t.id === cardId);
  if (trayItem) {
    Object.assign(trayItem, { status, ...patch });
  }
}

/**
 * Enqueues a non-blocking F13 draw job and broadcasts queued state immediately.
 * @param {{ cardId: string, lotId?: string|null, request: string, kind?: string, labels?: boolean, language?: string, photo?: boolean, image?: string, facts?: object[], addToTray?: boolean }} opts
 * @returns {object} Job record.
 */
export function enqueueDrawJob(opts) {
  const job = {
    id: makeId("job"),
    cardId: opts.cardId,
    lotId: opts.lotId || null,
    kind: opts.kind || "drawing",
    status: "queued",
    queuedAt: Date.now(),
    startedAt: null,
    finishedAt: null,
    drawMs: null,
    error: null,
  };
  state.jobs.unshift(job);
  if (state.jobs.length > 30) state.jobs.length = 30;

  queue.push({ jobId: job.id, ...opts });
  broadcast();
  processQueue();
  return job;
}
