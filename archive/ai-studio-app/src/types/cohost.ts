/**
 * Domain Type Definitions for Co-Host
 *
 * Feature Overview:
 * Defines all TypeScript interfaces shared across the Co-Host Daylight studio,
 * F13 Espresso API (text/image/photo/55-language SVGs), Gemini F13 prompt
 * curator, interactive movable SVG parts, built-in OBS Browser Source relay,
 * ClickHouse product inventory (`cohost_products`) & analytics (`cohost_events`),
 * live chat queue, security guards, and server-side partner endpoints.
 *
 * Use Cases:
 * - Ensuring strict type safety across the 3-column Live studio, F13 Vector
 *   Studio, OBS Browser Source relay, ClickHouse Inventory + Events dashboard,
 *   and Aikido security audit.
 */

export type SupportedLang = 'en' | 'de' | 'tr' | 'ar' | 'fr' | 'es';

/** Any of the 55 official F13 Espresso API language codes (e.g. 'en', 'zh-Hans', 'pt-BR', 'ja', 'ko'). */
export type F13LanguageCode = string;

export type F13DrawingKind = 'drawing' | 'diagram' | 'chart' | 'map';

export interface F13LanguageOption {
  code: F13LanguageCode;
  label: string;
  region: string;
}

export type ActiveScreen = 'live' | 'products' | 'dashboard' | 'credits';

export type ChatIntent = 'question' | 'buy' | 'chatter' | 'attack';

export type EventKind =
  | 'question'
  | 'point'
  | 'answer'
  | 'blocked'
  | 'redraw'
  | 'voice_draw'
  | 'highlight'
  | 'audio_description';

export type ChatPlatform = 'whatnot' | 'youtube' | 'instagram' | 'manual';

export type ChatRole = 'seller' | 'moderator' | 'first_time' | 'viewer';

export type ChatMessageStatus = 'queued' | 'answered' | 'needs_seller' | 'blocked' | 'ignored';

export type ChatFilter = 'all' | 'questions' | 'blocked';

export type ChatSourceMode = 'demo' | 'paste' | 'youtube';

export type AutoCohostLevel = 'off' | 'assist' | 'auto';

export type StageAspect = 'vertical' | 'landscape';

export type ProductDrawStatus = 'ready' | 'drawing' | 'failed' | 'none';

export type CameraResolutionId = '1280x720' | '1920x1080' | '640x480';

export interface AikidoManualReport {
  lastScan: string;
  critical: number;
  high: number;
  medium: number;
  low: number;
  scanDuration: string;
}

export interface Product {
  id: string;
  name: string;
  price: string;
  buyLink: string;
  facts: string[];
  sku?: string;
  stockQty?: number;
  category?: string;
  photoDataUrl?: string;
  /** Optional 1:1 aligned PNG data URL returned by F13 Espresso when `photo: true`. */
  generatedPhotoDataUrl?: string;
  /** Last F13 curated prompt used to generate this product's SVG. */
  curatedPrompt?: string;
  webSources?: string[];
  /** Cached F13 drawing ID from local server (`GET /api/cache/{id}`). */
  svgId?: string;
  drawStatus?: ProductDrawStatus;
  /** Epoch milliseconds of the most recent F13 draw or redraw. */
  lastDrawnAt?: number;
  /** Supports quick 6 UI languages plus any of the 55 F13 Espresso language codes. */
  svgs: Record<string, string | undefined>;
}

export interface F13DrawOptions {
  request: string;
  labels?: boolean;
  language?: F13LanguageCode;
  photo?: boolean;
  imageDataUrl?: string;
  kind?: F13DrawingKind;
}

export interface F13DrawResponse {
  svg: string;
  photoDataUrl?: string | null;
  photoWidth?: number | null;
  photoHeight?: number | null;
  seconds: number;
  source: 'f13-cloud' | 'local-server' | 'local-fallback';
  language: string;
  cacheId?: string;
  fallbackReason?: string;
}

