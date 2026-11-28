/**
 * Root Application Shell for Co-Host
 *
 * Feature Overview:
 * Orchestrates all four screens (**Live**, **Products**, **Dashboard**,
 * **Credits**), the **Setup** OBS checklist drawer, the **Add Product**
 * photo-to-F13 modal, and the non-blocking **Toast** stack:
 * - Left navigation rail on desktop (>= 1100px) and fixed bottom tab bar on
 *   mobile (< 1100px).
 * - Full live chat pipeline: `cleanText` -> `quickGuard` -> Gemini structured
 *   `chat-evaluate` -> optional server-side Tavily fact-check -> Composer draft
 *   -> cancellable 3-second Auto-publish countdown -> `POST /api/state` (max 5/s)
 *   -> 8-second Answer Card auto-hide -> Gradium TTS -> ClickHouse event log.
 * - Live Camera Co-Host loop (768x768 JPEG <= 1 FPS -> Gemini `camera-watch` ->
 *   3 consecutive frames >= 0.75 product switch suggestion + 2-frame soft part
 *   spotlight + quiet 2-minute session refresh).
 * - Real OBS WebSocket v5 bridge (`ws://127.0.0.1:4455`, password strictly in
 *   `sessionStorage`) with scene switching and `SetSceneItemEnabled` toggling.
 * - Global host keyboard shortcuts (`1–9` pin, `Space` show/hide, `Esc` hide,
 *   `Enter` send drafted answer).
 *
 * Use Cases:
 * - End-to-end vertical (9:16) and landscape (16:9) live-shopping co-host studio.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddProductModal, type NewProductInput } from './components/AddProductModal';
import { DashboardScreen } from './components/DashboardScreen';
import { HotkeysModal } from './components/HotkeysModal';
import { LiveScreen } from './components/LiveScreen';
import { NavRail } from './components/NavRail';
import { ProductsScreen } from './components/ProductsScreen';
import { SecurityScreen } from './components/SecurityScreen';
import { SetupDrawer } from './components/SetupDrawer';
import { ToastStack } from './components/ToastStack';
import { APP_CONFIG } from './config/appConfig';
import { createSeedProducts } from './data/seedProducts';
import { CameraCoHostTracker } from './services/cameraCoHostLogic';
import {
  enqueueLiveChatMessage,
  shouldAutoPublishDraft,
} from './services/chatQueueLogic';
import { cleanText, quickGuard, ViewerRateLimiter } from './services/chatSecurity';
import {
  curateF13PromptClient,
  evaluateChatMessage,
  explainSvgLabel,
  generateAudioDescriptionTour,
  synthesizeWebAnswer,
  watchCameraFrame,
} from './services/geminiApiClient';
import {
  getCachedDrawing,
  pushOverlayState,
} from './services/localServerClient';
import { ObsWebSocketBridge } from './services/obsWebSocketClient';
import {
  drawWithF13CloudOrLocal,
  fetchStatsWithFallback,
  recordEventWithFallback,
  searchWebWithFallback,
  syncProductInventoryClient,
} from './services/partnerApiClient';
import {
  loadProducts,
  loadSettings,
  saveProducts,
  saveSettings,
} from './services/productStorage';
import { getPartLabelsTopToBottom, sceneForAI } from './services/sceneGraphBuilder';
import { speakAndWait, stopSpeaking } from './services/voiceService';
import type {
  ActiveScreen,
  AutoCohostLevel,
  CameraWatchResult,
  ChatDraftAnswer,
  ChatPlatform,
  ChatRole,
  CoHostSettings,
  LiveChatMessage,
  ObsWebSocketStatus,
  OverlayCardPayload,
  OverlayPinnedChat,
  OverlayViewConfig,
  OverlayViewMode,
  Product,
  SceneGraph,
  SceneLabel,
  StageAspect,
  StatsRow,
  SupportedLang,
  ToastItem,
} from './types/cohost';
import { logFunctionCall } from './utils/logger';

const DEFAULT_OVERLAY_VIEW: OverlayViewConfig = {
  scale: 1,
  mode: 'flat',
  rx: 0,
  ry: 0,
  theme: 'dark',
  build: 1,
};

/**
 * Format short HH:MM:SS timestamp for live chat rows.
 *
 * @returns 24-hour clock timestamp string.
 */
function formatShortTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Resolve the best available SVG markup for a product in the requested language.
 *
 * @param product - Catalog product.
 * @param lang - Preferred language code.
 * @returns Sanitized SVG string or empty string.
 */
function resolveProductSvg(product: Product, lang: SupportedLang): string {
  const svgs = product?.svgs && typeof product.svgs === 'object' ? product.svgs : {};
  return svgs[lang] || svgs.en || Object.values(svgs)[0] || '';
}

/**
 * Build a clean labelled standalone vector blueprint when the local F13
 * server (`127.0.0.1:8013`) is offline during standalone testing.
 *
 * @param name - Product name.
 * @param labels - 2–6 part labels to draw on the vector diagram.
 * @returns Valid SVG markup with `<line>` leaders and `<text>` callouts.
 */
