/**
 * Server-Side YouTube Live Chat API Adapter (`liveChatMessages.list`)
 *
 * Feature Overview:
 * Polls the YouTube Data API v3 `liveChatMessages.list` strictly from the
 * Express backend using `process.env.YOUTUBE_API_KEY` (never exposed to the
 * browser). Also supports resolving a YouTube Live Video ID (`videoId`) to its
 * `activeLiveChatId` automatically on first poll, and returns the exact
 * `pollingIntervalMillis` and `nextPageToken` sent by YouTube so the client
 * respects YouTube's polling cadence.
 *
 * Use Cases:
 * - Connecting the Co-Host Chat column directly to a live YouTube stream when
 *   `YOUTUBE_API_KEY` is configured in AI Studio secrets.
 * - Cleanly surfacing `"Add YOUTUBE_API_KEY"` when the secret is absent.
 */

import { APP_CONFIG } from '../config/appConfig.ts';
import { cleanText } from '../services/chatSecurity.ts';
import type { ChatRole, YouTubeChatResponse } from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';

interface YouTubeMessageItem {
  id?: string;
  snippet?: {
    displayMessage?: string;
    publishedAt?: string;
  };
  authorDetails?: {
    displayName?: string;
    isChatOwner?: boolean;
    isChatModerator?: boolean;
    isChatSponsor?: boolean;
  };
}

/**
 * Resolve a YouTube Video ID (or full YouTube URL) to its `activeLiveChatId`
 * via `videos.list?part=liveStreamingDetails`.
 *
 * @param apiKey - Server-side `YOUTUBE_API_KEY`.
 * @param videoIdOrUrl - Video ID or URL.
 * @returns Active live chat ID string or `null`.
 */
async function resolveLiveVideoDetails(
  apiKey: string,
  videoIdOrUrl: string
): Promise<{ liveChatId: string | null; concurrentViewers: number | null }> {
  let videoId = videoIdOrUrl.trim();
  const urlMatch = videoId.match(/(?:v=|youtu\.be\/|live\/)([A-Za-z0-9_-]{11})/);
  if (urlMatch) {
    videoId = urlMatch[1];
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return { liveChatId: null, concurrentViewers: null };
  }

  const endpoint = `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(
    videoId
  )}&key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint);
  if (!res.ok) {
    throw new Error(`YouTube videos.list returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    items?: Array<{
      liveStreamingDetails?: {
        activeLiveChatId?: string;
        concurrentViewers?: string;
      };
    }>;
  };
  const details = data.items?.[0]?.liveStreamingDetails;
  const parsedViewers = details?.concurrentViewers ? Number(details.concurrentViewers) : NaN;
  return {
    liveChatId: details?.activeLiveChatId ?? null,
    concurrentViewers: Number.isFinite(parsedViewers) ? parsedViewers : null,
  };
}

/**
 * Poll YouTube Live Chat messages server-side using `process.env.YOUTUBE_API_KEY`.
 *
 * @param params - Either `liveChatId` or `videoId`, plus optional `pageToken`.
 * @returns Structured `YouTubeChatResponse` including `concurrentViewers` when `videoId` is given.
 */
export async function pollYouTubeLiveChat(params: {
  liveChatId?: string;
  videoId?: string;
  pageToken?: string;
}): Promise<YouTubeChatResponse> {
  const apiKey = (process.env.YOUTUBE_API_KEY ?? '').trim();
  logFunctionCall('pollYouTubeLiveChat', {
    configured: Boolean(apiKey),
    hasLiveChatId: Boolean(params.liveChatId),
    hasVideoId: Boolean(params.videoId),
    hasPageToken: Boolean(params.pageToken),
  });

  if (!apiKey) {
    return {
      configured: false,
      pollingIntervalMillis: APP_CONFIG.chat.defaultYoutubePollMs,
      nextPageToken: null,
      concurrentViewers: null,
      messages: [],
      error: 'Add YOUTUBE_API_KEY in server secrets to enable YouTube Live Chat.',
    };
  }

  try {
    let chatId = (params.liveChatId ?? '').trim();
    let concurrentViewers: number | null = null;
    if (params.videoId) {
      const resolved = await resolveLiveVideoDetails(apiKey, params.videoId);
      concurrentViewers = resolved.concurrentViewers;
      if (!chatId) {
        if (!resolved.liveChatId) {
          return {
            configured: true,
            pollingIntervalMillis: APP_CONFIG.chat.defaultYoutubePollMs,
            nextPageToken: null,
            concurrentViewers,
            messages: [],
            error: 'No active YouTube Live Chat found for that video ID.',
          };
        }
        chatId = resolved.liveChatId;
      }
    }

    if (!chatId) {
      return {
        configured: true,
        pollingIntervalMillis: APP_CONFIG.chat.defaultYoutubePollMs,
        nextPageToken: null,
        concurrentViewers: null,
        messages: [],
        error: 'Enter a YouTube Live Video ID or Live Chat ID to start polling.',
      };
    }

    const url = new URL('https://www.googleapis.com/youtube/v3/liveChat/messages');
    url.searchParams.set('liveChatId', chatId);
    url.searchParams.set('part', 'snippet,authorDetails');
    url.searchParams.set('maxResults', '50');
    url.searchParams.set('key', apiKey);
    if (params.pageToken) {
      url.searchParams.set('pageToken', params.pageToken);
    }

    const res = await fetch(url.toString());
    if (!res.ok) {
      return {
        configured: true,
        pollingIntervalMillis: APP_CONFIG.chat.defaultYoutubePollMs,
        nextPageToken: params.pageToken ?? null,
        concurrentViewers,
        messages: [],
        error: `YouTube Live Chat API returned HTTP ${res.status}.`,
      };
    }

    const payload = (await res.json()) as {
      pollingIntervalMillis?: number;
      nextPageToken?: string;
      items?: YouTubeMessageItem[];
    };

    const messages = (payload.items ?? [])
      .map((item) => {
        const text = cleanText(item.snippet?.displayMessage ?? '', APP_CONFIG.security.maxMessageLength);
        const user =
          cleanText(item.authorDetails?.displayName ?? '', APP_CONFIG.security.maxViewerNameLength) ||
          'youtube_viewer';
        const role: ChatRole = item.authorDetails?.isChatOwner
          ? 'seller'
          : item.authorDetails?.isChatModerator
            ? 'moderator'
            : item.authorDetails?.isChatSponsor
              ? 'first_time'
              : 'viewer';
        return {
          id: item.id || `yt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          user,
          text,
          role,
          publishedAt: item.snippet?.publishedAt || new Date().toISOString(),
        };
      })
      .filter((m) => Boolean(m.text));

    return {
      configured: true,
      pollingIntervalMillis: Math.max(
        2000,
        Number(payload.pollingIntervalMillis) || APP_CONFIG.chat.defaultYoutubePollMs
      ),
      nextPageToken: payload.nextPageToken ?? null,
      concurrentViewers,
      messages,
    };
  } catch (err) {
    return {
      configured: true,
      pollingIntervalMillis: APP_CONFIG.chat.defaultYoutubePollMs,
      nextPageToken: params.pageToken ?? null,
      messages: [],
      error: err instanceof Error ? err.message : 'Failed to poll YouTube Live Chat.',
    };
  }
}
