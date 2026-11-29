/**
 * Root Application Shell for Co-Host
 *
 * Feature Overview:
 * Orchestrates all four screens (**Live**, **Products**, **Dashboard**,
 * **Credits**) plus the **Settings** modal, wiring together:
 * - `localStorage` persistence for the product catalog and local server URL.
 * - Real-time OBS overlay syncing (`POST /api/state`) on Show, Hide, Product
 *   Switch, Part Chip click, Q&A answers, Buy links, and Audio Description steps.
 * - Full secure viewer chat pipeline:
 *   1. `cleanText` (300-char cap) + `ViewerRateLimiter` (1 msg / 3 s per viewer)
 *   2. Fast `quickGuard` + Gemini structured `GUARD` (`{ intent, safe }`)
 *   3. Attacks blocked immediately, logged with `kind: 'blocked', blocked: true`
 *   4. Buy messages display the product's plain-text buy link on screen
 *   5. Questions run Gemini `ANSWER` over `sceneForAI` + seller facts, optional
 *      Tavily web search + Gemini `web-answer`, OBS highlight + card push,
 *      Gradium/browser speech, and ClickHouse `kind: 'question'` logging.
 * - Synchronized 30-second top-to-bottom Audio Description tour waiting for
 *   each spoken sentence to end before advancing.
 * - Scripted 5-message Demo Chat runner (6-second cadence).
 *
 * Use Cases:
 * - End-to-end live-shopping co-host panel for OBS streams and hackathon demos.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CreditsScreen } from './components/CreditsScreen';
import { DashboardScreen } from './components/DashboardScreen';
import { LiveScreen } from './components/LiveScreen';
import { ProductsScreen } from './components/ProductsScreen';
import { SettingsModal } from './components/SettingsModal';
import { TopBar } from './components/TopBar';
import { APP_CONFIG } from './config/appConfig';
import { createSeedProducts } from './data/seedProducts';
import { cleanText, quickGuard, ViewerRateLimiter } from './services/chatSecurity';
import {
  answerViewerQuestion,
  generateAudioDescriptionTour,
  guardChatMessage,
  synthesizeWebAnswer,
} from './services/geminiApiClient';
import { pushOverlayState } from './services/localServerClient';
import {
  recordEventWithFallback,
  searchWebWithFallback,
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
  ActivityEntry,
  CoHostSettings,
  OverlayCardPayload,
  Product,
  SceneGraph,
  SceneLabel,
  StatsRow,
  SupportedLang,
} from './types/cohost';
import { logFunctionCall } from './utils/logger';

/**
 * Format current wall-clock time as HH:MM:SS for activity log rows.
 *
 * @returns Short 24-hour timestamp string.
 */