function buildStandaloneBlueprintSvg(name: string, labels: string[]): string {
  const cleanLabel = (raw: string, fallback: string): string => {
    const stripped = raw.replace(/[<>&"']/g, '').replace(/\s+/g, ' ').trim();
    if (!stripped) return fallback;
    return stripped.length > 22 ? stripped.slice(0, 22) : stripped;
  };
  const items = [0, 1, 2, 3].map((i) =>
    cleanLabel(labels[i] ?? '', ['Top handle', 'Main body', 'Detail trim', 'Base'][i])
  );
  const coords = [
    { lx: 28, ly: 205, anchor: 'start', x1: 215, y1: 198, x2: 335, y2: 270 },
    { lx: 772, ly: 205, anchor: 'end', x1: 585, y1: 198, x2: 465, y2: 270 },
    { lx: 28, ly: 605, anchor: 'start', x1: 215, y1: 598, x2: 290, y2: 495 },
    { lx: 772, ly: 605, anchor: 'end', x1: 585, y1: 598, x2: 520, y2: 515 },
  ];
  const callouts = items
    .map((label, i) => {
      const c = coords[i];
      return `<line x1="${c.x1}" y1="${c.y1}" x2="${c.x2}" y2="${c.y2}" stroke="#475569" stroke-width="2.5"/><circle cx="${c.x2}" cy="${c.y2}" r="5" fill="#19E3C4"/><text x="${c.lx}" y="${c.ly}" text-anchor="${c.anchor}" font-family="Inter, sans-serif" font-size="22" font-weight="600" fill="#0f172a">${label}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800"><rect width="800" height="800" fill="#ffffff"/><rect x="265" y="220" width="270" height="350" rx="36" fill="#f1f5f9" stroke="#1e293b" stroke-width="5"/><rect x="295" y="255" width="210" height="150" rx="18" fill="#e2e8f0" stroke="#475569" stroke-width="3"/><circle cx="400" cy="480" r="46" fill="#ccfbf1" stroke="#0d9488" stroke-width="4"/><text x="400" y="96" text-anchor="middle" font-family="Inter, sans-serif" font-size="28" font-weight="700" fill="#0f172a">${cleanLabel(name, 'Product')}</text>${callouts}</svg>`;
}

/**
 * Main Co-Host root component.
 *
 * @returns Rendered dark-glass live-shopping studio application.
 */
export default function App() {
  const [products, setProducts] = useState<Product[]>(() => loadProducts());
  const [settings, setSettings] = useState<CoHostSettings>(() => loadSettings());
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('live');
  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [isHotkeysOpen, setIsHotkeysOpen] = useState(false);
  const [movePartsMode, setMovePartsMode] = useState(false);
  const [animateBuildKey, setAnimateBuildKey] = useState(1);
  const [overlayView, setOverlayView] = useState<OverlayViewConfig>(DEFAULT_OVERLAY_VIEW);
  const [activePartnerTag, setActivePartnerTag] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const stageAspect: StageAspect = settings.stageAspect ?? 'vertical';
  const autoLevel: AutoCohostLevel = settings.autoLevel ?? 'assist';
  const currentTheme: 'light' | 'dark' = settings.theme === 'light' ? 'light' : 'dark';
  const obsOverlaySourceName =
    settings.obsOverlaySourceName ?? APP_CONFIG.obsWebSocket.defaultOverlaySourceName;

  // Active live broadcast state
  const [activeProductId, setActiveProductId] = useState<string>(() => {
    const initial = loadProducts();
    return initial[0]?.id ?? 'bag';
  });
  const [activeLang, setActiveLang] = useState<SupportedLang>('en');
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [activeHighlight, setActiveHighlight] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<OverlayCardPayload | null>(null);
  const [pinnedChat, setPinnedChat] = useState<OverlayPinnedChat | null>(null);
  const [partLabels, setPartLabels] = useState<SceneLabel[]>([]);

  // Local server, camera & OBS status
  const [localServerReachable, setLocalServerReachable] = useState(false);
  const [hasActiveCamera, setHasActiveCamera] = useState(false);
  const [activeCameraLabel, setActiveCameraLabel] = useState('Studio demo feed');
  const [obsStatus, setObsStatus] = useState<ObsWebSocketStatus>({
    connected: false,
    connecting: false,
    currentScene: null,
    scenes: [],
    overlaySourceName: obsOverlaySourceName,
    error: null,
  });

  // Live Chat & Composer state
  const [chatMessages, setChatMessages] = useState<LiveChatMessage[]>([]);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ChatDraftAnswer | null>(null);
  const [autoSendSecondsLeft, setAutoSendSecondsLeft] = useState<number | null>(null);
  const [isEvaluatingChat, setIsEvaluatingChat] = useState(false);
  const [isDemoRunning, setIsDemoRunning] = useState(false);
  const [isScrapingTavily, setIsScrapingTavily] = useState(false);
  const [isGeneratingSvgFromScrape, setIsGeneratingSvgFromScrape] = useState(false);
  const [scrapeStageLabel, setScrapeStageLabel] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isTourRunning, setIsTourRunning] = useState(false);
  const partnerTagTimerRef = useRef<number | null>(null);

  // Camera Co-Host state
  const [cameraAiOn, setCameraAiOn] = useState(false);
  const [cameraReconnecting, setCameraReconnecting] = useState(false);
  const [latestThumbUrl, setLatestThumbUrl] = useState<string | null>(null);
  const [cameraReading, setCameraReading] = useState<CameraWatchResult | null>(null);
  const [suggestedSwitchProduct, setSuggestedSwitchProduct] = useState<Product | null>(null);
  const [autoPinSecondsLeft, setAutoPinSecondsLeft] = useState<number | null>(null);

  // Analytics counters & ClickHouse stats
  const [localQuestionStats, setLocalQuestionStats] = useState<StatsRow[]>([]);
  const [serverStatsRows, setServerStatsRows] = useState<StatsRow[]>([]);
  const [sessionCounters, setSessionCounters] = useState({
    questions: 0,
    highlights: 0,
    blocked: 0,
    audioDescriptions: 0,
  });

  // Refs for timers, bridges, and cancellable async flows
  const sceneRef = useRef<SceneGraph>({
    viewBox: { x: 0, y: 0, width: 800, height: 800 },
    labels: [],
  });
  const captureFrameRef = useRef<(() => string | null) | null>(null);
  const obsBridgeRef = useRef(new ObsWebSocketBridge());
  const rateLimiterRef = useRef(new ViewerRateLimiter(APP_CONFIG.security.viewerRateLimitMs));
  const cameraTrackerRef = useRef(new CameraCoHostTracker());
  const demoCancelRef = useRef(false);
  const demoCursorRef = useRef(0);
  const tourCancelRef = useRef(false);
  const cardAutoHideTimerRef = useRef<number | null>(null);
  const autoSendTimerRef = useRef<number | null>(null);
  const autoPinTimerRef = useRef<number | null>(null);
  const cameraInFlightRef = useRef(false);

  // Sync Daylight Light Mode (default) / Studio Dark Mode class on <html>.
  useEffect(() => {
    document.documentElement.classList.toggle('dark', currentTheme === 'dark');
  }, [currentTheme]);

  // Scroll to top on screen switch.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeScreen]);

  // Persist products to localStorage & sync to ClickHouse Inventory (`cohost_products`).
  useEffect(() => {
    saveProducts(products);
    const timer = window.setTimeout(() => {
      void syncProductInventoryClient(products).catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [products]);

  const activeProduct = useMemo(
    () => products.find((p) => p.id === activeProductId) ?? products[0] ?? createSeedProducts()[0],
    [products, activeProductId]
  );

  const activeSvg = useMemo(
    () => (activeProduct ? resolveProductSvg(activeProduct, activeLang) : ''),
    [activeProduct, activeLang]
  );

  // Push non-blocking toast notification (never window.alert).
  const pushToast = useCallback((input: Omit<ToastItem, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ ...input, id }, ...prev.slice(0, 3)]);
    if (input.tone !== 'error') {
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Flash a crisp 2-second "Powered by <Partner>" micro-tag on the live stage.
  const flashPartnerTag = useCallback((partner: string) => {
    if (partnerTagTimerRef.current !== null) {
      window.clearTimeout(partnerTagTimerRef.current);
    }
    setActivePartnerTag(partner);
    partnerTagTimerRef.current = window.setTimeout(() => {
      setActivePartnerTag(null);
      partnerTagTimerRef.current = null;
    }, 2200);
  }, []);

  // Optional local F13/OBS mirror (:8013) is tested on-demand in Setup Drawer so
  // page load stays zero-error when using Co-Host's built-in /obs/overlay relay.
  useEffect(() => {
    let cancelled = false;
    if (!localServerReachable) return;
    const hydrate = async () => {
      for (const prod of products) {
        if (prod.svgId && !prod.svgs.en) {
          try {
            const cached = await getCachedDrawing(settings.serverBaseUrl, prod.svgId);
            if (!cancelled && cached.svg) {
              setProducts((prev) =>
                prev.map((p) =>
                  p.id === prod.id
                    ? { ...p, drawStatus: 'ready', svgs: { ...p.svgs, en: cached.svg } }
                    : p
                )
              );
            }
          } catch {
            // Keep existing product state if cache entry is missing.
          }
        }
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localServerReachable, settings.serverBaseUrl]);

  // Poll ClickHouse stats periodically for Show Tray question counts.
  useEffect(() => {
    let cancelled = false;
    const loadStats = async () => {
      try {
        const res = await fetchStatsWithFallback(settings.serverBaseUrl);
        if (!cancelled) {
          setServerStatsRows(res.rows);
        }
      } catch {
        // Fallback to localQuestionStats silently.
      }
    };
    void loadStats();
    const timer = window.setInterval(() => void loadStats(), 12_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [settings.serverBaseUrl]);

  // Compute total question/highlight counts per product for Show Tray badges.
  const questionCountsByProduct = useMemo(() => {
    const counts: Record<string, number> = {};
    const combined = serverStatsRows.length > 0 ? serverStatsRows : localQuestionStats;
    for (const row of combined) {
      counts[row.product_id] = (counts[row.product_id] ?? 0) + row.n;
    }
    return counts;
  }, [serverStatsRows, localQuestionStats]);

  const recordLocalQuestionStat = useCallback((productId: string, label: string) => {
    const labelKey = label || 'General';
    setLocalQuestionStats((prev) => {
      const idx = prev.findIndex((r) => r.product_id === productId && r.label === labelKey);
      if (idx === -1) return [...prev, { product_id: productId, label: labelKey, n: 1 }];
      const next = [...prev];
      next[idx] = { ...next[idx], n: next[idx].n + 1 };
      return next;
    });
  }, []);

  /**
   * Schedule automatic hiding of the Answer Card after 8 seconds (per Section 2.2).
   */
  const scheduleAnswerCardAutoHide = useCallback(() => {
    if (cardAutoHideTimerRef.current !== null) {
      window.clearTimeout(cardAutoHideTimerRef.current);
      cardAutoHideTimerRef.current = null;
    }
    cardAutoHideTimerRef.current = window.setTimeout(() => {
      setActiveCard(null);
    }, APP_CONFIG.stage.answerAutoHideMs);
  }, []);

  /**
   * Push overlay state to local OBS server (`POST /api/state`, debounced <= 5/s).
   */
  const syncOverlay = useCallback(
    async (overrides?: {
      visible?: boolean;
      product?: Product;
      svg?: string;
      highlight?: string | null;
      card?: OverlayCardPayload | null;
      askedBy?: string | null;
      lang?: SupportedLang;
      chat?: OverlayPinnedChat | null;
      layout?: StageAspect;
      animateBuild?: boolean;
      view?: OverlayViewConfig;
    }) => {
      const prod = overrides?.product ?? activeProduct;
      if (!prod) return;
      const nextLang = overrides?.lang ?? activeLang;
      const payload = {
        visible: overrides?.visible ?? overlayVisible,
        product: { id: prod.id, name: prod.name, price: prod.price },
        svg: overrides?.svg ?? resolveProductSvg(prod, nextLang),
        svgId: prod.svgId ?? null,
        highlight:
          overrides && 'highlight' in overrides ? overrides.highlight ?? null : activeHighlight,
        card: overrides && 'card' in overrides ? overrides.card ?? null : activeCard,
        askedBy: overrides && 'askedBy' in overrides ? overrides.askedBy ?? null : null,
        lang: nextLang,
        chat: overrides && 'chat' in overrides ? overrides.chat ?? null : pinnedChat,
        layout: overrides?.layout ?? stageAspect,
        animateBuild: overrides?.animateBuild ?? false,
        photoDataUrl: prod.generatedPhotoDataUrl ?? null,
        view: overrides?.view ?? overlayView,
      };

      try {
        await pushOverlayState(settings.serverBaseUrl, payload, localServerReachable);
      } catch {
        // Standalone mode: local OBS relay offline is non-fatal.
      }
    },
    [
      localServerReachable,
      activeProduct,
      activeLang,
      overlayVisible,
      activeHighlight,
      activeCard,
      pinnedChat,
      settings.serverBaseUrl,
      stageAspect,
      overlayView,
    ]
  );

  // Push initial active product state into the built-in OBS Browser Source relay on mount.
  useEffect(() => {
    void syncOverlay({ animateBuild: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Settings updater
  const handleSaveSettings = useCallback((next: CoHostSettings) => {
    logFunctionCall('App.handleSaveSettings', {
      serverBaseUrl: next.serverBaseUrl,
      stageAspect: next.stageAspect,
      autoLevel: next.autoLevel,
    });
    setSettings(next);
    saveSettings(next);
  }, []);

  const handleToggleStageAspect = useCallback(
    (nextAspect: StageAspect) => {
      const next = { ...settings, stageAspect: nextAspect };
      handleSaveSettings(next);
      void syncOverlay({ layout: nextAspect });
    },
    [settings, handleSaveSettings, syncOverlay]
  );

  const handleToggleTheme = useCallback(() => {
    const nextTheme: 'light' | 'dark' = currentTheme === 'light' ? 'dark' : 'light';
    handleSaveSettings({ ...settings, theme: nextTheme });
  }, [currentTheme, settings, handleSaveSettings]);

  const handleToggleMoveParts = useCallback(() => {
    setMovePartsMode((v) => !v);
  }, []);

  const handleUpdateOverlayView = useCallback(
    (patch: Partial<OverlayViewConfig>) => {
      setOverlayView((prev) => {
        const next: OverlayViewConfig = { ...prev, ...patch };
        void syncOverlay({ view: next });
        return next;
      });
    },
    [syncOverlay]
  );

  const handleResetOverlayView = useCallback(() => {
    setOverlayView((prev) => {
      const next: OverlayViewConfig = {
        ...DEFAULT_OVERLAY_VIEW,
        theme: prev.theme,
        build: prev.build,
      };
      void syncOverlay({ view: next });
      return next;
    });
  }, [syncOverlay]);

  const handleReplayAnimateBuild = useCallback(() => {
    setOverlayVisible(true);
    setAnimateBuildKey((k) => k + 1);
    flashPartnerTag('F13');
    setOverlayView((prev) => {
      const next: OverlayViewConfig = { ...prev, build: prev.build + 1 };
      void syncOverlay({ visible: true, animateBuild: true, view: next });
      return next;
    });
  }, [syncOverlay, flashPartnerTag]);

  const handleChangeAutoLevel = useCallback(
    (level: AutoCohostLevel) => {
      if (autoSendTimerRef.current !== null) {
        window.clearInterval(autoSendTimerRef.current);
        autoSendTimerRef.current = null;
        setAutoSendSecondsLeft(null);
      }
      handleSaveSettings({ ...settings, autoLevel: level });
    },
    [settings, handleSaveSettings]
  );

  // OBS WebSocket v5 handlers
  const handleConnectObs = useCallback(
    async (wsUrl: string, password: string, overlaySourceNameInput: string) => {
      handleSaveSettings({
        ...settings,
        obsWsUrl: wsUrl,
        obsOverlaySourceName: overlaySourceNameInput,
      });
      setObsStatus((prev) => ({
        ...prev,
        connecting: true,
        overlaySourceName: overlaySourceNameInput,
        error: null,
      }));
      try {
        const snap = await obsBridgeRef.current.connect(wsUrl, password);
        setObsStatus({
          connected: snap.connected,
          connecting: false,
          currentScene: snap.currentScene,
          scenes: snap.scenes,
          overlaySourceName: overlaySourceNameInput,
          error: null,
        });
        pushToast({ message: `OBS connected (${snap.currentScene || 'ready'}).`, tone: 'success' });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not connect to OBS WebSocket.';
        setObsStatus((prev) => ({
          ...prev,
          connected: false,
          connecting: false,
          error: msg,
        }));
      }
    },
    [settings, handleSaveSettings, pushToast]
  );

  const handleDisconnectObs = useCallback(async () => {
    await obsBridgeRef.current.disconnect();
    setObsStatus((prev) => ({
      ...prev,
      connected: false,
      connecting: false,
      currentScene: null,
      scenes: [],
      error: null,
    }));
  }, []);

  const handleSwitchObsScene = useCallback(
    async (sceneName: string) => {
      try {
        await obsBridgeRef.current.switchScene(sceneName);
        setObsStatus((prev) => ({ ...prev, currentScene: sceneName, error: null }));
      } catch (err) {
        pushToast({
          message: err instanceof Error ? err.message : 'Failed to switch OBS scene.',
          tone: 'error',
        });
      }
    },
    [pushToast]
  );

  // Show / Hide overlay (syncs both local server /api/state AND OBS WebSocket SetSceneItemEnabled)
  const handleShowOverlay = useCallback(() => {
    if (!activeProduct) return;
    logFunctionCall('App.handleShowOverlay', { product: activeProduct.name });
    setOverlayVisible(true);
    void syncOverlay({ visible: true });
    if (obsStatus.connected) {
      void obsBridgeRef.current.setOverlayVisibility(obsOverlaySourceName, true);
    }
  }, [activeProduct, syncOverlay, obsStatus.connected, obsOverlaySourceName]);

  const handleHideOverlay = useCallback(() => {
    logFunctionCall('App.handleHideOverlay');
    setOverlayVisible(false);
    setActiveHighlight(null);
    setActiveCard(null);
    void syncOverlay({ visible: false, highlight: null, card: null });
    if (obsStatus.connected) {
      void obsBridgeRef.current.setOverlayVisibility(obsOverlaySourceName, false);
    }
  }, [syncOverlay, obsStatus.connected, obsOverlaySourceName]);

  // Pin a product from the Show Tray, Products screen, Camera suggestion, or keyboard 1–9
  const handlePinProduct = useCallback(
    (productId: string, langOverride?: SupportedLang) => {
      const target = products.find((p) => p.id === productId);
      if (!target) return;
      const nextLang = langOverride ?? activeLang;
      logFunctionCall('App.handlePinProduct', { productId, name: target.name, nextLang });
      if (langOverride) setActiveLang(langOverride);
      setActiveProductId(target.id);
      setActiveHighlight(null);
      setActiveCard(null);
      setSuggestedSwitchProduct(null);
      if (autoPinTimerRef.current !== null) {
        window.clearInterval(autoPinTimerRef.current);
        autoPinTimerRef.current = null;
        setAutoPinSecondsLeft(null);
      }
      cameraTrackerRef.current.reset();
      setOverlayVisible(true);
      void syncOverlay({
        visible: true,
        product: target,
        svg: resolveProductSvg(target, nextLang),
        highlight: null,
        card: null,
        lang: nextLang,
      });
    },
    [products, activeLang, syncOverlay]
  );

  const handleReorderProducts = useCallback((fromIndex: number, toIndex: number) => {
    setProducts((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const handleSceneGraphExtracted = useCallback((graph: SceneGraph | null) => {
    if (!graph) {
      sceneRef.current = { viewBox: { x: 0, y: 0, width: 800, height: 800 }, labels: [] };
      setPartLabels([]);
      return;
    }
    sceneRef.current = graph;
    setPartLabels(getPartLabelsTopToBottom(graph));
  }, []);

  // Show plain-text buy link on stream
  const handleShowBuyLink = useCallback(() => {
    if (!activeProduct) return;
    const text = `${activeProduct.name} (${activeProduct.price}) — order at ${activeProduct.buyLink}`;
    const nextCard: OverlayCardPayload = {
      text,
      source: null,
      sourceKind: 'seller',
    };
    setOverlayVisible(true);
    setActiveCard(nextCard);
    scheduleAnswerCardAutoHide();
    void syncOverlay({ visible: true, card: nextCard });
  }, [activeProduct, scheduleAnswerCardAutoHide, syncOverlay]);

  // Tap a part chip or direct SVG label -> ring spotlight + Gemini grounded explanation + Gradium voice
  const handleTapSvgLabel = useCallback(
    async (label: SceneLabel) => {
      if (!activeProduct) return;
      logFunctionCall('App.handleTapSvgLabel', { label: label.text });
      setOverlayVisible(true);
      setActiveHighlight(label.text);

      const pendingCard: OverlayCardPayload = {
        text: `Highlighting "${label.text}"…`,
        source: null,
        sourceKind: 'seller',
      };
      setActiveCard(pendingCard);
      void syncOverlay({
        visible: true,
        highlight: label.text,
        card: pendingCard,
      });

      setSessionCounters((c) => ({ ...c, highlights: c.highlights + 1 }));
      recordLocalQuestionStat(activeProduct.id, label.text);
      void recordEventWithFallback(settings.serverBaseUrl, {
        product_id: activeProduct.id,
        label_id: label.id,
        label: label.text,
        kind: 'highlight',
        viewer: 'studio_host',
        language: activeLang,
      });

      setIsSpeaking(true);
      try {
        const explained = await explainSvgLabel({
          productName: activeProduct.name,
          price: activeProduct.price,
          labelText: label.text,
          language: activeLang,
          facts: activeProduct.facts,
        });

        const finalCard: OverlayCardPayload = {
          text: explained.spokenText,
          source: explained.sourceDomain ?? activeProduct.webSources?.[0] ?? null,
          sourceKind: explained.sourceDomain ? 'verified' : 'seller',
        };
        setActiveCard(finalCard);
        scheduleAnswerCardAutoHide();
        await syncOverlay({
          visible: true,
          highlight: label.text,
          card: finalCard,
          lang: activeLang,
        });
        await speakAndWait(settings.serverBaseUrl, explained.spokenText, activeLang);
      } catch (err) {
        const fallbackText = `${label.text} on ${activeProduct.name} (${activeProduct.price}).`;
        setActiveCard({ text: fallbackText, source: null, sourceKind: 'seller' });
        scheduleAnswerCardAutoHide();
        pushToast({
          message: err instanceof Error ? err.message : 'Label explanation failed; used fallback.',
          tone: 'error',
          retryLabel: 'Retry',
          onRetry: () => void handleTapSvgLabel(label),
        });
      } finally {
        setIsSpeaking(false);
      }
    },
    [
      activeProduct,
      activeLang,
      settings.serverBaseUrl,
      syncOverlay,
      recordLocalQuestionStat,
      scheduleAnswerCardAutoHide,
      pushToast,
    ]
  );

  // Publish a Composer draft to OBS overlay, log to ClickHouse, and speak via Gradium
  const publishDraftToStream = useCallback(
    async (targetDraft: ChatDraftAnswer, msg: LiveChatMessage | null, speakVoice = true) => {
      if (!activeProduct) return;
      logFunctionCall('App.publishDraftToStream', {
        labelText: targetDraft.labelText,
        sourceKind: targetDraft.sourceKind,
        speakVoice,
      });

      if (autoSendTimerRef.current !== null) {
        window.clearInterval(autoSendTimerRef.current);
        autoSendTimerRef.current = null;
        setAutoSendSecondsLeft(null);
      }

      const nextCard: OverlayCardPayload = {
        text: targetDraft.answer,
        q: msg?.text,
        a: targetDraft.answer,
        source: targetDraft.sourceDomain,
        url: targetDraft.sourceUrl,
        sourceKind: targetDraft.sourceKind,
      };
      const nextPinnedChat: OverlayPinnedChat | null = msg
        ? { user: msg.user, text: msg.text }
        : pinnedChat;

      setOverlayVisible(true);
      setActiveHighlight(targetDraft.labelText);
      setActiveCard(nextCard);
      if (msg) setPinnedChat(nextPinnedChat);
      scheduleAnswerCardAutoHide();

      if (msg) {
        setChatMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, status: 'answered' } : m))
        );
      }

      await syncOverlay({
        visible: true,
        highlight: targetDraft.labelText,
        card: nextCard,
        askedBy: msg?.user ?? null,
        chat: nextPinnedChat,
        lang: msg?.language ?? activeLang,
      });

      const matchedLabel = targetDraft.labelText
        ? sceneRef.current.labels.find(
            (l) => l.text.toLowerCase() === targetDraft.labelText!.toLowerCase()
          )
        : undefined;

      setSessionCounters((c) => ({ ...c, questions: c.questions + 1 }));
      recordLocalQuestionStat(activeProduct.id, targetDraft.labelText || 'General');

      void recordEventWithFallback(settings.serverBaseUrl, {
        product_id: activeProduct.id,
        label_id: matchedLabel?.id ?? '',
        label: targetDraft.labelText ?? '',
        kind: 'question',
        viewer: msg?.user ?? 'host',
        language: msg?.language ?? activeLang,
        blocked: false,
      });

      if (speakVoice) {
        setIsSpeaking(true);
        try {
          await speakAndWait(
            settings.serverBaseUrl,
            targetDraft.answer,
            msg?.language ?? activeLang
          );
        } finally {
          setIsSpeaking(false);
        }
      }
    },
    [
      activeProduct,
      activeLang,
      pinnedChat,
      settings.serverBaseUrl,
      syncOverlay,
      scheduleAnswerCardAutoHide,
      recordLocalQuestionStat,
    ]
  );

  // Cancel any active 3-second Auto-publish countdown
  const handleCancelAutoSend = useCallback(() => {
    if (autoSendTimerRef.current !== null) {
      window.clearInterval(autoSendTimerRef.current);
      autoSendTimerRef.current = null;
    }
    setAutoSendSecondsLeft(null);
  }, []);

  /**
   * Evaluate one incoming chat message through quickGuard -> Gemini chat-evaluate ->
   * optional Tavily web fact-check -> Composer draft / Auto countdown.
   */
  const handleIncomingChat = useCallback(
    async (
      payload: {
        user: string;
        text: string;
        language: SupportedLang;
        platform: ChatPlatform;
        role: ChatRole;
      },
      options?: { bypassRateLimit?: boolean }
    ) => {
      if (!activeProduct) return;
      const user = cleanText(payload.user, APP_CONFIG.security.maxViewerNameLength) || 'viewer';
      const text = cleanText(payload.text, APP_CONFIG.security.maxMessageLength);
      if (!text) return;

      if (!options?.bypassRateLimit) {
        const rate = rateLimiterRef.current.checkAndConsume(user);
        if (!rate.allowed) {
          pushToast({
            message: `@${user} is sending too fast — wait ${(rate.retryAfterMs / 1000).toFixed(1)}s.`,
            tone: 'info',
          });
          return;
        }
      }

      const fastBlock = quickGuard(text);
      const msgId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const baseMsg: LiveChatMessage = {
        id: msgId,
        user,
        text,
        timestamp: formatShortTime(),
        createdAtMs: Date.now(),
        language: payload.language,
        platform: payload.platform,
        role: payload.role,
        duplicateCount: 1,
        isQuestion: false,
        status: fastBlock ? 'blocked' : 'queued',
        guardReason: fastBlock ?? undefined,
      };

      let targetId = msgId;
      let wasMerged = false;
      setChatMessages((prev) => {
        const res = enqueueLiveChatMessage(prev, baseMsg);
        targetId = res.targetId;
        wasMerged = res.merged;
        return res.messages;
      });

      if (fastBlock) {
        setSessionCounters((c) => ({ ...c, blocked: c.blocked + 1 }));
        void recordEventWithFallback(settings.serverBaseUrl, {
          product_id: activeProduct.id,
          kind: 'blocked',
          viewer: user,
          language: payload.language,
          blocked: true,
        });
        return;
      }

      if (wasMerged) return;

      setIsEvaluatingChat(true);
      try {
        const aiScene = sceneForAI(sceneRef.current);
        const evalRes = await evaluateChatMessage({
          viewer: user,
          message: text,
          language: payload.language,
          pinnedProduct: {
            id: activeProduct.id,
            name: activeProduct.name,
            price: activeProduct.price,
            facts: activeProduct.facts,
          },
          catalog: products.map((p) => ({ id: p.id, name: p.name, price: p.price })),
          scene: aiScene,
        });

        if (!evalRes.safe) {
          setChatMessages((prev) =>
            prev.map((m) =>
              m.id === targetId
                ? { ...m, status: 'blocked', isQuestion: false, guardReason: evalRes.reason || 'gemini_guard' }
                : m
            )
          );
          setSessionCounters((c) => ({ ...c, blocked: c.blocked + 1 }));
          void recordEventWithFallback(settings.serverBaseUrl, {
            product_id: activeProduct.id,
            kind: 'blocked',
            viewer: user,
            language: payload.language,
            blocked: true,
          });
          return;
        }

        let finalAnswer = evalRes.answer;
        let sourceKind: 'seller' | 'verified' = 'seller';
        let sourceDomain: string | null = null;
        let sourceUrl: string | null = null;

        if (evalRes.isQuestion && !evalRes.fromFacts && !evalRes.needsSeller) {
          try {
            const searchRes = await searchWebWithFallback(
              settings.serverBaseUrl,
              `${activeProduct.name} ${text}`
            );
            if (searchRes.results.length > 0) {
              const webRes = await synthesizeWebAnswer({
                productName: activeProduct.name,
                question: text,
                language: payload.language,
                results: searchRes.results,
              });
              finalAnswer = webRes.answer;
              sourceDomain = webRes.sourceDomain;
              sourceUrl = searchRes.results[0]?.url ?? null;
              if (sourceDomain) sourceKind = 'verified';
            }
          } catch {
            // Keep Gemini's seller-safe fallback answer if Tavily fails.
          }
        }

        const nextDraft: ChatDraftAnswer | null = evalRes.isQuestion
          ? {
              productId: evalRes.productId,
              labelText: evalRes.labelText,
              answer: finalAnswer,
              fromFacts: evalRes.fromFacts,
              confidence: evalRes.confidence,
              needsSeller: evalRes.needsSeller,
              sourceKind,
              sourceDomain,
              sourceUrl,
            }
          : null;

        const nextStatus = evalRes.needsSeller ? 'needs_seller' : 'queued';
        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === targetId
              ? {
                  ...m,
                  isQuestion: evalRes.isQuestion,
                  status: nextStatus,
                  draft: nextDraft,
                }
              : m
          )
        );

        if (nextDraft && autoLevel !== 'off') {
          setSelectedMessageId(targetId);
          setDraft(nextDraft);

          if (shouldAutoPublishDraft(autoLevel, nextDraft, evalRes.safe)) {
            handleCancelAutoSend();
            let remaining = APP_CONFIG.stage.autoSendCountdownSec;
            setAutoSendSecondsLeft(remaining);
            const msgSnapshot: LiveChatMessage = {
              ...baseMsg,
              id: targetId,
              isQuestion: true,
              status: nextStatus,
              draft: nextDraft,
            };
            autoSendTimerRef.current = window.setInterval(() => {
              remaining -= 1;
              if (remaining <= 0) {
                if (autoSendTimerRef.current !== null) {
                  window.clearInterval(autoSendTimerRef.current);
                  autoSendTimerRef.current = null;
                }
                setAutoSendSecondsLeft(null);
                void publishDraftToStream(nextDraft, msgSnapshot, true);
              } else {
                setAutoSendSecondsLeft(remaining);
              }
            }, 1000);
          }
        }
      } catch (err) {
        pushToast({
          message: err instanceof Error ? err.message : 'Could not evaluate viewer chat.',
          tone: 'error',
          retryLabel: 'Retry',
          onRetry: () => void handleIncomingChat(payload, { bypassRateLimit: true }),
        });
      } finally {
        setIsEvaluatingChat(false);
      }
    },
    [
      activeProduct,
      products,
      settings.serverBaseUrl,
      autoLevel,
      handleCancelAutoSend,
      publishDraftToStream,
      pushToast,
    ]
  );

  // Send next single Demo Chat message
  const handleSendNextDemo = useCallback(() => {
    const script = APP_CONFIG.demoChat.script;
    const item = script[demoCursorRef.current % script.length];
    demoCursorRef.current += 1;
    void handleIncomingChat(
      {
        user: item.viewer,
        text: item.message,
        language: item.language,
        platform: item.platform ?? 'whatnot',
        role: item.role ?? 'viewer',
      },
      { bypassRateLimit: true }
    );
  }, [handleIncomingChat]);

  // Toggle continuous Demo Chat playback
  const handleToggleDemoChat = useCallback(async () => {
    if (isDemoRunning) {
      demoCancelRef.current = true;
      setIsDemoRunning(false);
      return;
    }
    demoCancelRef.current = false;
    setIsDemoRunning(true);
    const script = APP_CONFIG.demoChat.script;
    for (let i = 0; i < script.length; i += 1) {
      if (demoCancelRef.current) break;
      const item = script[demoCursorRef.current % script.length];
      demoCursorRef.current += 1;
      await handleIncomingChat(
        {
          user: item.viewer,
          text: item.message,
          language: item.language,
          platform: item.platform ?? 'whatnot',
          role: item.role ?? 'viewer',
        },
        { bypassRateLimit: true }
      );
      if (i < script.length - 1 && !demoCancelRef.current) {
        await new Promise<void>((resolve) => {
          const start = Date.now();
          const iv = window.setInterval(() => {
            if (demoCancelRef.current || Date.now() - start >= APP_CONFIG.demoChat.intervalMs) {
              window.clearInterval(iv);
              resolve();
            }
          }, 250);
        });
      }
    }
    setIsDemoRunning(false);
  }, [isDemoRunning, handleIncomingChat]);

  // Click message in chat list -> load into Composer
  const handleSelectMessage = useCallback(
    (msg: LiveChatMessage) => {
      handleCancelAutoSend();
      setSelectedMessageId(msg.id);
      if (msg.draft) {
        setDraft(msg.draft);
      } else {
        setDraft({
          productId: activeProduct?.id ?? 'bag',
          answer: `${activeProduct?.name ?? 'Product'} (${activeProduct?.price ?? ''}) — ${activeProduct?.facts[0] ?? 'ask me anything about this item.'}`.slice(
            0,
            140
          ),
          labelText: partLabels[0]?.text ?? null,
          fromFacts: true,
          sourceKind: 'seller',
          sourceDomain: null,
          sourceUrl: null,
          confidence: 0.7,
          needsSeller: false,
        });
      }
    },
    [handleCancelAutoSend, activeProduct, partLabels]
  );

  const handleQuickAnswerMessage = useCallback(
    (msg: LiveChatMessage) => {
      handleSelectMessage(msg);
      if (msg.draft) {
        void publishDraftToStream(msg.draft, msg, true);
      }
    },
    [handleSelectMessage, publishDraftToStream]
  );

  const handlePinChatToStream = useCallback(
    (msg: LiveChatMessage) => {
      const nextPinned: OverlayPinnedChat = {
        user: msg.user,
        text: msg.text,
      };
      setPinnedChat(nextPinned);
      void syncOverlay({ chat: nextPinned });
    },
    [syncOverlay]
  );

  const handleClearPinnedChat = useCallback(() => {
    setPinnedChat(null);
    void syncOverlay({ chat: null });
  }, [syncOverlay]);

  const handleIgnoreMessage = useCallback(
    (msgId: string) => {
      setChatMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, status: 'ignored' } : m))
      );
      if (selectedMessageId === msgId) {
        setSelectedMessageId(null);
        setDraft(null);
        handleCancelAutoSend();
      }
    },
    [selectedMessageId, handleCancelAutoSend]
  );

  // Composer button handlers
  const handleShowComposerOnStream = useCallback(() => {
    if (!draft) return;
    const msg = chatMessages.find((m) => m.id === selectedMessageId) ?? null;
    void publishDraftToStream(draft, msg, true);
  }, [draft, chatMessages, selectedMessageId, publishDraftToStream]);

  const handleSpeakComposer = useCallback(async () => {
    if (!draft) return;
    setIsSpeaking(true);
    flashPartnerTag('Gradium');
    try {
      await speakAndWait(settings.serverBaseUrl, draft.answer, activeLang);
    } finally {
      setIsSpeaking(false);
    }
  }, [draft, settings.serverBaseUrl, activeLang, flashPartnerTag]);

  // Direct Input Voice Description Explanation (Gradium TTS in chosen language)
  const handleSpeakCustomVoice = useCallback(
    async (text: string, lang: SupportedLang) => {
      const cleaned = cleanText(text, 240);
      if (!cleaned) return;
      logFunctionCall('App.handleSpeakCustomVoice', { lang, len: cleaned.length });
      const nextCard: OverlayCardPayload = {
        text: cleaned,
        a: cleaned,
        source: null,
        sourceKind: 'seller',
      };
      setOverlayVisible(true);
      setActiveCard(nextCard);
      scheduleAnswerCardAutoHide();
      flashPartnerTag('Gradium');
      void syncOverlay({ visible: true, card: nextCard, lang });
      setIsSpeaking(true);
      try {
        await speakAndWait(settings.serverBaseUrl, cleaned, lang);
      } finally {
        setIsSpeaking(false);
      }
    },
    [settings.serverBaseUrl, scheduleAnswerCardAutoHide, flashPartnerTag, syncOverlay]
  );

  const handleSkipComposer = useCallback(() => {
    handleCancelAutoSend();
    if (selectedMessageId) {
      setChatMessages((prev) =>
        prev.map((m) => (m.id === selectedMessageId ? { ...m, status: 'ignored' } : m))
      );
    }
    setSelectedMessageId(null);
    setDraft(null);
  }, [handleCancelAutoSend, selectedMessageId]);

  // Tavily web scrape for pinned product
  const handleScrapeTavily = useCallback(async () => {
    if (!activeProduct) return;
    setIsScrapingTavily(true);
    flashPartnerTag('Tavily');
    try {
      const res = await searchWebWithFallback(
        settings.serverBaseUrl,
        `${activeProduct.name} specifications materials weight key features`
      );
      if (res.results.length === 0) {
        pushToast({ message: 'Tavily returned no web results for this product.', tone: 'info' });
        return;
      }
      const domains = Array.from(
        new Set(
          res.results
            .map((r) => {
              try {
                return new URL(r.url).hostname.replace(/^www\./, '');
              } catch {
                return '';
              }
            })
            .filter(Boolean)
        )
      ).slice(0, 3);

      const scrapedBullets = res.results
        .slice(0, 3)
        .map((r) => cleanText(r.content || r.title, 130))
        .filter(Boolean);

      const updated: Product = {
        ...activeProduct,
        facts: Array.from(new Set([...activeProduct.facts, ...scrapedBullets])).slice(0, 8),
        webSources: Array.from(new Set([...(activeProduct.webSources ?? []), ...domains])).slice(0, 4),
      };
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));

      const summaryCard: OverlayCardPayload = {
        text: `Verified ${updated.name} specs via ${domains.join(', ')}.`,
        source: domains[0] ?? null,
        url: res.results[0]?.url ?? null,
        sourceKind: 'verified',
      };
      setActiveCard(summaryCard);
      scheduleAnswerCardAutoHide();
      await syncOverlay({ visible: true, product: updated, card: summaryCard });
      pushToast({
        message: `Tavily enriched ${updated.name} from ${domains[0] || 'web'}.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Tavily search failed.',
        tone: 'error',
        retryLabel: 'Retry',
        onRetry: () => void handleScrapeTavily(),
      });
    } finally {
      setIsScrapingTavily(false);
    }
  }, [activeProduct, settings.serverBaseUrl, scheduleAnswerCardAutoHide, syncOverlay, pushToast, flashPartnerTag]);

  // 1-Click Pipeline: Web Scrape (Tavily) → Curate Parts (Gemini) → Generate Labelled F13 SVG Live
  const handleScrapeAndGenerateSvg = useCallback(
    async (queryInput: string) => {
      if (!activeProduct) return;
      const query = cleanText(queryInput, 120) || activeProduct.name;
      logFunctionCall('App.handleScrapeAndGenerateSvg', { query, lang: activeLang });
      setIsGeneratingSvgFromScrape(true);
      setScrapeStageLabel('1/3 Scraping web…');
      flashPartnerTag('Tavily');

      let domains: string[] = [...(activeProduct.webSources ?? [])];
      let mergedFacts: string[] = [...activeProduct.facts];

      try {
        // Step 1: Tavily Web Scrape
        try {
          const web = await searchWebWithFallback(
            settings.serverBaseUrl,
            `${query} specifications parts materials features`
          );
          if (web.results.length > 0) {
            const foundDomains = Array.from(
              new Set(
                web.results
                  .map((r) => {
                    try {
                      return new URL(r.url).hostname.replace(/^www\./, '');
                    } catch {
                      return '';
                    }
                  })
                  .filter(Boolean)
              )
            ).slice(0, 3);
            const bullets = web.results
              .slice(0, 3)
              .map((r) => cleanText(r.content || r.title, 130))
              .filter(Boolean);
            domains = Array.from(new Set([...foundDomains, ...domains])).slice(0, 4);
            mergedFacts = Array.from(new Set([...bullets, ...mergedFacts])).slice(0, 8);
          }
        } catch {
          // Continue with existing facts if Tavily is unreachable.
        }

        // Step 2: Gemini Prompt Curator for F13 SVG labels
        setScrapeStageLabel('2/3 Curating F13…');
        flashPartnerTag('Gemini');
        let curatedPrompt = `A crisp labelled product diagram of ${query}, highlighting key parts with straight leader lines`;
        let suggestedParts = ['Main body', 'Top detail', 'Material finish', 'Base'];
        try {
          const curated = await curateF13PromptClient({
            idea: query,
            productName: query,
            facts: mergedFacts,
            kind: 'diagram',
            language: activeLang,
          });
          if (curated.prompt) curatedPrompt = curated.prompt;
          if (curated.suggestedLabels?.length) suggestedParts = curated.suggestedLabels;
        } catch {
          // Use clean fallback prompt & part labels.
        }

        // Step 3: Draw Labelled F13 SVG (Cloud / Local Server / Deterministic Blueprint Fallback)
        setScrapeStageLabel('3/3 Drawing SVG…');
        flashPartnerTag('F13');
        let finalSvg = '';
        let usedFallback = false;
        try {
          const drawn = await drawWithF13CloudOrLocal(settings.serverBaseUrl, {
            request: curatedPrompt,
            labels: true,
            language: activeLang,
            kind: 'diagram',
          });
          finalSvg = drawn.svg;
        } catch {
          usedFallback = true;
          finalSvg = buildStandaloneBlueprintSvg(query, suggestedParts);
        }

        const updated: Product = {
          ...activeProduct,
          facts: mergedFacts,
          webSources: domains,
          curatedPrompt,
          drawStatus: 'ready',
          svgs: {
            ...activeProduct.svgs,
            [activeLang]: finalSvg,
          },
        };
        setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        setOverlayVisible(true);
        setAnimateBuildKey((k) => k + 1);

        const nextCard: OverlayCardPayload = {
          text: usedFallback
            ? `Scraped ${domains[0] || 'web'} specs & drew starter SVG for ${query}.`
            : `Scraped ${domains[0] || 'web'} specs & drew live F13 SVG for ${query}.`,
          source: domains[0] ?? null,
          sourceKind: domains[0] ? 'verified' : 'seller',
        };
        setActiveCard(nextCard);
        scheduleAnswerCardAutoHide();
        setOverlayView((prev) => {
          const nextView: OverlayViewConfig = { ...prev, build: prev.build + 1 };
          void syncOverlay({
            visible: true,
            product: updated,
            svg: finalSvg,
            card: nextCard,
            animateBuild: true,
            view: nextView,
          });
          return nextView;
        });

        pushToast({
          message: usedFallback
            ? `Scraped ${domains[0] || 'web'} & loaded labelled starter SVG (add ESPRESSO_API_KEY for live F13).`
            : `Scraped ${domains[0] || 'web'} & generated live F13 SVG for ${query}.`,
          tone: 'success',
        });
      } finally {
        setIsGeneratingSvgFromScrape(false);
        setScrapeStageLabel(null);
      }
    },
    [
      activeProduct,
      activeLang,
      settings.serverBaseUrl,
      flashPartnerTag,
      scheduleAnswerCardAutoHide,
      syncOverlay,
      pushToast,
    ]
  );

  // 30-second top-to-bottom Audio Description tour
  const handleToggleAudioTour = useCallback(async () => {
    if (!activeProduct) return;
    if (isTourRunning) {
      tourCancelRef.current = true;
      stopSpeaking();
      setIsTourRunning(false);
      setIsSpeaking(false);
      setActiveHighlight(null);
      void syncOverlay({ highlight: null });
      return;
    }

    const parts = getPartLabelsTopToBottom(sceneRef.current);
    if (parts.length === 0) {
      pushToast({
        message: 'Load an F13 labelled overlay first to run the 30s audio tour.',
        tone: 'info',
      });
      return;
    }

    tourCancelRef.current = false;
    setIsTourRunning(true);
    setOverlayVisible(true);
    setSessionCounters((c) => ({ ...c, audioDescriptions: c.audioDescriptions + 1 }));
    void recordEventWithFallback(settings.serverBaseUrl, {
      product_id: activeProduct.id,
      kind: 'audio_description',
      language: activeLang,
    });

    try {
      const tour = await generateAudioDescriptionTour({
        productName: activeProduct.name,
        price: activeProduct.price,
        language: activeLang,
        facts: activeProduct.facts,
        scene: sceneForAI(sceneRef.current),
      });
      if (tourCancelRef.current) return;

      const introCard: OverlayCardPayload = { text: tour.intro, source: null, sourceKind: 'seller' };
      setActiveHighlight(null);
      setActiveCard(introCard);
      await syncOverlay({ visible: true, highlight: null, card: introCard, lang: activeLang });
      setIsSpeaking(true);
      await speakAndWait(settings.serverBaseUrl, tour.intro, activeLang);

      for (const step of tour.steps) {
        if (tourCancelRef.current) break;
        const stepCard: OverlayCardPayload = {
          text: step.sentence,
          source: null,
          sourceKind: 'seller',
        };
        setActiveHighlight(step.labelText);
        setActiveCard(stepCard);
        await syncOverlay({
          visible: true,
          highlight: step.labelText,
          card: stepCard,
          lang: activeLang,
        });
        await speakAndWait(settings.serverBaseUrl, step.sentence, activeLang);
      }

      if (!tourCancelRef.current) {
        setActiveHighlight(null);
        scheduleAnswerCardAutoHide();
        await syncOverlay({ highlight: null });
      }
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Audio description tour failed.',
        tone: 'error',
      });
    } finally {
      setIsTourRunning(false);
      setIsSpeaking(false);
    }
  }, [
    activeProduct,
    activeLang,
    isTourRunning,
    settings.serverBaseUrl,
    syncOverlay,
    scheduleAnswerCardAutoHide,
    pushToast,
  ]);

  // Camera Co-Host polling loop (1 frame / 2s <= 1 FPS, 768x768 JPEG 0.7)
  useEffect(() => {
    if (!cameraAiOn || activeScreen !== 'live') {
      setCameraReconnecting(false);
      return;
    }

    const tick = async () => {
      if (cameraInFlightRef.current || !activeProduct) return;
      const frame = captureFrameRef.current?.();
      if (!frame) return;
      setLatestThumbUrl(frame);
      cameraInFlightRef.current = true;
      try {
        const activeLabels = sceneRef.current.labels.filter((l) => !l.isTitle).map((l) => l.text);
        const reading = await watchCameraFrame({
          frameDataUrl: frame,
          products: products.map((p) => ({
            id: p.id,
            name: p.name,
            labels: p.id === activeProduct.id ? activeLabels : [],
          })),
        });
        setCameraReading(reading);

        const decision = cameraTrackerRef.current.record(reading, activeProduct.id);
        if (decision.suggestProductId) {
          const target = products.find((p) => p.id === decision.suggestProductId) ?? null;
          if (target) {
            setSuggestedSwitchProduct(target);
            if (autoLevel === 'auto' && autoPinTimerRef.current === null) {
              let sec = APP_CONFIG.stage.autoPinCountdownSec;
              setAutoPinSecondsLeft(sec);
              autoPinTimerRef.current = window.setInterval(() => {
                sec -= 1;
                if (sec <= 0) {
                  if (autoPinTimerRef.current !== null) {
                    window.clearInterval(autoPinTimerRef.current);
                    autoPinTimerRef.current = null;
                  }
                  setAutoPinSecondsLeft(null);
                  handlePinProduct(target.id);
                } else {
                  setAutoPinSecondsLeft(sec);
                }
              }, 1000);
            }
          }
        }

        if (decision.softSpotlightPart && decision.softSpotlightPart !== activeHighlight) {
          setActiveHighlight(decision.softSpotlightPart);
          void syncOverlay({
            visible: true,
            highlight: decision.softSpotlightPart,
            card: activeCard,
          });
        }
      } catch {
        // Quietly skip transient frame failure without interrupting the broadcast.
      } finally {
        cameraInFlightRef.current = false;
      }
    };

    void tick();
    const pollTimer = window.setInterval(() => void tick(), APP_CONFIG.autoCohost.intervalMs);

    // Quiet ~2-minute session refresh indicator (mirrors Gemini Live reconnect hygiene)
    const reconnectTimer = window.setInterval(() => {
      setCameraReconnecting(true);
      window.setTimeout(() => setCameraReconnecting(false), 1200);
    }, APP_CONFIG.autoCohost.sessionReconnectMs);

    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(reconnectTimer);
    };
  }, [
    cameraAiOn,
    activeScreen,
    activeProduct,
    products,
    autoLevel,
    activeHighlight,
    activeCard,
    handlePinProduct,
    syncOverlay,
  ]);

  // Add Product text/photo -> F13 Espresso Cloud/Local non-blocking background draw
  const handleCreateProductFromModal = useCallback(
    (input: NewProductInput) => {
      const newId = `prod-${Date.now().toString(36)}`;
      const targetLang = input.language || activeLang;
      const prompt =
        input.curatedPrompt ||
        `A clean labelled product ${input.kind || 'diagram'} of ${input.name}, labelling: ${input.parts.join(', ')}`;
      const newProduct: Product = {
        id: newId,
        name: input.name,
        price: input.price,
        sku: input.sku || `SKU-${newId.slice(-5).toUpperCase()}`,
        stockQty: input.stockQty ?? 15,
        category: input.category || 'Live Drop',
        buyLink: input.buyLink,
        facts: input.facts,
        photoDataUrl: input.photoDataUrl,
        curatedPrompt: prompt,
        drawStatus: 'drawing',
        svgs: {},
      };

      setProducts((prev) => [...prev, newProduct]);
      pushToast({
        message: `Drawing F13 Espresso SVG for ${input.name} (${targetLang}) in the background…`,
        tone: 'info',
      });

      const runDraw = async () => {
        try {
          const result = await drawWithF13CloudOrLocal(settings.serverBaseUrl, {
            request: prompt,
            labels: true,
            language: targetLang,
            kind: input.kind || 'diagram',
            photo: Boolean(input.includePhoto),
            imageDataUrl: input.photoDataUrl,
          });
          setProducts((prev) =>
            prev.map((p) =>
              p.id === newId
                ? {
                    ...p,
                    svgId: result.cacheId,
                    drawStatus: 'ready',
                    generatedPhotoDataUrl: result.photoDataUrl ?? p.generatedPhotoDataUrl,
                    svgs: { ...p.svgs, [targetLang]: result.svg },
                  }
                : p
            )
          );
          pushToast({
            message: `F13 overlay ready for ${input.name} (${result.seconds}s · ${targetLang.toUpperCase()}).`,
            tone: 'success',
          });
        } catch {
          const fallbackSvg = buildStandaloneBlueprintSvg(input.name, input.parts);
          setProducts((prev) =>
            prev.map((p) =>
              p.id === newId
                ? {
                    ...p,
                    drawStatus: 'ready',
                    svgs: { ...p.svgs, [targetLang]: fallbackSvg },
                  }
                : p
            )
          );
          pushToast({
            message: `F13 Espresso unavailable — loaded starter vector for ${input.name}.`,
            tone: 'error',
            retryLabel: 'Retry F13',
            onRetry: () => void runDraw(),
          });
        }
      };

      void runDraw();
    },
    [settings.serverBaseUrl, activeLang, pushToast]
  );

  // Global host keyboard shortcuts (Part B §6 — strictly ignored while typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (isHotkeysOpen) {
          setIsHotkeysOpen(false);
          return;
        }
        if (isAddProductOpen) {
          setIsAddProductOpen(false);
          return;
        }
        if (isSetupOpen) {
          setIsSetupOpen(false);
          return;
        }
        if (!isEditing && activeScreen === 'live') {
          handleHideOverlay();
        }
        return;
      }

      if (isEditing) return;

      if (e.key === '?') {
        e.preventDefault();
        setIsHotkeysOpen((v) => !v);
        return;
      }

      if (activeScreen !== 'live') return;

      if (e.key >= '1' && e.key <= '9') {
        if (e.key === '3' && !products[2]) {
          // If fewer than 3 products, fall through to 3D mode cycle below.
        } else if (e.key !== '3') {
          const idx = Number(e.key) - 1;
          if (products[idx]) {
            e.preventDefault();
            handlePinProduct(products[idx].id);
          }
          return;
        }
      }

      // Hotkey `3`: Cycle 3D view mode (Flat -> Tilt -> Explode -> Flat)
      if (e.key === '3') {
        e.preventDefault();
        const order: OverlayViewMode[] = ['flat', 'tilt', 'explode'];
        const nextMode = order[(order.indexOf(overlayView.mode) + 1) % order.length];
        handleUpdateOverlayView({
          mode: nextMode,
          rx: nextMode === 'flat' ? 0 : nextMode === 'tilt' ? 10 : 14,
          ry: nextMode === 'flat' ? 0 : nextMode === 'tilt' ? -12 : -18,
        });
        return;
      }

      // Arrow keys (Shift = big step) move overlay card
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1.5;
        const curX = overlayView.x ?? 50;
        const curY = overlayView.y ?? 50;
        const nextX =
          e.key === 'ArrowLeft'
            ? Math.max(5, curX - step)
            : e.key === 'ArrowRight'
              ? Math.min(95, curX + step)
              : curX;
        const nextY =
          e.key === 'ArrowUp'
            ? Math.max(5, curY - step)
            : e.key === 'ArrowDown'
              ? Math.min(95, curY + step)
              : curY;
        handleUpdateOverlayView({ x: nextX, y: nextY });
        return;
      }

      // + / - resize overlay scale
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleUpdateOverlayView({ scale: Number(Math.min(1.8, overlayView.scale + 0.08).toFixed(2)) });
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleUpdateOverlayView({ scale: Number(Math.max(0.4, overlayView.scale - 0.08).toFixed(2)) });
        return;
      }

      // I / K / J / L tilt 3D angle
      const lower = e.key.toLowerCase();
      if (lower === 'i' || lower === 'k' || lower === 'j' || lower === 'l') {
        e.preventDefault();
        const nextMode: OverlayViewMode = overlayView.mode === 'flat' ? 'tilt' : overlayView.mode;
        const rx =
          lower === 'i'
            ? Math.min(28, overlayView.rx + 4)
            : lower === 'k'
              ? Math.max(-28, overlayView.rx - 4)
              : overlayView.rx;
        const ry =
          lower === 'j'
            ? Math.max(-32, overlayView.ry - 4)
            : lower === 'l'
              ? Math.min(32, overlayView.ry + 4)
              : overlayView.ry;
        handleUpdateOverlayView({ mode: nextMode, rx, ry });
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (overlayVisible) handleHideOverlay();
        else handleShowOverlay();
        return;
      }

      if (lower === 'b' || lower === 'a') {
        e.preventDefault();
        handleReplayAnimateBuild();
        return;
      }

      if (lower === 'm') {
        e.preventDefault();
        handleToggleMoveParts();
        return;
      }

      if (lower === 't') {
        e.preventDefault();
        handleUpdateOverlayView({ theme: overlayView.theme === 'dark' ? 'light' : 'dark' });
        return;
      }

      if (lower === 'r') {
        e.preventDefault();
        handleResetOverlayView();
        return;
      }

      if (e.key === 'Enter' && draft) {
        e.preventDefault();
        handleShowComposerOnStream();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeScreen,
    products,
    overlayVisible,
    overlayView,
    draft,
    isSetupOpen,
    isAddProductOpen,
    isHotkeysOpen,
    handlePinProduct,
    handleShowOverlay,
    handleHideOverlay,
    handleShowComposerOnStream,
    handleReplayAnimateBuild,
    handleToggleMoveParts,
    handleUpdateOverlayView,
    handleResetOverlayView,
  ]);

  const handleUpdateProduct = useCallback((updated: Product) => {
    setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  const handleResetCatalog = useCallback(() => {
    const seeded = createSeedProducts();
    setProducts(seeded);
    setActiveProductId(seeded[0].id);
    setActiveHighlight(null);
    setActiveCard(null);
    pushToast({ message: 'Catalog reset to the 3 seeded products.', tone: 'info' });
  }, [pushToast]);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#12151C] pb-[72px] transition-colors duration-200 dark:bg-[#0B0D12] dark:text-[#F4F6FA] min-[1100px]:pb-0 min-[1100px]:pl-[76px]">
      <NavRail
        activeScreen={activeScreen}
        obsConnected={obsStatus.connected || localServerReachable}
        theme={currentTheme}
        onSelectScreen={setActiveScreen}
        onToggleTheme={handleToggleTheme}
        onOpenHotkeys={() => setIsHotkeysOpen(true)}
        onOpenSetup={() => setIsSetupOpen(true)}
      />

      <main className="mx-auto max-w-[1680px] p-3">
        {activeScreen === 'live' && activeProduct && (
          <LiveScreen
            products={products}
            activeProduct={activeProduct}
            activeLang={activeLang}
            activeSvg={activeSvg}
            overlayVisible={overlayVisible}
            activeHighlight={activeHighlight}
            activeCard={activeCard}
            pinnedChat={pinnedChat}
            partLabels={partLabels}
            theme={currentTheme}
            stageAspect={stageAspect}
            serverBaseUrl={settings.serverBaseUrl}
            localServerReachable={localServerReachable}
            obsConnected={obsStatus.connected}
            movePartsMode={movePartsMode}
            animateBuildKey={animateBuildKey}
            overlayView={overlayView}
            activePartnerTag={activePartnerTag}
            chatMessages={chatMessages}
            selectedMessageId={selectedMessageId}
            isDemoRunning={isDemoRunning}
            isEvaluatingChat={isEvaluatingChat}
            autoLevel={autoLevel}
            draft={draft}
            autoSendSecondsLeft={autoSendSecondsLeft}
            isScrapingTavily={isScrapingTavily}
            isGeneratingSvgFromScrape={isGeneratingSvgFromScrape}
            scrapeStageLabel={scrapeStageLabel}
            isSpeaking={isSpeaking}
            isTourRunning={isTourRunning}
            cameraAiOn={cameraAiOn}
            cameraReconnecting={cameraReconnecting}
            latestThumbUrl={latestThumbUrl}
            cameraReading={cameraReading}
            suggestedSwitchProduct={suggestedSwitchProduct}
            autoPinSecondsLeft={autoPinSecondsLeft}
            captureFrameRef={captureFrameRef}
            questionCountsByProduct={questionCountsByProduct}
            onChangeLang={setActiveLang}
            onSelectMessage={handleSelectMessage}
            onQuickAnswerMessage={handleQuickAnswerMessage}
            onPinChatToStream={handlePinChatToStream}
            onIgnoreMessage={handleIgnoreMessage}
            onSubmitIncomingChat={(p) => handleIncomingChat(p)}
            onToggleDemoChat={() => void handleToggleDemoChat()}
            onSendNextDemo={handleSendNextDemo}
            onToggleStageAspect={handleToggleStageAspect}
            onToggleMoveParts={handleToggleMoveParts}
            onReplayAnimateBuild={handleReplayAnimateBuild}
            onUpdateOverlayView={handleUpdateOverlayView}
            onResetOverlayView={handleResetOverlayView}
            onShowOverlay={handleShowOverlay}
            onHideOverlay={handleHideOverlay}
            onShowBuyLink={handleShowBuyLink}
            onClearPinnedChat={handleClearPinnedChat}
            onSceneGraphExtracted={handleSceneGraphExtracted}
            onTapSvgLabel={(lbl) => void handleTapSvgLabel(lbl)}
            onOpenSetup={() => setIsSetupOpen(true)}
            onOpenHotkeys={() => setIsHotkeysOpen(true)}
            onCameraStateChange={(active, label) => {
              setHasActiveCamera(active);
              setActiveCameraLabel(label);
            }}
            onChangeAutoLevel={handleChangeAutoLevel}
            onCancelAutoSend={handleCancelAutoSend}
            onUpdateDraft={setDraft}
            onShowComposerOnStream={handleShowComposerOnStream}
            onSpeakComposer={() => void handleSpeakComposer()}
            onSpeakCustomVoice={(text, lang) => void handleSpeakCustomVoice(text, lang)}
            onSkipComposer={handleSkipComposer}
            onScrapeTavily={() => void handleScrapeTavily()}
            onScrapeAndGenerateSvg={(q) => void handleScrapeAndGenerateSvg(q)}
            onToggleAudioTour={() => void handleToggleAudioTour()}
            onToggleCameraAi={() => setCameraAiOn((v) => !v)}
            onAcceptSwitchProduct={(id) => handlePinProduct(id)}
            onDismissSwitchProduct={() => {
              setSuggestedSwitchProduct(null);
              if (autoPinTimerRef.current !== null) {
                window.clearInterval(autoPinTimerRef.current);
                autoPinTimerRef.current = null;
                setAutoPinSecondsLeft(null);
              }
            }}
            onPinProduct={(id) => handlePinProduct(id)}
            onReorderProducts={handleReorderProducts}
            onOpenAddProduct={() => setIsAddProductOpen(true)}
          />
        )}

        {activeScreen === 'products' && (
          <div className="mx-auto max-w-[1380px] py-2">
            <ProductsScreen
              products={products}
              serverBaseUrl={settings.serverBaseUrl}
              onUpdateProduct={handleUpdateProduct}
              onAddProduct={() => setIsAddProductOpen(true)}
              onResetCatalog={handleResetCatalog}
              onGoLive={(productId, lang) => {
                handlePinProduct(productId, lang);
                setActiveScreen('live');
              }}
            />
          </div>
        )}

        {activeScreen === 'dashboard' && (
          <div className="mx-auto max-w-[1380px] py-2">
            <DashboardScreen
              serverBaseUrl={settings.serverBaseUrl}
              products={products}
              localQuestionStats={localQuestionStats}
              sessionCounters={sessionCounters}
            />
          </div>
        )}

        {activeScreen === 'credits' && (
          <div className="mx-auto max-w-[1380px] py-2">
            <SecurityScreen
              activeSvg={activeSvg}
              activeProductName={activeProduct?.name ?? 'overlay'}
            />
          </div>
        )}
      </main>

      <SetupDrawer
        isOpen={isSetupOpen}
        settings={settings}
        localServerReachable={localServerReachable}
        hasActiveCamera={hasActiveCamera}
        activeCameraLabel={activeCameraLabel}
        obsStatus={obsStatus}
        onClose={() => setIsSetupOpen(false)}
        onSaveSettings={handleSaveSettings}
        onLocalServerProbeResult={setLocalServerReachable}
        onConnectObs={handleConnectObs}
        onDisconnectObs={handleDisconnectObs}
        onSwitchObsScene={handleSwitchObsScene}
      />

      <AddProductModal
        isOpen={isAddProductOpen}
        onClose={() => setIsAddProductOpen(false)}
        onCreateProduct={handleCreateProductFromModal}
      />

      <HotkeysModal
        isOpen={isHotkeysOpen}
        onClose={() => setIsHotkeysOpen(false)}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
