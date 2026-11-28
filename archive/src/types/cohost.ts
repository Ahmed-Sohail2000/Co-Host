/**
 * Domain Type Definitions for Co-Host
 *
 * Feature Overview:
 * Defines all TypeScript interfaces shared across the Co-Host frontend,
 * deterministic scene-graph engine, security guards, local server client,
 * and server-side Gemini API endpoints.
 *
 * Use Cases:
 * - Ensuring strict type safety between React UI components, localStorage
 *   product persistence, OBS overlay payloads, and Gemini structured JSON responses.
 */

export type SupportedLang = 'en' | 'de' | 'tr' | 'ar' | 'fr' | 'es';

export type ActiveScreen = 'live' | 'products' | 'dashboard' | 'credits';

export type ChatIntent = 'question' | 'buy' | 'chatter' | 'attack';

export type EventKind = 'question' | 'highlight' | 'blocked' | 'audio_description';

export interface Product {
  id: string;
  name: string;
  price: string;
  buyLink: string;
  facts: string[];
  photoDataUrl?: string;
  svgs: Partial<Record<SupportedLang, string>>;
}

export interface CoHostSettings {
  serverBaseUrl: string;
  theme: 'light' | 'dark';
}

export interface BoundingBoxPct {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PointPct {
  x: number;
  y: number;
}

export interface SceneLabel {
  id: string;
  text: string;
  bbox: BoundingBoxPct;
  anchor: PointPct;
  viaLine: boolean;
  lineCount: number;
  isTitle: boolean;
  isNumber: boolean;
  textElementIndices: number[];
}

export interface SceneGraph {
  viewBox: { x: number; y: number; width: number; height: number };
  labels: SceneLabel[];
}

export interface SceneForAI {
  labels: Array<{
    id: string;
    text: string;
    bbox: BoundingBoxPct;
    anchor: PointPct;
    isTitle: boolean;
  }>;
}

export interface OverlayCardPayload {
  text: string;
  source: string | null;
}

export interface OverlayStatePayload {
  visible: boolean;
  product: {
    name: string;
    price: string;
  };
  svg: string;
  highlight: string | null;
  card: OverlayCardPayload | null;
  askedBy: string | null;
  lang: SupportedLang;
}

export interface AnalyticsEventPayload {
  ts?: number;
  session?: string;
  product_id: string;
  label_id?: string;
  label?: string;
  kind: EventKind;
  viewer?: string;
  language?: string;
  blocked?: boolean;
}

export interface StatsRow {
  product_id: string;
  label: string;
  n: number;
}

export interface CacheListItem {
  id: string;
  request?: string;
  language?: string;
  seconds?: number;
}

export interface CacheDetailResponse {
  meta: CacheListItem;
  response: {
    choices?: Array<{
      message?: {
        content?: string;
      };
    }>;
  };
}

export interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
}

export interface GuardResult {
  intent: ChatIntent;
  safe: boolean;
  reason: string;
}

export interface AnswerResult {
  labelText: string | null;
  answer: string;
  needsWebCheck: boolean;
}

export interface WebAnswerResult {
  answer: string;
  sourceDomain: string | null;
}

export interface AudioDescriptionStep {
  labelText: string;
  sentence: string;
}

export interface AudioDescriptionTour {
  intro: string;
  steps: AudioDescriptionStep[];
}

export interface RecognitionResult {
  productName: string | null;
  confidence: number;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  kind: 'info' | 'highlight' | 'answer' | 'buy' | 'blocked' | 'tour' | 'auto' | 'error';
  viewer?: string;
  language?: string;
  label?: string | null;
  message: string;
  detail?: string;
  source?: string | null;
  voiceEngine?: 'gradium' | 'browser' | null;
}

export interface DemoChatItem {
  viewer: string;
  message: string;
  language: SupportedLang;
  scenario: string;
}

export interface PartnerCredit {
  name: string;
  role: string;
  summary: string;
}

export interface PartnerHealthItem {
  ok: boolean;
  mode: string;
  detail: string;
}

export interface PartnerStatusReport {
  gemini: PartnerHealthItem;
  f13: PartnerHealthItem;
  tavily: PartnerHealthItem;
  gradium: PartnerHealthItem;
  clickhouse: PartnerHealthItem;
}

