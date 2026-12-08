import {
  AlphaKeyMode,
  AlphaRegionConfig,
  BatchSettings,
  BridgeHealthInfo,
  ExportFps,
  ExportResolution,
  ExportVideoCodec,
  ExportVideoFormat,
  FilenameParseRules,
  PopupStyleSnapshot,
  StudioExtraTextLayer,
  TemplateMappingConfig,
  TimelineAnchorMode,
} from '../types/studio';

export interface ScannedVideoEntry {
  fileName: string;
  filePath: string;
  fileSizeBytes: number;
  durationSec: number;
  videoWidth: number;
  videoHeight: number;
}

export interface BridgeOverlayLayerPayload {
  kind: 'media' | 'text';
  assetRelativePath?: string;
  text?: string;
  textColor?: string;
  fontSize?: number;
  transformX: number;
  transformY: number;
  scaleX: number;
  scaleY: number;
  startSec: number;
  durationSec: number;
  isContinuousSpan: boolean;
}

export interface BridgeStudioOverlayPayload {
  role: 'logo' | 'popup' | 'extra';
  fileName: string;
  localPath: string;
  mediaType: 'video' | 'image';
  alphaMode: AlphaKeyMode;
  regionKey?: AlphaRegionConfig;
  loopOverlay: boolean;
  anchorMode?: TimelineAnchorMode;
  startSec: number;
  overlayDurationSec: number;
  isContinuousSpan: boolean;
  xPct: number;
  yPct: number;
  scale: number;
  opacity: number;
}

export interface BridgeExtraTextPayload extends StudioExtraTextLayer {
  resolvedText: string;
}

export interface ProcessContestantPayload {
  contestantId: string;
  baseName: string;
  sourceVideoPath: string;
  outputFolder: string;
  templateFolderName: string;
  windowsTemplatePath?: string;
  canvasWidth: number;
  canvasHeight: number;
  exportFormat?: ExportVideoFormat;
  exportCodec?: ExportVideoCodec;
  exportResolution?: ExportResolution;
  exportFps?: ExportFps;
  draftContentJson: string;
  draftMetaJson: string;
  overlayLayers: BridgeOverlayLayerPayload[];
  studioOverlays?: BridgeStudioOverlayPayload[];
  extraTextLayers?: BridgeExtraTextPayload[];
  popupConfig?: PopupStyleSnapshot;
  blurredBackgroundEnabled: boolean;
  blurAmount?: number;
  blurBrightness?: number;
  blurScale?: number;
  foregroundScalePct?: number;
  expectedTimelineDurationSec: number;
  introLocalPath?: string;
  outroLocalPath?: string;
  fallbackTopLine?: string;
  fallbackBottomLine?: string;
  popupStartSec?: number;
  popupDurationSec?: number;
  popupPositionLabel?: string;
  popupFontSize?: number;
  popupTextColor?: string;
}

export interface ProcessContestantResult {
  ok: boolean;
  outputFilePath?: string;
  verifiedDurationSec?: number;
  verifiedPlayable?: boolean;
  keptProjectCopyPath?: string;
  error?: string;
}

export async function checkWindowsBridgeHealth(baseUrl: string): Promise<BridgeHealthInfo> {
  const cleanUrl = baseUrl.replace(/\/+$/, '');
  const now = new Date().toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${cleanUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) {
      return {
        connected: false,
        lastCheckedAt: now,
        error: `HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as Partial<BridgeHealthInfo>;
    return {
      connected: Boolean(data.connected),
      version: data.version,
      platform: data.platform,
      capcutDetected: data.capcutDetected,
      capcutDraftsRoot: data.capcutDraftsRoot,
      ffmpegDetected: data.ffmpegDetected,
      ffprobeDetected: data.ffprobeDetected,
      ffmpegPath: data.ffmpegPath,
      gpuEncoders: Array.isArray(data.gpuEncoders) ? data.gpuEncoders : [],
      autoStartEnabled: data.autoStartEnabled,
      offlineAppUrl: data.offlineAppUrl,
      lastCheckedAt: now,
    };
  } catch (err) {
    return {
      connected: false,
      lastCheckedAt: now,
      error: err instanceof Error ? err.message : 'Không kết nối được cổng cục bộ',
    };
  }
}

export async function uploadThemeAssetToBridge(
  baseUrl: string,
  file: File
): Promise<{ ok: boolean; localPath?: string; error?: string }> {
  const cleanUrl = baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}/api/upload-theme-asset`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Asset-Name': encodeURIComponent(file.name),
    },
    body: await file.arrayBuffer(),
  });
  return (await res.json()) as { ok: boolean; localPath?: string; error?: string };
}

export async function scanVideosViaBridge(
  baseUrl: string,
  sourceFolder: string
): Promise<{ files: ScannedVideoEntry[]; error?: string }> {
  const cleanUrl = baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}/api/scan-videos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceFolder }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    files?: ScannedVideoEntry[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Không thể quét thư mục video trên Windows.');
  }
  return { files: data.files || [] };
}

export async function processContestantViaBridge(
  baseUrl: string,
  payload: ProcessContestantPayload
): Promise<ProcessContestantResult> {
  const cleanUrl = baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}/api/process-contestant`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as ProcessContestantResult;
  return data;
}

export async function fetchOutputVideoBlobViaBridge(
  baseUrl: string,
  filePath: string
): Promise<Blob> {
  const cleanUrl = baseUrl.replace(/\/+$/, '');
  const res = await fetch(
    `${cleanUrl}/api/download-output?path=${encodeURIComponent(filePath)}`,
    { method: 'GET' }
  );
  if (!res.ok) {
    throw new Error(`Không tải được tệp từ Windows Bridge (HTTP ${res.status})`);
  }
  return await res.blob();
}

export interface BridgeWorkspacePresetPayload {
  updatedAt: number;
  settings?: Partial<BatchSettings>;
  mapping?: TemplateMappingConfig;
  filenameRules?: FilenameParseRules;
}

export function getBridgeThemeAssetUrl(baseUrl: string, localPath: string): string {
  const cleanUrl = baseUrl.replace(/\/+$/, '');
  return `${cleanUrl}/api/theme-asset?path=${encodeURIComponent(localPath)}`;
}

export async function fetchBridgeThemeAssetAsFile(
  baseUrl: string,
  localPath: string,
  fileName: string
): Promise<File | null> {
  try {
    const res = await fetch(getBridgeThemeAssetUrl(baseUrl, localPath), { method: 'GET' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return new File([blob], fileName, {
      type: blob.type || 'application/octet-stream',
      lastModified: Date.now(),
    });
  } catch {
    return null;
  }
}

export async function fetchWorkspacePresetFromBridge(
  baseUrl: string
): Promise<{ ok: boolean; exists?: boolean; preset?: BridgeWorkspacePresetPayload }> {
  try {
    const cleanUrl = baseUrl.replace(/\/+$/, '');
    const res = await fetch(`${cleanUrl}/api/workspace-preset`, { method: 'GET' });
    if (!res.ok) return { ok: false };
    return (await res.json()) as {
      ok: boolean;
      exists?: boolean;
      preset?: BridgeWorkspacePresetPayload;
    };
  } catch {
    return { ok: false };
  }
}

export async function saveWorkspacePresetToBridge(
  baseUrl: string,
  preset: BridgeWorkspacePresetPayload
): Promise<{ ok: boolean }> {
  try {
    const cleanUrl = baseUrl.replace(/\/+$/, '');
    const res = await fetch(`${cleanUrl}/api/workspace-preset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(preset),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean };
  } catch {
    return { ok: false };
  }
}
