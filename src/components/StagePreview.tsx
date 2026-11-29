/**
 * Broadcast Stage Hero, Movable Parts & F13 Photo Reveal (`src/components/StagePreview.tsx`)
 *
 * Feature Overview:
 * Center hero of Co-Host Studio built so the seller camera is the hero and nothing
 * ever blocks it:
 * - **Unobstructed Camera Stage**: Removes the large `"Allow camera"` card from the
 *   stage. When off, renders one slim centered pill `"Camera off · Turn on (C)"`.
 *   Camera device picker, mirror toggle, resolution (`720p / 1080p / 480p`), and
 *   Allow/Stop live in a clean `"Camera"` popover opened from the bottom `Cam ▾` button.
 * - **Percentage-Locked 16:9 / 9:16 Free Movement**: In `16:9` fills stage width;
 *   in `9:16` centers at the same height. Drawing position (`leftPct`, `topPct`,
 *   `widthPct`) is stored as a percentage of the frame so ratio switches never jump.
 *   Drags freely across the WHOLE frame (clamped only to keep ≥ 40 px visible),
 *   drags from ANYWHERE on the drawing card, resizes from ANY of the 4 corners,
 *   supports `Shift+1..4` snap presets (Left, Right, Bottom, Full), and double-click
 *   to recenter.
 * - **Hover Floating Mini-Toolbar**: Clean icon + word + key chip on hover:
 *   `Build (B)`, `Photo (P)`, `Rotate (J/L)`, `Reset view (R)`, `Detach parts (D)`, `Hide (H)`.
 * - **Working 3D Mouse-Drag Rotation**: In `Tilt` or `Explode`, drag directly on
 *   the drawing card to rotate (`rx`/`ry`), or press `I J K L`. Clicking `Rotate`
 *   in `Flat` mode switches to `Tilt` first.
 * - **Deterministic Movable Parts (Detach & Attach)**:
 *   - Uses `SceneLabel.shapeElementIndices` + `leaderElementIndices` computed in code.
 *   - In Detach mode (`D`), drag any part (SVG shapes + leader line + label pill)
 *     off the product body leaving a faint dashed ghost outline behind.
 *   - Releasing within `24 px` of the ghost snaps back with a bounce, or click
 *     `"Attach all"` / press `R` (300 ms ease back).
 *   - In `Explode` mode, parts automatically detach outward along their anchor vector.
 *   - Independent label-pill dragging in normal mode keeps the leader line anchored.
 *   - `Build (B)` draws the body first, then each part flies in and attaches.
 *   - Syncs `view.parts` to OBS Browser Source overlay.
 * - **Compact Draggable Lower-Third**: Smaller bar draggable to top or bottom of stage.
 * - **Single Non-Wrapping Bottom Toolbar at 1280 px**:
 *   `[Cam ▾] | [Flat Tilt Explode] | [− 100% +] | [Build] [Draw ◀▶ Photo] [Detach] | [16:9 / 9:16] | [Reset]`
 *   with secondary controls collapsing into a `"⋯"` bottom sheet on mobile (`< 768 px`).
 *
 * Live Show Use Cases:
 * - Pulling off `"Padded strap"` or `"Laptop pocket"` to inspect details live, then
 *   snapping back or pressing `R` to reset everything with a smooth 300 ms ease.
 * - Wiping Drawing ↔ Photo (`P` / `[` `]`) while rotating in 3D Tilt/Explode.
 *
 * Inputs / Outputs:
 * - Receives active product, sanitized SVG, aligned photo, `overlayView`, `detachMode`,
 *   `rotateDragMode`, camera toggle ref, and stage callbacks.
 *
 * Partners Used:
 * - F13 Espresso (SVG + 1:1 photo), OBS Studio (`view.parts` sync), Gemini (Camera AI capture).
 */

import {
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  FlipHorizontal2,
  GripHorizontal,
  Image as ImageIcon,
  Link2,
  Minus,
  MoreHorizontal,
  Pin,
  Plus,
  RefreshCw,
  Rotate3d,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Unlink2,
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
import {
  clampDrawingFramePosition,
  computeExplodeOffsets,
  shouldSnapAttach,
} from '../services/partDetachLogic';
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
  CameraResolutionId,
  OverlayCardPayload,
  OverlayPinnedChat,
  OverlayViewConfig,
  OverlayViewMode,
  PartOffset,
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
  zonePresetSeq: number;
  resetEaseActive: boolean;
  detachMode: boolean;
  activePartnerTag: string | null;
  drawingElapsedSec?: number;
  cameraResolution: CameraResolutionId;
  captureFrameRef: MutableRefObject<(() => string | null) | null>;
  toggleCameraRef: MutableRefObject<(() => void) | null>;
  onChangeCameraResolution: (res: CameraResolutionId) => void;
  onToggleAspect: (next: StageAspect) => void;
  onReplayAnimateBuild: () => void;
  onChangePhotoBlend: (nextPct: number) => void;
  onFlipPhotoBlend: () => void;
  onToggleDetachMode: () => void;
  onSelectZonePreset: (preset: ProductZonePresetId) => void;
  onUpdateOverlayView: (patch: Partial<OverlayViewConfig>) => void;
  onResetOverlayView: () => void;
  onShowOverlay: () => void;
  onHideOverlay: () => void;
  onShowBuyLink: () => void;
  onClearPinnedChat: () => void;
  onSceneGraphExtracted: (graph: SceneGraph | null) => void;
  onTapSvgLabel: (label: SceneLabel) => void;
  onCameraStateChange: (active: boolean, label: string) => void;
}

