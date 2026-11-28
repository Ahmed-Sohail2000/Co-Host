/**
 * Stage Preview (Center Hero: 9:16 Vertical / 16:9 Landscape Live Video + OBS Overlay)
 *
 * Feature Overview:
 * Renders the vertical live-shopping / YouTube & Instagram Live stage hero
 * at 9:16 (1080x1920) with a one-click toggle to 16:9 (1920x1080):
 * - Top Live Status HUD: LIVE badge, viewer counter, running stream timer,
 *   camera source picker (OBS Virtual Camera / webcam / Demo Studio feed),
 *   `9:16 | 16:9` aspect switcher, and `OBS: connected / not connected` button.
 * - Video Layer: Real `<video>` (`getUserMedia`, `object-fit: cover`) or live
 *   studio demo canvas so hosts can test video + overlay even without a webcam.
 * - Real OBS Overlay `<iframe>`: When the local server is connected, renders
 *   `${SERVER}/web/overlay.html?api=${SERVER}` directly over the video 1:1 with
 *   OBS (plus a toggle to switch to the Interactive F13 SVG Overlay layer so
 *   hosts can drag/reposition the F13 SVG panel or tap SVG labels directly).
 * - Interactive F13 Overlay Layers (bottom to top):
 *   1. Camera video (`object-fit: cover`)
 *   2. Glass **Product Panel** holding the sanitized F13 SVG (lower-middle 86%
 *      wide in 9:16, right 38% wide in 16:9, staggered 40ms part draw-in,
 *      pointer-draggable position handle for mobile & web framing)
 *   3. **Spotlight**: Dimming mask + pulsing electric teal `#19E3C4` ring at the
 *      exact part `anchor` + bold teal SVG `<text>` label
 *   4. **Answer Card**: Above the product panel (<= 2 lines, `seller info` or
 *      amber `#FFB020` `verified · source` badge + `Co-Host · AI` tag)
 *   5. **Pinned Chat Message** pill + fading lower-left Live Chat overlay
 *   6. **Pinned Product Bar** anchored at the bottom with big **Show / Hide**
 *      and **Buy** CTA.
 *
 * Use Cases:
 * - Giving sellers a 1:1 vertical/landscape broadcast monitor on desktop & mobile.
 * - Providing live 768x768 JPEG frames (<= 1 FPS) to Gemini Camera Co-Host.
 */

