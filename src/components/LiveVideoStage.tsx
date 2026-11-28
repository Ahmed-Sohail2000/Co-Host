/**
 * Live Video (OBS Virtual Camera / Webcam) & Voice Transcription Stage for Co-Host
 *
 * Feature Overview:
 * Enables a pure video-first live-shopping workflow without requiring chat:
 * - Connects to OBS Virtual Camera or any webcam via `getUserMedia` (auto-
 *   preferring OBS Virtual Camera), OR runs an instant built-in **Demo Video**
 *   feed so the seller or jury can test live video-to-product creation even
 *   without a physical camera attached.
 * - Captures live seller voice transcription via browser Web Speech API
 *   (`SpeechRecognition` / `webkitSpeechRecognition`) with an editable live
 *   caption input.
 * - One-click **"Create Product + Scrape Specs"** captures the current video
 *   frame + transcript, invokes Gemini product extraction, web-scrapes verified
 *   specs via Tavily, generates a live F13 SVG overlay, and syncs OBS.
 * - Also includes a clean toggle for **Auto-Switch** (2 consecutive Gemini
 *   vision readings > 0.75 confidence) when cycling through catalog products.
 *
 * Use Cases:
 * - Video-only live selling: hold up a product on OBS, talk about it, and watch
 *   Co-Host create the product card, scrape Tavily specs, and build the SVG overlay.
 */

import {
  Camera,
  CameraOff,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Sparkles,
  Upload,
  Video,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { recognizeProductFrame } from '../services/geminiApiClient';
import { AutoCohostStreakTracker } from '../services/responseValidators';
import type { Product, SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface LiveVideoStageProps {
  products: Product[];
  activeProductId: string;
  activeLang: SupportedLang;
  isCreatingProduct: boolean;
  creationStep: string | null;
  onCreateProductFromVideo: (payload: {
    frameDataUrl?: string;
    transcript: string;
  }) => Promise<void>;
  onRecognizedProductSwitch: (product: Product, confidence: number) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type VideoSourceMode = 'off' | 'camera' | 'demo';

/**
 * Draw a crisp studio demo video frame onto an HTML canvas so users can test
 * live video capture and frame extraction without a physical webcam.
 *
 * @param canvas - Target HTMLCanvasElement.
 * @param tick - Animation counter.
 */
function renderDemoStudioFrame(canvas: HTMLCanvasElement, tick: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Radial studio key light
  const spot = ctx.createRadialGradient(w * 0.5, h * 0.44, 18, w * 0.5, h * 0.44, w * 0.48);
  spot.addColorStop(0, 'rgba(245, 158, 11, 0.16)');
  spot.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, w, h);

  // Subtle dark tabletop surface with soft specular horizon line
  const deskGrad = ctx.createLinearGradient(0, h * 0.78, 0, h);
  deskGrad.addColorStop(0, '#1e293b');
  deskGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = deskGrad;
  ctx.fillRect(0, h * 0.78, w, h * 0.22);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.78);
  ctx.lineTo(w, h * 0.78);
  ctx.stroke();

  // Soft shadow on desk under floating headphones
  const bob = Math.sin(tick * 0.06) * 5;
  const cx = w * 0.5;
  const cy = h * 0.45 + bob;

  ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.84, 82 - bob * 1.2, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, 68, Math.PI, 0, false);
  ctx.stroke();

  // Ear cups
  ctx.fillStyle = '#020617';
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(cx - 86, cy - 8, 34, 64, 14);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.roundRect(cx + 52, cy - 8, 34, 64, 14);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Studio badge
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fillRect(14, 14, 152, 26);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('OBS DEMO FEED · 1080P', 24, 31);
}

/**
 * Render the visual Live Video + Voice Transcription stage for creating
 * products and triggering OBS overlays directly from video.
 *
 * @param props - Catalog, active language, creation status, and handlers.
 * @returns Live video studio card.
 */
