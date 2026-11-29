/**
 * Broadcast Stage Hero & F13 Photo Reveal Preview (`src/components/StagePreview.tsx`)
 *
 * Feature Overview:
 * Center hero of Co-Host Studio presenting the seller's live 9:16 (or 16:9) camera
 * canvas with the frosted-glass F13 Product Zone placed cleanly in the lower-right
 * (9:16) or right third (16:9) so it never obscures the seller's face:
 * - **Reliable Webcam (`webcamManager`)**: Clean `"Allow camera"` card on first
 *   load (zero premature `getUserMedia` calls), `1280×720` capture with automatic
 *   fallback, remembered device picker, preview-only mirror toggle (never mirrored
 *   in OBS or Camera AI frames), friendly error states with retry, and full track
 *   cleanup on off/unmount.
 * - **F13 Product Zone & Photo Reveal (`photo: true`)**: Frosted glass (`blur 12px`,
 *   70% surface), drag-to-move, corner-resize, 4 snap presets (`Shift+1..4`),
 *   smooth Drawing ↔ Photo wipe slider with a thin `#14B8A6` vertical divider line
 *   (`P` flips `0% ↔ 100%`, `[` / `]` step 10%), 1.2s stroke-dashoffset build (`B`),
 *   and 60ms staggered Inter-600 pill labels + teal leader lines + pulsing `#14B8A6`
 *   pointing ring locked cleanly on top of both the drawing and photo.
 * - **Non-Clipping Lower-Third Product Bar**: `Space Grotesk` 18 px product name
 *   (truncates gracefully with tooltip), warm-gold `#F5B544` mono price, `"Buy"`
 *   pill, and `"Hide"` / `"Show"` button — never clipped at 1280×800 or 1920×1080.
 * - **Single Grouped Bottom Toolbar**: `[Camera]` | `[View: Flat/Tilt/Explode]` |
 *   `[Size]` | `[Effects: Build, Drawing↔Photo]` | `[Output: 9:16/16:9, Copy OBS URL]` | `[Reset]`.
 *
 * Live Show Use Cases:
 * - Demonstrating products on live video while wiping between F13 technical
 *   drawings and 1:1 aligned studio photos with part labels locked on top.
 * - Snapping, dragging, or resizing the product card without blocking the host.
 *
 * Inputs / Outputs:
 * - Receives active product, sanitized SVG, aligned photo URL, `photoBlendPct`,
 *   `zonePreset`, `overlayView`, live status, and stage callbacks.
 *
 * Partners Used:
 * - F13 Espresso (SVG + 1:1 photo), OBS Studio (Browser Source URL copy),
 *   Gemini (Camera AI 768 px frame capture when enabled), Gradium (voice indicator).
 */