export interface CuratedF13PromptResult {
  prompt: string;
  kind: F13DrawingKind;
  labels: boolean;
  language: F13LanguageCode;
  photo: boolean;
  suggestedLabels: string[];
  rationale: string;
}

export interface ClickHouseInventoryItem {
  id: string;
  sku: string;
  name: string;
  price: string;
  stock_qty: number;
  category: string;
  buy_link: string;
  facts_count: number;
  languages: string;
  has_svg: number;
  updated_at: number;
}

export interface CoHostSettings {
  serverBaseUrl: string;
  theme: 'light' | 'dark';
  showChat?: boolean;
  stageAspect?: StageAspect;
  autoLevel?: AutoCohostLevel;
  obsWsUrl?: string;
  obsOverlaySourceName?: string;
  f13DefaultLanguage?: F13LanguageCode;
  f13DefaultKind?: F13DrawingKind;
  f13IncludeLabels?: boolean;
  f13PhotoMode?: boolean;
  f13AnimateBuild?: boolean;
  f13GeminiCurator?: boolean;
  cameraResolution?: CameraResolutionId;
  aikidoManual?: AikidoManualReport | null;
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

export interface PartOffset {
  /** Horizontal offset in SVG viewBox units. */
  dx: number;
  /** Vertical offset in SVG viewBox units. */
  dy: number;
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
  /** Indices of SVG `<line>` / leader geometry elements belonging to this label. */
  leaderElementIndices?: number[];
  /** Indices of SVG shape elements (`path`, `rect`, `circle`, `ellipse`, `polygon`) bound to this part. */
  shapeElementIndices?: number[];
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

export type OverlayViewMode = 'flat' | 'tilt' | 'explode';

export interface OverlayViewConfig {
  /** Card horizontal position as % of frame (0–100). */
  x?: number;
  /** Card vertical position as % of frame (0–100). */
  y?: number;
  /** Card width as % of frame (optional). */
  widthPct?: number;
  /** Overlay scale factor 0.4–1.8. */
  scale: number;
  /** 3D presentation mode: Flat (crisp text), Tilt, or Explode depth planes. */
  mode: OverlayViewMode;
  /** X-axis 3D tilt angle in degrees. */
  rx: number;
  /** Y-axis 3D tilt angle in degrees. */
  ry: number;
  /** Overlay card dark or light theme. */
  theme: 'dark' | 'light';
  /** Monotonic counter incremented to replay the animated SVG build. */
  build: number;
  /** Detached part offsets keyed by label ID (in SVG viewBox units) synced to OBS. */
  parts?: Record<string, PartOffset>;
  /** Independent label pill offsets keyed by label ID (in SVG viewBox units). */
  labelOffsets?: Record<string, PartOffset>;
  /** Lower-third dock position ('bottom' or 'top'). */
  lowerThirdPos?: 'bottom' | 'top';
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
  lang: F13LanguageCode;
  layout?: StageAspect;
  animateBuild?: boolean;
  photoDataUrl?: string | null;
  photoBlendPct?: number;
  view?: OverlayViewConfig;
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
  duplicateCount: number;
  guardReason?: string;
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
  aikido?: PartnerHealthItem;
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
  configured?: boolean;
  source: 'clickhouse' | 'memory';
  tableName: string;
  engine: string;
  orderBy: string;
  totalRows: number;
  eventsPerMinute?: number;
  questionsByProduct?: Record<string, number>;
  lastQueryAt?: string;
  columns: ClickHouseColumn[];
  kindCounts: Record<EventKind, number>;
  recentEvents: ClickHouseRecentEvent[];
  inventoryTableName?: string;
  inventoryEngine?: string;
  inventoryColumns?: ClickHouseColumn[];
  inventoryItems?: ClickHouseInventoryItem[];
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
  concurrentViewers?: number | null;
  messages: Array<{
    id: string;
    user: string;
    text: string;
    role: ChatRole;
    publishedAt: string;
  }>;
  error?: string;
}