type CornerHandle = 'nw' | 'ne' | 'sw' | 'se';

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

  const pulse = 0.08 + Math.sin(tick * 0.04) * 0.02;
  const glow = ctx.createRadialGradient(w * 0.38, h * 0.28, 18, w * 0.38, h * 0.28, w * 0.62);
  glow.addColorStop(0, `rgba(20, 184, 166, ${pulse.toFixed(3)})`);
  glow.addColorStop(1, 'rgba(11, 13, 18, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Clamp a floating pill percentage coordinate cleanly inside the drawing card.
 *
 * @param val - Percentage value `0..100`.
 * @param min - Minimum percentage.
 * @param max - Maximum percentage.
 * @returns Clamped percentage.
 */
function clampPct(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Render the Co-Host Studio Broadcast Stage Preview.
 *
 * @param props - Active product, SVG/photo state, part offsets, camera refs, and handlers.
 * @returns Stage preview `<section>`.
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
  zonePresetSeq,
  resetEaseActive,
  detachMode,
  activePartnerTag,
  drawingElapsedSec,
  cameraResolution,
  captureFrameRef,
  toggleCameraRef,
  onChangeCameraResolution,
  onToggleAspect,
  onReplayAnimateBuild,
  onChangePhotoBlend,
  onFlipPhotoBlend,
  onToggleDetachMode,
  onUpdateOverlayView,
  onResetOverlayView,
  onShowOverlay,
  onHideOverlay,
  onShowBuyLink,
  onClearPinnedChat,
  onSceneGraphExtracted,
  onTapSvgLabel,
  onCameraStateChange,
}: StagePreviewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const svgElRef = useRef<SVGSVGElement | null>(null);
  const stageFrameRef = useRef<HTMLDivElement | null>(null);
  const camPopoverRef = useRef<HTMLDivElement | null>(null);
  const onSceneGraphRef = useRef(onSceneGraphExtracted);
  const onTapLabelRef = useRef(onTapSvgLabel);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraConnecting, setCameraConnecting] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => loadSavedCameraDeviceId());
  const [mirrorCamera, setMirrorCamera] = useState(() => loadSavedCameraMirror());
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [camPopoverOpen, setCamPopoverOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [scene, setScene] = useState<SceneGraph | null>(null);
  const [rotateDragActive, setRotateDragActive] = useState(false);
  const [snappedPartId, setSnappedPartId] = useState<string | null>(null);

  // Percentage-based drawing box so 16:9 <-> 9:16 never jumps or gets stuck.
  const initialBox = getProductZonePresetBox(zonePreset, aspect);
  const [cardBox, setCardBox] = useState({
    leftPct: initialBox.leftPct,
    topPct: initialBox.topPct,
    widthPct: initialBox.widthPct,
  });

  const lowerThirdPos = overlayView.lowerThirdPos ?? 'bottom';
  const detachedParts = overlayView.parts ?? {};
  const labelOffsets = overlayView.labelOffsets ?? {};

  // Drag / Resize / 3D Rotate / Part Detach / Label Drag refs
  const cardDragRef = useRef<{
    mode: 'none' | 'move' | 'rotate';
    startX: number;
    startY: number;
    originLeftPct: number;
    originTopPct: number;
    originRx: number;
    originRy: number;
    moved: boolean;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    originLeftPct: 0,
    originTopPct: 0,
    originRx: 0,
    originRy: 0,
    moved: false,
  });

  const resizeRef = useRef<{
    active: boolean;
    corner: CornerHandle;
    startX: number;
    startY: number;
    originLeftPct: number;
    originTopPct: number;
    originWidthPct: number;
  }>({
    active: false,
    corner: 'se',
    startX: 0,
    startY: 0,
    originLeftPct: 0,
    originTopPct: 0,
    originWidthPct: 48,
  });

  const partDragRef = useRef<{
    active: boolean;
    kind: 'part' | 'label';
    labelId: string;
    startX: number;
    startY: number;
    originDx: number;
    originDy: number;
    moved: boolean;
  }>({
    active: false,
    kind: 'part',
    labelId: '',
    startX: 0,
    startY: 0,
    originDx: 0,
    originDy: 0,
    moved: false,
  });

  const lowerThirdDragRef = useRef<{ active: boolean; startY: number }>({
    active: false,
    startY: 0,
  });

  useEffect(() => {
    onSceneGraphRef.current = onSceneGraphExtracted;
    onTapLabelRef.current = onTapSvgLabel;
  }, [onSceneGraphExtracted, onTapSvgLabel]);

  // Close camera popover on outside click.
  useEffect(() => {
    if (!camPopoverOpen) return;
    const onDown = (e: MouseEvent) => {
      if (camPopoverRef.current && !camPopoverRef.current.contains(e.target as Node)) {
        setCamPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [camPopoverOpen]);

  // Apply explicit Shift+1..4 snap preset or Reset (not on aspect toggle, so % position is preserved!).
  useEffect(() => {
    if (zonePresetSeq === 0) return;
    const box = getProductZonePresetBox(zonePreset, aspect);
    setCardBox({
      leftPct: box.leftPct,
      topPct: box.topPct,
      widthPct: box.widthPct,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zonePresetSeq]);

  // Re-clamp cleanly within 40 px bounds if aspect changes without jumping the % coordinates.
  useEffect(() => {
    const frameRect = stageFrameRef.current?.getBoundingClientRect();
    if (!frameRect || frameRect.width <= 0 || frameRect.height <= 0) return;
    setCardBox((prev) =>
      clampDrawingFramePosition(
        prev.leftPct,
        prev.topPct,
        prev.widthPct,
        frameRect.width,
        frameRect.height
      )
    );
  }, [aspect]);

  // Reflect keyboard arrow nudges from overlayView.x / overlayView.y when changed externally.
  const prevOverlayPosRef = useRef<{ x?: number; y?: number }>({
    x: overlayView.x,
    y: overlayView.y,
  });
  useEffect(() => {
    if (
      overlayView.x !== prevOverlayPosRef.current.x ||
      overlayView.y !== prevOverlayPosRef.current.y
    ) {
      prevOverlayPosRef.current = { x: overlayView.x, y: overlayView.y };
      if (typeof overlayView.x === 'number' && typeof overlayView.y === 'number') {
        const frameRect = stageFrameRef.current?.getBoundingClientRect();
        const fw = frameRect?.width || 600;
        const fh = frameRect?.height || 600;
        setCardBox((prev) =>
          clampDrawingFramePosition(overlayView.x!, overlayView.y!, prev.widthPct, fw, fh)
        );
      }
    }
  }, [overlayView.x, overlayView.y]);

  // Sync scale changes from + / - toolbar or hotkeys.
  const prevScaleRef = useRef(overlayView.scale);
  useEffect(() => {
    if (overlayView.scale !== prevScaleRef.current) {
      prevScaleRef.current = overlayView.scale;
      const baseW = getProductZonePresetBox(zonePreset, aspect).widthPct;
      const targetW = Math.max(18, Math.min(94, Math.round(baseW * overlayView.scale)));
      setCardBox((prev) => ({ ...prev, widthPct: targetW }));
    }
  }, [overlayView.scale, zonePreset, aspect]);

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
    const timer = window.setInterval(paint, 140);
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
    async (deviceId?: string, resolutionOverride?: CameraResolutionId) => {
      logFunctionCall('StagePreview.startCamera', {
        hasDeviceId: Boolean(deviceId),
        resolution: resolutionOverride || cameraResolution,
      });
      setCameraError(null);
      setCameraConnecting(true);
      stopMediaStream(streamRef.current);
      streamRef.current = null;

      try {
        const targetId = deviceId || selectedDeviceId || undefined;
        const result = await requestWebcamStream(targetId, resolutionOverride || cameraResolution);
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
    [selectedDeviceId, cameraResolution, onCameraStateChange]
  );

  // Wire `C` hotkey ref to toggle camera cleanly.
  useEffect(() => {
    toggleCameraRef.current = () => {
      if (cameraActive) {
        stopCamera();
      } else {
        void startCamera();
      }
    };
    return () => {
      toggleCameraRef.current = null;
    };
  }, [cameraActive, startCamera, stopCamera, toggleCameraRef]);

  // Stop all media tracks reliably on unmount.
  useEffect(() => {
    return () => {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  // Expose un-mirrored 768×768 JPEG capture for Camera AI.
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

  // Mount sanitized F13 SVG via DOMParser & extract deterministic scene graph + part groups.
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    host.replaceChildren();
    svgElRef.current = null;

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
    svgEl.style.overflow = 'visible';

    host.appendChild(svgEl);
    svgElRef.current = svgEl;

    const frameId = window.requestAnimationFrame(() => {
      const extracted = extractSceneGraphFromSvg(svgEl);
      setScene(extracted);
      onSceneGraphRef.current(extracted);

      // Tag shape & leader elements with deterministic `data-part-id` and create faint ghost layer.
      const shapeEls = Array.from(
        svgEl.querySelectorAll<SVGGraphicsElement>(
          'path, rect, circle, ellipse, polygon, polyline, line'
        )
      );
      const ghostGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      ghostGroup.setAttribute('data-ghost-layer', 'true');
      ghostGroup.style.pointerEvents = 'none';

      const partLabelsLocal = getPartLabelsTopToBottom(extracted);
      partLabelsLocal.forEach((lbl) => {
        const indices = [
          ...(lbl.shapeElementIndices ?? []),
          ...(lbl.leaderElementIndices ?? []),
        ];
        indices.forEach((idx) => {
          const el = shapeEls[idx];
          if (!el) return;
          el.setAttribute('data-part-id', lbl.id);
          // Create a faint dashed ghost clone shown whenever this part is detached.
          if ((lbl.shapeElementIndices ?? []).includes(idx)) {
            const ghost = el.cloneNode(true) as SVGGraphicsElement;
            ghost.removeAttribute('data-part-id');
            ghost.setAttribute('data-ghost-for', lbl.id);
            ghost.setAttribute('fill', 'none');
            ghost.setAttribute('stroke', '#14B8A6');
            ghost.setAttribute('stroke-width', '2.5');
            ghost.setAttribute('stroke-dasharray', '7 5');
            ghost.style.opacity = '0';
            ghost.style.transition = 'opacity 180ms ease';
            ghostGroup.appendChild(ghost);
          }
        });
      });

      if (ghostGroup.childNodes.length > 0) {
        svgEl.insertBefore(ghostGroup, svgEl.firstChild?.nextSibling ?? null);
      }

      // Hide raw SVG <text> so our crisp interactive pills render cleanly without doubling.
      if (partLabelsLocal.length > 0) {
        svgEl.querySelectorAll('text').forEach((t) => {
          t.style.opacity = '0';
          t.style.pointerEvents = 'none';
        });
      }

      // Build animation: draw body first, then each part flies in and attaches!
      if (animateBuildKey > 0) {
        svgEl.classList.add('cohost-svg-animate-build');
        const explodeStart = computeExplodeOffsets(
          partLabelsLocal,
          extracted.viewBox.width || 800,
          extracted.viewBox.height || 800,
          90
        );
        partLabelsLocal.forEach((lbl, partIdx) => {
          const startOff = explodeStart[lbl.id];
          if (!startOff) return;
          const partEls = svgEl.querySelectorAll<SVGGraphicsElement>(`[data-part-id="${lbl.id}"]`);
          partEls.forEach((el) => {
            el.style.transition = 'none';
            el.style.opacity = '0';
            el.style.transform = `translate(${startOff.dx}px, ${startOff.dy}px)`;
          });
          window.setTimeout(() => {
            partEls.forEach((el) => {
              el.style.transition =
                'transform 460ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease';
              el.style.opacity = '1';
              el.style.transform = 'translate(0px, 0px)';
            });
          }, 420 + partIdx * 95);
        });
      }
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [svgMarkup, overlayVisible, animateBuildKey]);

  // Apply detached part transforms + dashed ghosts whenever `overlayView.parts` changes.
  useEffect(() => {
    const svgEl = svgElRef.current;
    if (!svgEl) return;

    const partEls = svgEl.querySelectorAll<SVGGraphicsElement>('[data-part-id]');
    partEls.forEach((el) => {
      const pid = el.getAttribute('data-part-id') || '';
      const off = detachedParts[pid];
      const isMoved = Boolean(off && (Math.abs(off.dx) > 0.5 || Math.abs(off.dy) > 0.5));
      el.style.transition =
        snappedPartId === pid
          ? 'transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1)'
          : resetEaseActive
            ? `transform ${APP_CONFIG.parts.resetEaseMs}ms cubic-bezier(0.16, 1, 0.3, 1)`
            : partDragRef.current.active && partDragRef.current.labelId === pid
              ? 'none'
              : 'transform 280ms cubic-bezier(0.16, 1, 0.3, 1)';
      el.style.transform = isMoved ? `translate(${off.dx}px, ${off.dy}px)` : 'translate(0px, 0px)';
      el.style.cursor = detachMode ? 'grab' : 'default';
    });

    const ghostEls = svgEl.querySelectorAll<SVGGraphicsElement>('[data-ghost-for]');
    ghostEls.forEach((gEl) => {
      const pid = gEl.getAttribute('data-ghost-for') || '';
      const off = detachedParts[pid];
      const isMoved = Boolean(off && (Math.abs(off.dx) > 0.5 || Math.abs(off.dy) > 0.5));
      gEl.style.opacity = isMoved ? '0.42' : '0';
    });
  }, [detachedParts, detachMode, resetEaseActive, snappedPartId, scene]);

  const partLabels = useMemo(() => (scene ? getPartLabelsTopToBottom(scene) : []), [scene]);

  const highlightedLabel: SceneLabel | null = useMemo(() => {
    if (!activeHighlight || !scene) return null;
    const needle = activeHighlight.trim().toLowerCase();
    return scene.labels.find((l) => l.text.trim().toLowerCase() === needle) ?? null;
  }, [scene, activeHighlight]);

  const hasDetachedParts = useMemo(
    () =>
      Object.values(detachedParts).some(
        (off) => Math.abs(off.dx) > 1 || Math.abs(off.dy) > 1
      ),
    [detachedParts]
  );

  // Switch 3D mode (Explode automatically detaches all parts outward along their anchor vector).
  const handleSelect3DMode = (mode: OverlayViewMode) => {
    logFunctionCall('StagePreview.select3DMode', { mode });
    if (mode === 'explode') {
      const explodeMap = computeExplodeOffsets(
        partLabels,
        scene?.viewBox.width || 800,
        scene?.viewBox.height || 800
      );
      onUpdateOverlayView({
        mode: 'explode',
        rx: overlayView.rx === 0 ? 12 : overlayView.rx,
        ry: overlayView.ry === 0 ? -18 : overlayView.ry,
        parts: explodeMap,
      });
    } else if (mode === 'tilt') {
      onUpdateOverlayView({
        mode: 'tilt',
        rx: overlayView.rx === 0 ? 10 : overlayView.rx,
        ry: overlayView.ry === 0 ? -14 : overlayView.ry,
        parts: {},
      });
    } else {
      setRotateDragActive(false);
      onUpdateOverlayView({ mode: 'flat', rx: 0, ry: 0, parts: {} });
    }
  };

  // Rotate button in mini-toolbar: in Flat mode switches to Tilt first, otherwise toggles mouse-rotate.
  const handleClickRotateTool = () => {
    if (overlayView.mode === 'flat') {
      setRotateDragActive(true);
      onUpdateOverlayView({ mode: 'tilt', rx: 10, ry: -14 });
    } else {
      setRotateDragActive((v) => !v);
    }
  };

  // Attach all detached parts cleanly.
  const handleAttachAllParts = () => {
    logFunctionCall('StagePreview.attachAllParts');
    onUpdateOverlayView({
      parts: {},
      labelOffsets: {},
      ...(overlayView.mode === 'explode' ? { mode: 'flat', rx: 0, ry: 0 } : {}),
    });
  };

  // Drag anywhere on the drawing card (moves card in normal mode, rotates in Tilt/Explode rotate mode, or drags part in Detach mode).
  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement | SVGElement | null;
    if (target?.closest('button, input, select')) return;

    // In Detach mode, check if user grabbed an SVG shape belonging to a part group.
    if (detachMode && target) {
      const partEl = target.closest('[data-part-id]') as Element | null;
      const pid = partEl?.getAttribute('data-part-id');
      if (pid) {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        const cur = detachedParts[pid] ?? { dx: 0, dy: 0 };
        partDragRef.current = {
          active: true,
          kind: 'part',
          labelId: pid,
          startX: e.clientX,
          startY: e.clientY,
          originDx: cur.dx,
          originDy: cur.dy,
          moved: false,
        };
        return;
      }
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const shouldRotate =
      (overlayView.mode === 'tilt' || overlayView.mode === 'explode') &&
      (rotateDragActive || !target?.closest('[data-card-move-handle]'));

    cardDragRef.current = {
      mode: shouldRotate ? 'rotate' : 'move',
      startX: e.clientX,
      startY: e.clientY,
      originLeftPct: cardBox.leftPct,
      originTopPct: cardBox.topPct,
      originRx: overlayView.rx,
      originRy: overlayView.ry,
      moved: false,
    };
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    // Handle SVG shape part detach dragging
    if (partDragRef.current.active && partDragRef.current.kind === 'part') {
      const svgRect = svgHostRef.current?.getBoundingClientRect();
      const vbW = scene?.viewBox.width || 800;
      const vbH = scene?.viewBox.height || 800;
      const scaleX = svgRect && svgRect.width > 0 ? vbW / svgRect.width : 2;
      const scaleY = svgRect && svgRect.height > 0 ? vbH / svgRect.height : 2;
      const rawDxPx = e.clientX - partDragRef.current.startX;
      const rawDyPx = e.clientY - partDragRef.current.startY;
      if (Math.hypot(rawDxPx, rawDyPx) > 3) partDragRef.current.moved = true;
      const nextDx = Math.round(partDragRef.current.originDx + rawDxPx * scaleX);
      const nextDy = Math.round(partDragRef.current.originDy + rawDyPx * scaleY);
      onUpdateOverlayView({
        parts: {
          ...detachedParts,
          [partDragRef.current.labelId]: { dx: nextDx, dy: nextDy },
        },
      });
      return;
    }

    if (cardDragRef.current.mode === 'none') return;
    const dxPx = e.clientX - cardDragRef.current.startX;
    const dyPx = e.clientY - cardDragRef.current.startY;
    if (Math.hypot(dxPx, dyPx) > 3) cardDragRef.current.moved = true;

    if (cardDragRef.current.mode === 'rotate') {
      const nextRy = Math.max(-45, Math.min(45, Math.round(cardDragRef.current.originRy + dxPx * 0.35)));
      const nextRx = Math.max(-40, Math.min(40, Math.round(cardDragRef.current.originRx - dyPx * 0.35)));
      onUpdateOverlayView({ rx: nextRx, ry: nextRy });
      return;
    }

    const frameRect = stageFrameRef.current?.getBoundingClientRect();
    const fw = frameRect?.width || 500;
    const fh = frameRect?.height || 500;
    const nextLeftPct = cardDragRef.current.originLeftPct + (dxPx / fw) * 100;
    const nextTopPct = cardDragRef.current.originTopPct + (dyPx / fh) * 100;
    const clamped = clampDrawingFramePosition(nextLeftPct, nextTopPct, cardBox.widthPct, fw, fh);
    setCardBox(clamped);
  };

  const handleCardPointerUp = () => {
    if (partDragRef.current.active && partDragRef.current.kind === 'part') {
      const pid = partDragRef.current.labelId;
      partDragRef.current.active = false;
      const cur = detachedParts[pid];
      const svgRect = svgHostRef.current?.getBoundingClientRect();
      const vbW = scene?.viewBox.width || 800;
      const vbH = scene?.viewBox.height || 800;
      if (cur && svgRect && svgRect.width > 0 && svgRect.height > 0) {
        const dxPx = (cur.dx / vbW) * svgRect.width;
        const dyPx = (cur.dy / vbH) * svgRect.height;
        if (shouldSnapAttach(dxPx, dyPx)) {
          setSnappedPartId(pid);
          const nextParts = { ...detachedParts };
          delete nextParts[pid];
          onUpdateOverlayView({ parts: nextParts });
          window.setTimeout(() => setSnappedPartId(null), 300);
        }
      }
      return;
    }

    if (cardDragRef.current.mode === 'move' && cardDragRef.current.moved) {
      prevOverlayPosRef.current = { x: cardBox.leftPct, y: cardBox.topPct };
      onUpdateOverlayView({ x: cardBox.leftPct, y: cardBox.topPct, widthPct: cardBox.widthPct });
    }
    cardDragRef.current.mode = 'none';
  };

  // Double-click drawing card recenters cleanly.
  const handleCardDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    logFunctionCall('StagePreview.recenterCard');
    const centeredLeft = Number(((100 - cardBox.widthPct) / 2).toFixed(2));
    const centeredTop = aspect === 'vertical' ? 20 : 12;
    setCardBox((prev) => ({ ...prev, leftPct: centeredLeft, topPct: centeredTop }));
    prevOverlayPosRef.current = { x: centeredLeft, y: centeredTop };
    onUpdateOverlayView({ x: centeredLeft, y: centeredTop });
  };

  // 4-Corner Resize handlers (NW, NE, SW, SE)
  const handleCornerResizeDown = (
    corner: CornerHandle,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = {
      active: true,
      corner,
      startX: e.clientX,
      startY: e.clientY,
      originLeftPct: cardBox.leftPct,
      originTopPct: cardBox.topPct,
      originWidthPct: cardBox.widthPct,
    };
  };

  const handleCornerResizeMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!resizeRef.current.active) return;
    const frameRect = stageFrameRef.current?.getBoundingClientRect();
    const fw = frameRect?.width || 450;
    const fh = frameRect?.height || 450;
    const dxPct = ((e.clientX - resizeRef.current.startX) / fw) * 100;
    const dyPct = ((e.clientY - resizeRef.current.startY) / fh) * 100;
    const { corner, originLeftPct, originTopPct, originWidthPct } = resizeRef.current;

    let nextWidth = originWidthPct;
    let nextLeft = originLeftPct;
    let nextTop = originTopPct;

    if (corner === 'se') {
      nextWidth = originWidthPct + dxPct;
    } else if (corner === 'sw') {
      nextWidth = originWidthPct - dxPct;
      nextLeft = originLeftPct + (originWidthPct - Math.max(18, Math.min(94, nextWidth)));
    } else if (corner === 'ne') {
      nextWidth = originWidthPct + dxPct;
      nextTop = originTopPct + dyPct * 0.5;
    } else if (corner === 'nw') {
      nextWidth = originWidthPct - dxPct;
      nextLeft = originLeftPct + (originWidthPct - Math.max(18, Math.min(94, nextWidth)));
      nextTop = originTopPct + dyPct * 0.5;
    }

    const clamped = clampDrawingFramePosition(nextLeft, nextTop, nextWidth, fw, fh);
    setCardBox(clamped);
    const baseW = getProductZonePresetBox(zonePreset, aspect).widthPct;
    const nextScale = Number(Math.max(0.4, Math.min(1.8, clamped.widthPct / baseW)).toFixed(2));
    prevScaleRef.current = nextScale;
    onUpdateOverlayView({ scale: nextScale, widthPct: clamped.widthPct });
  };

  const handleCornerResizeUp = () => {
    resizeRef.current.active = false;
  };

  // Dragging a label pill: in Detach mode moves the entire part group (shapes + leader + label);
  // in Normal mode tidies only the label pill while the leader line stays anchored.
  const handleLabelPointerDown = (
    lbl: SceneLabel,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const isDetach = detachMode;
    const cur = isDetach
      ? detachedParts[lbl.id] ?? { dx: 0, dy: 0 }
      : labelOffsets[lbl.id] ?? { dx: 0, dy: 0 };
    partDragRef.current = {
      active: true,
      kind: isDetach ? 'part' : 'label',
      labelId: lbl.id,
      startX: e.clientX,
      startY: e.clientY,
      originDx: cur.dx,
      originDy: cur.dy,
      moved: false,
    };
  };

  const handleLabelPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!partDragRef.current.active) return;
    const svgRect = svgHostRef.current?.getBoundingClientRect();
    const vbW = scene?.viewBox.width || 800;
    const vbH = scene?.viewBox.height || 800;
    const scaleX = svgRect && svgRect.width > 0 ? vbW / svgRect.width : 2;
    const scaleY = svgRect && svgRect.height > 0 ? vbH / svgRect.height : 2;
    const rawDxPx = e.clientX - partDragRef.current.startX;
    const rawDyPx = e.clientY - partDragRef.current.startY;
    if (Math.hypot(rawDxPx, rawDyPx) > 4) partDragRef.current.moved = true;
    const nextDx = Math.round(partDragRef.current.originDx + rawDxPx * scaleX);
    const nextDy = Math.round(partDragRef.current.originDy + rawDyPx * scaleY);

    if (partDragRef.current.kind === 'part') {
      onUpdateOverlayView({
        parts: {
          ...detachedParts,
          [partDragRef.current.labelId]: { dx: nextDx, dy: nextDy },
        },
      });
    } else {
      onUpdateOverlayView({
        labelOffsets: {
          ...labelOffsets,
          [partDragRef.current.labelId]: { dx: nextDx, dy: nextDy },
        },
      });
    }
  };

  const handleLabelPointerUp = (lbl: SceneLabel) => {
    const wasMoved = partDragRef.current.moved;
    const kind = partDragRef.current.kind;
    partDragRef.current.active = false;

    if (!wasMoved) {
      logFunctionCall('StagePreview.tapLabelPill', { label: lbl.text });
      onTapSvgLabel(lbl);
      return;
    }

    if (kind === 'part') {
      const cur = detachedParts[lbl.id];
      const svgRect = svgHostRef.current?.getBoundingClientRect();
      const vbW = scene?.viewBox.width || 800;
      const vbH = scene?.viewBox.height || 800;
      if (cur && svgRect && svgRect.width > 0 && svgRect.height > 0) {
        const dxPx = (cur.dx / vbW) * svgRect.width;
        const dyPx = (cur.dy / vbH) * svgRect.height;
        if (shouldSnapAttach(dxPx, dyPx)) {
          setSnappedPartId(lbl.id);
          const nextParts = { ...detachedParts };
          delete nextParts[lbl.id];
          onUpdateOverlayView({ parts: nextParts });
          window.setTimeout(() => setSnappedPartId(null), 300);
        }
      }
    }
  };

  // Draggable lower-third bar: drag up/down to dock at top or bottom of stage frame.
  const handleLowerThirdPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lowerThirdDragRef.current = { active: true, startY: e.clientY };
  };

  const handleLowerThirdPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!lowerThirdDragRef.current.active) return;
    lowerThirdDragRef.current.active = false;
    const frameRect = stageFrameRef.current?.getBoundingClientRect();
    if (!frameRect) return;
    const midY = frameRect.top + frameRect.height / 2;
    const nextPos = e.clientY < midY ? 'top' : 'bottom';
    if (nextPos !== lowerThirdPos) {
      onUpdateOverlayView({ lowerThirdPos: nextPos });
    }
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

  const isVertical = aspect === 'vertical';
  const hasAlignedPhoto = Boolean(product?.generatedPhotoDataUrl);
  const effectiveBlend = hasAlignedPhoto ? photoBlendPct : 0;
  const is3DActive = overlayView.mode === 'tilt' || overlayView.mode === 'explode';
  const cardTransform3D = is3DActive
    ? `perspective(1100px) rotateX(${overlayView.rx}deg) rotateY(${overlayView.ry}deg)`
    : undefined;
  const scalePercent = Math.round(overlayView.scale * 100);
  const vbW = scene?.viewBox.width || 800;
  const vbH = scene?.viewBox.height || 800;

  return (
    <section
      aria-label="Live broadcast stage preview"
      data-testid="stage-preview"
      className="flex h-full min-h-0 w-full flex-col items-center justify-between gap-2"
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
          {/* Layer 1: Real Webcam (<video>) or Calm Studio Backdrop */}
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

          {/* Slim Centered Pill When Camera Is Off — Never Blocks Stage */}
          {!cameraActive && (
            <div className="pointer-events-none absolute top-3.5 left-1/2 z-10 -translate-x-1/2">
              <button
                type="button"
                data-testid="camera-off-pill"
                disabled={cameraConnecting}
                onClick={() => void startCamera()}
                className="pointer-events-auto inline-flex h-8 items-center gap-2 rounded-full border border-white/15 bg-[#12151C]/82 px-3.5 text-[12px] font-medium text-[#E8EAF0] shadow-sm backdrop-blur-md hover:border-[#14B8A6] cursor-pointer whitespace-nowrap"
              >
                <CameraOff className="h-3.5 w-3.5 text-[#8A91A3]" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {cameraConnecting
                    ? 'Starting camera…'
                    : cameraError
                      ? 'Camera blocked · Retry (C)'
                      : 'Camera off · Turn on (C)'}
                </span>
              </button>
            </div>
          )}

          {/* Top-Right Active Voice or Partner Micro-Tag */}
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

          {/* Layer 2 & 3: Freely Movable, 4-Corner Resizable F13 Drawing Card */}
          {overlayVisible && (
            <div
              data-testid="interactive-svg-overlay"
              data-zone-preset={zonePreset}
              data-photo-blend={effectiveBlend}
              data-view-mode={overlayView.mode}
              data-detach-mode={detachMode ? 'true' : 'false'}
              onPointerDown={handleCardPointerDown}
              onPointerMove={handleCardPointerMove}
              onPointerUp={handleCardPointerUp}
              onDoubleClick={handleCardDoubleClick}
              style={{
                left: `${cardBox.leftPct}%`,
                top: `${cardBox.topPct}%`,
                width: `${cardBox.widthPct}%`,
                touchAction: 'none',
                transition: resetEaseActive
                  ? `left ${APP_CONFIG.parts.resetEaseMs}ms cubic-bezier(0.16,1,0.3,1), top ${APP_CONFIG.parts.resetEaseMs}ms cubic-bezier(0.16,1,0.3,1), width ${APP_CONFIG.parts.resetEaseMs}ms cubic-bezier(0.16,1,0.3,1)`
                  : undefined,
              }}
              className="group absolute z-10 select-none"
            >
              {/* Floating Hover Mini-Toolbar: Icon + Word + Key Chip */}
              <div
                data-testid="drawing-hover-toolbar"
                onPointerDown={(e) => e.stopPropagation()}
                className={`mb-1.5 flex flex-wrap items-center justify-center gap-1 rounded-[10px] border border-[#232836] bg-[#12151C]/92 px-1.5 py-1 text-[10px] text-[#E8EAF0] shadow-lg backdrop-blur-md transition-opacity duration-150 ${
                  detachMode || rotateDragActive || hasDetachedParts
                    ? 'opacity-100'
                    : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                }`}
              >
                <button
                  type="button"
                  data-testid="mini-tool-build"
                  onClick={onReplayAnimateBuild}
                  className="inline-flex h-6 items-center gap-1 rounded-[7px] px-1.5 font-medium hover:bg-white/10 cursor-pointer"
                >
                  <Sparkles className="h-3 w-3 text-[#14B8A6]" aria-hidden="true" />
                  <span>Build</span>
                  <span className="cohost-kbd">B</span>
                </button>
                {hasAlignedPhoto && (
                  <button
                    type="button"
                    data-testid="mini-tool-photo"
                    onClick={onFlipPhotoBlend}
                    className={`inline-flex h-6 items-center gap-1 rounded-[7px] px-1.5 font-medium cursor-pointer ${
                      effectiveBlend >= 50 ? 'bg-[#14B8A6]/20 text-[#14B8A6]' : 'hover:bg-white/10'
                    }`}
                  >
                    <ImageIcon className="h-3 w-3 text-[#14B8A6]" aria-hidden="true" />
                    <span>Photo</span>
                    <span className="cohost-kbd">P</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="mini-tool-rotate"
                  aria-pressed={is3DActive}
                  onClick={handleClickRotateTool}
                  title="Drag on card or press J / L to rotate 3D"
                  className={`inline-flex h-6 items-center gap-1 rounded-[7px] px-1.5 font-medium cursor-pointer ${
                    is3DActive ? 'bg-[#14B8A6]/20 text-[#14B8A6]' : 'hover:bg-white/10'
                  }`}
                >
                  <Rotate3d className="h-3 w-3 text-[#14B8A6]" aria-hidden="true" />
                  <span>Rotate</span>
                  <span className="cohost-kbd">J/L</span>
                </button>
                <button
                  type="button"
                  data-testid="mini-tool-detach"
                  aria-pressed={detachMode}
                  onClick={onToggleDetachMode}
                  className={`inline-flex h-6 items-center gap-1 rounded-[7px] px-1.5 font-medium cursor-pointer ${
                    detachMode ? 'bg-[#14B8A6] text-[#0B0D12] font-semibold' : 'hover:bg-white/10'
                  }`}
                >
                  <Unlink2 className="h-3 w-3" aria-hidden="true" />
                  <span>Detach</span>
                  <span className="cohost-kbd">D</span>
                </button>
                {hasDetachedParts && (
                  <button
                    type="button"
                    data-testid="mini-tool-attach-all"
                    onClick={handleAttachAllParts}
                    className="inline-flex h-6 items-center gap-1 rounded-[7px] bg-[#F5B544] px-1.5 font-semibold text-[#0B0D12] hover:brightness-95 cursor-pointer"
                  >
                    <Link2 className="h-3 w-3" aria-hidden="true" />
                    <span>Attach all</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="mini-tool-reset"
                  onClick={() => {
                    setRotateDragActive(false);
                    onResetOverlayView();
                  }}
                  className="inline-flex h-6 items-center gap-1 rounded-[7px] px-1.5 font-medium hover:bg-white/10 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3 text-[#14B8A6]" aria-hidden="true" />
                  <span>Reset</span>
                  <span className="cohost-kbd">R</span>
                </button>
                <button
                  type="button"
                  data-testid="mini-tool-hide"
                  onClick={onHideOverlay}
                  className="inline-flex h-6 items-center gap-1 rounded-[7px] px-1.5 font-medium hover:bg-white/10 cursor-pointer"
                >
                  <EyeOff className="h-3 w-3 text-[#8A91A3]" aria-hidden="true" />
                  <span>Hide</span>
                  <span className="cohost-kbd">H</span>
                </button>
              </div>

              <div
                data-testid="f13-svg-card"
                style={cardTransform3D ? { transform: cardTransform3D } : undefined}
                className={`cohost-product-glass cohost-3d-stage relative rounded-[14px] p-2 ${
                  resetEaseActive ? 'transition-transform duration-300' : 'transition-transform duration-150'
                } ${overlayView.mode === 'explode' ? 'cohost-3d-explode' : ''} ${
                  is3DActive && rotateDragActive
                    ? 'cursor-grab active:cursor-grabbing'
                    : detachMode
                      ? 'cursor-default ring-1 ring-[#14B8A6]'
                      : 'cursor-grab active:cursor-grabbing'
                }`}
              >
                {/* Slim Header Bar (always moves the card even in 3D Rotate mode) */}
                <div
                  data-card-move-handle="true"
                  title="Drag anywhere to move · Double-click to recenter"
                  className="mb-1.5 flex cursor-grab items-center justify-between gap-1.5 px-1 text-[10px] active:cursor-grabbing"
                >
                  <span className="inline-flex min-w-0 items-center gap-1 font-medium text-[#5B6474] dark:text-[#8A91A3]">
                    <GripHorizontal
                      className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate font-mono-tabular uppercase">
                      {detachMode
                        ? 'Detach mode · Drag parts'
                        : effectiveBlend >= 95
                          ? 'F13 Photo'
                          : effectiveBlend > 5
                            ? `Split ${effectiveBlend}%`
                            : is3DActive
                              ? `3D ${overlayView.mode} (${overlayView.ry}°)`
                              : 'F13 Drawing'}
                    </span>
                  </span>

                  {hasDetachedParts && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={handleAttachAllParts}
                      className="inline-flex h-5 items-center gap-1 rounded-full bg-[#F5B544]/20 px-2 font-mono-tabular text-[10px] font-semibold text-[#F5B544] hover:bg-[#F5B544]/30 cursor-pointer"
                    >
                      Attach all
                    </button>
                  )}
                </div>

                {/* 1:1 Aligned F13 Drawing + Photo Reveal + Locked Draggable Labels */}
                <div className="relative aspect-square w-full overflow-visible rounded-[10px] bg-white/95 dark:bg-[#0B0D12]/90">
                  {product.drawStatus === 'drawing' ? (
                    <div
                      data-testid="stage-drawing-shimmer"
                      className="cohost-shimmer flex h-full w-full flex-col items-center justify-center gap-2 rounded-[10px] p-4 text-center"
                    >
                      <Sparkles
                        className="h-5 w-5 animate-pulse text-[#14B8A6]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="font-mono-tabular text-[11px] font-medium text-[#0F1218] dark:text-[#E8EAF0]">
                        Drawing with F13… {drawingElapsedSec ?? 0}s
                      </span>
                    </div>
                  ) : (
                    <>
                      {/* Base Layer: Sanitized F13 SVG Vector Drawing */}
                      <div ref={svgHostRef} className="absolute inset-0 h-full w-full p-1.5" />

                      {/* Wipe Layer: 1:1 Aligned F13 Studio Photo (`photo: true`) */}
                      {hasAlignedPhoto && product.generatedPhotoDataUrl && (
                        <div
                          data-testid="stage-photo-reveal-layer"
                          style={{
                            clipPath: `inset(0 ${100 - effectiveBlend}% 0 0)`,
                            transition: 'clip-path 120ms ease-out',
                          }}
                          className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden rounded-[10px]"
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

                      {/* Top Locked Layer: Leader Lines + Pulsing Ring + Draggable Inter 600 Pill Labels */}
                      {partLabels.length > 0 && (
                        <div
                          data-testid="stage-locked-labels"
                          className="pointer-events-none absolute inset-0 z-20"
                        >
                          <svg
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            className="h-full w-full overflow-visible"
                            aria-hidden="true"
                          >
                            {partLabels.map((lbl) => {
                              const isHighlighted = highlightedLabel?.id === lbl.id;
                              const partOff = detachedParts[lbl.id] ?? { dx: 0, dy: 0 };
                              const lblOff = labelOffsets[lbl.id] ?? { dx: 0, dy: 0 };
                              const partDxPct = (partOff.dx / vbW) * 100;
                              const partDyPct = (partOff.dy / vbH) * 100;
                              const lblDxPct = (lblOff.dx / vbW) * 100;
                              const lblDyPct = (lblOff.dy / vbH) * 100;

                              const rawX = lbl.bbox.x + lbl.bbox.w / 2;
                              const baseLabelX =
                                rawX < 34 ? 18 : rawX > 66 ? 82 : clampPct(rawX, 34, 66);
                              const baseLabelY = clampPct(lbl.bbox.y + lbl.bbox.h / 2, 10, 90);

                              const labelX = baseLabelX + partDxPct + lblDxPct;
                              const labelY = baseLabelY + partDyPct + lblDyPct;
                              const anchorX = lbl.anchor.x + partDxPct;
                              const anchorY = lbl.anchor.y + partDyPct;
                              const isDetached =
                                Math.abs(partOff.dx) > 1 || Math.abs(partOff.dy) > 1;

                              return (
                                <g key={lbl.id}>
                                  {isDetached && (
                                    <circle
                                      cx={lbl.anchor.x}
                                      cy={lbl.anchor.y}
                                      r="2.2"
                                      fill="none"
                                      stroke="#14B8A6"
                                      strokeWidth="0.5"
                                      strokeDasharray="1.2 1.2"
                                      strokeOpacity="0.65"
                                    />
                                  )}
                                  <line
                                    x1={labelX}
                                    y1={labelY}
                                    x2={anchorX}
                                    y2={anchorY}
                                    stroke="#14B8A6"
                                    strokeWidth={isHighlighted ? '0.9' : '0.5'}
                                    strokeOpacity={isHighlighted ? '1' : '0.8'}
                                  />
                                  <circle
                                    cx={anchorX}
                                    cy={anchorY}
                                    r={isHighlighted ? '1.8' : '1.1'}
                                    fill="#14B8A6"
                                  />
                                </g>
                              );
                            })}
                          </svg>

                          {/* Pulsing Teal Pointing Ring */}
                          {highlightedLabel && (() => {
                            const pOff = detachedParts[highlightedLabel.id] ?? { dx: 0, dy: 0 };
                            const ax = highlightedLabel.anchor.x + (pOff.dx / vbW) * 100;
                            const ay = highlightedLabel.anchor.y + (pOff.dy / vbH) * 100;
                            return (
                              <div
                                data-testid="stage-pointing-ring"
                                style={{ left: `${ax}%`, top: `${ay}%` }}
                                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                              >
                                <span className="cohost-ring-pulse block h-9 w-9 rounded-full border-2 border-[#14B8A6] bg-[#14B8A6]/18" />
                              </div>
                            );
                          })()}

                          {/* Interactive Draggable Pill Labels */}
                          {partLabels.map((lbl, idx) => {
                            const isHighlighted = highlightedLabel?.id === lbl.id;
                            const partOff = detachedParts[lbl.id] ?? { dx: 0, dy: 0 };
                            const lblOff = labelOffsets[lbl.id] ?? { dx: 0, dy: 0 };
                            const partDxPct = (partOff.dx / vbW) * 100;
                            const partDyPct = (partOff.dy / vbH) * 100;
                            const lblDxPct = (lblOff.dx / vbW) * 100;
                            const lblDyPct = (lblOff.dy / vbH) * 100;

                            const rawX = lbl.bbox.x + lbl.bbox.w / 2;
                            const baseLabelX =
                              rawX < 34 ? 18 : rawX > 66 ? 82 : clampPct(rawX, 34, 66);
                            const baseLabelY = clampPct(lbl.bbox.y + lbl.bbox.h / 2, 10, 90);
                            const finalX = baseLabelX + partDxPct + lblDxPct;
                            const finalY = baseLabelY + partDyPct + lblDyPct;
                            const isDetached =
                              Math.abs(partOff.dx) > 1 || Math.abs(partOff.dy) > 1;

                            return (
                              <button
                                key={`${lbl.id}-${animateBuildKey}`}
                                type="button"
                                data-testid={`stage-label-pill-${lbl.id}`}
                                onPointerDown={(e) => handleLabelPointerDown(lbl, e)}
                                onPointerMove={handleLabelPointerMove}
                                onPointerUp={() => handleLabelPointerUp(lbl)}
                                title={
                                  detachMode
                                    ? `Drag to detach ${lbl.text} (release near ghost to snap back)`
                                    : `Click to point & speak · Drag to reposition label`
                                }
                                style={{
                                  left: `${finalX}%`,
                                  top: `${finalY}%`,
                                  touchAction: 'none',
                                  animationDelay: `${idx * APP_CONFIG.photoReveal.labelStaggerMs}ms`,
                                }}
                                className={`cohost-label-pop pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 max-w-[52%] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold leading-tight ${
                                  detachMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                                } ${
                                  isHighlighted
                                    ? 'z-30 scale-105 border border-[#14B8A6] bg-[#14B8A6] text-[#0B0D12] cohost-active-glow'
                                    : isDetached
                                      ? 'z-25 border border-[#F5B544] bg-[#0B0D12]/95 text-[#F5B544]'
                                      : 'border border-white/15 bg-[#0B0D12]/90 text-[#E8EAF0] hover:border-[#14B8A6]'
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

                {/* 4-Corner Resize Handles (NW, NE, SW, SE) */}
                {(
                  [
                    { id: 'nw', cls: 'top-0.5 left-0.5 cursor-nwse-resize', border: 'border-t-2 border-l-2 rounded-tl' },
                    { id: 'ne', cls: 'top-0.5 right-0.5 cursor-nesw-resize', border: 'border-t-2 border-r-2 rounded-tr' },
                    { id: 'sw', cls: 'bottom-0.5 left-0.5 cursor-nesw-resize', border: 'border-b-2 border-l-2 rounded-bl' },
                    { id: 'se', cls: 'bottom-0.5 right-0.5 cursor-nwse-resize', border: 'border-b-2 border-r-2 rounded-br' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`stage-zone-resize-${c.id}`}
                    aria-label={`Resize drawing from ${c.id.toUpperCase()} corner`}
                    title="Drag corner to resize"
                    onPointerDown={(e) => handleCornerResizeDown(c.id, e)}
                    onPointerMove={handleCornerResizeMove}
                    onPointerUp={handleCornerResizeUp}
                    style={{ touchAction: 'none' }}
                    className={`absolute ${c.cls} z-30 flex h-5 w-5 items-center justify-center text-[#8A91A3]/60 opacity-70 hover:text-[#14B8A6] hover:opacity-100`}
                  >
                    <span className={`block h-2.5 w-2.5 ${c.border} border-current`} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Layer 4 & 5: Compact Draggable Lower-Third (Top or Bottom) + Answer Card + Pinned Chat */}
          <div
            className={`pointer-events-none absolute inset-x-3 z-20 flex flex-col gap-1.5 ${
              lowerThirdPos === 'top' ? 'top-3' : 'bottom-3'
            }`}
          >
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
                className="cohost-panel-enter pointer-events-auto rounded-[11px] border border-[#14B8A6]/45 bg-[#12151C]/92 px-3 py-2 text-[#E8EAF0] backdrop-blur-md"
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
                <p className="mt-0.5 line-clamp-2 text-[12px] font-medium leading-snug text-[#E8EAF0]">
                  {activeCard.a || activeCard.text}
                </p>
              </div>
            )}

            {/* Smaller Lower-Third Bar — Drag to Top or Bottom of Stage */}
            <div
              data-testid="stage-lower-third"
              data-dock={lowerThirdPos}
              onPointerDown={handleLowerThirdPointerDown}
              onPointerUp={handleLowerThirdPointerUp}
              title="Drag up or down to dock lower-third at top or bottom"
              style={{ touchAction: 'none' }}
              className="pointer-events-auto flex cursor-ns-resize items-center justify-between gap-2 rounded-[10px] border border-[#232836] bg-[#12151C]/88 px-3 py-1.5 text-[#E8EAF0] backdrop-blur-md"
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-[#8A91A3]/70" aria-hidden="true" />
                <h2
                  title={product.name}
                  className="truncate font-display text-[14px] font-bold leading-tight text-[#E8EAF0]"
                >
                  {product.name}
                </h2>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <span
                  data-testid="stage-product-price"
                  className="shrink-0 font-mono-tabular text-[13px] font-semibold text-[#F5B544]"
                >
                  {product.price}
                </span>
                <button
                  type="button"
                  data-testid="stage-buy-btn"
                  onClick={onShowBuyLink}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-[#F5B544] px-2.5 text-[11px] font-bold text-[#0B0D12] whitespace-nowrap hover:brightness-95 cursor-pointer"
                >
                  <ShoppingBag className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>Buy</span>
                </button>
                <button
                  type="button"
                  data-testid="stage-hide-overlay-btn"
                  aria-pressed={overlayVisible}
                  title={overlayVisible ? 'Hide drawing (H)' : 'Show drawing (H)'}
                  onClick={overlayVisible ? onHideOverlay : onShowOverlay}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2 text-[11px] font-medium text-[#E8EAF0] whitespace-nowrap hover:border-[#14B8A6] cursor-pointer"
                >
                  {overlayVisible ? (
                    <>
                      <EyeOff className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3 shrink-0 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Single Clean Non-Wrapping Bottom Toolbar Under Stage (1280px verified) */}
      <div
        data-testid="stage-bottom-toolbar"
        className="cohost-panel relative flex w-full shrink-0 items-center justify-between gap-1.5 px-2.5 py-1.5 text-[11px] md:flex-nowrap"
      >
        {/* Group 1: Cam ▾ Popover */}
        <div ref={camPopoverRef} className="relative shrink-0">
          <button
            type="button"
            data-testid="toolbar-camera-toggle"
            aria-expanded={camPopoverOpen}
            aria-haspopup="dialog"
            onClick={() => setCamPopoverOpen((v) => !v)}
            className={`inline-flex h-11 min-w-[44px] items-center gap-1 rounded-[9px] border px-2 font-medium whitespace-nowrap md:h-8 cursor-pointer ${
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
            <span>Cam</span>
            <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
          </button>

          {camPopoverOpen && (
            <div
              role="dialog"
              aria-label="Camera controls"
              data-testid="camera-popover"
              className="cohost-panel-enter absolute bottom-11 left-0 z-50 w-[264px] rounded-[12px] border border-[#E4E7EC] bg-white p-3.5 shadow-xl dark:border-[#232836] dark:bg-[#181C25]"
            >
              <div className="flex items-center justify-between border-b border-[#E4E7EC] pb-2 dark:border-[#232836]">
                <span className="font-display text-[13px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                  Camera
                </span>
                <span className="font-mono-tabular text-[10px] text-[#5B6474] dark:text-[#8A91A3]">
                  Key C
                </span>
              </div>

              <div className="mt-2.5 space-y-2.5">
                {devices.length > 0 && (
                  <div>
                    <label
                      htmlFor="cam-popover-device"
                      className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
                    >
                      Device
                    </label>
                    <select
                      id="cam-popover-device"
                      value={selectedDeviceId}
                      onChange={(e) => {
                        setSelectedDeviceId(e.target.value);
                        saveCameraDeviceId(e.target.value);
                        void startCamera(e.target.value);
                      }}
                      className="mt-1 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                    >
                      {devices.map((cam, idx) => (
                        <option key={cam.deviceId || idx} value={cam.deviceId}>
                          {cam.label || `Camera ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="cam-popover-resolution"
                    className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
                  >
                    Resolution
                  </label>
                  <select
                    id="cam-popover-resolution"
                    value={cameraResolution}
                    onChange={(e) => {
                      const next = e.target.value as CameraResolutionId;
                      onChangeCameraResolution(next);
                      if (cameraActive) {
                        void startCamera(selectedDeviceId, next);
                      }
                    }}
                    className="mt-1 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                  >
                    {APP_CONFIG.webcam.resolutions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center justify-between text-[12px] text-[#0F1218] dark:text-[#E8EAF0]">
                  <span className="inline-flex items-center gap-1.5">
                    <FlipHorizontal2 className="h-3.5 w-3.5 text-[#14B8A6]" aria-hidden="true" />
                    <span>Mirror preview</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={mirrorCamera}
                    onChange={handleToggleMirror}
                    className="h-4 w-4 accent-[#14B8A6]"
                  />
                </label>

                {cameraError && (
                  <p role="alert" className="text-[11px] leading-snug text-[#EF4444]">
                    {cameraError}
                  </p>
                )}

                <button
                  type="button"
                  data-testid="cam-popover-allow-stop-btn"
                  disabled={cameraConnecting}
                  onClick={() => (cameraActive ? stopCamera() : void startCamera())}
                  className={`inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[8px] text-[12px] font-semibold cursor-pointer ${
                    cameraActive
                      ? 'border border-[#EF4444]/40 bg-[#EF4444]/12 text-[#EF4444]'
                      : 'bg-[#14B8A6] text-[#0B0D12] hover:bg-[#0D9488]'
                  }`}
                >
                  {cameraError ? (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {cameraActive
                      ? 'Stop camera'
                      : cameraConnecting
                        ? 'Connecting…'
                        : 'Allow camera'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        <span className="hidden h-4 w-px shrink-0 bg-[#E4E7EC] md:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 2: Flat | Tilt | Explode */}
        <div
          role="group"
          aria-label="3D view mode"
          className="hidden shrink-0 items-center rounded-[9px] border border-[#E4E7EC] bg-[#F6F7F9] p-0.5 md:flex dark:border-[#232836] dark:bg-[#0B0D12]"
        >
          {(['flat', 'tilt', 'explode'] as const).map((mode) => {
            const active = overlayView.mode === mode;
            return (
              <button
                key={mode}
                type="button"
                data-testid={`stage-mode-${mode}`}
                aria-pressed={active}
                onClick={() => handleSelect3DMode(mode)}
                className={`h-7 rounded-[7px] px-2 font-medium capitalize whitespace-nowrap cursor-pointer ${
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

        <span className="hidden h-4 w-px shrink-0 bg-[#E4E7EC] md:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 3: - 100% + */}
        <div className="hidden shrink-0 items-center gap-0.5 rounded-[9px] border border-[#E4E7EC] bg-[#F6F7F9] px-1 py-0.5 md:flex dark:border-[#232836] dark:bg-[#0B0D12]">
          <button
            type="button"
            aria-label="Decrease drawing size"
            onClick={() => handleStepScale(-0.1)}
            className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0] cursor-pointer"
          >
            <Minus className="h-3 w-3" aria-hidden="true" />
          </button>
          <span
            data-testid="stage-scale-pct"
            className="min-w-[34px] text-center font-mono-tabular text-[10px] font-semibold text-[#0F1218] dark:text-[#E8EAF0]"
          >
            {scalePercent}%
          </span>
          <button
            type="button"
            aria-label="Increase drawing size"
            onClick={() => handleStepScale(0.1)}
            className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0] cursor-pointer"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        <span className="hidden h-4 w-px shrink-0 bg-[#E4E7EC] md:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 4: Build | Draw ◀▶ Photo | Detach */}
        <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5">
          <button
            type="button"
            data-testid="stage-build-btn"
            title="Replay animated build (B)"
            onClick={onReplayAnimateBuild}
            className="hidden h-8 shrink-0 items-center gap-1 rounded-[9px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 font-medium text-[#0F1218] whitespace-nowrap hover:border-[#14B8A6] md:inline-flex dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
            <span>Build</span>
          </button>

          <div
            title={hasAlignedPhoto ? 'Drawing ↔ Photo reveal (P flips, [ / ] step 10%)' : 'Redraw with photo:true to enable photo reveal'}
            className="flex h-11 min-w-0 max-w-[175px] flex-1 items-center gap-1.5 rounded-[9px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 md:h-8 dark:border-[#232836] dark:bg-[#0B0D12]"
          >
            <span className="shrink-0 text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
              Draw
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              data-testid="stage-photo-reveal-slider"
              aria-label="Drawing to Photo reveal"
              disabled={!hasAlignedPhoto}
              value={effectiveBlend}
              onChange={(e) => onChangePhotoBlend(Number(e.target.value))}
              className="h-1.5 min-w-[44px] flex-1 cursor-pointer accent-[#14B8A6] disabled:opacity-35"
            />
            <span className="shrink-0 text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
              Photo
            </span>
          </div>

          <button
            type="button"
            data-testid="stage-detach-btn"
            aria-pressed={detachMode}
            title="Toggle Detach parts mode (D)"
            onClick={onToggleDetachMode}
            className={`inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-[9px] border px-2 font-medium whitespace-nowrap md:h-8 cursor-pointer ${
              detachMode
                ? 'border-[#14B8A6] bg-[#14B8A6] font-semibold text-[#0B0D12]'
                : 'border-[#E4E7EC] bg-[#F6F7F9] text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
            }`}
          >
            <Unlink2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span className="hidden sm:inline">Detach</span>
          </button>
        </div>

        <span className="hidden h-4 w-px shrink-0 bg-[#E4E7EC] md:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 5: 16:9 / 9:16 */}
        <button
          type="button"
          data-testid="stage-aspect-toggle"
          title="Switch stage aspect ratio (9:16 ↔ 16:9)"
          onClick={() => onToggleAspect(isVertical ? 'landscape' : 'vertical')}
          className="hidden h-8 shrink-0 items-center rounded-[9px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 font-mono-tabular font-semibold text-[#0F1218] whitespace-nowrap hover:border-[#14B8A6] md:inline-flex dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
        >
          {isVertical ? '9:16' : '16:9'}
        </button>

        <span className="hidden h-4 w-px shrink-0 bg-[#E4E7EC] md:block dark:bg-[#232836]" aria-hidden="true" />

        {/* Group 6: Reset + Mobile "⋯" More Sheet Trigger */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="stage-reset-btn"
            title="Reset position, size, 3D, photo reveal & re-attach all parts (R)"
            onClick={() => {
              setRotateDragActive(false);
              onResetOverlayView();
            }}
            className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1 rounded-[9px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 font-medium text-[#5B6474] whitespace-nowrap hover:border-[#14B8A6] hover:text-[#0F1218] md:h-8 dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span className="hidden xl:inline">Reset</span>
          </button>

          <button
            type="button"
            data-testid="mobile-stage-more-btn"
            aria-label="More stage controls"
            onClick={() => setMobileMoreOpen(true)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-[9px] border border-[#E4E7EC] bg-[#F6F7F9] text-[#0F1218] md:hidden dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Mobile "⋯" Secondary Controls Bottom Sheet (< 768 px) */}
      {mobileMoreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Stage view controls"
          data-testid="mobile-stage-more-sheet"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMoreOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-xs md:hidden"
        >
          <div className="w-full space-y-4 rounded-t-[18px] border-t border-[#E4E7EC] bg-white p-4 pb-8 dark:border-[#232836] dark:bg-[#12151C]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[15px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                Stage Controls
              </h3>
              <button
                type="button"
                aria-label="Close stage controls"
                onClick={() => setMobileMoreOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#E4E7EC] text-[#5B6474] dark:border-[#232836] dark:text-[#8A91A3]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <span className="block text-[12px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
                  3D View
                </span>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {(['flat', 'tilt', 'explode'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleSelect3DMode(mode)}
                      className={`h-11 rounded-[10px] border text-[13px] font-semibold capitalize ${
                        overlayView.mode === mode
                          ? 'border-[#14B8A6] bg-[#14B8A6] text-[#0B0D12]'
                          : 'border-[#E4E7EC] bg-[#F6F7F9] text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleStepScale(-0.1)}
                  className="h-11 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] text-[13px] font-semibold text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]"
                >
                  − Size
                </button>
                <span className="flex h-11 items-center justify-center font-mono-tabular text-[13px] font-semibold text-[#0F1218] dark:text-[#E8EAF0]">
                  {scalePercent}%
                </span>
                <button
                  type="button"
                  onClick={() => handleStepScale(0.1)}
                  className="h-11 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] text-[13px] font-semibold text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]"
                >
                  + Size
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onReplayAnimateBuild();
                    setMobileMoreOpen(false);
                  }}
                  className="h-11 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] text-[13px] font-semibold text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]"
                >
                  Build (B)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleAspect(isVertical ? 'landscape' : 'vertical');
                    setMobileMoreOpen(false);
                  }}
                  className="h-11 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] font-mono-tabular text-[13px] font-semibold text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]"
                >
                  Aspect: {isVertical ? '9:16 → 16:9' : '16:9 → 9:16'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