export function LiveVideoStage({
  products,
  activeProductId,
  activeLang,
  isCreatingProduct,
  creationStep,
  onCreateProductFromVideo,
  onRecognizedProductSwitch,
}: LiveVideoStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streakRef = useRef(
    new AutoCohostStreakTracker(
      APP_CONFIG.autoCohost.confidenceThreshold,
      APP_CONFIG.autoCohost.consecutiveReadingsRequired
    )
  );
  const recognizeBusyRef = useRef(false);

  const [sourceMode, setSourceMode] = useState<VideoSourceMode>('demo');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [autoSwitch, setAutoSwitch] = useState(false);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcript, setTranscript] = useState(
    'Noise cancelling wireless studio headphones with 30-hour battery and USB-C fast charge for €189'
  );
  const [uploadedFrameUrl, setUploadedFrameUrl] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      logFunctionCall('LiveVideoStage.startCamera', { hasDeviceId: Boolean(deviceId) });
      setCameraError(null);
      stopCamera();

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API unavailable here — using Demo Video feed.');
        setSourceMode('demo');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1280 } }
            : { width: { ideal: 1280 } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setSourceMode('camera');

        const all = await navigator.mediaDevices.enumerateDevices();
        const cams = all.filter((d) => d.kind === 'videoinput');
        setDevices(cams);
        if (!deviceId && cams.length > 0) {
          const obsCam = cams.find((c) => APP_CONFIG.autoCohost.preferredCameraPattern.test(c.label));
          setSelectedDeviceId((obsCam ?? cams[0]).deviceId);
        }
      } catch (err) {
        setCameraError(
          err instanceof Error ? `${err.message} (Demo feed active)` : 'Camera blocked — using Demo feed.'
        );
        setSourceMode('demo');
      }
    },
    [stopCamera]
  );

  // Stop camera and speech recognition cleanly on unmount.
  useEffect(() => {
    return () => {
      stopCamera();
      recognitionRef.current?.stop();
    };
  }, [stopCamera]);

  // Animate Demo Video canvas at lightweight ~12fps when in Demo mode.
  useEffect(() => {
    if (sourceMode !== 'demo' || uploadedFrameUrl) {
      return;
    }
    let tick = 0;
    const draw = () => {
      if (demoCanvasRef.current) {
        renderDemoStudioFrame(demoCanvasRef.current, tick);
        tick += 1;
      }
    };
    draw();
    const timer = window.setInterval(draw, 85);
    return () => window.clearInterval(timer);
  }, [sourceMode, uploadedFrameUrl]);

  // Optional Auto-Switch vision polling when live camera is running.
  useEffect(() => {
    if (!autoSwitch || sourceMode !== 'camera') {
      streakRef.current.reset();
      return;
    }
    const timer = window.setInterval(async () => {
      if (recognizeBusyRef.current || !videoRef.current || videoRef.current.readyState < 2) {
        return;
      }
      const frame = captureCurrentFrame();
      if (!frame) return;
      recognizeBusyRef.current = true;
      try {
        const res = await recognizeProductFrame({
          frameDataUrl: frame,
          productNames: products.map((p) => p.name),
        });
        const update = streakRef.current.record(res);
        if (update.shouldSwitchTo) {
          const matched = products.find(
            (p) => p.name.toLowerCase() === update.shouldSwitchTo!.toLowerCase()
          );
          if (matched && matched.id !== activeProductId) {
            onRecognizedProductSwitch(matched, res.confidence);
          }
        }
      } catch {
        // Skip failed frame silently.
      } finally {
        recognizeBusyRef.current = false;
      }
    }, APP_CONFIG.autoCohost.intervalMs);

    return () => window.clearInterval(timer);
  }, [autoSwitch, sourceMode, products, activeProductId, onRecognizedProductSwitch]);

  /**
   * Capture a 640px JPEG data URL from the active live camera, uploaded image,
   * or Demo Video canvas.
   *
   * @returns Base64 JPEG data URL or `undefined`.
   */
  const captureCurrentFrame = (): string | undefined => {
    if (uploadedFrameUrl) {
      return uploadedFrameUrl;
    }
    if (sourceMode === 'camera' && videoRef.current && videoRef.current.readyState >= 2) {
      const video = videoRef.current;
      const canvas = captureCanvasRef.current ?? document.createElement('canvas');
      captureCanvasRef.current = canvas;
      const w = APP_CONFIG.autoCohost.captureWidth;
      const h = Math.max(
        240,
        Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * w)
      );
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, w, h);
        return canvas.toDataURL('image/jpeg', APP_CONFIG.autoCohost.captureQuality);
      }
    }
    if (sourceMode === 'demo' && demoCanvasRef.current) {
      return demoCanvasRef.current.toDataURL('image/jpeg', 0.8);
    }
    return undefined;
  };

  /**
   * Toggle browser Web Speech API live seller transcription.
   */
  const handleToggleTranscription = () => {
    logFunctionCall('LiveVideoStage.handleToggleTranscription', { currentlyOn: isTranscribing });
    if (isTranscribing) {
      recognitionRef.current?.stop();
      setIsTranscribing(false);
      return;
    }

    const SpeechCtor = (
      window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      }
    ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechCtor) {
      setCameraError('Live mic transcription requires Chrome; you can type the spoken pitch below.');
      return;
    }

    const rec = new SpeechCtor();
    const langObj = APP_CONFIG.languages.find((l) => l.code === activeLang);
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = langObj?.bcp47 ?? 'en-US';
    rec.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i += 1) {
        combined += `${event.results[i][0].transcript} `;
      }
      setTranscript(combined.trim());
    };
    rec.onerror = () => setIsTranscribing(false);
    rec.onend = () => setIsTranscribing(false);
    recognitionRef.current = rec;
    rec.start();
    setIsTranscribing(true);
  };

  const handleUploadStill = (file: File | null) => {
    if (!file) return;
    if (file.size > APP_CONFIG.security.maxPhotoBytes) {
      setCameraError('Frame image must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedFrameUrl(reader.result);
        setCameraError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateNow = async () => {
    logFunctionCall('LiveVideoStage.handleCreateNow', {
      sourceMode,
      transcriptLength: transcript.length,
    });
    const frameDataUrl = captureCurrentFrame();
    await onCreateProductFromVideo({ frameDataUrl, transcript });
  };

  return (
    <section
      aria-label="Live video and voice transcription"
      className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 text-white dark:border-slate-800"
    >
      {/* Top Video Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
              sourceMode !== 'off' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{sourceMode === 'camera' ? 'OBS CAM' : sourceMode === 'demo' ? 'DEMO VIDEO' : 'OFF'}</span>
          </span>
          <span className="text-xs font-semibold text-slate-200">Live Video</span>
        </div>

        <div className="flex items-center gap-1.5">
          {devices.length > 1 && sourceMode === 'camera' && (
            <select
              aria-label="Camera source"
              value={selectedDeviceId}
              onChange={(e) => {
                setSelectedDeviceId(e.target.value);
                void startCamera(e.target.value);
              }}
              className="max-w-[130px] truncate rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
            >
              {devices.map((d, idx) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Cam ${idx + 1}`}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => {
              setUploadedFrameUrl(null);
              if (sourceMode === 'camera') {
                stopCamera();
                setSourceMode('demo');
              } else {
                void startCamera(selectedDeviceId || undefined);
              }
            }}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 whitespace-nowrap transition-colors hover:bg-slate-700 cursor-pointer"
          >
            {sourceMode === 'camera' ? (
              <>
                <CameraOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Demo feed</span>
              </>
            ) : (
              <>
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Use webcam</span>
              </>
            )}
          </button>

          <label className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors hover:bg-slate-700 cursor-pointer">
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Frame</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => handleUploadStill(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
      </div>

      {/* Video Viewport */}
      <div className="relative aspect-[16/10] w-full bg-slate-950">
        {uploadedFrameUrl ? (
          <img
            src={uploadedFrameUrl}
            alt="Captured product video frame"
            referrerPolicy="no-referrer"
            className="h-full w-full object-contain"
          />
        ) : (
          <>
            <video
              ref={videoRef}
              muted
              playsInline
              className={`h-full w-full object-cover ${sourceMode === 'camera' ? 'block' : 'hidden'}`}
            />
            {sourceMode === 'demo' && (
              <canvas
                ref={demoCanvasRef}
                width={640}
                height={400}
                data-testid="demo-video-canvas"
                className="block h-full w-full object-cover"
              />
            )}
          </>
        )}

        {/* Auto-switch toggle pill inside video corner */}
        {sourceMode === 'camera' && (
          <button
            type="button"
            role="switch"
            aria-checked={autoSwitch}
            onClick={() => setAutoSwitch((v) => !v)}
            className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              autoSwitch
                ? 'bg-blue-600 text-white'
                : 'bg-slate-900/80 text-slate-300 hover:bg-slate-900'
            }`}
          >
            <Video className="h-3 w-3" aria-hidden="true" />
            <span>Auto-detect {autoSwitch ? 'ON' : 'OFF'}</span>
          </button>
        )}

        {cameraError && (
          <div className="absolute inset-x-3 bottom-2 rounded-md bg-slate-900/90 px-2.5 py-1.5 text-[11px] text-amber-300">
            {cameraError}
          </div>
        )}
      </div>

      {/* Voice Transcription & One-Click Product Creation Dock */}
      <div className="space-y-2.5 border-t border-slate-800 bg-slate-900 p-3.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleTranscription}
            aria-pressed={isTranscribing}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              isTranscribing
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'border border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
            }`}
          >
            {isTranscribing ? (
              <>
                <MicOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Stop mic</span>
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Transcribe</span>
              </>
            )}
          </button>

          <input
            type="text"
            aria-label="Live video voice transcript"
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Speak or type product pitch from video…"
            className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>

        <button
          type="button"
          data-testid="create-product-from-video-btn"
          onClick={() => void handleCreateNow()}
          disabled={isCreatingProduct}
          className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 whitespace-nowrap transition-colors hover:bg-amber-300 disabled:opacity-60 cursor-pointer"
        >
          {isCreatingProduct ? (
            <>
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>{creationStep || 'Creating product & scraping Tavily…'}</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Create Product · Tavily Scrape + OBS SVG</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
}
