/**
 * Auto Co-Host Camera Recognition Panel (Optional Toggle)
 *
 * Feature Overview:
 * Lives behind the "Auto co-host" toggle on the LIVE screen. Enumerates local
 * video capture devices (automatically preferring "OBS Virtual Camera" when
 * present), captures a downscaled JPEG frame every 2 seconds, sends it to
 * `/api/gemini/recognize` with the catalog product names, and switches the
 * active shown product only after **two consecutive readings above 0.75**
 * confidence (`AutoCohostStreakTracker`).
 *
 * Use Cases:
 * - Hands-free product switching when the seller holds up a different item on stream.
 * - Cleanly disabled by default so manual product switching always stays reliable.
 */

import { Camera, VideoOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { recognizeProductFrame } from '../services/geminiApiClient';
import { AutoCohostStreakTracker } from '../services/responseValidators';
import type { Product } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface AutoCohostPanelProps {
  enabled: boolean;
  products: Product[];
  activeProductId: string;
  onRecognizedProductSwitch: (product: Product, confidence: number) => void;
}

/**
 * Render the Auto Co-Host webcam device selector, preview, and live confidence
 * readout whenever the toggle is active.
 *
 * @param props - Enabled toggle, product list, active product ID, and switch callback.
 * @returns Camera panel when enabled, otherwise null.
 */
export function AutoCohostPanel({
  enabled,
  products,
  activeProductId,
  onRecognizedProductSwitch,
}: AutoCohostPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef(
    new AutoCohostStreakTracker(
      APP_CONFIG.autoCohost.confidenceThreshold,
      APP_CONFIG.autoCohost.consecutiveReadingsRequired
    )
  );
  const inFlightRef = useRef(false);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastReading, setLastReading] = useState<{
    productName: string | null;
    confidence: number;
    streak: number;
  } | null>(null);

  // Start / stop webcam stream when toggled or device changed.
  useEffect(() => {
    if (!enabled) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      trackerRef.current.reset();
      setLastReading(null);
      setCameraError(null);
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      logFunctionCall('AutoCohostPanel.startCamera', { selectedDeviceId });
      setCameraError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API is unavailable in this browser context.');
        return;
      }

      try {
        const constraints: MediaStreamConstraints = {
          video: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true,
          audio: false,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = allDevices.filter((d) => d.kind === 'videoinput');
        if (!cancelled) {
          setDevices(videoInputs);
          if (!selectedDeviceId && videoInputs.length > 0) {
            const obsCam = videoInputs.find((d) =>
              APP_CONFIG.autoCohost.preferredCameraPattern.test(d.label)
            );
            setSelectedDeviceId(obsCam?.deviceId ?? videoInputs[0].deviceId);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err instanceof Error
              ? err.message
              : 'Could not access camera. Check browser permissions or start OBS Virtual Camera.'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [enabled, selectedDeviceId]);

  // Poll camera frame every 2 seconds while enabled and streaming.
  useEffect(() => {
    if (!enabled || cameraError) {
      return;
    }

    const timer = window.setInterval(async () => {
      if (inFlightRef.current) {
        return;
      }
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) {
        return;
      }

      inFlightRef.current = true;
      try {
        const scale = Math.min(1, APP_CONFIG.autoCohost.captureWidth / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frameDataUrl = canvas.toDataURL('image/jpeg', APP_CONFIG.autoCohost.captureQuality);

        const reading = await recognizeProductFrame({
          frameDataUrl,
          productNames: products.map((p) => p.name),
        });

        const decision = trackerRef.current.record(reading);
        setLastReading({
          productName: reading.productName,
          confidence: reading.confidence,
          streak: decision.streak,
        });

        if (decision.shouldSwitchTo) {
          const matchedProduct = products.find(
            (p) => p.name.toLowerCase() === decision.shouldSwitchTo!.toLowerCase()
          );
          if (matchedProduct && matchedProduct.id !== activeProductId) {
            onRecognizedProductSwitch(matchedProduct, reading.confidence);
            trackerRef.current.reset();
          }
        }
      } catch {
        // Keep silent between intervals to avoid spamming live logs.
      } finally {
        inFlightRef.current = false;
      }
    }, APP_CONFIG.autoCohost.intervalMs);

    return () => window.clearInterval(timer);
  }, [enabled, cameraError, products, activeProductId, onRecognizedProductSwitch]);

  if (!enabled) {
    return null;
  }

  return (
    <section
      aria-label="Auto co-host camera recognition"
      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Camera className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
            Auto co-host camera recognition
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="auto-cohost-camera" className="text-xs text-slate-600 dark:text-slate-400">
            Camera
          </label>
          <select
            id="auto-cohost-camera"
            value={selectedDeviceId}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
            className="min-h-[36px] max-w-[240px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {devices.length === 0 ? (
              <option value="">Default camera (OBS Virtual Camera)</option>
            ) : (
              devices.map((dev, i) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.label || `Camera ${i + 1}`}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 items-center gap-4 sm:grid-cols-[200px_1fr]">
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950 aspect-video dark:border-slate-800">
          {cameraError ? (
            <div className="flex h-full flex-col items-center justify-center p-3 text-center text-xs text-slate-300">
              <VideoOff className="h-5 w-5 text-slate-400" aria-hidden="true" />
              <span className="mt-1">No camera stream</span>
            </div>
          ) : (
            <video
              ref={videoRef}
              muted
              playsInline
              className="h-full w-full object-cover"
            />
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
          {cameraError ? (
            <p role="alert" className="font-medium text-amber-700 dark:text-amber-400">
              {cameraError}
            </p>
          ) : (
            <>
              <p>
                Sampling a frame every{' '}
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                  2s
                </span>
                . Switches the live product after{' '}
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                  2
                </span>{' '}
                consecutive readings above{' '}
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                  0.75
                </span>
                .
              </p>
              <p className="font-mono-tabular text-slate-900 dark:text-slate-100">
                {lastReading
                  ? `Latest: ${lastReading.productName ?? 'None'} · confidence ${lastReading.confidence.toFixed(2)} · streak ${lastReading.streak}/2`
                  : 'Waiting for first frame analysis…'}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
