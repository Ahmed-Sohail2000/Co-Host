/**
 * Stage Preview (Center Hero: 9:16 Vertical / 16:9 Landscape Live Video + OBS Overlay)
 *
 * Feature Overview:
 * Renders the vertical live-shopping / YouTube & Instagram Live stage hero
 * at 9:16 (1080x1920) with a one-click toggle to 16:9 (1920x1080):
 * - Daylight Light / Studio Dark control strip with camera picker, `9:16 | 16:9`
 *   aspect toggle, **Move Parts (`M`)** toggle for dragging individual SVG parts
 *   and `<text>` callouts, **Animate Build (`A`)** replay button, **Built-in OBS
 *   Browser Source** live iframe toggle, and **OBS Setup** status button.
 * - Video Layer: Real `<video>` (`getUserMedia`, `object-fit: cover`) or live
 *   studio demo canvas so hosts can test video + overlay even without a webcam.
 * - Built-in OBS Browser Source `<iframe>`: Previews `/obs/overlay?layout=...`
 *   directly over the video 1:1 with OBS Studio's Browser Source renderer.
 * - Interactive F13 Overlay Layers:
 *   1. Camera video (`object-fit: cover`)
 *   2. Glass **Product Panel** holding the sanitized F13 SVG with progressive
 *      stroke draw-on animation (`Animate Build`), pointer-draggable panel
 *      repositioning, interactive **Move Parts** drag-and-drop for individual
 *      SVG labels & vector groups, and a **Photo ↔ Vector cross-fade slider**
 *      when F13 `photo: true` output is available.
 *   3. **Spotlight**: Dimming mask + pulsing electric teal `#19E3C4` ring at the
 *      exact part `anchor` + bold teal SVG `<text>` label.
 *   4. **Answer Card** + **Pinned Chat** + **Pinned Product Bar**.
 *
 * Use Cases:
 * - Giving sellers a 1:1 vertical/landscape broadcast monitor on desktop & mobile.
 * - Dragging SVG labels/parts directly into ideal composition before broadcasting.
 * - Replaying animated SVG vector builds on demand with hotkey `A`.
 */

