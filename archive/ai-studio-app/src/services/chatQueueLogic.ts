/**
 * Pure Chat Queue, Deduplication, Filtering & Auto Co-Host Logic
 *
 * Feature Overview:
 * Decouples deterministic live-chat state transformations from React UI
 * components so they can be verified in milliseconds via `node:test`:
 * - Normalizes and groups duplicate questions (e.g. `"is it waterproof"` x4)
 *   into one queued item with an incremented `duplicateCount` badge.
 * - Maintains a bounded 200-message in-memory history and slices the newest 50
 *   messages for fast rendering and instant replay on reconnect.
 * - Filters chat messages by `all`, `questions`, or `blocked`.
 * - Evaluates whether an incoming Gemini draft qualifies for hands-free
 *   Auto mode (`mode === 'auto'`, safe, not `needsSeller`, confidence >= 0.8).
 *
 * Use Cases:
 * - Powering the 320px Chat column on the Live studio screen.
 * - Unit-testing duplicate question collapse and Auto Co-Host safety gates.
 */

import { APP_CONFIG } from '../config/appConfig';
import type {
  AutoCohostLevel,
  ChatDraftAnswer,
  ChatFilter,
  LiveChatMessage,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

/**
 * Normalize a chat message into a canonical deduplication key so minor
 * punctuation or casing differences collapse into the same grouped question.
 *
 * @param text - Raw viewer message text.
 * @returns Lowercase alphanumeric normalized string.
 */
export function normalizeQuestionKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Insert a new incoming message into the chat buffer while grouping identical
 * pending questions (`status === 'queued'` or `'needs_seller'`) into a single
 * row with an incremented `duplicateCount` badge, capped at `maxMemoryMessages`.
 *
 * @param messages - Existing ordered list (oldest -> newest).
 * @param incoming - New `LiveChatMessage` to enqueue.
 * @param maxMemory - Maximum messages retained in memory (default 200).
 * @returns Updated message list and the ID of the created or merged message.
 */
export function enqueueLiveChatMessage(
  messages: LiveChatMessage[],
  incoming: LiveChatMessage,
  maxMemory = APP_CONFIG.chat.maxMemoryMessages
): { messages: LiveChatMessage[]; targetId: string; merged: boolean } {
  logFunctionCall('enqueueLiveChatMessage', {
    user: incoming.user,
    status: incoming.status,
    isQuestion: incoming.isQuestion,
  });

  const incomingKey = normalizeQuestionKey(incoming.text);

  // Group duplicate open questions into one queued item with xN count.
  if (
    incomingKey.length >= 4 &&
    incoming.status !== 'blocked' &&
    incoming.status !== 'answered'
  ) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const existing = messages[i];
      if (
        (existing.status === 'queued' || existing.status === 'needs_seller') &&
        normalizeQuestionKey(existing.text) === incomingKey
      ) {
        const updated: LiveChatMessage = {
          ...existing,
          duplicateCount: existing.duplicateCount + 1,
          timestamp: incoming.timestamp,
          createdAtMs: incoming.createdAtMs,
        };
        const next = [...messages.slice(0, i), ...messages.slice(i + 1), updated];
        return {
          messages: next.slice(-maxMemory),
          targetId: updated.id,
          merged: true,
        };
      }
    }
  }

  const next = [...messages, incoming].slice(-maxMemory);
  return { messages: next, targetId: incoming.id, merged: false };
}

/**
 * Filter messages by tab (`all` | `questions` | `blocked`) and return the
 * newest `maxVisible` entries (default 50) ordered oldest-to-newest so newest
 * sits at the bottom like live-shopping chat overlays.
 *
 * @param messages - Full in-memory message history (up to 200).
 * @param filter - Active chat column filter.
 * @param maxVisible - Maximum visible rows (default 50).
 * @returns Filtered slice ready to render.
 */
export function selectVisibleChatMessages(
  messages: LiveChatMessage[],
  filter: ChatFilter,
  maxVisible = APP_CONFIG.chat.maxVisibleMessages
): LiveChatMessage[] {
  const filtered = messages.filter((msg) => {
    if (msg.status === 'ignored') return false;
    if (filter === 'questions') return msg.isQuestion && msg.status !== 'blocked';
    if (filter === 'blocked') return msg.status === 'blocked';
    return true;
  });
  return filtered.slice(-maxVisible);
}

/**
 * Determine whether a Gemini draft answer is eligible for automatic 3-second
 * countdown publishing in `auto` mode. Anything guarded, price-related,
 * unsupported (`needsSeller`), or below confidence 0.8 ALWAYS waits for the seller.
 *
 * @param level - Current `AutoCohostLevel` (`off` | `assist` | `auto`).
 * @param draft - Gemini evaluated draft answer.
 * @param safe - Whether the message passed both regex & Gemini guards.
 * @returns `true` only when safe to start the 3s auto-publish countdown.
 */
export function shouldAutoPublishDraft(
  level: AutoCohostLevel,
  draft: ChatDraftAnswer | null | undefined,
  safe: boolean
): boolean {
  logFunctionCall('shouldAutoPublishDraft', {
    level,
    safe,
    confidence: draft?.confidence ?? 0,
    needsSeller: draft?.needsSeller ?? true,
  });
  if (level !== 'auto' || !safe || !draft) {
    return false;
  }
  if (draft.needsSeller) {
    return false;
  }
  if (draft.confidence < APP_CONFIG.stage.autoConfidenceThreshold) {
    return false;
  }
  return Boolean(draft.answer.trim());
}