import {
  Camera,
  CameraOff,
  CheckCircle2,
  Eye,
  EyeOff,
  GripHorizontal,
  Layers,
  Monitor,
  Pin,
  Radio,
  ShoppingBag,
  Smartphone,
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
  captureFrameRef: MutableRefObject<(() => string | null) | null>;
  onToggleAspect: (next: StageAspect) => void;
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
 * Render an animated dark studio video canvas when no physical camera is active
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
  bg.addColorStop(0, '#090D16');
  bg.addColorStop(0.55, '#111827');
  bg.addColorStop(1, '#07090E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle studio rim light
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.34, 16, w * 0.5, h * 0.34, w * 0.65);
  glow.addColorStop(0, 'rgba(25, 227, 196, 0.14)');
  glow.addColorStop(1, 'rgba(7, 9, 14, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Subtle studio tabletop horizon
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, h * 0.68, w, h * 0.32);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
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
    // Leather backpack silhouette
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
  serverBaseUrl,
  localServerReachable,
  obsConnected,
  isSpeaking,
  captureFrameRef,
  onToggleAspect,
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

  // Use real OBS iframe when local server is reachable, with toggle to interactive draggable SVG.
  const [useRealObsIframe, setUseRealObsIframe] = useState(false);
  const [showOverlayChat, setShowOverlayChat] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [scene, setScene] = useState<SceneGraph | null>(null);

  // Draggable overlay panel offset (allows seller to reposition F13 SVG over video on web/mobile).
  const [panelOffset, setPanelOffset] = useState({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ dragging: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  useEffect(() => {
    onSceneGraphRef.current = onSceneGraphExtracted;
    onTapLabelRef.current = onTapSvgLabel;
  }, [onSceneGraphExtracted, onTapSvgLabel]);

  // Auto-enable real OBS iframe view only when local server is reachable (still toggleable!).
  useEffect(() => {
    if (!localServerReachable && useRealObsIframe) {
      setUseRealObsIframe(false);
    }
  }, [localServerReachable, useRealObsIframe]);

  // Reset draggable offset when aspect switches.
  useEffect(() => {
    setPanelOffset({ x: 0, y: 0 });
  }, [aspect]);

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

    // Apply staggered 40ms draw-in animation to vector parts.
    const animatedParts = svgEl.querySelectorAll('path, rect, circle, ellipse, line, polyline, text');
    animatedParts.forEach((node, idx) => {
      node.classList.add('cohost-svg-part-enter');
      (node as SVGElement).style.animationDelay = `${Math.min(idx, 18) * 40}ms`;
    });

    host.appendChild(svgEl);

    const frameId = window.requestAnimationFrame(() => {
      const extracted = extractSceneGraphFromSvg(svgEl);
      setScene(extracted);
      onSceneGraphRef.current(extracted);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [svgMarkup, overlayVisible, useRealObsIframe]);

  const partLabels = useMemo(() => (scene ? getPartLabelsTopToBottom(scene) : []), [scene]);

  const highlightedLabel: SceneLabel | null = useMemo(() => {
    if (!activeHighlight || !scene) return null;
    const needle = activeHighlight.trim().toLowerCase();
    return scene.labels.find((l) => l.text.trim().toLowerCase() === needle) ?? null;
  }, [scene, activeHighlight]);

  // Bind direct clicks on every SVG <text> label to trigger spotlight + Gradium voice.
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    const textEls = Array.from(host.querySelectorAll('text'));
    const cleanups: Array<() => void> = [];

    textEls.forEach((el) => {
      el.classList.remove('cohost-svg-highlight');
      el.style.cursor = 'pointer';
    });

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

    if (highlightedLabel) {
      highlightedLabel.textElementIndices.forEach((idx) => {
        const node = textEls[idx];
        if (node) node.classList.add('cohost-svg-highlight');
      });
    }

    return () => cleanups.forEach((fn) => fn());
  }, [partLabels, highlightedLabel, svgMarkup, overlayVisible, useRealObsIframe]);

  // Pointer drag handlers for moving the interactive F13 SVG overlay over the live video.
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

  const cleanBase = serverBaseUrl.replace(/\/+$/, '');
  const obsIframeUrl = `${cleanBase}/web/overlay.html?api=${encodeURIComponent(cleanBase)}`;
  const isVertical = aspect === 'vertical';
  const fadingOverlayMessages = recentChat.filter((m) => m.status !== 'blocked' && m.status !== 'ignored').slice(-4);

  return (
    <section
      aria-label="Live broadcast stage preview"
      data-testid="stage-preview"
      className="flex flex-col items-center justify-start gap-3"
    >
      {/* Stage Control Strip */}
      <div className="cohost-glass flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="stage-camera-toggle-btn"
            onClick={() => (cameraActive ? stopCamera() : void startCamera(selectedDeviceId || undefined))}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              cameraActive
                ? 'bg-[#19E3C4]/15 text-[#19E3C4] border border-[#19E3C4]/40'
                : 'border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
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
              className="min-h-[34px] max-w-[140px] truncate rounded-xl border border-white/10 bg-black/50 px-2 text-xs text-slate-200"
            >
              {devices.map((d, idx) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Aspect Ratio Switch: 9:16 Vertical (1080x1920) vs 16:9 Landscape (1920x1080) */}
          <div
            role="group"
            aria-label="Stage aspect ratio"
            className="flex items-center rounded-xl border border-white/10 bg-black/40 p-0.5 text-[11px]"
          >
            <button
              type="button"
              data-testid="aspect-vertical-btn"
              aria-pressed={isVertical}
              onClick={() => onToggleAspect('vertical')}
              className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2 font-semibold whitespace-nowrap cursor-pointer ${
                isVertical ? 'bg-[#19E3C4] text-slate-950' : 'text-slate-400 hover:text-white'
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
                !isVertical ? 'bg-[#19E3C4] text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Monitor className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>16:9</span>
            </button>
          </div>

          {localServerReachable && (
            <button
              type="button"
              data-testid="toggle-obs-iframe-btn"
              aria-pressed={useRealObsIframe}
              onClick={() => setUseRealObsIframe((v) => !v)}
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                useRealObsIframe
                  ? 'border-[#19E3C4]/50 bg-[#19E3C4]/15 text-[#19E3C4]'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{useRealObsIframe ? 'OBS iframe' : 'Interactive SVG'}</span>
            </button>
          )}

          {/* OBS Connection Status Button */}
          <button
            type="button"
            data-testid="obs-status-pill"
            onClick={onOpenSetup}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              obsConnected || localServerReachable
                ? 'border-[#19E3C4]/40 bg-[#19E3C4]/12 text-[#19E3C4]'
                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                obsConnected || localServerReachable ? 'bg-[#19E3C4]' : 'bg-slate-500'
              }`}
              aria-hidden="true"
            />
            <span>OBS: {obsConnected || localServerReachable ? 'connected' : 'not connected'}</span>
          </button>
        </div>
      </div>

      {/* Live Video + Layered Overlay Viewport */}
      <div
        data-testid="stage-frame"
        data-aspect={aspect}
        className={`relative w-full overflow-hidden rounded-2xl border border-white/15 bg-black shadow-2xl transition-all duration-200 ${
          isVertical
            ? 'mx-auto aspect-[9/16] max-h-[680px] max-w-[385px]'
            : 'aspect-[16/9] max-h-[540px] w-full'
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
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#FF4D5E] px-2 py-0.5 text-[11px] font-extrabold tracking-wider text-white">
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

        {/* Real OBS Overlay Iframe (1:1 with OBS Browser Source when local server is live) */}
        {localServerReachable && useRealObsIframe && (
          <iframe
            title="Live OBS Browser Source Overlay"
            src={obsIframeUrl}
            data-testid="obs-overlay-iframe"
            className="pointer-events-none absolute inset-0 z-10 h-full w-full border-0 bg-transparent"
          />
        )}

        {/* Interactive Overlay Stack (Layers 2–5): F13 SVG + Spotlight + Answer Card + Pinned Chat */}
        {(!localServerReachable || !useRealObsIframe) && overlayVisible && (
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
              <div className="cohost-glass flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-white shadow-lg">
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
                className="cohost-glass-solid px-3.5 py-2.5 text-white shadow-xl"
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

            {/* Layer 2 & 3: Glass Product Panel + F13 Vector SVG + Electric Teal Spotlight */}
            <div className="cohost-glass relative overflow-hidden p-2.5 shadow-2xl">
              {/* Drag Handle so host can move the F13 SVG overlay over the video */}
              <div
                onPointerDown={handleDragStart}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                title="Drag to move F13 overlay over video"
                className="mb-1.5 flex cursor-grab items-center justify-between text-[10px] text-slate-400 active:cursor-grabbing"
              >
                <span className="inline-flex items-center gap-1 font-medium text-slate-300">
                  <GripHorizontal className="h-3.5 w-3.5 text-[#19E3C4]" aria-hidden="true" />
                  <span>F13 SVG · Tap any label to speak</span>
                </span>
                {highlightedLabel && (
                  <span className="font-semibold text-[#19E3C4]">{highlightedLabel.text}</span>
                )}
              </div>

              <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-white">
                {svgMarkup ? (
                  <div ref={svgHostRef} className="h-full w-full" />
                ) : (
                  <div className="flex h-full items-center justify-center p-4 text-center text-xs text-slate-500">
                    No F13 diagram yet. Generate one in Products or + Add product.
                  </div>
                )}

                {/* Layer 3: Spotlight Dimming Mask & Electric Teal Pulsing Ring */}
                {highlightedLabel && (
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
            </div>
          </div>
        )}

        {/* Lower-Left Fading Live Chat Stream over Video (when F13 overlay is hidden or landscape) */}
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

        {/* Bottom Scrim + Pinned Product Bar (always reachable in thumb zone) */}
        <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/70 to-transparent px-3 pt-5 pb-3">
          <div className="cohost-glass flex items-center justify-between gap-2.5 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-white" title={product.name}>
                {product.name}
              </p>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                <span className="font-mono-tabular font-bold text-[#19E3C4]">{product.price}</span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="truncate text-slate-400">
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
    </section>
  );
}