import {
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripHorizontal,
  Image as ImageIcon,
  MessageSquare,
  MessageSquareOff,
  Minus,
  Moon,
  Pin,
  Plus,
  Radio,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Sun,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { StageDashboardHeader } from './StageDashboardHeader';
import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { APP_CONFIG } from '../config/appConfig';
import {
  extractSceneGraphFromSvg,
  getPartLabelsTopToBottom,
} from '../services/sceneGraphBuilder';
import {
  findMovableSvgTarget,
  formatTranslateOffset,
  parseTranslateOffset,
  readSvgViewBox,
  resetSvgPartOffsets,
  screenDeltaToSvgDelta,
} from '../services/svgPartInteraction';
import { sanitizeSvgToElement } from '../services/svgSanitizer';
import type {
  LiveChatMessage,
  OverlayCardPayload,
  OverlayPinnedChat,
  OverlayViewConfig,
  OverlayViewMode,
  Product,
  SceneGraph,
  SceneLabel,
  StageAspect,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface StagePreviewProps {
  product: Product;
  svgMarkup: string;
  overlayVisible: boolean;
  activeHighlight: string | null;
  activeCard: OverlayCardPayload | null;
  pinnedChat: OverlayPinnedChat | null;
  recentChat: LiveChatMessage[];
  theme: 'light' | 'dark';
  aspect: StageAspect;
  serverBaseUrl: string;
  localServerReachable: boolean;
  obsConnected: boolean;
  isSpeaking: boolean;
  movePartsMode: boolean;
  animateBuildKey: number;
  overlayView: OverlayViewConfig;
  activePartnerTag: string | null;
  captureFrameRef: MutableRefObject<(() => string | null) | null>;
  onToggleAspect: (next: StageAspect) => void;
  onToggleMoveParts: () => void;
  onReplayAnimateBuild: () => void;
  onUpdateOverlayView: (patch: Partial<OverlayViewConfig>) => void;
  onResetOverlayView: () => void;
  onShowOverlay: () => void;
  onHideOverlay: () => void;
  onShowBuyLink: () => void;
  onClearPinnedChat: () => void;
  onSceneGraphExtracted: (graph: SceneGraph | null) => void;
  onTapSvgLabel: (label: SceneLabel) => void;
  onOpenSetup: () => void;
  onCameraStateChange: (active: boolean, label: string) => void;
}

/**
 * Render an animated studio video canvas when no physical camera is active,
 * adapting seamlessly between Daylight Light Mode and Studio Dark Mode.
 */
function drawDemoCameraFrame(
  canvas: HTMLCanvasElement,
  tick: number,
  productName: string,
  isDark: boolean
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  if (isDark) {
    bg.addColorStop(0, '#090E1A');
    bg.addColorStop(0.55, '#111A2E');
    bg.addColorStop(1, '#070A12');
  } else {
    bg.addColorStop(0, '#F5F7FB');
    bg.addColorStop(0.55, '#E9EEF5');
    bg.addColorStop(1, '#DFE7F1');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle studio rim light
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.24, 16, w * 0.5, h * 0.24, w * 0.65);
  if (isDark) {
    glow.addColorStop(0, 'rgba(25, 227, 196, 0.14)');
    glow.addColorStop(1, 'rgba(7, 9, 14, 0)');
  } else {
    glow.addColorStop(0, 'rgba(13, 148, 136, 0.12)');
    glow.addColorStop(1, 'rgba(245, 247, 251, 0)');
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Studio tabletop horizon
  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.52)';
  ctx.fillRect(0, h * 0.68, w, h * 0.32);
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.68);
  ctx.lineTo(w, h * 0.68);
  ctx.stroke();

  // Gentle breathing product silhouette in upper-center camera frame
  const bob = Math.sin(tick * 0.05) * 3;
  const cx = w * 0.5;
  const cy = h * 0.22 + bob;
  const lower = (productName || '').toLowerCase();

  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(241, 245, 249, 0.85)' : 'rgba(30, 41, 59, 0.72)';
  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.82)';

  if (lower.includes('headphone') || lower.includes('audio')) {
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, 56, Math.PI, 0, false);
    ctx.stroke();
    ctx.strokeStyle = isDark ? '#19E3C4' : '#0D9488';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(cx - 72, cy - 6, 28, 54, 12);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(cx + 44, cy - 6, 28, 54, 12);
    ctx.fill();
    ctx.stroke();
  } else if (lower.includes('espresso') || lower.includes('coffee')) {
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(cx - 56, cy - 58, 112, 122, 16);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = isDark ? '#19E3C4' : '#0D9488';
    ctx.beginPath();
    ctx.arc(cx, cy - 20, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(cx - 34, cy + 28, 68, 22, 8);
    ctx.stroke();
  } else {
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(cx - 54, cy - 52, 108, 124, 24);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = isDark ? '#19E3C4' : '#0D9488';
    ctx.beginPath();
    ctx.arc(cx, cy - 52, 22, Math.PI, 0, false);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(cx - 32, cy + 12, 64, 42, 10);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Format elapsed live seconds as `MM:SS`.
 */
function formatLiveClock(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

/**
 * Render the interactive vertical/landscape Broadcast Stage Preview.
 *
 * @param props - Active product, SVG, overlay state, camera hooks, and handlers.
 * @returns Stage Preview component.
 */
export function StagePreview({
  product,
  svgMarkup,
  overlayVisible,
  activeHighlight,
  activeCard,
  pinnedChat,
  recentChat,
  theme,
  aspect,
  obsConnected,
  isSpeaking,
  movePartsMode,
  animateBuildKey,
  overlayView,
  activePartnerTag,
  captureFrameRef,
  onToggleAspect,
  onToggleMoveParts,
  onReplayAnimateBuild,
  onUpdateOverlayView,
  onResetOverlayView,
  onShowOverlay,
  onHideOverlay,
  onShowBuyLink,
  onClearPinnedChat,
  onSceneGraphExtracted,
  onTapSvgLabel,
  onOpenSetup,
  onCameraStateChange,
}: StagePreviewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const stageFrameRef = useRef<HTMLDivElement | null>(null);
  const onSceneGraphRef = useRef(onSceneGraphExtracted);
  const onTapLabelRef = useRef(onTapSvgLabel);

  const [cameraActive, setCameraActive] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [cameraLabel, setCameraLabel] = useState('Demo Studio Feed');
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Built-in OBS Browser Source preview toggle & live broadcast HUD controls.
  const [useBuiltInObsIframe, setUseBuiltInObsIframe] = useState(false);
  const [isBroadcastLive, setIsBroadcastLive] = useState(true);
  const [obsAlignedNotice, setObsAlignedNotice] = useState(false);
  const [viewerCount, setViewerCount] = useState(142);
  const [showOverlayChat, setShowOverlayChat] = useState(true);
  const [showProductDetails, setShowProductDetails] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [scene, setScene] = useState<SceneGraph | null>(null);
  const [movedPartsCount, setMovedPartsCount] = useState(0);
  const [photoBlendPct, setPhotoBlendPct] = useState(0);

  // Portable & resizable F13 SVG overlay state (offset + width % scale).
  const [panelOffset, setPanelOffset] = useState({ x: 0, y: 0 });
  const [panelScalePct, setPanelScalePct] = useState(84);
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ dragging: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const resizeStateRef = useRef<{
    resizing: boolean;
    startX: number;
    startY: number;
    originPct: number;
  }>({ resizing: false, startX: 0, startY: 0, originPct: 84 });

  // Active SVG part drag session when `movePartsMode` is enabled.
  const partDragRef = useRef<{
    target: SVGElement | null;
    svgRoot: SVGSVGElement | null;
    startClientX: number;
    startClientY: number;
    originOffset: { x: number; y: number };
    pointerId: number;
  }>({
    target: null,
    svgRoot: null,
    startClientX: 0,
    startClientY: 0,
    originOffset: { x: 0, y: 0 },
    pointerId: -1,
  });

  useEffect(() => {
    onSceneGraphRef.current = onSceneGraphExtracted;
    onTapLabelRef.current = onTapSvgLabel;
  }, [onSceneGraphExtracted, onTapSvgLabel]);

  // Reset portable position and default scale when aspect switches.
  useEffect(() => {
    setPanelOffset({ x: 0, y: 0 });
    setPanelScalePct(aspect === 'vertical' ? 84 : 42);
  }, [aspect]);

  // Keep panelScalePct synchronized when hotkeys or floating toolbar change overlayView.scale.
  useEffect(() => {
    const base = aspect === 'vertical' ? 84 : 42;
    const minPct = aspect === 'vertical' ? 44 : 24;
    const maxPct = aspect === 'vertical' ? 96 : 68;
    const derived = Math.round(Math.max(minPct, Math.min(maxPct, base * overlayView.scale)));
    setPanelScalePct(derived);
  }, [overlayView.scale, aspect]);

  // Keep panelOffset synchronized when arrow hotkeys nudge overlayView.x / overlayView.y.
  useEffect(() => {
    if (typeof overlayView.x === 'number' || typeof overlayView.y === 'number') {
      const dx = typeof overlayView.x === 'number' ? Math.round((overlayView.x - 50) * 2.6) : 0;
      const dy = typeof overlayView.y === 'number' ? Math.round((overlayView.y - 50) * 3.2) : 0;
      setPanelOffset({ x: Math.max(-140, Math.min(140, dx)), y: Math.max(-240, Math.min(120, dy)) });
    }
  }, [overlayView.x, overlayView.y]);

  // Reset photo cross-fade when switching products.
  useEffect(() => {
    setPhotoBlendPct(0);
    setMovedPartsCount(0);
  }, [product.id]);

  // Live stream clock timer & subtle realistic audience fluctuation when LIVE.
  useEffect(() => {
    if (!isBroadcastLive) return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => {
        const next = s + 1;
        if (next % 6 === 0) {
          setViewerCount((v) => Math.max(12, v + (next % 12 === 0 ? 1 : -1)));
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isBroadcastLive]);

  const isDarkStage = theme === 'dark';

  // Animate demo video canvas when physical camera is off (matches Light / Dark mode).
  useEffect(() => {
    if (cameraActive) return;
    let tick = 0;
    const render = () => {
      if (demoCanvasRef.current) {
        drawDemoCameraFrame(demoCanvasRef.current, tick, product.name, isDarkStage);
        tick += 1;
      }
    };
    render();
    const timer = window.setInterval(render, 90);
    return () => window.clearInterval(timer);
  }, [cameraActive, product.name, isDarkStage]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraLabel('Demo Studio Feed');
    onCameraStateChange(false, 'Demo Studio Feed');
  }, [onCameraStateChange]);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      logFunctionCall('StagePreview.startCamera', { hasDeviceId: Boolean(deviceId) });
      setCameraError(null);
      stopCamera();

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Browser camera API unavailable; showing studio demo feed.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1080 } }
            : { width: { ideal: 1080 }, facingMode: 'environment' },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraActive(true);

        const all = await navigator.mediaDevices.enumerateDevices();
        const cams = all.filter((d) => d.kind === 'videoinput');
        setDevices(cams);

        const obsCam = cams.find((c) => APP_CONFIG.autoCohost.preferredCameraPattern.test(c.label));
        const activeCam =
          cams.find((c) => c.deviceId === deviceId) || obsCam || cams[0];
        const label = activeCam?.label || 'Webcam';
        if (!deviceId && activeCam) {
          setSelectedDeviceId(activeCam.deviceId);
        }
        setCameraLabel(label);
        onCameraStateChange(true, label);
      } catch (err) {
        setCameraError(
          err instanceof Error ? `${err.message} — using demo feed.` : 'Camera permission denied.'
        );
        setCameraActive(false);
        onCameraStateChange(false, 'Demo Studio Feed');
      }
    },
    [stopCamera, onCameraStateChange]
  );

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Expose 768x768 JPEG (quality 0.7) frame capture to Gemini Camera Co-Host.
  useEffect(() => {
    captureFrameRef.current = () => {
      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement('canvas');
      }
      const canvas = captureCanvasRef.current;
      const targetSize = APP_CONFIG.autoCohost.captureWidth;
      canvas.width = targetSize;
      canvas.height = targetSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      if (cameraActive && videoRef.current && videoRef.current.readyState >= 2) {
        const vw = videoRef.current.videoWidth || targetSize;
        const vh = videoRef.current.videoHeight || targetSize;
        const side = Math.min(vw, vh);
        const sx = (vw - side) / 2;
        const sy = (vh - side) / 2;
        ctx.drawImage(videoRef.current, sx, sy, side, side, 0, 0, targetSize, targetSize);
        return canvas.toDataURL('image/jpeg', APP_CONFIG.autoCohost.captureQuality);
      }

      if (demoCanvasRef.current) {
        ctx.drawImage(demoCanvasRef.current, 0, 0, targetSize, targetSize);
        return canvas.toDataURL('image/jpeg', APP_CONFIG.autoCohost.captureQuality);
      }
      return null;
    };
    return () => {
      captureFrameRef.current = null;
    };
  }, [cameraActive, captureFrameRef]);

  // Mount sanitized F13 SVG into stage overlay & extract deterministic scene graph.
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    host.replaceChildren();

    if (!svgMarkup.trim()) {
      setScene(null);
      onSceneGraphRef.current(null);
      return;
    }

    const svgEl = sanitizeSvgToElement(svgMarkup);
    if (!svgEl) {
      setScene(null);
      onSceneGraphRef.current(null);
      return;
    }

    svgEl.style.width = '100%';
    svgEl.style.height = '100%';
    svgEl.style.display = 'block';

    // Apply staggered draw-in + stroke build animation to vector parts.
    const animatedParts = svgEl.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon, text');
    animatedParts.forEach((node, idx) => {
      node.classList.add('cohost-svg-part-enter');
      (node as SVGElement).style.animationDelay = `${Math.min(idx, 22) * 35}ms`;
    });

    if (animateBuildKey > 0) {
      svgEl.classList.add('cohost-svg-animate-build');
    }

    host.appendChild(svgEl);

    const frameId = window.requestAnimationFrame(() => {
      const extracted = extractSceneGraphFromSvg(svgEl);
      setScene(extracted);
      onSceneGraphRef.current(extracted);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [svgMarkup, overlayVisible, useBuiltInObsIframe, animateBuildKey]);

  const partLabels = useMemo(() => (scene ? getPartLabelsTopToBottom(scene) : []), [scene]);

  const highlightedLabel: SceneLabel | null = useMemo(() => {
    if (!activeHighlight || !scene) return null;
    const needle = activeHighlight.trim().toLowerCase();
    return scene.labels.find((l) => l.text.trim().toLowerCase() === needle) ?? null;
  }, [scene, activeHighlight]);

  // Bind direct clicks on every SVG <text> label to trigger spotlight + Gradium voice (when not moving parts).
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    const textEls = Array.from(host.querySelectorAll('text'));
    const cleanups: Array<() => void> = [];

    textEls.forEach((el) => {
      el.classList.remove('cohost-svg-highlight');
      el.style.cursor = movePartsMode ? 'grab' : 'pointer';
    });

    if (!movePartsMode) {
      for (const label of partLabels) {
        for (const idx of label.textElementIndices) {
          const node = textEls[idx];
          if (!node) continue;
          const handler = (ev: Event) => {
            ev.stopPropagation();
            logFunctionCall('StagePreview.svgLabelTap', { label: label.text });
            onTapLabelRef.current(label);
          };
          node.addEventListener('click', handler);
          cleanups.push(() => node.removeEventListener('click', handler));
        }
      }
    }

    if (highlightedLabel) {
      highlightedLabel.textElementIndices.forEach((idx) => {
        const node = textEls[idx];
        if (node) node.classList.add('cohost-svg-highlight');
      });
    }

    return () => cleanups.forEach((fn) => fn());
  }, [partLabels, highlightedLabel, svgMarkup, overlayVisible, useBuiltInObsIframe, movePartsMode]);

  // Interactive Movable SVG Parts pointer handlers (active when `movePartsMode` is true).
  const handleSvgPartPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!movePartsMode) return;
    const host = svgHostRef.current;
    const svgRoot = host?.querySelector('svg');
    if (!svgRoot) return;
    const movable = findMovableSvgTarget(e.target, svgRoot);
    if (!movable) return;

    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!movable.hasAttribute('data-cohost-moved')) {
      movable.setAttribute(
        'data-cohost-orig-transform',
        movable.getAttribute('transform') ?? ''
      );
    }
    movable.classList.add('cohost-svg-dragging');
    const originOffset = parseTranslateOffset(movable.getAttribute('transform'));
    partDragRef.current = {
      target: movable,
      svgRoot,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originOffset,
      pointerId: e.pointerId,
    };
  };

  const handleSvgPartPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = partDragRef.current;
    if (!active.target || !active.svgRoot) return;
    const rect = active.svgRoot.getBoundingClientRect();
    const viewBox = readSvgViewBox(active.svgRoot);
    const delta = screenDeltaToSvgDelta(
      e.clientX - active.startClientX,
      e.clientY - active.startClientY,
      rect,
      viewBox
    );
    const nextX = active.originOffset.x + delta.x;
    const nextY = active.originOffset.y + delta.y;
    active.target.setAttribute(
      'transform',
      formatTranslateOffset(active.target.getAttribute('transform'), { x: nextX, y: nextY })
    );
    active.target.setAttribute('data-cohost-moved', 'true');
  };

  const handleSvgPartPointerUp = () => {
    const active = partDragRef.current;
    if (!active.target || !active.svgRoot) return;
    active.target.classList.remove('cohost-svg-dragging');
    const movedNodes = active.svgRoot.querySelectorAll('[data-cohost-moved="true"]');
    setMovedPartsCount(movedNodes.length);
    const extracted = extractSceneGraphFromSvg(active.svgRoot);
    setScene(extracted);
    onSceneGraphRef.current(extracted);
    partDragRef.current = {
      target: null,
      svgRoot: null,
      startClientX: 0,
      startClientY: 0,
      originOffset: { x: 0, y: 0 },
      pointerId: -1,
    };
  };

  const handleResetSvgParts = () => {
    const svgRoot = svgHostRef.current?.querySelector('svg');
    if (!svgRoot) return;
    resetSvgPartOffsets(svgRoot);
    setMovedPartsCount(0);
    const extracted = extractSceneGraphFromSvg(svgRoot);
    setScene(extracted);
    onSceneGraphRef.current(extracted);
  };

  // Pointer drag handlers for moving the portable F13 SVG overlay anywhere inside the stage.
  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: panelOffset.x,
      originY: panelOffset.y,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.dragging) return;
    const dx = Math.max(-140, Math.min(140, dragStateRef.current.originX + (e.clientX - dragStateRef.current.startX)));
    const dy = Math.max(-240, Math.min(120, dragStateRef.current.originY + (e.clientY - dragStateRef.current.startY)));
    setPanelOffset({ x: dx, y: dy });
  };

  const handleDragEnd = () => {
    dragStateRef.current.dragging = false;
  };

  const isVertical = aspect === 'vertical';

  // Pointer resize handlers for making the F13 SVG panel bigger or smaller by dragging its corner.
  const handleResizeStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeStateRef.current = {
      resizing: true,
      startX: e.clientX,
      startY: e.clientY,
      originPct: panelScalePct,
    };
  };

  const handleResizeMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!resizeStateRef.current.resizing) return;
    const frameW = stageFrameRef.current?.getBoundingClientRect().width || 350;
    const deltaPx = (e.clientX - resizeStateRef.current.startX) + (e.clientY - resizeStateRef.current.startY) * 0.5;
    const deltaPct = (deltaPx / frameW) * 100;
    const minPct = isVertical ? 44 : 24;
    const maxPct = isVertical ? 96 : 68;
    const nextPct = Math.round(Math.max(minPct, Math.min(maxPct, resizeStateRef.current.originPct + deltaPct)));
    setPanelScalePct(nextPct);
  };

  const handleResizeEnd = () => {
    resizeStateRef.current.resizing = false;
  };

  const handleStepResize = (delta: number) => {
    const minPct = isVertical ? 44 : 24;
    const maxPct = isVertical ? 96 : 68;
    const base = isVertical ? 84 : 42;
    const nextPct = Math.max(minPct, Math.min(maxPct, panelScalePct + delta));
    setPanelScalePct(nextPct);
    const nextScale = Number(Math.max(0.4, Math.min(1.8, nextPct / base)).toFixed(2));
    onUpdateOverlayView({ scale: nextScale });
  };

  const handleResetOverlayLayout = () => {
    setPanelOffset({ x: 0, y: 0 });
    setPanelScalePct(isVertical ? 84 : 42);
    onResetOverlayView();
    if (movedPartsCount > 0) {
      handleResetSvgParts();
    }
  };

  // Toggle LIVE broadcast state and align immediately with OBS overlay relay.
  const handleToggleBroadcastLive = () => {
    const nextLive = !isBroadcastLive;
    logFunctionCall('StagePreview.toggleBroadcastLive', { nextLive, obsConnected });
    setIsBroadcastLive(nextLive);
    if (nextLive) {
      onShowOverlay();
      setObsAlignedNotice(true);
      window.setTimeout(() => setObsAlignedNotice(false), 2600);
    }
  };

  const defaultScalePct = isVertical ? 84 : 42;
  const isPanelCustomized =
    panelOffset.x !== 0 ||
    panelOffset.y !== 0 ||
    panelScalePct !== defaultScalePct ||
    movedPartsCount > 0 ||
    overlayView.mode !== 'flat' ||
    overlayView.rx !== 0 ||
    overlayView.ry !== 0;
  const builtInObsIframeUrl = `/obs/overlay?layout=${aspect}&preview=1`;
  const fadingOverlayMessages = recentChat
    .filter((m) => m.status !== 'blocked' && m.status !== 'ignored')
    .slice(-4);
  const hasAlignedPhoto = Boolean(product?.generatedPhotoDataUrl);
  const primaryDescription = Array.isArray(product?.facts) ? (product.facts[0] ?? '') : '';

  // Color-friendly theme-adaptive HUD glass tokens inside the stage monitor.
  const stageHudGlass = isDarkStage
    ? 'border border-white/12 bg-[#12151C]/82 text-[#F4F6FA] backdrop-blur-md shadow-lg'
    : 'border border-slate-200/95 bg-white/90 text-[#12151C] backdrop-blur-md shadow-sm';
  const stagePillSurface = isDarkStage
    ? 'border border-white/10 bg-[#0B0D12]/72 text-[#F4F6FA] backdrop-blur-md'
    : 'border border-slate-200/90 bg-white/90 text-[#12151C] backdrop-blur-md shadow-xs';
  const cardIsDark = overlayView.theme === 'dark';
  const is3DActive = overlayView.mode === 'tilt' || overlayView.mode === 'explode';
  const cardTransform3D = is3DActive
    ? `perspective(1100px) rotateX(${overlayView.rx}deg) rotateY(${overlayView.ry}deg)`
    : undefined;

  return (
    <section
      aria-label="Live broadcast stage preview"
      data-testid="stage-preview"
      className="flex h-full min-h-0 w-full flex-col items-center justify-start gap-2.5"
    >
      {/* Focused Web Dashboard Header: Platform Description, Hero Account Sign-In & Broadcast Controls */}
      <StageDashboardHeader
        cameraActive={cameraActive}
        devices={devices}
        selectedDeviceId={selectedDeviceId}
        movePartsMode={movePartsMode}
        aspect={aspect}
        useBuiltInObsIframe={useBuiltInObsIframe}
        obsConnected={obsConnected}
        onToggleCamera={() => (cameraActive ? stopCamera() : void startCamera(selectedDeviceId || undefined))}
        onSelectCameraDevice={(deviceId) => {
          setSelectedDeviceId(deviceId);
          void startCamera(deviceId);
        }}
        onToggleMoveParts={onToggleMoveParts}
        onReplayAnimateBuild={onReplayAnimateBuild}
        onToggleAspect={onToggleAspect}
        onToggleObsIframe={() => setUseBuiltInObsIframe((v) => !v)}
        onOpenSetup={onOpenSetup}
      />

      {/* Live Video + Layered Overlay Viewport (Focused Element) */}
      <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
        <div
          ref={stageFrameRef}
          data-testid="stage-frame"
          data-aspect={aspect}
          data-theme={theme}
          className={`relative overflow-hidden rounded-2xl border transition-all duration-200 ${
            isDarkStage
              ? 'border-white/14 bg-[#070B12] shadow-2xl'
              : 'border-slate-200/95 bg-[#F2F5FA] shadow-[0_12px_36px_-16px_rgba(15,23,42,0.18)]'
          } ${
            isVertical
              ? 'mx-auto aspect-[9/16] w-full max-w-[360px] min-[1100px]:h-full min-[1100px]:max-h-[630px] min-[1100px]:w-auto'
              : 'aspect-[16/9] max-h-full w-full'
          }`}
        >
          {/* Layer 1: Camera Video (`object-fit: cover`) or Theme-Adaptive Studio Feed */}
          <video
            ref={videoRef}
            muted
            playsInline
            className={`absolute inset-0 h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
          />
          {!cameraActive && (
            <canvas
              ref={demoCanvasRef}
              width={isVertical ? 540 : 960}
              height={isVertical ? 960 : 540}
              data-testid="stage-demo-canvas"
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}

          {/* Top Broadcast HUD: Interactive LIVE Button (OBS Align), Viewer Count, Timer & Chat Toggle */}
          <div
            className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-1.5 px-3 pt-3 pb-5 ${
              isDarkStage
                ? 'bg-gradient-to-b from-black/70 via-black/25 to-transparent'
                : 'bg-gradient-to-b from-white/75 via-white/25 to-transparent'
            }`}
          >
            <div className="pointer-events-auto flex items-center gap-1.5">
              {/* Interactive LIVE Button — aligns & publishes overlay live via OBS */}
              <button
                type="button"
                data-testid="stage-go-live-btn"
                aria-pressed={isBroadcastLive}
                title={
                  isBroadcastLive
                    ? 'Broadcasting live & aligned with OBS overlay (click to pause)'
                    : 'Click to align with OBS and go live'
                }
                onClick={handleToggleBroadcastLive}
                className={`inline-flex min-h-[28px] items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-bold tracking-wide transition-all cursor-pointer ${
                  isBroadcastLive
                    ? 'bg-[#E11D48] text-white shadow-sm shadow-rose-600/30 hover:bg-[#BE123C]'
                    : isDarkStage
                      ? 'border border-white/15 bg-black/60 text-slate-200 hover:bg-white/15'
                      : 'border border-slate-300 bg-white/95 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isBroadcastLive ? 'animate-pulse bg-white' : 'bg-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{isBroadcastLive ? 'LIVE' : 'Go Live'}</span>
              </button>

              {/* Live Viewer Count */}
              <span
                data-testid="stage-viewer-count"
                aria-label={`${viewerCount} live viewers`}
                className={`inline-flex min-h-[28px] items-center gap-1 rounded-xl px-2 font-mono-tabular text-[11px] font-semibold ${stagePillSurface}`}
              >
                <Users
                  className={`h-3 w-3 shrink-0 ${isDarkStage ? 'text-[#19E3C4]' : 'text-teal-600'}`}
                  aria-hidden="true"
                />
                <span>{viewerCount}</span>
              </span>

              {/* Running Broadcast Timer */}
              <span
                data-testid="stage-live-timer"
                aria-label="Live broadcast duration"
                className={`inline-flex min-h-[28px] items-center rounded-xl px-2 font-mono-tabular text-[11px] font-medium ${stagePillSurface}`}
              >
                {formatLiveClock(elapsedSec)}
              </span>
            </div>

            <div className="pointer-events-auto flex items-center gap-1.5">
              {isSpeaking && (
                <span
                  className={`inline-flex min-h-[28px] items-center gap-1 rounded-xl px-2 text-[11px] font-bold ${
                    isDarkStage ? 'bg-[#19E3C4] text-slate-950' : 'bg-teal-600 text-white'
                  }`}
                >
                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                  <span>Voice</span>
                </span>
              )}

              {/* Interactive Chat ON / OFF Toggle */}
              <button
                type="button"
                data-testid="stage-chat-toggle-btn"
                aria-pressed={showOverlayChat}
                aria-label={showOverlayChat ? 'Turn stage chat off' : 'Turn stage chat on'}
                onClick={() => setShowOverlayChat((v) => !v)}
                className={`inline-flex min-h-[28px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold transition-all cursor-pointer ${
                  showOverlayChat
                    ? isDarkStage
                      ? 'border border-[#19E3C4]/40 bg-[#19E3C4]/18 text-[#19E3C4] hover:bg-[#19E3C4]/25'
                      : 'border border-teal-500/40 bg-teal-600 text-white shadow-xs hover:bg-teal-700'
                    : stagePillSurface
                }`}
              >
                {showOverlayChat ? (
                  <MessageSquare className="h-3 w-3 shrink-0" aria-hidden="true" />
                ) : (
                  <MessageSquareOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                <span>{showOverlayChat ? 'Chat' : 'Chat off'}</span>
              </button>
            </div>
          </div>

          {/* OBS Live Alignment Confirmation Toast Pill */}
          {obsAlignedNotice && (
            <div
              data-testid="obs-aligned-pill"
              className="cohost-panel-enter pointer-events-none absolute top-12 left-1/2 z-30 -translate-x-1/2 rounded-full bg-teal-600 px-3 py-1 font-mono-tabular text-[10px] font-semibold text-white shadow-md dark:bg-[#19E3C4] dark:text-[#0B0D12]"
            >
              {obsConnected ? 'Aligned with OBS WebSocket · Live' : 'Aligned with OBS Relay · Live'}
            </div>
          )}

          {/* 2-second Partner Action Micro-Tag ("Powered by F13 / Gemini / Gradium / Tavily / ClickHouse") */}
          {activePartnerTag && !obsAlignedNotice && (
            <div
              data-testid="partner-micro-tag"
              className="cohost-panel-enter pointer-events-none absolute top-12 left-1/2 z-30 -translate-x-1/2 rounded-full border border-[#19E3C4]/35 bg-[#12151C]/90 px-2.5 py-1 font-mono-tabular text-[10px] font-semibold text-[#19E3C4] shadow-md backdrop-blur-md"
            >
              Powered by {activePartnerTag}
            </div>
          )}

          {/* Built-in OBS Browser Source Iframe (1:1 with OBS Studio Browser Source) */}
          {useBuiltInObsIframe && (
            <iframe
              title="Live OBS Browser Source Overlay"
              src={builtInObsIframeUrl}
              data-testid="obs-overlay-iframe"
              className="pointer-events-none absolute inset-0 z-10 h-full w-full border-0 bg-transparent"
            />
          )}

          {/* Portable, Resizable & 3D-Interactive F13 SVG Overlay Stack */}
          {!useBuiltInObsIframe && overlayVisible && (
            <div
              data-testid="interactive-svg-overlay"
              data-scale-pct={panelScalePct}
              data-view-mode={overlayView.mode}
              data-card-theme={overlayView.theme}
              style={{
                width: `${panelScalePct}%`,
                transform: isVertical
                  ? `translate3d(calc(-50% + ${panelOffset.x}px), ${panelOffset.y}px, 0)`
                  : `translate3d(${panelOffset.x}px, ${panelOffset.y}px, 0)`,
              }}
              className={`absolute z-10 flex flex-col gap-2 transition-opacity duration-200 ${
                isVertical
                  ? showProductDetails
                    ? 'left-1/2 bottom-[88px]'
                    : 'left-1/2 bottom-[54px]'
                  : showProductDetails
                    ? 'top-[54px] right-3 bottom-[84px] justify-end'
                    : 'top-[54px] right-3 bottom-[48px] justify-end'
              }`}
            >
              {/* Layer 5: Pinned Chat Question Pill */}
              {pinnedChat && (
                <div className={`flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs ${stageHudGlass}`}>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Pin
                      className={`h-3 w-3 shrink-0 ${isDarkStage ? 'text-[#19E3C4]' : 'text-teal-600'}`}
                      aria-hidden="true"
                    />
                    <span className={`font-bold ${isDarkStage ? 'text-[#19E3C4]' : 'text-teal-700'}`}>
                      {pinnedChat.user}
                    </span>
                    <span className="truncate">{pinnedChat.text}</span>
                  </div>
                  <button
                    type="button"
                    aria-label="Unpin chat message"
                    onClick={onClearPinnedChat}
                    className="opacity-65 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* Layer 4: Answer Card (<= 2 lines, above product panel; Indigo seller info / Amber verified) */}
              {activeCard && (
                <div
                  data-testid="stage-answer-card"
                  className={`rounded-xl px-3.5 py-2.5 ${stageHudGlass}`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold">
                    <span className={isDarkStage ? 'text-[#19E3C4]' : 'text-teal-700'}>
                      Co-Host · AI
                    </span>
                    {activeCard.source ? (
                      <span
                        className={`inline-flex items-center gap-1 ${
                          isDarkStage ? 'text-[#FFB020]' : 'text-amber-700'
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>verified · {activeCard.source}</span>
                      </span>
                    ) : (
                      <span className={isDarkStage ? 'text-[#8F9BFF]' : 'text-[#5B6CFF]'}>
                        seller info
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs font-semibold leading-snug">
                    {activeCard.a || activeCard.text}
                  </p>
                </div>
              )}

              {/* Layer 2 & 3: Portable + Resizable + 3D Flat/Tilt/Explode F13 Vector Card */}
              <div
                data-testid="f13-svg-card"
                style={cardTransform3D ? { transform: cardTransform3D } : undefined}
                className={`cohost-3d-stage relative overflow-hidden rounded-2xl p-2 transition-transform duration-300 ${
                  overlayView.mode === 'explode' ? 'cohost-3d-explode' : ''
                } ${
                  cardIsDark
                    ? 'border border-white/14 bg-[#12151C]/90 text-[#F4F6FA] backdrop-blur-md shadow-2xl'
                    : 'border border-slate-200/95 bg-white/95 text-[#12151C] backdrop-blur-md shadow-lg'
                }`}
              >
                {/* Minimal Drag Handle + Resize (- / %) / + Controls */}
                <div
                  onPointerDown={handleDragStart}
                  onPointerMove={handleDragMove}
                  onPointerUp={handleDragEnd}
                  title="Drag to move the F13 SVG anywhere on stage"
                  className="mb-1.5 flex cursor-grab items-center justify-between gap-1.5 px-0.5 text-[10px] active:cursor-grabbing"
                >
                  <span className="inline-flex min-w-0 items-center gap-1 font-semibold">
                    <GripHorizontal
                      className={`h-3.5 w-3.5 shrink-0 ${cardIsDark ? 'text-[#19E3C4]' : 'text-teal-600'}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {movePartsMode
                        ? 'Drag SVG parts'
                        : overlayView.mode === 'flat'
                          ? 'F13 Vector'
                          : `F13 · ${overlayView.mode === 'explode' ? '3D Explode' : '3D Tilt'}`}
                    </span>
                  </span>

                  <div
                    className="flex shrink-0 items-center gap-1"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      data-testid="svg-resize-smaller-btn"
                      aria-label="Make F13 SVG smaller"
                      title="Smaller"
                      onClick={() => handleStepResize(-8)}
                      className={`flex h-5 w-5 items-center justify-center rounded-md transition-colors cursor-pointer ${
                        isDarkStage
                          ? 'bg-white/10 text-slate-200 hover:bg-white/20'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <Minus className="h-2.5 w-2.5" aria-hidden="true" />
                    </button>
                    <span
                      data-testid="svg-size-readout"
                      className="min-w-[28px] text-center font-mono-tabular text-[10px] font-semibold opacity-80"
                    >
                      {panelScalePct}%
                    </span>
                    <button
                      type="button"
                      data-testid="svg-resize-larger-btn"
                      aria-label="Make F13 SVG larger"
                      title="Larger"
                      onClick={() => handleStepResize(8)}
                      className={`flex h-5 w-5 items-center justify-center rounded-md transition-colors cursor-pointer ${
                        isDarkStage
                          ? 'bg-white/10 text-slate-200 hover:bg-white/20'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                    </button>

                    {isPanelCustomized && (
                      <button
                        type="button"
                        data-testid="reset-svg-parts-btn"
                        aria-label="Reset F13 SVG position and size"
                        title="Reset size & position"
                        onClick={handleResetOverlayLayout}
                        className={`flex h-5 items-center gap-0.5 rounded-md px-1.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                          isDarkStage
                            ? 'bg-white/12 text-white hover:bg-white/22'
                            : 'bg-slate-200/80 text-slate-800 hover:bg-slate-300/80'
                        }`}
                      >
                        <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className={`relative aspect-square w-full overflow-hidden rounded-xl border ${
                    cardIsDark
                      ? 'border-white/10 bg-[#F8FAFC]'
                      : 'border-slate-200/80 bg-white'
                  }`}
                >
                  {/* Optional 1:1 Aligned F13 Photo Layer (when photo: true was generated) */}
                  {hasAlignedPhoto && product.generatedPhotoDataUrl && (
                    <img
                      src={product.generatedPhotoDataUrl}
                      alt={`${product.name} aligned photo reference`}
                      style={{ opacity: photoBlendPct / 100 }}
                      className="pointer-events-none absolute inset-0 h-full w-full object-contain transition-opacity duration-150"
                    />
                  )}

                  {svgMarkup ? (
                    <div
                      ref={svgHostRef}
                      data-testid="stage-svg-host"
                      onPointerDown={handleSvgPartPointerDown}
                      onPointerMove={handleSvgPartPointerMove}
                      onPointerUp={handleSvgPartPointerUp}
                      onPointerCancel={handleSvgPartPointerUp}
                      style={{ opacity: hasAlignedPhoto ? Math.max(0.15, 1 - photoBlendPct / 120) : 1 }}
                      className={`relative h-full w-full ${
                        movePartsMode ? 'cohost-svg-move-mode select-none touch-none' : ''
                      }`}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center p-4 text-center text-xs text-slate-500">
                      No F13 diagram yet. Generate one in Products or + Add product.
                    </div>
                  )}

                  {/* Layer 3: Spotlight Dimming Mask & Electric Teal Pulsing Ring */}
                  {highlightedLabel && !movePartsMode && (
                    <>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                        style={{
                          background: `radial-gradient(circle at ${highlightedLabel.anchor.x}% ${highlightedLabel.anchor.y}%, transparent 11%, rgba(7, 9, 14, 0.52) 27%)`,
                        }}
                      />
                      <div
                        aria-hidden="true"
                        data-testid="spotlight-ring"
                        className="cohost-spotlight-ring pointer-events-none absolute h-11 w-11 rounded-full border-[3px] border-[#19E3C4] shadow-[0_0_24px_rgba(25,227,196,0.75)]"
                        style={{
                          left: `${highlightedLabel.anchor.x}%`,
                          top: `${highlightedLabel.anchor.y}%`,
                        }}
                      />
                    </>
                  )}
                </div>

                {/* Photo <-> Vector Cross-Fade Slider (when photo: true generated an aligned PNG) */}
                {hasAlignedPhoto && (
                  <div className="mt-2 flex items-center gap-2 px-1 text-[10px] opacity-85">
                    <ImageIcon
                      className={`h-3 w-3 shrink-0 ${isDarkStage ? 'text-[#19E3C4]' : 'text-teal-600'}`}
                      aria-hidden="true"
                    />
                    <span className="shrink-0 font-semibold">Vector</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={photoBlendPct}
                      aria-label="Cross-fade between F13 vector SVG and aligned photo"
                      onChange={(e) => setPhotoBlendPct(Number(e.target.value))}
                      className="h-1 flex-1 accent-teal-600 dark:accent-[#19E3C4] cursor-pointer"
                    />
                    <span className="shrink-0 font-semibold">Photo</span>
                  </div>
                )}

                {/* Corner Drag-to-Resize Handle */}
                <button
                  type="button"
                  data-testid="svg-resize-handle"
                  aria-label="Drag corner to resize F13 SVG"
                  title="Drag to resize F13 SVG"
                  onPointerDown={handleResizeStart}
                  onPointerMove={handleResizeMove}
                  onPointerUp={handleResizeEnd}
                  onPointerCancel={handleResizeEnd}
                  className="absolute right-1 bottom-1 z-20 flex h-5 w-5 cursor-nwse-resize items-end justify-end rounded-md p-0.5 opacity-60 transition-opacity hover:opacity-100"
                >
                  <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true">
                    <path
                      d="M3 11L11 3M7 11L11 7"
                      stroke={isDarkStage ? '#19E3C4' : '#0D9488'}
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            </div>
          )}

          {/* Lower-Left Fading Live Chat Stream over Video (Controlled by Chat Toggle) */}
          {showOverlayChat && fadingOverlayMessages.length > 0 && (!overlayVisible || !isVertical) && (
            <div
              aria-hidden="true"
              className="cohost-chat-fade pointer-events-none absolute bottom-[84px] left-3 z-10 flex w-[68%] max-w-[260px] flex-col gap-1"
            >
              {fadingOverlayMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-xl px-2.5 py-1 text-[11px] leading-snug ${stagePillSurface}`}
                >
                  <span
                    className={`mr-1.5 font-bold ${isDarkStage ? 'text-[#19E3C4]' : 'text-teal-700'}`}
                  >
                    {msg.user}
                  </span>
                  <span>{msg.text}</span>
                </div>
              ))}
            </div>
          )}

          {/* Camera Error Banner */}
          {cameraError && (
            <div className="absolute inset-x-3 top-14 z-20 rounded-xl bg-slate-900/88 px-3 py-1.5 text-[11px] text-[#FFB020] backdrop-blur-sm">
              {cameraError}
            </div>
          )}

          {/* Bottom Pinned Product Details & Description (Collapsible / Hideable) */}
          <div
            className={`absolute inset-x-0 bottom-0 z-20 px-3 pt-4 pb-3 ${
              showProductDetails
                ? isDarkStage
                  ? 'bg-gradient-to-t from-black/80 via-black/35 to-transparent'
                  : 'bg-gradient-to-t from-white/85 via-white/35 to-transparent'
                : 'pointer-events-none'
            }`}
          >
            {showProductDetails ? (
              <div
                data-testid="stage-product-details-card"
                className={`rounded-2xl px-3 py-2 transition-all duration-200 ${stageHudGlass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate font-display text-xs font-bold" title={product.name}>
                        {product.name}
                      </p>
                      <span
                        className={`shrink-0 font-mono-tabular text-[11px] font-bold ${
                          isDarkStage ? 'text-[#19E3C4]' : 'text-teal-700'
                        }`}
                      >
                        {product.price}
                      </span>
                    </div>
                    {primaryDescription && (
                      <p
                        data-testid="stage-product-description"
                        className={`mt-0.5 truncate text-[10px] ${
                          isDarkStage ? 'text-slate-300' : 'text-slate-600'
                        }`}
                        title={primaryDescription}
                      >
                        {primaryDescription}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      data-testid="toggle-product-details-btn"
                      aria-label="Hide product details and description"
                      title="Hide product details & description"
                      onClick={() => setShowProductDetails(false)}
                      className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                        isDarkStage
                          ? 'border-white/12 bg-white/8 text-slate-300 hover:bg-white/15 hover:text-white'
                          : 'border-slate-200 bg-slate-100/90 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                      }`}
                    >
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      data-testid="stage-buy-btn"
                      onClick={onShowBuyLink}
                      className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                        isDarkStage
                          ? 'border-white/15 bg-white/10 text-white hover:bg-white/18'
                          : 'border-slate-200 bg-slate-100 text-slate-800 hover:bg-slate-200'
                      }`}
                    >
                      <ShoppingBag className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Buy</span>
                    </button>

                    <button
                      type="button"
                      data-testid="toggle-overlay-btn"
                      aria-pressed={overlayVisible}
                      onClick={overlayVisible ? onHideOverlay : onShowOverlay}
                      className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2 text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                        overlayVisible
                          ? isDarkStage
                            ? 'border border-[#19E3C4]/45 bg-[#19E3C4]/15 text-[#19E3C4] hover:bg-[#19E3C4]/25'
                            : 'border border-teal-500/40 bg-teal-50 text-teal-800 hover:bg-teal-100'
                          : isDarkStage
                            ? 'bg-[#19E3C4] text-slate-950 hover:opacity-90'
                            : 'bg-teal-600 text-white hover:bg-teal-700'
                      }`}
                    >
                      {overlayVisible ? (
                        <>
                          <EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Hide</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Show</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* Collapsed Compact Pill when Product Details & Description are Hidden */
              <div className="pointer-events-auto flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="toggle-product-details-btn"
                  aria-label="Show product details and description"
                  onClick={() => setShowProductDetails(true)}
                  className={`inline-flex min-h-[30px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold transition-all cursor-pointer ${stagePillSurface}`}
                >
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Show details</span>
                </button>

                <button
                  type="button"
                  data-testid="toggle-overlay-btn"
                  aria-pressed={overlayVisible}
                  onClick={overlayVisible ? onHideOverlay : onShowOverlay}
                  className={`inline-flex min-h-[30px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
                    overlayVisible
                      ? stagePillSurface
                      : isDarkStage
                        ? 'bg-[#19E3C4] text-slate-950'
                        : 'bg-teal-600 text-white'
                  }`}
                >
                  {overlayVisible ? (
                    <>
                      <EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Hide SVG</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Show SVG</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Floating Stage View Toolbar (3D Flat/Tilt/Explode, Resize, Build, Card Theme, Reset, Hide) */}
      <div
        data-testid="stage-view-toolbar"
        className="cohost-glass flex w-full flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5"
      >
        {/* 3-Way 3D Mode Switcher (Hotkey 3) */}
        <div
          role="group"
          aria-label="Overlay 3D view mode"
          className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-100/90 p-0.5 text-[11px] dark:border-white/10 dark:bg-[#0B0D12]"
        >
          {(
            [
              { id: 'flat', label: 'Flat' },
              { id: 'tilt', label: 'Tilt' },
              { id: 'explode', label: 'Explode' },
            ] as Array<{ id: OverlayViewMode; label: string }>
          ).map((item) => {
            const active = overlayView.mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`view-mode-${item.id}`}
                aria-pressed={active}
                onClick={() =>
                  onUpdateOverlayView({
                    mode: item.id,
                    rx: item.id === 'flat' ? 0 : overlayView.rx || 10,
                    ry: item.id === 'flat' ? 0 : overlayView.ry || -12,
                  })
                }
                className={`inline-flex min-h-[26px] items-center gap-1 rounded-md px-2 font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-600 text-white shadow-xs dark:bg-[#19E3C4] dark:text-[#0B0D12]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-[#9AA3B2] dark:hover:text-white'
                }`}
              >
                {item.id === 'explode' && <Box className="h-3 w-3 shrink-0" aria-hidden="true" />}
                <span>{item.label}</span>
              </button>
            );
          })}
          <span className="cohost-kbd ml-1 mr-0.5">3</span>
        </div>

        {/* Scale, Replay Build, Card Theme, Reset, Show/Hide */}
        <div className="flex flex-wrap items-center gap-1">
          <div className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-50/90 px-1 py-0.5 dark:border-white/10 dark:bg-[#0B0D12]">
            <button
              type="button"
              aria-label="Scale overlay down"
              title="Smaller (-)"
              onClick={() => handleStepResize(-8)}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
            >
              <Minus className="h-3 w-3" aria-hidden="true" />
            </button>
            <span className="min-w-[34px] text-center font-mono-tabular text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              {Math.round(overlayView.scale * 100)}%
            </span>
            <button
              type="button"
              aria-label="Scale overlay up"
              title="Larger (+)"
              onClick={() => handleStepResize(8)}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            data-testid="toolbar-replay-build-btn"
            title="Replay animated SVG stroke build (B)"
            onClick={onReplayAnimateBuild}
            className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200/90 bg-slate-50/90 px-2 text-[11px] font-semibold text-slate-700 hover:border-teal-400 hover:text-teal-700 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:border-[#19E3C4]/50 cursor-pointer"
          >
            <Sparkles className="h-3 w-3 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
            <span>Build</span>
            <span className="cohost-kbd">B</span>
          </button>

          <button
            type="button"
            data-testid="toolbar-card-theme-btn"
            title="Toggle overlay card light or dark theme (T)"
            onClick={() =>
              onUpdateOverlayView({
                theme: overlayView.theme === 'dark' ? 'light' : 'dark',
              })
            }
            className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200/90 bg-slate-50/90 px-2 text-[11px] font-semibold text-slate-700 hover:border-teal-400 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:border-[#19E3C4]/50 cursor-pointer"
          >
            {overlayView.theme === 'dark' ? (
              <Moon className="h-3 w-3 text-[#19E3C4]" aria-hidden="true" />
            ) : (
              <Sun className="h-3 w-3 text-amber-500" aria-hidden="true" />
            )}
            <span>Card</span>
            <span className="cohost-kbd">T</span>
          </button>

          {isPanelCustomized && (
            <button
              type="button"
              data-testid="toolbar-reset-view-btn"
              title="Reset overlay position, scale and 3D tilt (R)"
              onClick={handleResetOverlayLayout}
              className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200/90 bg-slate-50/90 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:bg-white/10 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span className="cohost-kbd">R</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
