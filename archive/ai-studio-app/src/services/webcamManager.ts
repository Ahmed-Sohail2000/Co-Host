/**
 * Reliable Webcam Manager for Co-Host Studio (`src/services/webcamManager.ts`)
 *
 * Feature Overview:
 * Handles browser camera permission requests (strictly on user click),
 * `1280×720` capture with automatic fallback to any available resolution,
 * camera device enumeration with readable labels, `localStorage` device/mirror
 * persistence, friendly human-actionable error messages (`NotAllowedError`,
 * `NotFoundError`, `NotReadableError`), and complete MediaStream track cleanup.
 *
 * Live Show Use Cases:
 * - Connecting a laptop webcam or OBS Virtual Camera cleanly without crashing.
 * - Guiding sellers immediately if Zoom or OBS already holds the camera device.
 *
 * Inputs / Outputs:
 * - `requestWebcamStream(deviceId?)`: returns `{ stream, devices, activeDeviceId, activeLabel }`.
 * - `stopMediaStream(stream)`: stops every track cleanly.
 * - `classifyWebcamError(err)`: maps DOMExceptions to actionable seller copy.
 *
 * Partners Used:
 * - Gemini (Camera AI captures 768px frames from the live video element).
 * - OBS Studio (compatible with OBS Virtual Camera devices).
 */

import { APP_CONFIG } from '../config';
import { logFunctionCall } from '../logger';

export interface WebcamErrorInfo {
  code: 'denied' | 'not_found' | 'in_use' | 'unsupported' | 'unknown';
  title: string;
  detail: string;
}

export interface WebcamStartResult {
  stream: MediaStream;
  devices: MediaDeviceInfo[];
  activeDeviceId: string;
  activeLabel: string;
}

/**
 * Classify any `getUserMedia` exception into a clear, actionable message for sellers.
 *
 * @param err - Caught error from `navigator.mediaDevices.getUserMedia`.
 * @returns Structured `WebcamErrorInfo` with title and fix instructions.
 */
export function classifyWebcamError(err: unknown): WebcamErrorInfo {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      code: 'denied',
      title: 'Camera access was blocked',
      detail:
        'Click the camera/lock icon in your browser address bar, set Camera to Allow, then click Try again.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'not_found',
      title: 'No camera found',
      detail:
        'Plug in a webcam or start OBS Virtual Camera, then click Try again.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || /in use|busy/i.test(msg)) {
    return {
      code: 'in_use',
      title: 'Camera is in use by another app',
      detail:
        'Close Zoom, Meet, or OBS’s direct camera capture (or switch to OBS Virtual Camera), then click Try again.',
    };
  }
  return {
    code: 'unknown',
    title: 'Could not start camera',
    detail: msg || 'Check your browser camera permissions and try again.',
  };
}

/**
 * Load remembered camera device ID from `localStorage`.
 *
 * @returns Stored device ID or empty string.
 */
export function loadSavedCameraDeviceId(): string {
  try {
    return window.localStorage.getItem(APP_CONFIG.storageKeys.webcamDeviceId) || '';
  } catch {
    return '';
  }
}

/**
 * Persist chosen camera device ID to `localStorage`.
 *
 * @param deviceId - Selected `MediaDeviceInfo.deviceId`.
 */
export function saveCameraDeviceId(deviceId: string): void {
  try {
    if (deviceId) {
      window.localStorage.setItem(APP_CONFIG.storageKeys.webcamDeviceId, deviceId);
    }
  } catch {
    // Ignore storage quota / privacy mode restrictions.
  }
}

/**
 * Load remembered preview mirror toggle from `localStorage` (defaults to `true`).
 *
 * @returns True when preview video should be horizontally mirrored.
 */
export function loadSavedCameraMirror(): boolean {
  try {
    const raw = window.localStorage.getItem(APP_CONFIG.storageKeys.webcamMirror);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // Ignore storage errors.
  }
  return APP_CONFIG.webcam.defaultMirror;
}

/**
 * Persist preview mirror toggle to `localStorage`.
 *
 * @param mirrored - Whether preview should be mirrored.
 */
export function saveCameraMirror(mirrored: boolean): void {
  try {
    window.localStorage.setItem(APP_CONFIG.storageKeys.webcamMirror, String(mirrored));
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Stop every media track on a `MediaStream` to release hardware camera locks.
 *
 * @param stream - Active MediaStream or null.
 */
export function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  logFunctionCall('webcamManager.stopMediaStream', { tracks: stream.getTracks().length });
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-ended track errors.
    }
  }
}

/**
 * Request webcam access at the chosen resolution (defaults to 1280×720),
 * automatically falling back to unconstrained `video: true` if the camera
 * rejects the requested resolution or deviceId.
 *
 * @param preferredDeviceId - Optional specific device ID.
 * @param resolutionId - Optional resolution preset ('1280x720' | '1920x1080' | '640x480').
 * @returns Live `MediaStream`, readable camera device list, and active device metadata.
 */
export async function requestWebcamStream(
  preferredDeviceId?: string,
  resolutionId: '1280x720' | '1920x1080' | '640x480' = '1280x720'
): Promise<WebcamStartResult> {
  const resPreset =
    APP_CONFIG.webcam.resolutions.find((r) => r.id === resolutionId) ??
    APP_CONFIG.webcam.resolutions[0];

  logFunctionCall('webcamManager.requestWebcamStream', {
    hasPreferredDevice: Boolean(preferredDeviceId),
    resolution: resPreset.id,
  });

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Browser camera API (getUserMedia) is unavailable in this environment.');
  }

  const deviceId = preferredDeviceId || loadSavedCameraDeviceId();
  let stream: MediaStream;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId
        ? {
            deviceId: { ideal: deviceId },
            width: { ideal: resPreset.width },
            height: { ideal: resPreset.height },
          }
        : {
            width: { ideal: resPreset.width },
            height: { ideal: resPreset.height },
          },
      audio: false,
    });
  } catch (primaryErr) {
    const info = classifyWebcamError(primaryErr);
    if (info.code === 'denied' || info.code === 'not_found' || info.code === 'in_use') {
      throw primaryErr;
    }
    // Fallback to any resolution / default camera if requested constraints are rejected.
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }

  const allDevices = await navigator.mediaDevices.enumerateDevices();
  const cameras = allDevices.filter((d) => d.kind === 'videoinput');
  const activeTrack = stream.getVideoTracks()[0];
  const activeSettings = activeTrack?.getSettings?.();
  const activeDeviceId = activeSettings?.deviceId || cameras[0]?.deviceId || '';
  const matched = cameras.find((c) => c.deviceId === activeDeviceId);
  const activeLabel = matched?.label || activeTrack?.label || 'Webcam';

  if (activeDeviceId) {
    saveCameraDeviceId(activeDeviceId);
  }

  return {
    stream,
    devices: cameras,
    activeDeviceId,
    activeLabel,
  };
}
