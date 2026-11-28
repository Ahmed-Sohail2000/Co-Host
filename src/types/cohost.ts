/**
 * Domain Type Definitions for Co-Host
 *
 * Feature Overview:
 * Defines all TypeScript interfaces shared across the Co-Host broadcast studio,
 * deterministic scene-graph engine, live chat queue, OBS overlay/WebSocket state,
 * camera co-host watcher, security guards, and server-side AI/partner endpoints.
 *
 * Use Cases:
 * - Ensuring strict type safety across the 3-column Live studio, mobile sheet,
 *   Show Tray drag-to-reorder, Setup drawer, ClickHouse dashboard, and Aikido scanner.
 */

export type SupportedLang = 'en' | 'de' | 'tr' | 'ar' | 'fr' | 'es';

export type ActiveScreen = 'live' | 'products' | 'dashboard' | 'credits';

export type ChatIntent = 'question' | 'buy' | 'chatter' | 'attack';

export type EventKind = 'question' | 'highlight' | 'blocked' | 'audio_description';

export type ChatPlatform = 'whatnot' | 'youtube' | 'instagram' | 'manual';

export type ChatRole = 'seller' | 'moderator' | 'first_time' | 'viewer';

export type ChatMessageStatus = 'queued' | 'answered' | 'needs_seller' | 'blocked' | 'ignored';

export type ChatFilter = 'all' | 'questions' | 'blocked';

export type ChatSourceMode = 'demo' | 'paste' | 'youtube';

export type AutoCohostLevel = 'off' | 'assist' | 'auto';

export type StageAspect = 'vertical' | 'landscape';

export type ProductDrawStatus = 'ready' | 'drawing' | 'failed' | 'none';

export interface Product {
  id: string;
  name: string;
  price: string;
  buyLink: string;
  facts: string[];
  photoDataUrl?: string;
  webSources?: string[];
  /** Cached F13 drawing ID from local server (`GET /api/cache/{id}`). */
  svgId?: string;
  drawStatus?: ProductDrawStatus;
  svgs: Partial<Record<SupportedLang, string>>;
}

export interface CoHostSettings {
  serverBaseUrl: string;
  theme: 'light' | 'dark';
  showChat?: boolean;
  stageAspect?: StageAspect;
  autoLevel?: AutoCohostLevel;
  obsWsUrl?: string;
  obsOverlaySourceName?: string;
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
  /** Backward-compatible display text for existing overlay.html. */
  text: string;
  /** Verified source domain or null. */
  source: string | null;
  /** Structured Q&A fields per the v2 state contract. */
  q?: string;
  a?: string;
  url?: string | null;
  sourceKind?: 'seller' | 'verified';
}

export interface OverlayPinnedChat {
  user: string;
  text: string;
}

export interface OverlayStatePayload {
  visible: boolean;
  product: {
    id?: string;
    name: string;
    price: string;
  };
  svg: string;
  svgId?: string | null;
  highlight: string | null;
  card: OverlayCardPayload | null;
  chat?: OverlayPinnedChat | null;
  askedBy: string | null;
  lang: SupportedLang;
  layout?: StageAspect;
}

export interface LiveChatMessage {
  id: string;
  user: string;
  text: string;
  timestamp: string;
  createdAtMs: number;
  platform: ChatPlatform;
  role: ChatRole;
  language: SupportedLang;
  status: ChatMessageStatus;
  isQuestion: boolean;
  /** Duplicate count when identical normalized questions are grouped (e.g. x4). */
  duplicateCount: number;
  guardReason?: string;
  /** Drafted Gemini evaluation attached to this message for the Composer. */
  draft?: ChatDraftAnswer | null;
}

export interface ChatDraftAnswer {
  productId: string;
  labelText: string | null;
  answer: string;
  fromFacts: boolean;
  confidence: number;
  needsSeller: boolean;
  sourceKind: 'seller' | 'verified';
  sourceDomain: string | null;
  sourceUrl: string | null;
}

