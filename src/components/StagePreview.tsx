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
  Camera,
  CameraOff,
  CheckCircle2,
  Eye,
  EyeOff,
  GripHorizontal,
  Image as ImageIcon,
  Layers,
  Monitor,
  Move,
  Pin,
  Radio,
  RotateCcw,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Users,
  Volume2,
  X,
} from 'lucide-react';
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
  aspect: StageAspect;
  serverBaseUrl: string;
  localServerReachable: boolean;
  obsConnected: boolean;
  isSpeaking: boolean;
  movePartsMode: boolean;
  animateBuildKey: number;
  captureFrameRef: MutableRefObject<(() => string | null) | null>;
  onToggleAspect: (next: StageAspect) => void;
  onToggleMoveParts: () => void;
  onReplayAnimateBuild: () => void;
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
 * Render an animated studio video canvas when no physical camera is active
 * so sellers and judges can immediately see and test the 9:16 live stage.
 */
function drawDemoCameraFrame(
  canvas: HTMLCanvasElement,
  tick: number,
  productName: string
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0B1120');
  bg.addColorStop(0.55, '#131C31');
  bg.addColorStop(1, '#080C16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle studio rim light
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.34, 16, w * 0.5, h * 0.34, w * 0.65);
  glow.addColorStop(0, 'rgba(25, 227, 196, 0.16)');
  glow.addColorStop(1, 'rgba(7, 9, 14, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Studio tabletop horizon
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, h * 0.68, w, h * 0.32);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.68);
  ctx.lineTo(w, h * 0.68);
  ctx.stroke();

  // Gentle breathing product silhouette in upper-center camera frame
  const bob = Math.sin(tick * 0.05) * 4;
  const cx = w * 0.5;
  const cy = h * 0.34 + bob;
  const lower = productName.toLowerCase();

  ctx.save();
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';

  if (lower.includes('headphone') || lower.includes('audio')) {
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, 56, Math.PI, 0, false);
    ctx.stroke();
    ctx.strokeStyle = '#19E3C4';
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
    ctx.strokeStyle = '#19E3C4';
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
    ctx.strokeStyle = '#19E3C4';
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
  aspect,
  obsConnected,
  isSpeaking,
  movePartsMode,
  animateBuildKey,
  captureFrameRef,
  onToggleAspect,
  onToggleMoveParts,
  onReplayAnimateBuild,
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
  const onSceneGraphRef = useRef(onSceneGraphExtracted);
  const onTapLabelRef = useRef(onTapSvgLabel);

  const [cameraActive, setCameraActive] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [cameraLabel, setCameraLabel] = useState('Demo Studio Feed');
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Built-in OBS Browser Source preview toggle (always works via same-origin /obs/overlay).
  const [useBuiltInObsIframe, setUseBuiltInObsIframe] = useState(false);
  const [showOverlayChat, setShowOverlayChat] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [scene, setScene] = useState<SceneGraph | null>(null);
  const [movedPartsCount, setMovedPartsCount] = useState(0);
  const [photoBlendPct, setPhotoBlendPct] = useState(0);

  // Draggable overlay panel offset (moves the whole F13 panel over the video).
  const [panelOffset, setPanelOffset] = useState({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ dragging: false, startX: 0, startY: 0, originX: 0, originY: 0 });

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

  // Reset draggable offset when aspect switches.
  useEffect(() => {
    setPanelOffset({ x: 0, y: 0 });
  }, [aspect]);

  // Reset photo cross-fade when switching products.
  useEffect(() => {
    setPhotoBlendPct(0);
    setMovedPartsCount(0);
  }, [product.id]);

  // Live stream clock timer.
  useEffect(() => {
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Animate demo video canvas when physical camera is off.
  useEffect(() => {
    if (cameraActive) return;
    let tick = 0;
    const render = () => {
      if (demoCanvasRef.current) {
        drawDemoCameraFrame(demoCanvasRef.current, tick, product.name);
        tick += 1;
      }
    };
    render();
    const timer = window.setInterval(render, 90);
    return () => window.clearInterval(timer);
  }, [cameraActive, product.name]);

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

  // Pointer drag handlers for moving the whole F13 SVG overlay panel over the live video.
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
    const dx = Math.max(-90, Math.min(90, dragStateRef.current.originX + (e.clientX - dragStateRef.current.startX)));
    const dy = Math.max(-140, Math.min(90, dragStateRef.current.originY + (e.clientY - dragStateRef.current.startY)));
    setPanelOffset({ x: dx, y: dy });
  };

  const handleDragEnd = () => {
    dragStateRef.current.dragging = false;
  };

  const isVertical = aspect === 'vertical';
  const builtInObsIframeUrl = `/obs/overlay?layout=${aspect}&preview=1`;
  const fadingOverlayMessages = recentChat
    .filter((m) => m.status !== 'blocked' && m.status !== 'ignored')
    .slice(-4);
  const hasAlignedPhoto = Boolean(product.generatedPhotoDataUrl);

  return (
    <section
      aria-label="Live broadcast stage preview"
      data-testid="stage-preview"
      className="flex h-full min-h-0 w-full flex-col items-center justify-start gap-2.5"
    >
      {/* Daylight / Dark Stage Control Strip */}
      <div className="cohost-glass flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="stage-camera-toggle-btn"
            onClick={() => (cameraActive ? stopCamera() : void startCamera(selectedDeviceId || undefined))}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              cameraActive
                ? 'border border-teal-500/40 bg-teal-500/12 text-teal-700 dark:border-[#19E3C4]/40 dark:bg-[#19E3C4]/15 dark:text-[#19E3C4]'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            {cameraActive ? (
              <>
                <CameraOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Stop cam</span>
              </>
            ) : (
              <>
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Start cam</span>
              </>
            )}
          </button>

          {devices.length > 0 && cameraActive && (
            <select
              aria-label="Choose camera device"
              value={selectedDeviceId}
              onChange={(e) => {
                setSelectedDeviceId(e.target.value);
                void startCamera(e.target.value);
              }}
              className="min-h-[34px] max-w-[140px] truncate rounded-xl border border-slate-200 bg-white px-2 text-xs text-slate-800 dark:border-white/10 dark:bg-black/50 dark:text-slate-200"
            >
              {devices.map((d, idx) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          )}

          {/* Move SVG Parts toggle (Hotkey M) */}
          <button
            type="button"
            data-testid="toggle-move-parts-btn"
            aria-pressed={movePartsMode}
            title="Move individual SVG labels & vector parts (M)"
            onClick={onToggleMoveParts}
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              movePartsMode
                ? 'border-teal-600 bg-teal-600 text-white dark:border-[#19E3C4] dark:bg-[#19E3C4] dark:text-slate-950'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
            }`}
          >
            <Move className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{movePartsMode ? 'Moving Parts' : 'Move Parts'}</span>
          </button>

          {/* Animate Build replay button (Hotkey A) */}
          <button
            type="button"
            data-testid="animate-build-btn"
            title="Replay progressive F13 SVG stroke build animation (A)"
            onClick={onReplayAnimateBuild}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 whitespace-nowrap transition-colors hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
            <span>Animate</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Aspect Ratio Switch: 9:16 Vertical (1080x1920) vs 16:9 Landscape (1920x1080) */}
          <div
            role="group"
            aria-label="Stage aspect ratio"
            className="flex items-center rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 text-[11px] dark:border-white/10 dark:bg-black/40"
          >
            <button
              type="button"
              data-testid="aspect-vertical-btn"
              aria-pressed={isVertical}
              onClick={() => onToggleAspect('vertical')}
              className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2 font-semibold whitespace-nowrap cursor-pointer ${
                isVertical
                  ? 'bg-teal-600 text-white shadow-sm dark:bg-[#19E3C4] dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Smartphone className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>9:16</span>
            </button>
            <button
              type="button"
              data-testid="aspect-landscape-btn"
              aria-pressed={!isVertical}
              onClick={() => onToggleAspect('landscape')}
              className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2 font-semibold whitespace-nowrap cursor-pointer ${
                !isVertical
                  ? 'bg-teal-600 text-white shadow-sm dark:bg-[#19E3C4] dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Monitor className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>16:9</span>
            </button>
          </div>

          {/* Built-in OBS Browser Source live iframe toggle */}
          <button
            type="button"
            data-testid="toggle-obs-iframe-btn"
            aria-pressed={useBuiltInObsIframe}
            title="Preview the exact /obs/overlay OBS Browser Source page live"
            onClick={() => setUseBuiltInObsIframe((v) => !v)}
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
              useBuiltInObsIframe
                ? 'border-teal-500/50 bg-teal-500/12 text-teal-700 dark:border-[#19E3C4]/50 dark:bg-[#19E3C4]/15 dark:text-[#19E3C4]'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
            }`}
          >
            <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{useBuiltInObsIframe ? 'OBS Source' : 'Interactive SVG'}</span>
          </button>

          {/* OBS Relay / WebSocket Status Button */}
          <button
            type="button"
            data-testid="obs-status-pill"
            onClick={onOpenSetup}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              obsConnected
                ? 'border-teal-500/40 bg-teal-500/12 text-teal-700 dark:border-[#19E3C4]/40 dark:bg-[#19E3C4]/12 dark:text-[#19E3C4]'
                : 'border-teal-500/30 bg-teal-50/70 text-teal-800 hover:bg-teal-100/70 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                obsConnected ? 'bg-teal-500 dark:bg-[#19E3C4]' : 'bg-teal-500/80 dark:bg-[#19E3C4]/80'
              }`}
              aria-hidden="true"
            />
            <span>{obsConnected ? 'OBS: WS live' : 'OBS: relay ready'}</span>
          </button>
        </div>
      </div>

      {/* Live Video + Layered Overlay Viewport */}
      <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
        <div
          data-testid="stage-frame"
          data-aspect={aspect}
          className={`relative overflow-hidden rounded-2xl border border-slate-300/80 bg-slate-950 shadow-xl transition-all duration-200 dark:border-white/15 dark:bg-black dark:shadow-2xl ${
            isVertical
              ? 'mx-auto aspect-[9/16] w-full max-w-[360px] min-[1100px]:h-full min-[1100px]:max-h-[630px] min-[1100px]:w-auto'
              : 'aspect-[16/9] max-h-full w-full'
          }`}
        >
        {/* Layer 1: Camera Video (`object-fit: cover`) or Studio Demo Feed */}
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

        {/* Top Contrast Scrim + Live Status Bar */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/40 to-transparent px-3.5 pt-3 pb-6">
          <div className="pointer-events-auto flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#E11D48] px-2 py-0.5 text-[11px] font-extrabold tracking-wider text-white">
              <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>LIVE</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg bg-black/55 px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-white backdrop-blur-sm">
              <Users className="h-3 w-3 text-[#19E3C4]" aria-hidden="true" />
              <span>142</span>
            </span>
            <span className="rounded-lg bg-black/55 px-2 py-0.5 font-mono-tabular text-[11px] text-slate-200 backdrop-blur-sm">
              {formatLiveClock(elapsedSec)}
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            {isSpeaking && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#19E3C4] px-2 py-0.5 text-[11px] font-bold text-slate-950">
                <Volume2 className="h-3 w-3" aria-hidden="true" />
                <span>Gradium</span>
              </span>
            )}
            <button
              type="button"
              aria-label={showOverlayChat ? 'Hide chat on stage' : 'Show chat on stage'}
              onClick={() => setShowOverlayChat((v) => !v)}
              className="rounded-lg bg-black/55 px-2 py-0.5 text-[11px] font-medium text-slate-200 backdrop-blur-sm hover:bg-black/80 cursor-pointer"
            >
              {showOverlayChat ? 'Chat ON' : 'Chat OFF'}
            </button>
          </div>
        </div>

        {/* Built-in OBS Browser Source Iframe (1:1 with OBS Studio Browser Source) */}
        {useBuiltInObsIframe && (
          <iframe
            title="Live OBS Browser Source Overlay"
            src={builtInObsIframeUrl}
            data-testid="obs-overlay-iframe"
            className="pointer-events-none absolute inset-0 z-10 h-full w-full border-0 bg-transparent"
          />
        )}

        {/* Interactive Overlay Stack (Layers 2–5): F13 SVG + Spotlight + Answer Card + Pinned Chat */}
        {!useBuiltInObsIframe && overlayVisible && (
          <div
            data-testid="interactive-svg-overlay"
            style={{
              transform: `translate3d(${panelOffset.x}px, ${panelOffset.y}px, 0)`,
            }}
            className={`absolute z-10 flex flex-col gap-2 transition-opacity duration-200 ${
              isVertical
                ? 'left-1/2 bottom-[84px] w-[86%] -translate-x-1/2'
                : 'top-[54px] right-3 bottom-[78px] w-[38%] justify-end'
            }`}
          >
            {/* Layer 5: Pinned Chat Question Pill */}
            {pinnedChat && (
              <div className="cohost-stage-glass flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-white shadow-lg">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Pin className="h-3 w-3 shrink-0 text-[#19E3C4]" aria-hidden="true" />
                  <span className="font-bold text-[#19E3C4]">{pinnedChat.user}</span>
                  <span className="truncate text-slate-100">{pinnedChat.text}</span>
                </div>
                <button
                  type="button"
                  aria-label="Unpin chat message"
                  onClick={onClearPinnedChat}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Layer 4: Answer Card (<= 2 lines, above product panel) */}
            {activeCard && (
              <div
                data-testid="stage-answer-card"
                className="cohost-stage-glass px-3.5 py-2.5 text-white shadow-xl"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-semibold">
                  <span className="text-[#19E3C4]">Co-Host · AI</span>
                  {activeCard.source ? (
                    <span className="inline-flex items-center gap-1 text-[#FFB020]">
                      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>verified · {activeCard.source}</span>
                    </span>
                  ) : (
                    <span className="text-slate-400">seller info</span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-xs font-semibold leading-snug text-white">
                  {activeCard.a || activeCard.text}
                </p>
              </div>
            )}

            {/* Layer 2 & 3: Glass Product Panel + F13 Vector SVG + Movable Parts + Spotlight */}
            <div className="cohost-stage-glass relative overflow-hidden p-2.5 shadow-2xl">
              {/* Drag Handle + Move Mode / Reset Controls */}
              <div
                onPointerDown={handleDragStart}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                title="Drag bar to reposition the F13 panel over the video"
                className="mb-1.5 flex cursor-grab items-center justify-between gap-2 text-[10px] text-slate-300 active:cursor-grabbing"
              >
                <span className="inline-flex items-center gap-1 font-medium text-slate-200">
                  <GripHorizontal className="h-3.5 w-3.5 text-[#19E3C4]" aria-hidden="true" />
                  <span>
                    {movePartsMode
                      ? 'Drag any SVG label or part to move'
                      : 'F13 SVG · Tap any label to speak'}
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  {movedPartsCount > 0 && (
                    <button
                      type="button"
                      data-testid="reset-svg-parts-btn"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleResetSvgParts();
                      }}
                      className="inline-flex items-center gap-0.5 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-white/25 cursor-pointer"
                    >
                      <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>Reset ({movedPartsCount})</span>
                    </button>
                  )}
                  {highlightedLabel && !movePartsMode && (
                    <span className="font-semibold text-[#19E3C4]">{highlightedLabel.text}</span>
                  )}
                </div>
              </div>

              <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-white">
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
                        background: `radial-gradient(circle at ${highlightedLabel.anchor.x}% ${highlightedLabel.anchor.y}%, transparent 11%, rgba(7, 9, 14, 0.56) 27%)`,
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

              {/* Photo <-> Vector Cross-Fade Slider (shown when F13 photo: true generated an aligned PNG) */}
              {hasAlignedPhoto && (
                <div className="mt-2 flex items-center gap-2 px-1 text-[10px] text-slate-300">
                  <ImageIcon className="h-3 w-3 shrink-0 text-[#19E3C4]" aria-hidden="true" />
                  <span className="shrink-0 font-semibold">Vector</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={photoBlendPct}
                    aria-label="Cross-fade between F13 vector SVG and aligned photo"
                    onChange={(e) => setPhotoBlendPct(Number(e.target.value))}
                    className="h-1 flex-1 accent-[#19E3C4] cursor-pointer"
                  />
                  <span className="shrink-0 font-semibold">Photo</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Lower-Left Fading Live Chat Stream over Video */}
        {showOverlayChat && fadingOverlayMessages.length > 0 && (!overlayVisible || !isVertical) && (
          <div
            aria-hidden="true"
            className="cohost-chat-fade pointer-events-none absolute bottom-[82px] left-3 z-10 flex w-[68%] max-w-[260px] flex-col gap-1"
          >
            {fadingOverlayMessages.map((msg) => (
              <div
                key={msg.id}
                className="rounded-xl bg-black/55 px-2.5 py-1 text-[11px] leading-snug text-white backdrop-blur-sm"
              >
                <span className="mr-1.5 font-bold text-[#19E3C4]">{msg.user}</span>
                <span className="text-slate-100">{msg.text}</span>
              </div>
            ))}
          </div>
        )}

        {/* Camera Error Banner */}
        {cameraError && (
          <div className="absolute inset-x-3 top-14 z-20 rounded-xl bg-black/80 px-3 py-1.5 text-[11px] text-[#FFB020] backdrop-blur-sm">
            {cameraError}
          </div>
        )}

        {/* Bottom Scrim + Pinned Product Bar */}
        <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/70 to-transparent px-3 pt-5 pb-3">
          <div className="cohost-stage-glass flex items-center justify-between gap-2.5 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-white" title={product.name}>
                {product.name}
              </p>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                <span className="font-mono-tabular font-bold text-[#19E3C4]">{product.price}</span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="truncate text-slate-300">
                  {cameraActive ? cameraLabel : `${partLabels.length} parts`}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                data-testid="stage-buy-btn"
                onClick={onShowBuyLink}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/15 cursor-pointer"
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Buy</span>
              </button>

              <button
                type="button"
                data-testid="toggle-overlay-btn"
                aria-pressed={overlayVisible}
                onClick={overlayVisible ? onHideOverlay : onShowOverlay}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold whitespace-nowrap transition-colors cursor-pointer ${
                  overlayVisible
                    ? 'border border-[#19E3C4]/50 bg-[#19E3C4]/15 text-[#19E3C4] hover:bg-[#19E3C4]/25'
                    : 'bg-[#19E3C4] text-slate-950 hover:opacity-90'
                }`}
              >
                {overlayVisible ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Hide</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Show</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>
    </section>
  );
}
