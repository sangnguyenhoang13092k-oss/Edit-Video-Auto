export type ContestantStatus =
  | 'needs_review'
  | 'ready'
  | 'queued'
  | 'building'
  | 'exporting'
  | 'completed'
  | 'error';

export interface CustomFieldMapping {
  id: string;
  key: string;
  label: string;
  defaultValue: string;
  targetTextNodeId?: string;
}

export type FilenameColumnTarget = 'ignore' | 'hoTen' | 'sbd' | 'nhom' | 'bangThi' | string;

export interface CustomFieldRule {
  fieldKey: string;
  keywords: string;
}

export interface FilenameParseRules {
  mode: 'auto_keywords' | 'delimiter_columns';
  stripLeadingNumber: boolean;
  delimiter: 'auto' | 'dash' | 'underscore' | 'pipe' | 'multi_space' | 'single_space' | 'custom';
  customDelimiter: string;
  columnOrder: FilenameColumnTarget[];
  sbdKeywords: string;
  sbdStripKeyword: boolean;
  nhomKeywords: string;
  nhomKeepKeyword: boolean;
  bangKeywords: string;
  bangKeepKeyword: boolean;
  customFieldRules: CustomFieldRule[];
}

export type AlphaKeyMode = 'auto_alpha' | 'luma_black' | 'chroma_green';

export type AlphaRegionMode =
  | 'full'
  | 'key_zone_only'
  | 'protect_motion_zone'
  | 'combined';

export type AlphaZoneShape = 'rect' | 'ellipse';

export interface AlphaZoneItem {
  id: string;
  kind: 'key' | 'protect';
  shape: AlphaZoneShape;
  label: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
}

export interface AlphaRegionConfig {
  mode: AlphaRegionMode;
  featherPct: number;
  similarity: number;
  smoothness: number;
  keyColorHex?: string;
  zones: AlphaZoneItem[];
}

export type BoldWeightMode =
  | 'normal'
  | 'bold'
  | 'double_bold'
  | 100
  | 200
  | 300
  | 400
  | 500
  | 600
  | 700
  | 800
  | 900;

export type TimelineAnchorMode = 'start' | 'end' | 'full';

export type PopupEnterAnimation =
  | 'none'
  | 'fade'
  | 'slide_up'
  | 'slide_left'
  | 'slide_right'
  | 'zoom_in';

export type PopupExitAnimation =
  | 'none'
  | 'fade'
  | 'slide_down'
  | 'slide_left'
  | 'zoom_out';