function formatTimestamp(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Resolve the best available SVG markup for a product in the requested language,
 * falling back to English or the first available language drawing.
 *
 * @param product - Active `Product`.
 * @param lang - Preferred overlay language.
 * @returns Sanitized SVG string or empty string if none exists.
 */
function resolveProductSvg(product: Product, lang: SupportedLang): string {
  return product.svgs[lang] || product.svgs.en || Object.values(product.svgs)[0] || '';
}

/**
 * Main Co-Host root component.
 *
 * @returns Rendered application shell.
 */
export default function App() {
  const [products, setProducts] = useState<Product[]>(() => loadProducts());
  const [settings, setSettings] = useState<CoHostSettings>(() => loadSettings());
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('live');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [activeProductId, setActiveProductId] = useState<string>(() => {
    const initial = loadProducts();
    return initial[0]?.id ?? 'bag';
  });
  const [activeLang, setActiveLang] = useState<SupportedLang>('en');
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [activeHighlight, setActiveHighlight] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<OverlayCardPayload | null>(null);
  const [askedBy, setAskedBy] = useState<string | null>(null);

  const [isChatBusy, setIsChatBusy] = useState(false);
  const [isDemoRunning, setIsDemoRunning] = useState(false);
  const [demoStepIndex, setDemoStepIndex] = useState(0);
  const [isTourRunning, setIsTourRunning] = useState(false);
  const [autoCohostEnabled, setAutoCohostEnabled] = useState(false);

  const [activityLog, setActivityLog] = useState<ActivityEntry[]>([]);
  const [localQuestionStats, setLocalQuestionStats] = useState<StatsRow[]>([]);
  const [sessionCounters, setSessionCounters] = useState({
    questions: 0,
    highlights: 0,
    blocked: 0,
    audioDescriptions: 0,
  });

  const sceneRef = useRef<SceneGraph>({
    viewBox: { x: 0, y: 0, width: 800, height: 800 },
    labels: [],
  });
  const rateLimiterRef = useRef(new ViewerRateLimiter(APP_CONFIG.security.viewerRateLimitMs));
  const tourCancelRef = useRef(false);
  const demoCancelRef = useRef(false);

  // Keep <html class="dark"> synced with settings.theme.
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  // Reset scroll to top when switching screens so headers never clip under sticky nav.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeScreen]);

  // Persist products to localStorage whenever edited.
  useEffect(() => {
    saveProducts(products);
  }, [products]);

  const activeProduct = useMemo(
    () => products.find((p) => p.id === activeProductId) ?? products[0],
    [products, activeProductId]
  );

  const activeSvg = useMemo(
    () => (activeProduct ? resolveProductSvg(activeProduct, activeLang) : ''),
    [activeProduct, activeLang]
  );

  /**
   * Prepend a new structured entry to the newest-first activity log.
   */
  const appendLog = useCallback((entry: Omit<ActivityEntry, 'id' | 'timestamp'>) => {
    setActivityLog((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: formatTimestamp(),
      },
      ...prev.slice(0, 99),
    ]);
  }, []);

  /**
   * Increment local fallback question stats for immediate dashboard visibility.
   */
  const recordLocalQuestionStat = useCallback((productId: string, label: string) => {
    const labelKey = label || 'General';
    setLocalQuestionStats((prev) => {
      const idx = prev.findIndex(
        (row) => row.product_id === productId && row.label === labelKey
      );
      if (idx === -1) {
        return [...prev, { product_id: productId, label: labelKey, n: 1 }];
      }
      const next = [...prev];
      next[idx] = { ...next[idx], n: next[idx].n + 1 };
      return next;
    });
  }, []);

  /**
   * Push the current or overridden overlay state to the local server (`POST /api/state`).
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
    }) => {
      const prod = overrides?.product ?? activeProduct;
      if (!prod) {
        return;
      }
      const nextLang = overrides?.lang ?? activeLang;
      const payload = {
        visible: overrides?.visible ?? overlayVisible,
        product: { name: prod.name, price: prod.price },
        svg: overrides?.svg ?? resolveProductSvg(prod, nextLang),
        highlight: overrides && 'highlight' in overrides ? overrides.highlight ?? null : activeHighlight,
        card: overrides && 'card' in overrides ? overrides.card ?? null : activeCard,
        askedBy: overrides && 'askedBy' in overrides ? overrides.askedBy ?? null : askedBy,
        lang: nextLang,
      };

      try {
        await pushOverlayState(settings.serverBaseUrl, payload);
      } catch {
        // Local OBS relay may be offline in standalone preview; UI state still updates cleanly.
      }
    },
    [
      activeProduct,
      activeLang,
      overlayVisible,
      activeHighlight,
      activeCard,
      askedBy,
      settings.serverBaseUrl,
    ]
  );

  const handleSceneReady = useCallback((scene: SceneGraph) => {
    sceneRef.current = scene;
  }, []);

  const handleSaveSettings = (next: CoHostSettings) => {
    logFunctionCall('App.handleSaveSettings', {
      serverBaseUrl: next.serverBaseUrl,
      theme: next.theme,
    });
    setSettings(next);
    saveSettings(next);
    appendLog({
      kind: 'info',
      message: `Settings saved · Local server: ${next.serverBaseUrl}`,
    });
  };

  const handleSelectProduct = useCallback(
    (productId: string) => {
      const nextProd = products.find((p) => p.id === productId);
      if (!nextProd) {
        return;
      }
      logFunctionCall('App.handleSelectProduct', { productId, name: nextProd.name });
      setActiveProductId(nextProd.id);
      setActiveHighlight(null);
      setActiveCard(null);
      setAskedBy(null);
      if (overlayVisible) {
        void syncOverlay({
          product: nextProd,
          svg: resolveProductSvg(nextProd, activeLang),
          highlight: null,
          card: null,
          askedBy: null,
        });
      }
      appendLog({
        kind: 'info',
        message: `Switched product to ${nextProd.name} (${nextProd.price}).`,
      });
    },
    [products, overlayVisible, activeLang, syncOverlay, appendLog]
  );

  const handleSelectLang = (nextLang: SupportedLang) => {
    logFunctionCall('App.handleSelectLang', { nextLang });
    setActiveLang(nextLang);
    setActiveHighlight(null);
    if (overlayVisible && activeProduct) {
      void syncOverlay({
        lang: nextLang,
        svg: resolveProductSvg(activeProduct, nextLang),
        highlight: null,
      });
    }
  };

  const handleShowOverlay = () => {
    if (!activeProduct) {
      return;
    }
    logFunctionCall('App.handleShowOverlay', { product: activeProduct.name });
    setOverlayVisible(true);
    void syncOverlay({ visible: true });
    appendLog({
      kind: 'info',
      message: `Overlay live: ${activeProduct.name} (${activeProduct.price}).`,
    });
  };

  const handleHideOverlay = () => {
    logFunctionCall('App.handleHideOverlay');
    setOverlayVisible(false);
    setActiveHighlight(null);
    void syncOverlay({ visible: false, highlight: null });
    appendLog({
      kind: 'info',
      message: 'Overlay hidden from OBS stream.',
    });
  };

  const handleHighlightPart = (label: SceneLabel | null) => {
    if (!activeProduct) {
      return;
    }
    logFunctionCall('App.handleHighlightPart', { label: label?.text ?? null });
    const nextHighlight = label ? label.text : null;
    setActiveHighlight(nextHighlight);
    setActiveCard(null);
    setAskedBy(null);

    if (label && !overlayVisible) {
      setOverlayVisible(true);
    }

    void syncOverlay({
      visible: label ? true : overlayVisible,
      highlight: nextHighlight,
      card: null,
      askedBy: null,
    });

    if (label) {
      setSessionCounters((c) => ({ ...c, highlights: c.highlights + 1 }));
      void recordEventWithFallback(settings.serverBaseUrl, {
        product_id: activeProduct.id,
        label_id: label.id,
        label: label.text,
        kind: 'highlight',
        language: activeLang,
      });
      appendLog({
        kind: 'highlight',
        label: label.text,
        message: `Highlighted "${label.text}" on ${activeProduct.name}.`,
      });
    }
  };

  /**
   * Process one viewer chat message end-to-end:
   * clean -> rate limit -> quickGuard -> Gemini GUARD -> buy/chatter/answer ->
   * optional Tavily web check -> OBS overlay push -> Gradium/Browser TTS -> ClickHouse event.
   */
  const handleSendMessage = useCallback(
    async (
      rawViewer: string,
      rawMessage: string,
      language: SupportedLang,
      options?: { bypassRateLimit?: boolean }
    ) => {
      if (!activeProduct) {
        return;
      }
      const viewer = cleanText(rawViewer, APP_CONFIG.security.maxViewerNameLength) || 'viewer';
      const message = cleanText(rawMessage, APP_CONFIG.security.maxMessageLength);
      if (!message) {
        return;
      }

      logFunctionCall('App.handleSendMessage', {
        viewer,
        language,
        messageLength: message.length,
        product: activeProduct.name,
      });

      // 1. Per-viewer rate limit (1 msg / 3s).
      if (!options?.bypassRateLimit) {
        const limit = rateLimiterRef.current.checkAndConsume(viewer);
        if (!limit.allowed) {
          appendLog({
            kind: 'error',
            viewer,
            language,
            message: `Rate limit: @${viewer} must wait ${(limit.retryAfterMs / 1000).toFixed(1)}s before sending another message.`,
          });
          return;
        }
      }

      setIsChatBusy(true);
      try {
        // 2. Fast deterministic guard before calling Gemini.
        const fastBlock = quickGuard(message);
        if (fastBlock) {
          setSessionCounters((c) => ({ ...c, blocked: c.blocked + 1 }));
          appendLog({
            kind: 'blocked',
            viewer,
            language,
            message: `"${message}"`,
            detail: `Blocked by fast security guard (${fastBlock}). Never answered.`,
          });
          void recordEventWithFallback(settings.serverBaseUrl, {
            product_id: activeProduct.id,
            kind: 'blocked',
            viewer,
            language,
            blocked: true,
          });
          return;
        }

        // 3. Gemini structured GUARD.
        const guard = await guardChatMessage({ viewer, message });
        if (guard.intent === 'attack' || !guard.safe) {
          setSessionCounters((c) => ({ ...c, blocked: c.blocked + 1 }));
          appendLog({
            kind: 'blocked',
            viewer,
            language,
            message: `"${message}"`,
            detail: `Blocked by Gemini guard: ${guard.reason}`,
          });
          void recordEventWithFallback(settings.serverBaseUrl, {
            product_id: activeProduct.id,
            kind: 'blocked',
            viewer,
            language,
            blocked: true,
          });
          return;
        }

        // 4. BUY intent -> plain-text buy link on screen (never clickable in overlay).
        if (guard.intent === 'buy') {
          const buyText = `${activeProduct.name} (${activeProduct.price}) — order at: ${activeProduct.buyLink}`;
          const nextCard: OverlayCardPayload = { text: buyText, source: null };
          setOverlayVisible(true);
          setActiveHighlight(null);
          setActiveCard(nextCard);
          setAskedBy(viewer);

          await syncOverlay({
            visible: true,
            highlight: null,
            card: nextCard,
            askedBy: viewer,
            lang: language,
          });

          const voice = await speakAndWait(settings.serverBaseUrl, buyText, language);
          appendLog({
            kind: 'buy',
            viewer,
            language,
            message: `"${message}"`,
            detail: buyText,
            voiceEngine: voice,
          });
          return;
        }

        // 5. CHATTER intent -> polite acknowledgment without highlighting.
        if (guard.intent === 'chatter') {
          appendLog({
            kind: 'info',
            viewer,
            language,
            message: `"${message}"`,
            detail: 'Casual viewer chatter noted.',
          });
          return;
        }

        // 6. QUESTION intent -> Gemini ANSWER using ONLY scene graph JSON + facts.
        const aiScene = sceneForAI(sceneRef.current);
        const answerRes = await answerViewerQuestion({
          productName: activeProduct.name,
          price: activeProduct.price,
          question: message,
          language,
          facts: activeProduct.facts,
          scene: aiScene,
        });

        let finalAnswer = answerRes.answer;
        let verifiedSource: string | null = null;

        // 7. Optional Tavily web fact-check when seller facts don't cover the question.
        if (answerRes.needsWebCheck) {
          try {
            const searchRes = await searchWebWithFallback(
              settings.serverBaseUrl,
              `${activeProduct.name} ${message}`
            );
            if (searchRes.results.length > 0) {
              const webRes = await synthesizeWebAnswer({
                productName: activeProduct.name,
                question: message,
                language,
                results: searchRes.results,
              });
              finalAnswer = webRes.answer;
              verifiedSource = webRes.sourceDomain;
            }
          } catch {
            // Keep Gemini's seller-safe answer if local Tavily server is unreachable.
          }
        }

        const matchedSceneLabel = answerRes.labelText
          ? sceneRef.current.labels.find(
              (l) => l.text.toLowerCase() === answerRes.labelText!.toLowerCase()
            )
          : undefined;

        const nextCard: OverlayCardPayload = {
          text: finalAnswer,
          source: verifiedSource,
        };

        setOverlayVisible(true);
        setActiveHighlight(answerRes.labelText);
        setActiveCard(nextCard);
        setAskedBy(viewer);

        await syncOverlay({
          visible: true,
          highlight: answerRes.labelText,
          card: nextCard,
          askedBy: viewer,
          lang: language,
        });

        setSessionCounters((c) => ({ ...c, questions: c.questions + 1 }));
        recordLocalQuestionStat(activeProduct.id, answerRes.labelText || 'General');

        void recordEventWithFallback(settings.serverBaseUrl, {
          product_id: activeProduct.id,
          label_id: matchedSceneLabel?.id ?? '',
          label: answerRes.labelText ?? '',
          kind: 'question',
          viewer,
          language,
          blocked: false,
        });

        const voice = await speakAndWait(settings.serverBaseUrl, finalAnswer, language);

        appendLog({
          kind: 'answer',
          viewer,
          language,
          label: answerRes.labelText,
          message: `"${message}"`,
          detail: finalAnswer,
          source: verifiedSource,
          voiceEngine: voice,
        });
      } catch (err) {
        appendLog({
          kind: 'error',
          viewer,
          language,
          message: `"${message}"`,
          detail: err instanceof Error ? err.message : 'Unable to process viewer message.',
        });
      } finally {
        setIsChatBusy(false);
      }
    },
    [
      activeProduct,
      settings.serverBaseUrl,
      syncOverlay,
      appendLog,
      recordLocalQuestionStat,
    ]
  );

  /**
   * Toggle the scripted 5-message Demo Chat sequence (1 message every 6 seconds).
   */
  const handleToggleDemoChat = async () => {
    if (isDemoRunning) {
      logFunctionCall('App.stopDemoChat');
      demoCancelRef.current = true;
      setIsDemoRunning(false);
      stopSpeaking();
      return;
    }

    logFunctionCall('App.startDemoChat');
    demoCancelRef.current = false;
    setIsDemoRunning(true);
    setOverlayVisible(true);
    void syncOverlay({ visible: true });

    const script = APP_CONFIG.demoChat.script;
    for (let i = 0; i < script.length; i += 1) {
      if (demoCancelRef.current) {
        break;
      }
      setDemoStepIndex(i);
      const item = script[i];
      await handleSendMessage(item.viewer, item.message, item.language, {
        bypassRateLimit: true,
      });

      if (i < script.length - 1 && !demoCancelRef.current) {
        await new Promise<void>((resolve) => {
          const start = Date.now();
          const check = window.setInterval(() => {
            if (demoCancelRef.current || Date.now() - start >= APP_CONFIG.demoChat.intervalMs) {
              window.clearInterval(check);
              resolve();
            }
          }, 200);
        });
      }
    }

    setIsDemoRunning(false);
  };

  /**
   * Start or stop the 30-second top-to-bottom Audio Description tour.
   */
  const handleToggleAudioDescription = async () => {
    if (!activeProduct) {
      return;
    }

    if (isTourRunning) {
      logFunctionCall('App.stopAudioDescription');
      tourCancelRef.current = true;
      stopSpeaking();
      setIsTourRunning(false);
      setActiveHighlight(null);
      void syncOverlay({ highlight: null });
      appendLog({ kind: 'tour', message: 'Audio description stopped.' });
      return;
    }

    const parts = getPartLabelsTopToBottom(sceneRef.current);
    if (parts.length === 0) {
      appendLog({
        kind: 'error',
        message: 'Load an F13 labelled drawing first to run Audio Description.',
      });
      return;
    }

    logFunctionCall('App.startAudioDescription', {
      product: activeProduct.name,
      partsCount: parts.length,
    });

    tourCancelRef.current = false;
    setIsTourRunning(true);
    setOverlayVisible(true);
    setSessionCounters((c) => ({ ...c, audioDescriptions: c.audioDescriptions + 1 }));

    void recordEventWithFallback(settings.serverBaseUrl, {
      product_id: activeProduct.id,
      kind: 'audio_description',
      language: activeLang,
    });

    appendLog({
      kind: 'tour',
      message: `Generating 30-second top-to-bottom audio description for ${activeProduct.name}…`,
    });

    try {
      const tour = await generateAudioDescriptionTour({
        productName: activeProduct.name,
        price: activeProduct.price,
        language: activeLang,
        facts: activeProduct.facts,
        scene: sceneForAI(sceneRef.current),
      });

      if (tourCancelRef.current) {
        return;
      }

      const introCard: OverlayCardPayload = { text: tour.intro, source: null };
      setActiveHighlight(null);
      setActiveCard(introCard);
      setAskedBy(null);
      await syncOverlay({
        visible: true,
        highlight: null,
        card: introCard,
        askedBy: null,
        lang: activeLang,
      });
      await speakAndWait(settings.serverBaseUrl, tour.intro, activeLang);

      for (const step of tour.steps) {
        if (tourCancelRef.current) {
          break;
        }
        const stepCard: OverlayCardPayload = { text: step.sentence, source: null };
        setActiveHighlight(step.labelText);
        setActiveCard(stepCard);
        await syncOverlay({
          visible: true,
          highlight: step.labelText,
          card: stepCard,
          askedBy: null,
          lang: activeLang,
        });
        const engine = await speakAndWait(settings.serverBaseUrl, step.sentence, activeLang);
        appendLog({
          kind: 'tour',
          label: step.labelText,
          message: step.sentence,
          voiceEngine: engine,
        });
      }

      if (!tourCancelRef.current) {
        setActiveHighlight(null);
        await syncOverlay({ highlight: null });
        appendLog({
          kind: 'tour',
          message: `Audio description complete (${tour.steps.length} parts described).`,
        });
      }
    } catch (err) {
      appendLog({
        kind: 'error',
        message:
          err instanceof Error
            ? `Audio description error: ${err.message}`
            : 'Audio description failed.',
      });
    } finally {
      setIsTourRunning(false);
    }
  };

  /**
   * Handle Auto Co-Host automatic product switch after 2 readings > 0.75.
   */
  const handleRecognizedProductSwitch = useCallback(
    (product: Product, confidence: number) => {
      logFunctionCall('App.handleRecognizedProductSwitch', {
        product: product.name,
        confidence,
      });
      setActiveProductId(product.id);
      setOverlayVisible(true);
      setActiveHighlight(null);
      setActiveCard(null);
      setAskedBy(null);
      void syncOverlay({
        visible: true,
        product,
        svg: resolveProductSvg(product, activeLang),
        highlight: null,
        card: null,
        askedBy: null,
      });
      appendLog({
        kind: 'auto',
        message: `Auto co-host switched overlay to ${product.name} (${Math.round(confidence * 100)}% confidence, 2/2 readings).`,
      });
    },
    [activeLang, syncOverlay, appendLog]
  );

  const handleUpdateProduct = (updated: Product) => {
    logFunctionCall('App.handleUpdateProduct', { productId: updated.id });
    setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleAddProduct = () => {
    logFunctionCall('App.handleAddProduct');
    const newId = `prod-${Date.now().toString(36)}`;
    const newProduct: Product = {
      id: newId,
      name: 'New product',
      price: '€49',
      buyLink: `shop.cohost.demo/${newId}`,
      facts: [
        'Primary material and build quality',
        'Key dimensions or capacity',
        'Included accessories in the box',
        'Warranty and care instructions',
        'Shipping timeframe',
      ],
      svgs: {},
    };
    setProducts((prev) => [...prev, newProduct]);
  };

  const handleResetCatalog = () => {
    logFunctionCall('App.handleResetCatalog');
    const seeded = createSeedProducts();
    setProducts(seeded);
    setActiveProductId(seeded[0].id);
    setActiveHighlight(null);
    setActiveCard(null);
    appendLog({ kind: 'info', message: 'Product catalog reset to the 3 seeded products.' });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <TopBar
        activeScreen={activeScreen}
        onSelectScreen={setActiveScreen}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
        {activeScreen === 'live' && activeProduct && (
          <LiveScreen
            products={products}
            activeProduct={activeProduct}
            activeLang={activeLang}
            activeSvg={activeSvg}
            overlayVisible={overlayVisible}
            activeHighlight={activeHighlight}
            activeCard={activeCard}
            askedBy={askedBy}
            isChatBusy={isChatBusy}
            isDemoRunning={isDemoRunning}
            demoStepIndex={demoStepIndex}
            isTourRunning={isTourRunning}
            autoCohostEnabled={autoCohostEnabled}
            activityLog={activityLog}
            onSelectProduct={handleSelectProduct}
            onSelectLang={handleSelectLang}
            onShowOverlay={handleShowOverlay}
            onHideOverlay={handleHideOverlay}
            onSceneReady={handleSceneReady}
            onHighlightPart={handleHighlightPart}
            onSendMessage={(v, m, l) => handleSendMessage(v, m, l)}
            onToggleDemoChat={() => void handleToggleDemoChat()}
            onToggleAudioDescription={() => void handleToggleAudioDescription()}
            onToggleAutoCohost={() => setAutoCohostEnabled((prev) => !prev)}
            onRecognizedProductSwitch={handleRecognizedProductSwitch}
            onClearLog={() => setActivityLog([])}
            onGoToProducts={() => setActiveScreen('products')}
          />
        )}

        {activeScreen === 'products' && (
          <ProductsScreen
            products={products}
            serverBaseUrl={settings.serverBaseUrl}
            onUpdateProduct={handleUpdateProduct}
            onAddProduct={handleAddProduct}
            onResetCatalog={handleResetCatalog}
            onGoLive={(productId, lang) => {
              setActiveProductId(productId);
              setActiveLang(lang);
              setActiveHighlight(null);
              setActiveCard(null);
              setActiveScreen('live');
            }}
          />
        )}

        {activeScreen === 'dashboard' && (
          <DashboardScreen
            serverBaseUrl={settings.serverBaseUrl}
            products={products}
            localQuestionStats={localQuestionStats}
            sessionCounters={sessionCounters}
          />
        )}

        {activeScreen === 'credits' && <CreditsScreen />}
      </main>

      <SettingsModal
        isOpen={isSettingsOpen}
        settings={settings}
        onClose={() => setIsSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  );
}
