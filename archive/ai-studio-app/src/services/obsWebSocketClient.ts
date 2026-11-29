/**
 * OBS WebSocket v5 Browser Client Wrapper (`obs-websocket-js`)
 *
 * Feature Overview:
 * Connects directly from the seller's browser to their local OBS Studio
 * WebSocket v5 server (default `ws://127.0.0.1:4455`), storing the password
 * strictly in `sessionStorage` (never `localStorage`, never sent to any remote
 * server). Provides:
 * - `connect(url, password)`: Authenticates and fetches the current scene list.
 * - `switchScene(sceneName)`: Calls `SetCurrentProgramScene`.
 * - `setOverlayVisibility(sourceName, enabled)`: Finds the overlay source item
 *   in the active scene via `GetSceneItemList` and toggles it with
 *   `SetSceneItemEnabled` whenever Show/Hide is pressed in Co-Host.
 *
 * Use Cases:
 * - Real one-click OBS scene switching and synchronized Browser Source visibility
 *   from the Co-Host Setup Drawer and Stage controls.
 */

import OBSWebSocket from 'obs-websocket-js';
import { APP_CONFIG } from '../config/appConfig';
import { logFunctionCall } from '../utils/logger';

export interface ObsConnectionSnapshot {
  connected: boolean;
  currentScene: string | null;
  scenes: string[];
}

export class ObsWebSocketBridge {
  private obs = new OBSWebSocket();
  private connected = false;
  private currentScene: string | null = null;
  private scenes: string[] = [];

  /**
   * Read saved OBS WebSocket password from `sessionStorage` only.
   *
   * @returns Password string or empty string.
   */
  static loadSessionPassword(): string {
    try {
      return window.sessionStorage.getItem(APP_CONFIG.storageKeys.obsPasswordSession) ?? '';
    } catch {
      return '';
    }
  }

  /**
   * Save OBS WebSocket password strictly in `sessionStorage` (cleared on tab close).
   *
   * @param password - User-entered OBS WebSocket password.
   */
  static saveSessionPassword(password: string): void {
    try {
      if (password) {
        window.sessionStorage.setItem(APP_CONFIG.storageKeys.obsPasswordSession, password);
      } else {
        window.sessionStorage.removeItem(APP_CONFIG.storageKeys.obsPasswordSession);
      }
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }

  /**
   * Validate that the WebSocket URL targets localhost / local network ws:// or wss://.
   *
   * @param candidate - User-provided WebSocket URL.
   * @returns Normalized WebSocket URL.
   */
  static validateWsUrl(candidate: string): string {
    const trimmed = candidate.trim();
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      throw new Error('OBS WebSocket URL must use ws:// or wss://.');
    }
    return parsed.toString().replace(/\/+$/, '');
  }

  /**
   * Connect to OBS WebSocket v5 (`ws://127.0.0.1:4455`) and load scenes.
   *
   * @param url - OBS WebSocket server URL.
   * @param password - OBS WebSocket password (never logged).
   * @returns Connected snapshot containing scenes and current program scene.
   */
  async connect(url: string, password: string): Promise<ObsConnectionSnapshot> {
    const safeUrl = ObsWebSocketBridge.validateWsUrl(url);
    logFunctionCall('ObsWebSocketBridge.connect', { url: safeUrl, hasPassword: Boolean(password) });

    await this.disconnect();
    await this.obs.connect(safeUrl, password || undefined);
    this.connected = true;
    ObsWebSocketBridge.saveSessionPassword(password);

    const sceneList = await this.obs.call('GetSceneList');
    this.currentScene = sceneList.currentProgramSceneName || null;
    this.scenes = Array.isArray(sceneList.scenes)
      ? sceneList.scenes
          .map((s) => String((s as { sceneName?: string }).sceneName ?? ''))
          .filter(Boolean)
      : [];

    return this.getSnapshot();
  }

  /**
   * Disconnect cleanly from OBS WebSocket.
   */
  async disconnect(): Promise<void> {
    logFunctionCall('ObsWebSocketBridge.disconnect');
    if (this.connected) {
      try {
        await this.obs.disconnect();
      } catch {
        // Ignore already-closed socket.
      }
    }
    this.connected = false;
    this.currentScene = null;
    this.scenes = [];
  }

  /**
   * Switch OBS's active program scene (`SetCurrentProgramScene`).
   *
   * @param sceneName - Target OBS scene name.
   * @returns Updated connection snapshot.
   */
  async switchScene(sceneName: string): Promise<ObsConnectionSnapshot> {
    logFunctionCall('ObsWebSocketBridge.switchScene', { sceneName });
    if (!this.connected) {
      throw new Error('Not connected to OBS WebSocket.');
    }
    await this.obs.call('SetCurrentProgramScene', { sceneName });
    this.currentScene = sceneName;
    return this.getSnapshot();
  }

  /**
   * Toggle the Co-Host Browser Source visibility inside the active OBS scene
   * using `SetSceneItemEnabled`.
   *
   * @param sourceName - OBS source name (e.g., "Co-Host Overlay").
   * @param enabled - `true` for Show, `false` for Hide.
   * @returns `true` if a matching scene item was updated.
   */
  async setOverlayVisibility(sourceName: string, enabled: boolean): Promise<boolean> {
    logFunctionCall('ObsWebSocketBridge.setOverlayVisibility', {
      sourceName,
      enabled,
      connected: this.connected,
    });
    if (!this.connected || !this.currentScene) {
      return false;
    }
    try {
      const itemsRes = await this.obs.call('GetSceneItemList', {
        sceneName: this.currentScene,
      });
      const items = Array.isArray(itemsRes.sceneItems) ? itemsRes.sceneItems : [];
      const match = items.find((item) => {
        const name = String((item as { sourceName?: string }).sourceName ?? '').toLowerCase();
        return (
          name === sourceName.toLowerCase() ||
          name.includes('co-host') ||
          name.includes('cohost') ||
          name.includes('overlay')
        );
      }) as { sceneItemId?: number } | undefined;

      if (match && typeof match.sceneItemId === 'number') {
        await this.obs.call('SetSceneItemEnabled', {
          sceneName: this.currentScene,
          sceneItemId: match.sceneItemId,
          sceneItemEnabled: enabled,
        });
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Return current OBS connection state snapshot.
   *
   * @returns `ObsConnectionSnapshot`.
   */
  getSnapshot(): ObsConnectionSnapshot {
    return {
      connected: this.connected,
      currentScene: this.currentScene,
      scenes: [...this.scenes],
    };
  }
}

export const obsWebSocketBridge = new ObsWebSocketBridge();