import {
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal2,
  GripHorizontal,
  Image as ImageIcon,
  Minus,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sparkles,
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
import { APP_CONFIG, type ProductZonePresetId } from '../config';
import { logFunctionCall } from '../logger';
import { getProductZonePresetBox } from '../services/photoReveal';
import {
  extractSceneGraphFromSvg,
  getPartLabelsTopToBottom,
} from '../services/sceneGraphBuilder';
import { sanitizeSvgToElement } from '../services/svgSanitizer';
import {
  classifyWebcamError,
  loadSavedCameraDeviceId,
  loadSavedCameraMirror,
  requestWebcamStream,
  saveCameraDeviceId,
  saveCameraMirror,
  stopMediaStream,
} from '../services/webcamManager';
import type {
  OverlayCardPayload,
  OverlayPinnedChat,
  OverlayViewConfig,
  OverlayViewMode,
  Product,
  SceneGraph,
  SceneLabel,
  StageAspect,
} from '../types/cohost';

interface StagePreviewProps {
  product: Product;
  svgMarkup: string;
  overlayVisible: boolean;
  isBroadcastLive: boolean;
  activeHighlight: string | null;
  activeCard: OverlayCardPayload | null;
  pinnedChat: OverlayPinnedChat | null;
  theme: 'light' | 'dark';
  aspect: StageAspect;
  isSpeaking: boolean;
  animateBuildKey: number;
  overlayView: OverlayViewConfig;
  photoBlendPct: number;
  zonePreset: ProductZonePresetId;
  activePartnerTag: string | null;
  drawingElapsedSec?: number;
  captureFrameRef: MutableRefObject<(() => string | null) | null>;
  onToggleAspect: (next: StageAspect) => void;
  onReplayAnimateBuild: () => void;
  onChangePhotoBlend: (nextPct: number) => void;
  onFlipPhotoBlend: () => void;
  onSelectZonePreset: (preset: ProductZonePresetId) => void;
  onUpdateOverlayView: (patch: Partial<OverlayViewConfig>) => void;
  onResetOverlayView: () => void;
  onShowOverlay: () => void;
  onHideOverlay: () => void;
  onShowBuyLink: () => void;
  onClearPinnedChat: () => void;
  onSceneGraphExtracted: (graph: SceneGraph | null) => void;
  onTapSvgLabel: (label: SceneLabel) => void;
  onCopyObsUrl: () => void;
  onCameraStateChange: (active: boolean, label: string) => void;
}

/**
 * Draw a calm studio backdrop canvas when the physical webcam is off.
 *
 * @param canvas - Target HTML canvas element.
 * @param tick - Subtle animation counter.
 * @param isDark - Whether Dark Studio theme is active.
 */
function drawStudioBackdrop(canvas: HTMLCanvasElement, tick: number, isDark: boolean): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  if (isDark) {
    bg.addColorStop(0, '#0D111A');
    bg.addColorStop(0.5, '#131926');
    bg.addColorStop(1, '#090B10');
  } else {
    bg.addColorStop(0, '#EEF2F7');
    bg.addColorStop(0.55, '#E5EBF3');
    bg.addColorStop(1, '#DCE4EF');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle ambient rim light behind the seller position (upper-left / upper-center).
  const pulse = 0.09 + Math.sin(tick * 0.04) * 0.02;
  const glow = ctx.createRadialGradient(w * 0.36, h * 0.24, 18, w * 0.36, h * 0.24, w * 0.62);
  glow.addColorStop(0, `rgba(20, 184, 166, ${pulse.toFixed(3)})`);
  glow.addColorStop(1, 'rgba(11, 13, 18, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Minimal studio horizon line
  ctx.strokeStyle = isDark ? 'rgba(232, 234, 240, 0.06)' : 'rgba(15, 18, 24, 0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.72);
  ctx.lineTo(w, h * 0.72);
  ctx.stroke();
}

/**
 * Clamp a floating pill label X/Y percentage so it stays comfortably inside the card.
 *
 * @param val - Raw percentage value `0..100`.
 * @param min - Lower clamp bound.
 * @param max - Upper clamp bound.
 * @returns Clamped percentage.
 */
function clampPct(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Render the Co-Host Studio Broadcast Stage Preview with webcam, F13 Photo Reveal,
 * locked interactive pill labels, lower-third bar, and grouped bottom toolbar.
 *
 * @param props - Active product, SVG/photo reveal state, camera capture ref, and handlers.
 * @returns Stage Preview `<section>`.
 */
export function StagePreview({
  product,
  svgMarkup,
  overlayVisible,
  isBroadcastLive,
  activeHighlight,
  activeCard,
  pinnedChat,
  theme,
  aspect,
  isSpeaking,
  animateBuildKey,
  overlayView,
  photoBlendPct,
  zonePreset,
  activePartnerTag,
  drawingElapsedSec,
  captureFrameRef,
  onToggleAspect,
  onReplayAnimateBuild,
  onChangePhotoBlend,
  onFlipPhotoBlend,
  onSelectZonePreset,
  onUpdateOverlayView,
  onResetOverlayView,
  onShowOverlay,
  onHideOverlay,
  onShowBuyLink,
  onClearPinnedChat,
  onSceneGraphExtracted,
  onTapSvgLabel,
  onCopyObsUrl,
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
  const [cameraConnecting, setCameraConnecting] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => loadSavedCameraDeviceId());
  const [mirrorCamera, setMirrorCamera] = useState(() => loadSavedCameraMirror());
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [copiedObs, setCopiedObs] = useState(false);
  const [scene, setScene] = useState<SceneGraph | null>(null);

  // Interactive position & width overrides relative to the active snap preset.
  const presetBox = useMemo(
    () => getProductZonePresetBox(zonePreset, aspect),
    [zonePreset, aspect]
  );
  const [zoneOffsetPx, setZoneOffsetPx] = useState({ x: 0, y: 0 });
  const [zoneWidthPct, setZoneWidthPct] = useState(presetBox.widthPct);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  const resizeRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originWidthPct: number;
  }>({ active: false, startX: 0, startY: 0, originWidthPct: presetBox.widthPct });

  useEffect(() => {
    onSceneGraphRef.current = onSceneGraphExtracted;
    onTapLabelRef.current = onTapSvgLabel;
  }, [onSceneGraphExtracted, onTapSvgLabel]);

  // Snap zone cleanly whenever preset or aspect ratio changes.
  useEffect(() => {
    setZoneOffsetPx({ x: 0, y: 0 });
    setZoneWidthPct(presetBox.widthPct);
  }, [presetBox]);

  // Sync width percentage when hotkeys or toolbar adjust `overlayView.scale`.
  useEffect(() => {
    const minW = aspect === 'vertical' ? 36 : 24;
    const maxW = aspect === 'vertical' ? 92 : 64;
    const scaled = Math.round(
      Math.max(minW, Math.min(maxW, presetBox.widthPct * overlayView.scale))
    );
    setZoneWidthPct(scaled);
  }, [overlayView.scale, presetBox.widthPct, aspect]);

  // Sync keyboard arrow nudges from `overlayView.x` / `overlayView.y`.
  useEffect(() => {
    if (typeof overlayView.x === 'number' || typeof overlayView.y === 'number') {
      const dx = typeof overlayView.x === 'number' ? Math.round((overlayView.x - 50) * 2.4) : 0;
      const dy = typeof overlayView.y === 'number' ? Math.round((overlayView.y - 50) * 2.8) : 0;
      setZoneOffsetPx({ x: Math.max(-180, Math.min(180, dx)), y: Math.max(-220, Math.min(140, dy)) });
    }
  }, [overlayView.x, overlayView.y]);

  const isDarkStage = theme === 'dark';

  // Calm studio backdrop canvas when camera is off.
  useEffect(() => {
    if (cameraActive) return;
    let tick = 0;
    const paint = () => {
      if (demoCanvasRef.current) {
        drawStudioBackdrop(demoCanvasRef.current, tick, isDarkStage);
        tick += 1;
      }
    };
    paint();
    const timer = window.setInterval(paint, 120);
    return () => window.clearInterval(timer);
  }, [cameraActive, isDarkStage]);

  const stopCamera = useCallback(() => {
    logFunctionCall('StagePreview.stopCamera');
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraConnecting(false);
    onCameraStateChange(false, 'Camera off');
  }, [onCameraStateChange]);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      logFunctionCall('StagePreview.startCamera', { hasDeviceId: Boolean(deviceId) });
      setCameraError(null);
      setCameraConnecting(true);
      stopMediaStream(streamRef.current);
      streamRef.current = null;

      try {
        const targetId = deviceId || selectedDeviceId || undefined;
        const result = await requestWebcamStream(targetId);
        streamRef.current = result.stream;

        if (videoRef.current) {
          videoRef.current.srcObject = result.stream;
          await videoRef.current.play().catch(() => undefined);
        }

        setDevices(result.devices);

        if (result.activeDeviceId) {
          setSelectedDeviceId(result.activeDeviceId);
          saveCameraDeviceId(result.activeDeviceId);
        }

        setCameraActive(true);
        setCameraConnecting(false);
        onCameraStateChange(true, result.activeLabel);
      } catch (err) {
        const friendly = classifyWebcamError(err);
        setCameraError(friendly.detail);
        setCameraActive(false);
        setCameraConnecting(false);
        onCameraStateChange(false, friendly.title);
      }
    },
    [selectedDeviceId, onCameraStateChange]
  );

  // Stop all media tracks reliably on unmount.
  useEffect(() => {
    return () => {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  // Expose un-mirrored 768×768 JPEG capture for Camera AI (only called when Camera AI toggle is ON).
  useEffect(() => {
    captureFrameRef.current = () => {
      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement('canvas');
      }
      const canvas = captureCanvasRef.current;
      const size = APP_CONFIG.autoCohost.captureWidth;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      if (cameraActive && videoRef.current && videoRef.current.readyState >= 2) {
        const vw = videoRef.current.videoWidth || size;
        const vh = videoRef.current.videoHeight || size;
        const side = Math.min(vw, vh);
        const sx = (vw - side) / 2;
        const sy = (vh - side) / 2;
        ctx.drawImage(videoRef.current, sx, sy, side, side, 0, 0, size, size);
        return canvas.toDataURL('image/jpeg', APP_CONFIG.autoCohost.captureQuality);
      }
      if (demoCanvasRef.current) {
        ctx.drawImage(demoCanvasRef.current, 0, 0, size, size);
        return canvas.toDataURL('image/jpeg', APP_CONFIG.autoCohost.captureQuality);
      }
      return null;
    };
    return () => {
      captureFrameRef.current = null;
    };
  }, [cameraActive, captureFrameRef]);

  // Mount sanitized F13 SVG via DOMParser (never innerHTML) & extract deterministic scene graph.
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

    // Hide raw SVG <text> slightly only visually when crisp interactive overlay pills render on top,
    // while keeping them in the DOM so extractSceneGraphFromSvg measures exact coordinates!
    if (animateBuildKey > 0) {
      svgEl.classList.add('cohost-svg-animate-build');
    }

    host.appendChild(svgEl);

    const frameId = window.requestAnimationFrame(() => {
      const extracted = extractSceneGraphFromSvg(svgEl);
      setScene(extracted);
      onSceneGraphRef.current(extracted);
      // Soften raw SVG <text> once floating pill callouts are mounted so there's zero double text.
      if (extracted.labels.some((l) => !l.isTitle && !l.isNumber)) {
        svgEl.querySelectorAll('text').forEach((t) => {
          t.style.opacity = '0';
          t.style.pointerEvents = 'none';
        });
      }
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [svgMarkup, overlayVisible, animateBuildKey]);

  const partLabels = useMemo(() => (scene ? getPartLabelsTopToBottom(scene) : []), [scene]);

  const highlightedLabel: SceneLabel | null = useMemo(() => {
    if (!activeHighlight || !scene) return null;
    const needle = activeHighlight.trim().toLowerCase();
    return scene.labels.find((l) => l.text.trim().toLowerCase() === needle) ?? null;
  }, [scene, activeHighlight]);

  // Drag product zone anywhere inside stage.
  const handleZoneDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: zoneOffsetPx.x,
      originY: zoneOffsetPx.y,
    };
  };

  const handleZoneDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = Math.max(-200, Math.min(200, dragRef.current.originX + (e.clientX - dragRef.current.startX)));
    const dy = Math.max(-240, Math.min(180, dragRef.current.originY + (e.clientY - dragRef.current.startY)));
    setZoneOffsetPx({ x: dx, y: dy });
  };

  const handleZoneDragEnd = () => {
    dragRef.current.active = false;
  };

  // Corner-resize handle for product zone.
  const handleZoneResizeStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originWidthPct: zoneWidthPct,
    };
  };

  const handleZoneResizeMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!resizeRef.current.active) return;
    const frameW = stageFrameRef.current?.getBoundingClientRect().width || 400;
    const deltaPct = (((e.clientX - resizeRef.current.startX) + (e.clientY - resizeRef.current.startY) * 0.4) / frameW) * 100;
    const minW = aspect === 'vertical' ? 36 : 24;
    const maxW = aspect === 'vertical' ? 92 : 64;
    const nextW = Math.round(Math.max(minW, Math.min(maxW, resizeRef.current.originWidthPct + deltaPct)));
    setZoneWidthPct(nextW);
    const nextScale = Number(Math.max(0.4, Math.min(1.8, nextW / presetBox.widthPct)).toFixed(2));
    onUpdateOverlayView({ scale: nextScale });
  };

  const handleZoneResizeEnd = () => {
    resizeRef.current.active = false;
  };

  const handleStepScale = (delta: number) => {
    const nextScale = Number(Math.max(0.4, Math.min(1.8, overlayView.scale + delta)).toFixed(2));
    onUpdateOverlayView({ scale: nextScale });
  };

  const handleToggleMirror = () => {
    const next = !mirrorCamera;
    setMirrorCamera(next);
    saveCameraMirror(next);
    logFunctionCall('StagePreview.toggleMirror', { mirrored: next });
  };

  const handleCopyObs = () => {
    onCopyObsUrl();
    setCopiedObs(true);
    window.setTimeout(() => setCopiedObs(false), 1800);
  };

  const handleFullReset = () => {
    setZoneOffsetPx({ x: 0, y: 0 });
    onSelectZonePreset('right');
    onResetOverlayView();
  };

  const isVertical = aspect === 'vertical';
  const hasAlignedPhoto = Boolean(product?.generatedPhotoDataUrl);
  const effectiveBlend = hasAlignedPhoto ? photoBlendPct : 0;
  const is3DActive = overlayView.mode === 'tilt' || overlayView.mode === 'explode';
  const cardTransform3D = is3DActive
    ? `perspective(1100px) rotateX(${overlayView.rx}deg) rotateY(${overlayView.ry}deg)`
    : undefined;
  const scalePercent = Math.round(overlayView.scale * 100);

  return (
    <section
      aria-label="Live broadcast stage preview"
      data-testid="stage-preview"
      className="flex h-full min-h-0 w-full flex-col items-center justify-between gap-2.5"
    >
      {/* Hero Stage Viewport */}
      <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
        <div
          ref={stageFrameRef}
          data-testid="stage-frame"
          data-aspect={aspect}
          data-theme={theme}
          data-live={isBroadcastLive ? 'true' : 'false'}
          className={`relative overflow-hidden rounded-[14px] border bg-[#0B0D12] ${
            isBroadcastLive
              ? 'cohost-live-frame-ring border-transparent'
              : 'border-[#E4E7EC] dark:border-[#232836]'
          } ${
            isVertical
              ? 'mx-auto aspect-[9/16] h-full max-h-full w-auto max-w-full'
              : 'aspect-[16/9] max-h-full w-full'
          }`}
        >
          {/* Layer 1: Real Webcam (<video>, preview mirror only) or Calm Studio Backdrop */}
          <video
            ref={videoRef}
            muted
            playsInline
            data-testid="stage-webcam-video"
            style={mirrorCamera ? { transform: 'scaleX(-1)' } : undefined}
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

          {/* Clean "Allow camera" Card on First Load (Upper-Left / Seller Area, NEVER blocks product zone) */}
          {!cameraActive && (
            <div
              data-testid="allow-camera-card"
              className={`absolute z-10 max-w-[230px] rounded-[14px] border p-3.5 backdrop-blur-md ${
                isVertical ? 'top-4 left-4' : 'top-6 left-6'
              } ${
                isDarkStage
                  ? 'border-[#232836] bg-[#12151C]/82 text-[#E8EAF0]'
                  : 'border-[#E4E7EC] bg-white/88 text-[#0F1218]'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#14B8A6]/15 text-[#14B8A6]">
                  <Camera className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-[13px] font-bold leading-tight">
                    Seller camera
                  </p>
                  <p className="text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
                    {cameraError ? 'Permission needed' : '1280×720 live feed'}
                  </p>
                </div>
              </div>

              {cameraError && (
                <p
                  role="alert"
                  data-testid="camera-error-msg"
                  className="mt-2 text-[11px] leading-snug text-[#EF4444]"
                >
                  {cameraError}
                </p>
              )}

              <button
                type="button"
                data-testid="allow-camera-btn"
                disabled={cameraConnecting}
                onClick={() => void startCamera()}
                className="mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[10px] bg-[#14B8A6] px-3 text-[12px] font-semibold text-[#0B0D12] hover:bg-[#0D9488] disabled:opacity-55 cursor-pointer"
              >
                {cameraError ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>Retry camera</span>
                  </>
                ) : (
                  <>
                    <Camera className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{cameraConnecting ? 'Connecting…' : 'Allow camera'}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Subtle Top-Right Active Voice or Partner Micro-Tag */}
          <div className="pointer-events-none absolute top-3 right-3 z-20 flex items-center gap-1.5">
            {isSpeaking && (
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#14B8A6] px-2.5 text-[11px] font-semibold text-[#0B0D12]">
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Speaking</span>
              </span>
            )}
            {activePartnerTag && (
              <span
                data-testid="partner-micro-tag"
                className="cohost-panel-enter rounded-full border border-[#14B8A6]/40 bg-[#12151C]/88 px-2.5 py-1 font-mono-tabular text-[10px] font-medium text-[#14B8A6] backdrop-blur-md"
              >
                {activePartnerTag}
              </span>
            )}
          </div>

          {/* Layer 2 & 3: Frosted-Glass F13 Product Zone (Never Covers Seller's Face) */}
          {overlayVisible && (
            <div
              data-testid="interactive-svg-overlay"
              data-zone-preset={zonePreset}
              data-photo-blend={effectiveBlend}
              data-view-mode={overlayView.mode}
              style={{
                left: `${presetBox.leftPct}%`,
                top: `${presetBox.topPct}%`,
                width: `${zoneWidthPct}%`,
                transform: `translate3d(${zoneOffsetPx.x}px, ${zoneOffsetPx.y}px, 0)`,
              }}
              className="absolute z-10"
            >
              <div
                data-testid="f13-svg-card"
                style={cardTransform3D ? { transform: cardTransform3D } : undefined}
                className={`cohost-product-glass cohost-3d-stage relative overflow-hidden rounded-[14px] p-2 transition-transform duration-300 ${
                  overlayView.mode === 'explode' ? 'cohost-3d-explode' : ''
                }`}
              >
                {/* Compact Drag Handle + Snap Indicator + Photo % Chip */}
                <div
                  onPointerDown={handleZoneDragStart}
                  onPointerMove={handleZoneDragMove}
                  onPointerUp={handleZoneDragEnd}
                  title="Drag to move product zone · Shift+1–4 to snap"
                  className="mb-1.5 flex cursor-grab items-center justify-between gap-1.5 px-1 text-[10px] active:cursor-grabbing"
                >
                  <span className="inline-flex min-w-0 items-center gap-1 font-medium text-[#5B6474] dark:text-[#8A91A3]">
                    <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                    <span className="truncate font-mono-tabular uppercase">
                      {effectiveBlend >= 95
                        ? 'F13 Photo'
                        : effectiveBlend > 5
                          ? `Split ${effectiveBlend}%`
                          : overlayView.mode === 'flat'
                            ? 'F13 Drawing'
                            : `3D ${overlayView.mode}`}
                    </span>
                  </span>

                  {hasAlignedPhoto && (
                    <button
                      type="button"
                      data-testid="stage-photo-flip-pill"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={onFlipPhotoBlend}
                      title="Flip Drawing ↔ Photo (P)"
                      className="inline-flex h-5 items-center gap-1 rounded-full border border-[#14B8A6]/40 bg-[#14B8A6]/12 px-2 font-mono-tabular text-[10px] font-semibold text-[#14B8A6] hover:bg-[#14B8A6]/22 cursor-pointer"
                    >
                      <ImageIcon className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>{effectiveBlend >= 50 ? 'Drawing' : 'Photo'}</span>
                    </button>
                  )}
                </div>

                {/* 1:1 Aligned F13 Drawing + Photo Reveal Wipe + Locked Labels & Pointing Ring */}
                <div className="relative aspect-square w-full overflow-hidden rounded-[10px] bg-white/95 dark:bg-[#0B0D12]/90">
                  {product.drawStatus === 'drawing' ? (
                    <div
                      data-testid="stage-drawing-shimmer"
                      className="cohost-shimmer flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center"
                    >
                      <Sparkles className="h-5 w-5 animate-pulse text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                      <span className="font-mono-tabular text-[11px] font-medium text-[#0F1218] dark:text-[#E8EAF0]">
                        Drawing with F13… {drawingElapsedSec ?? 0}s
                      </span>
                    </div>
                  ) : (
                    <>
                      {/* Base Layer: Sanitized F13 SVG Vector Drawing */}
                      <div
                        ref={svgHostRef}
                        className="absolute inset-0 h-full w-full p-1.5"
                      />

                      {/* Wipe Layer: 1:1 Aligned F13 Studio Photo (`photo: true`) */}
                      {hasAlignedPhoto && product.generatedPhotoDataUrl && (
                        <div
                          data-testid="stage-photo-reveal-layer"
                          style={{
                            clipPath: `inset(0 ${100 - effectiveBlend}% 0 0)`,
                            transition: 'clip-path 120ms ease-out',
                          }}
                          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
                        >
                          <img
                            src={product.generatedPhotoDataUrl}
                            alt={`${product.name} aligned studio photo`}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      )}

                      {/* Crisp Vertical Teal Divider Line at Wipe Edge */}
                      {hasAlignedPhoto && effectiveBlend > 0 && effectiveBlend < 100 && (
                        <div
                          aria-hidden="true"
                          style={{ left: `${effectiveBlend}%` }}
                          className="pointer-events-none absolute inset-y-0 z-20 w-[2px] -translate-x-1/2 bg-[#14B8A6] shadow-[0_0_8px_rgba(20,184,166,0.75)]"
                        />
                      )}

                      {/* Top Locked Layer: Thin Teal Leader Lines + Pulsing Ring + Inter 600 Pill Labels */}
                      {partLabels.length > 0 && (
                        <div
                          data-testid="stage-locked-labels"
                          className="pointer-events-none absolute inset-0 z-20"
                        >
                          {/* Leader Lines & Pulsing Pointing Ring SVG */}
                          <svg
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            className="h-full w-full"
                            aria-hidden="true"
                          >
                            {partLabels.map((lbl) => {
                              const isHighlighted =
                                highlightedLabel?.id === lbl.id;
                              const rawX = lbl.bbox.x + lbl.bbox.w / 2;
                              const labelX =
                                rawX < 34 ? 18 : rawX > 66 ? 82 : clampPct(rawX, 34, 66);
                              const labelY = clampPct(lbl.bbox.y + lbl.bbox.h / 2, 10, 90);
                              return (
                                <g key={lbl.id}>
                                  <line
                                    x1={labelX}
                                    y1={labelY}
                                    x2={lbl.anchor.x}
                                    y2={lbl.anchor.y}
                                    stroke="#14B8A6"
                                    strokeWidth={isHighlighted ? '0.9' : '0.45'}
                                    strokeOpacity={isHighlighted ? '1' : '0.75'}
                                  />
                                  <circle
                                    cx={lbl.anchor.x}
                                    cy={lbl.anchor.y}
                                    r={isHighlighted ? '1.8' : '1.1'}
                                    fill="#14B8A6"
                                  />
                                </g>
                              );
                            })}
                          </svg>

                          {/* Pulsing Teal Pointing Ring on Highlighted Part */}
                          {highlightedLabel && (
                            <div
                              data-testid="stage-pointing-ring"
                              style={{
                                left: `${highlightedLabel.anchor.x}%`,
                                top: `${highlightedLabel.anchor.y}%`,
                              }}
                              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                            >
                              <span className="cohost-ring-pulse block h-9 w-9 rounded-full border-2 border-[#14B8A6] bg-[#14B8A6]/18" />
                            </div>
                          )}

                          {/* Interactive White-on-Dark Inter 600 Pill Labels (Edge-Anchored, Never Clipped) */}
                          {partLabels.map((lbl, idx) => {
                            const isHighlighted = highlightedLabel?.id === lbl.id;
                            const rawX = lbl.bbox.x + lbl.bbox.w / 2;
                            const labelY = clampPct(lbl.bbox.y + lbl.bbox.h / 2, 10, 90);
                            const isLeft = rawX < 34;
                            const isRight = rawX > 66;
                            const posStyle = isLeft
                              ? { left: '3%', top: `${labelY}%` }
                              : isRight
                                ? { right: '3%', top: `${labelY}%` }
                                : { left: `${clampPct(rawX, 34, 66)}%`, top: `${labelY}%` };
                            const translateCls =
                              isLeft || isRight
                                ? '-translate-y-1/2'
                                : '-translate-x-1/2 -translate-y-1/2';
                            return (
                              <button
                                key={`${lbl.id}-${animateBuildKey}`}
                                type="button"
                                data-testid={`stage-label-pill-${lbl.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  logFunctionCall('StagePreview.tapLabelPill', { label: lbl.text });
                                  onTapSvgLabel(lbl);
                                }}
                                style={{
                                  ...posStyle,
                                  animationDelay: `${idx * APP_CONFIG.photoReveal.labelStaggerMs}ms`,
                                }}
                                className={`cohost-label-pop pointer-events-auto absolute ${translateCls} max-w-[48%] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold leading-tight transition-transform cursor-pointer ${
                                  isHighlighted
                                    ? 'z-30 scale-105 border border-[#14B8A6] bg-[#14B8A6] text-[#0B0D12] cohost-active-glow'
                                    : 'border border-white/15 bg-[#0B0D12]/90 text-[#E8EAF0] hover:border-[#14B8A6] hover:scale-105'
                                }`}
                              >
                                {lbl.text}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Corner Resize Handle */}
                <button
                  type="button"
                  data-testid="stage-zone-resize-handle"
                  aria-label="Drag corner to resize product zone"
                  title="Drag to resize"
                  onPointerDown={handleZoneResizeStart}
                  onPointerMove={handleZoneResizeMove}
                  onPointerUp={handleZoneResizeEnd}
                  className="absolute right-1 bottom-1 z-30 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-md text-[#8A91A3] hover:text-[#14B8A6]"
                >
                  <span className="block h-2.5 w-2.5 rounded-br border-r-2 border-b-2 border-current" />
                </button>
              </div>
            </div>
          )}

          {/* Layer 4 & 5: Answer Card + Pinned Chat + Non-Clipping Lower-Third Product Bar */}
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col gap-2">
            {pinnedChat && (
              <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-[10px] border border-[#232836] bg-[#12151C]/88 px-3 py-1.5 text-[12px] text-[#E8EAF0] backdrop-blur-md">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Pin className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                  <span className="shrink-0 font-semibold text-[#14B8A6]">@{pinnedChat.user}</span>
                  <span className="truncate">{pinnedChat.text}</span>
                </div>
                <button
                  type="button"
                  aria-label="Unpin chat message"
                  onClick={onClearPinnedChat}
                  className="shrink-0 text-[#8A91A3] hover:text-[#E8EAF0] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {activeCard && (
              <div
                data-testid="stage-answer-card"
                className="cohost-panel-enter pointer-events-auto rounded-[12px] border border-[#14B8A6]/45 bg-[#12151C]/92 px-3.5 py-2.5 text-[#E8EAF0] backdrop-blur-md"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[#14B8A6]">Co-Host · AI</span>
                  {activeCard.source ? (
                    <span className="inline-flex items-center gap-1 font-mono-tabular text-[#F5B544]">
                      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>verified · {activeCard.source}</span>
                    </span>
                  ) : (
                    <span className="font-mono-tabular text-[#8A91A3]">seller facts</span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] font-medium leading-snug text-[#E8EAF0]">
                  {activeCard.a || activeCard.text}
                </p>
              </div>
            )}

            {/* Lower-Third Product Bar — NEVER clips price, Buy, or Hide */}
            <div
              data-testid="stage-lower-third"
              className="pointer-events-auto flex items-center justify-between gap-2.5 rounded-[12px] border border-[#232836] bg-[#12151C]/90 px-3.5 py-2 text-[#E8EAF0] backdrop-blur-md"
            >
              <div className="min-w-0 flex-1">
                <h2
                  title={product.name}
                  className="truncate font-display text-[17px] font-bold leading-tight tracking-[-0.01em] text-[#E8EAF0]"
                >
                  {product.name}
                </h2>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span
                  data-testid="stage-product-price"
                  className="shrink-0 font-mono-tabular text-[15px] font-semibold text-[#F5B544]"
                >
                  {product.price}
                </span>
                <button
                  type="button"
                  data-testid="stage-buy-btn"
                  onClick={onShowBuyLink}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[#F5B544] px-3 text-[12px] font-bold text-[#0B0D12] whitespace-nowrap hover:brightness-95 cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>Buy</span>
                </button>
                <button
                  type="button"
                  data-testid="stage-hide-overlay-btn"
                  aria-pressed={overlayVisible}
                  title={overlayVisible ? 'Hide overlay (Space)' : 'Show overlay (Space)'}
                  onClick={overlayVisible ? onHideOverlay : onShowOverlay}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2.5 text-[11px] font-medium text-[#E8EAF0] whitespace-nowrap hover:border-[#14B8A6] cursor-pointer"
                >
                  {overlayVisible ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Single Grouped Bottom Toolbar Under Stage */}
      <div
        data-testid="stage-bottom-toolbar"
        className="cohost-panel flex w-full shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
      >
        {/* Group 1: Camera (On/Off, Device Picker, Mirror) */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="toolbar-camera-toggle"
            aria-pressed={cameraActive}
            title={cameraActive ? 'Turn camera off' : 'Turn camera on'}
            onClick={() => (cameraActive ? stopCamera() : void startCamera())}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 font-medium whitespace-nowrap cursor-pointer ${
              cameraActive
                ? 'border-[#14B8A6] bg-[#14B8A6]/15 text-[#14B8A6]'
                : 'border-[#E4E7EC] bg-[#F6F7F9] text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
            }`}
          >
            {cameraActive ? (
              <Camera className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <CameraOff className="h-3.5 w-3.5 text-[#5B6474] dark:text-[#8A91A3]" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{cameraActive ? 'Cam on' : 'Cam'}</span>
          </button>

          {devices.length > 1 && (
            <select
              aria-label="Choose camera device"
              value={selectedDeviceId}
              onChange={(e) => {
                setSelectedDeviceId(e.target.value);
                saveCameraDeviceId(e.target.value);
                void startCamera(e.target.value);
              }}
              className="h-8 max-w-[120px] truncate rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]"
            >
              {devices.map((cam, idx) => (
                <option key={cam.deviceId || idx} value={cam.deviceId}>
                  {cam.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            data-testid="toolbar-mirror-toggle"
            aria-pressed={mirrorCamera}
            title="Mirror preview only (OBS stays un-mirrored)"
            onClick={handleToggleMirror}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-[10px] border cursor-pointer ${
              mirrorCamera
                ? 'border-[#14B8A6]/50 bg-[#14B8A6]/12 text-[#14B8A6]'
                : 'border-[#E4E7EC] bg-[#F6F7F9] text-[#5B6474] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3]'
            }`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <span className="hidden h-5 w-px bg-[#E4E7EC] sm:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 2: View (Flat, Tilt, Explode) */}
        <div
          role="group"
          aria-label="3D view mode (key 3)"
          className="flex items-center rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] p-0.5 dark:border-[#232836] dark:bg-[#0B0D12]"
        >
          {(['flat', 'tilt', 'explode'] as OverlayViewMode[]).map((mode) => {
            const active = overlayView.mode === mode;
            return (
              <button
                key={mode}
                type="button"
                data-testid={`toolbar-view-${mode}`}
                aria-pressed={active}
                title={`3D View: ${mode} (Key 3)`}
                onClick={() =>
                  onUpdateOverlayView({
                    mode,
                    rx: mode === 'flat' ? 0 : overlayView.rx === 0 ? -12 : overlayView.rx,
                    ry: mode === 'flat' ? 0 : overlayView.ry === 0 ? 16 : overlayView.ry,
                  })
                }
                className={`h-7 rounded-[8px] px-2 font-medium capitalize cursor-pointer ${
                  active
                    ? 'bg-[#14B8A6] font-semibold text-[#0B0D12]'
                    : 'text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
                }`}
              >
                {mode}
              </button>
            );
          })}
        </div>

        <span className="hidden h-5 w-px bg-[#E4E7EC] sm:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 3: Size (- 100% +) */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="svg-resize-smaller-btn"
            aria-label="Decrease product zone size"
            title="Smaller (−)"
            onClick={() => handleStepScale(-0.1)}
            className="flex h-8 w-7 items-center justify-center rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <span
            data-testid="svg-size-readout"
            className="min-w-[38px] text-center font-mono-tabular text-[11px] font-medium text-[#0F1218] dark:text-[#E8EAF0]"
          >
            {scalePercent}%
          </span>
          <button
            type="button"
            data-testid="svg-resize-larger-btn"
            aria-label="Increase product zone size"
            title="Larger (+)"
            onClick={() => handleStepScale(0.1)}
            className="flex h-8 w-7 items-center justify-center rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <span className="hidden h-5 w-px bg-[#E4E7EC] sm:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 4: Effects (Build B, Drawing <-> Photo Slider P / [ ]) */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="toolbar-build-btn"
            title="Replay 1.2s stroke build + 60ms label pop-in (B)"
            onClick={onReplayAnimateBuild}
            className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 font-medium text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
            <span>Build</span>
            <span className="cohost-kbd">B</span>
          </button>

          <div
            title={
              hasAlignedPhoto
                ? 'Drawing ↔ Photo reveal (P flips, [ / ] step 10%)'
                : 'Generate with photo:true in Products to enable Photo Reveal'
            }
            className="flex items-center gap-1.5 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 py-1 dark:border-[#232836] dark:bg-[#181C25]"
          >
            <span className="text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]">Draw</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              data-testid="stage-photo-reveal-slider"
              aria-label="Drawing to Photo reveal percentage"
              disabled={!hasAlignedPhoto}
              value={effectiveBlend}
              onChange={(e) => onChangePhotoBlend(Number(e.target.value))}
              className="h-1.5 w-20 accent-[#14B8A6] disabled:opacity-35 cursor-pointer"
            />
            <span className="text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]">Photo</span>
            <span className="cohost-kbd">P</span>
          </div>
        </div>

        <span className="hidden h-5 w-px bg-[#E4E7EC] sm:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 5: Output (9:16 / 16:9, Copy OBS URL) + Reset (R) */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="toolbar-aspect-toggle"
            title="Switch stage aspect ratio (9:16 / 16:9)"
            onClick={() => onToggleAspect(isVertical ? 'landscape' : 'vertical')}
            className="inline-flex h-8 items-center rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 font-mono-tabular font-medium text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            {isVertical ? '9:16' : '16:9'}
          </button>

          <button
            type="button"
            data-testid="toolbar-copy-obs-btn"
            title="Copy OBS Browser Source URL"
            onClick={handleCopyObs}
            className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 font-medium text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            {copiedObs ? (
              <Check className="h-3.5 w-3.5 text-[#14B8A6]" strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{copiedObs ? 'Copied' : 'OBS URL'}</span>
          </button>

          <button
            type="button"
            data-testid="toolbar-reset-btn"
            aria-label="Reset product zone position, scale, photo wipe and 3D tilt (R)"
            title="Reset layout & 3D (R)"
            onClick={handleFullReset}
            className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 font-medium text-[#5B6474] hover:border-[#14B8A6] hover:text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span className="cohost-kbd">R</span>
          </button>
        </div>
      </div>
    </section>
  );
}