export interface ChatEvaluateResult {
  isQuestion: boolean;
  safe: boolean;
  productId: string;
  labelText: string | null;
  answer: string;
  fromFacts: boolean;
  confidence: number;
  needsSeller: boolean;
  reason?: string;
}

export interface CameraWatchResult {
  productId: string;
  confidence: number;
  partInView: string | null;
  holding: boolean;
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
  sourceUrl?: string | null;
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

export interface F13ToolDrawRequest {
  request: string;
  labels: boolean;
  language: SupportedLang;
  reason: string;
}

export interface ToolRouteResult {
  action: 'f13_draw' | 'highlight' | 'web_search' | 'answer';
  toolName: 'f13_draw_diagram' | 'highlight_product_part' | 'search_product_specs' | null;
  toolArgs: Record<string, unknown> | null;
  f13Request: F13ToolDrawRequest | null;
  labelText: string | null;
  answer: string;
  needsWebCheck: boolean;
  searchQuery: string | null;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  kind:
    | 'info'
    | 'highlight'
    | 'answer'
    | 'buy'
    | 'blocked'
    | 'tour'
    | 'auto'
    | 'f13_tool'
    | 'error';
  viewer?: string;
  language?: string;
  label?: string | null;
  message: string;
  detail?: string;
  toolTrace?: string | null;
  source?: string | null;
  voiceEngine?: 'gradium' | 'browser' | null;
}

export interface DemoChatItem {
  viewer: string;
  message: string;
  language: SupportedLang;
  scenario: string;
  role?: ChatRole;
  platform?: ChatPlatform;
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

export interface ExtractedVideoProduct {
  name: string;
  price: string;
  category: string;
  searchQuery: string;
  svgPrompt: string;
  facts: string[];
}

export interface LabelExplanationResult {
  labelText: string;
  spokenText: string;
  sourceDomain: string | null;
}

export interface ClickHouseColumn {
  name: string;
  type: string;
  comment?: string;
}

export interface ClickHouseRecentEvent {
  ts: number;
  product_id: string;
  label: string;
  kind: EventKind;
  viewer: string;
  language: string;
  blocked: number;
}

export interface ClickHouseOverview {
  source: 'clickhouse' | 'memory';
  tableName: string;
  engine: string;
  orderBy: string;
  totalRows: number;
  columns: ClickHouseColumn[];
  kindCounts: Record<EventKind, number>;
  recentEvents: ClickHouseRecentEvent[];
}

export interface AikidoFinding {
  ruleId: string;
  title: string;
  severity: 'critical' | 'high' | 'medium';
  category: 'secrets' | 'svg-xss' | 'dom-sink' | 'exfiltration';
  file: string;
  line: number;
  snippet: string;
  remediation: string;
}

export interface AikidoScanReport {
  filename: string;
  bytes: number;
  status: 'clean' | 'flagged';
  findings: AikidoFinding[];
  sanitizedPreview: string | null;
  scannedAt: string;
}

export interface AikidoAuditReport {
  status: 'pass' | 'attention';
  filesScanned: number;
  scannedFiles: string[];
  findings: AikidoFinding[];
  checks: Array<{
    id: string;
    label: string;
    passed: boolean;
    issues: number;
  }>;
  auditedAt: string;
}

export interface ToastItem {
  id: string;
  tone: 'error' | 'info' | 'success';
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}

export interface ObsWebSocketStatus {
  connected: boolean;
  connecting: boolean;
  currentScene: string | null;
  scenes: string[];
  overlaySourceName: string;
  error: string | null;
}

export interface YouTubeChatResponse {
  configured: boolean;
  pollingIntervalMillis: number;
  nextPageToken: string | null;
  messages: Array<{
    id: string;
    user: string;
    text: string;
    role: ChatRole;
    publishedAt: string;
  }>;
  error?: string;
}