export interface StudioAssetConfig {
  id: string;
  role: 'intro' | 'outro' | 'logo' | 'popup' | 'extra';
  label?: string;
  enabled: boolean;
  fileName: string;
  relativePath?: string;
  localWindowsPath?: string;
  assetUrl?: string;
  mediaType: 'video' | 'image';
  durationSec: number;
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

export interface StudioExtraTextLayer {
  id: string;
  kind: 'text';
  label: string;
  enabled: boolean;
  template: string;
  anchorMode: TimelineAnchorMode;
  isContinuousSpan: boolean;
  startSec: number;
  durationSec: number;
  xPct: number;
  yPct: number;
  fontFamily: string;
  fontSize: number;
  boldWeight: BoldWeightMode;
  italic: boolean;
  textColor: string;
  backgroundColor: string;
  showBackgroundBox: boolean;
  textShadowEnabled: boolean;
  textAlign: 'left' | 'center' | 'right';
  enterAnimation: PopupEnterAnimation;
  exitAnimation: PopupExitAnimation;
  enterDurationSec: number;
  exitDurationSec: number;
}

export interface StudioThemeConfig {
  canvasWidth: number;
  canvasHeight: number;
  intro: StudioAssetConfig | null;
  outro: StudioAssetConfig | null;
  logoOverlay: StudioAssetConfig | null;
  popupGraphic: StudioAssetConfig | null;
  extraLayers?: StudioAssetConfig[];
  extraTextLayers?: StudioExtraTextLayer[];
}

export interface PopupStyleSnapshot {
  fontFamily: string;
  fontSize: number;
  subFontSize: number;
  topBold: boolean;
  topBoldWeight?: BoldWeightMode;
  topItalic: boolean;
  bottomBold: boolean;
  bottomBoldWeight?: BoldWeightMode;
  bottomItalic: boolean;
  textShadowEnabled: boolean;
  textColor: string;
  subTextColor: string;
  backgroundColor: string;
  showBackgroundBox: boolean;
  startSec: number;
  durationSec: number;
  positionLabel: string;
  xPct: number;
  yPct: number;
  textAlign: 'left' | 'center' | 'right';
  enterAnimation: PopupEnterAnimation;
  exitAnimation: PopupExitAnimation;
  enterDurationSec: number;
  exitDurationSec: number;
}

export interface MissingAsset {
  id: string;
  materialId: string;
  fileName: string;
  referencedPath: string;
  type: 'video' | 'audio' | 'image' | 'other';
  resolvedFile?: File;
  resolvedLocalPath?: string;
}

export interface DetectedTextNode {
  id: string;
  location: 'subdraft' | 'track' | 'materials';
  groupName: string;
  rawText: string;
  fontSize?: number;
  fontName?: string;
  fontUrl?: string;
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  backgroundColor?: string;
  backgroundAlpha?: number;
  alignment?: 'left' | 'center' | 'right';
  transformX?: number;
  transformY?: number;
  scaleX?: number;
  scaleY?: number;
  startUs: number;
  durationUs: number;
}

export interface DetectedMediaSlot {
  materialId: string;
  segmentId: string;
  trackId: string;
  name: string;
  path: string;
  type: 'photo' | 'video';
  startUs: number;
  durationUs: number;
}

export interface TemplateVisualLayer {
  id: string;
  trackIndex: number;
  kind: 'main_slot' | 'image' | 'video' | 'text' | 'subdraft_media' | 'subdraft_text';
  groupName: string;
  name: string;
  materialId: string;
  assetUrl?: string;
  assetRelativePath?: string;
  isContinuousSpan: boolean;
  isIntro: boolean;
  isOutro: boolean;
  startSec: number;
  durationSec: number;
  transformX: number;
  transformY: number;
  scaleX: number;
  scaleY: number;
  alpha: number;
  rotation: number;
  width?: number;
  height?: number;
  textNodeId?: string;
  rawText?: string;
  fontSize?: number;
  fontName?: string;
  fontUrl?: string;
  textColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  backgroundColor?: string;
  backgroundAlpha?: number;
  alignment?: 'left' | 'center' | 'right';
}

export interface CapCutTemplateProject {
  id: string;
  folderName: string;
  sourceMode: 'browser_folder' | 'windows_path';
  windowsFolderPath?: string;
  canvasWidth: number;
  canvasHeight: number;
  totalDurationSec: number;
  fileMap: Map<string, File>;
  relativePaths: string[];
  draftContentRaw: Record<string, unknown> | null;
  draftMetaRaw: Record<string, unknown> | null;
  draftParseStatus: 'ok' | 'encrypted_or_invalid' | 'missing_json';
  draftParseNote?: string;
  draftContentPath: string;
  draftMetaPath: string;
  mediaSlots: DetectedMediaSlot[];
  textNodes: DetectedTextNode[];
  visualLayers: TemplateVisualLayer[];
  compoundClips: string[];
  hasIntro: boolean;
  introDurationSec: number;
  introAssetUrl?: string;
  introAssetRelativePath?: string;
  hasOutro: boolean;
  outroStartSec: number | null;
  outroDurationSec: number;
  outroAssetUrl?: string;
  outroAssetRelativePath?: string;
  popupAssetUrl?: string;
  popupAssetRelativePath?: string;
  missingAssets: MissingAsset[];
  uploadedAt: string;
}

export interface TemplateMappingConfig {
  mediaSlotMaterialId: string;
  mediaSlotName: string;
  compoundClipName: string;
  topLineTemplate: string;
  bottomLineTemplate: string;
  topLineTextNodeId: string;
  bottomLineTextNodeId: string;
  blurredBackgroundEnabled: boolean;
  blurAmount?: number;
  blurBrightness?: number;
  blurScale?: number;
  foregroundScalePct?: number;
  foregroundRadiusPx?: number;
  snapOutroAfterPerformance: boolean;
  popupStyle: PopupStyleSnapshot;
  studioTheme: StudioThemeConfig;
  customFields: CustomFieldMapping[];
}

export interface ContestantItem {
  id: string;
  fileName: string;
  baseName: string;
  filePath: string;
  fileSizeBytes: number;
  durationSec: number;
  videoWidth: number;
  videoHeight: number;
  fileHandle?: File;
  previewUrl?: string;
  hoTen: string;
  sbd: string;
  nhom: string;
  bangThi: string;
  extraFields: Record<string, string>;
  status: ContestantStatus;
  parseNotes: string[];
  progressPercent: number;
  stageMessage?: string;
  errorMessage?: string;
  keptProjectCopyPath?: string;
  outputFilePath?: string;
  verifiedDurationSec?: number;
  verifiedPlayable?: boolean;
  exportedBlobUrl?: string;
  exportedExt?: ExportVideoFormat;
  exportedProjectZipUrl?: string;
}

export type ExportVideoFormat = 'mp4' | 'mov' | 'mkv' | 'webm';
export type ExportVideoCodec = 'h264' | 'h265' | 'vp9';
export type ExportResolution = '480p' | '720p' | '1080p';
export type ExportFps = 24 | 25 | 30 | 50 | 60;

export interface BatchSettings {
  sourceFolder: string;
  outputFolder: string;
  format: ExportVideoFormat;
  codec: ExportVideoCodec;
  resolution: ExportResolution;
  fps: ExportFps;
  localAgentUrl: string;
  githubRepo?: string;
}

export type BridgeConnectionState = 'checking' | 'connected' | 'disconnected';

export interface BridgeHealthInfo {
  connected: boolean;
  version?: string;
  platform?: string;
  capcutDetected?: boolean;
  capcutDraftsRoot?: string;
  ffmpegDetected?: boolean;
  ffprobeDetected?: boolean;
  ffmpegPath?: string;
  gpuEncoders?: string[];
  autoStartEnabled?: boolean;
  offlineAppUrl?: string;
  lastCheckedAt: string;
  error?: string;
}
