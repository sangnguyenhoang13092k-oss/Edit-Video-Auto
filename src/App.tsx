import React, { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { onAuthStateChanged, User } from 'firebase/auth';
import { TopNavBar, WorkspaceTab } from './components/TopNavBar';
import { ThemeTimelineStudioView } from './components/ThemeTimelineStudioView';
import { ContestantQueueView } from './components/ContestantQueueView';
import { ContestantEditorModal } from './components/ContestantEditorModal';
import { ExportSettingsView } from './components/ExportSettingsView';
import { WindowsBridgeView } from './components/WindowsBridgeView';
import { FilenameRulesPanel } from './components/FilenameRulesPanel';
import { OfflineIndicator } from './components/PWAInstallControls';
import { StudioSubBanner } from './components/StudioSubBanner';
import {
  BatchSettings,
  BridgeConnectionState,
  BridgeHealthInfo,
  CapCutTemplateProject,
  ContestantItem,
  FilenameParseRules,
  StudioAssetConfig,
  StudioThemeConfig,
  TemplateMappingConfig,
} from './types/studio';
import {
  buildPatchedCapCutDraft,
  parseCapCutTemplateFromFiles,
  rebuildTemplateMediaUrls,
} from './utils/capcutParser';
import {
  DEFAULT_FILENAME_RULES,
  formatClipGhepLine,
  isSupportedVideoFile,
  parseContestantFilename,
  stripVideoExtension,
} from './utils/filenameParser';
import {
  BridgeExtraTextPayload,
  BridgeStudioOverlayPayload,
  checkWindowsBridgeHealth,
  fetchBridgeThemeAssetAsFile,
  fetchOutputVideoBlobViaBridge,
  fetchWorkspacePresetFromBridge,
  getBridgeThemeAssetUrl,
  processContestantViaBridge,
  saveWorkspacePresetToBridge,
  scanVideosViaBridge,
  uploadThemeAssetToBridge,
} from './utils/windowsBridgeClient';
import {
  buildClonedCapCutProjectZip,
  probeBrowserVideoFile,
  renderBrowserPreviewVideo,
} from './utils/browserRenderFallback';
import {
  DEFAULT_POPUP_STYLE,
  DEFAULT_STUDIO_THEME,
  normalizeMappingConfig,
} from './utils/themeRenderer';
import {
  auth,
  signInWithGoogleFirebase,
  signOutFirebase,
  testFirestoreConnection,
} from './firebase';
import {
  getLocalWorkspaceUpdatedAt,
  loadExtraAssetFilesFromCache,
  loadLatestTemplateFromFirestore,
  loadStudioAssetFilesFromCache,
  loadTemplateFromLocalCache,
  loadWorkspaceFromFirestore,
  sanitizeMappingForStorage,
  saveExtraAssetFileToCache,
  saveStudioAssetFileToCache,
  saveTemplateToFirestore,
  saveTemplateToLocalCache,
  saveWorkspaceToFirestore,
  setLocalWorkspaceUpdatedAt,
  StudioAssetRoleKey,
} from './utils/storagePersistence';
import { detectGitHubRepoFromLocation } from './utils/githubIntegration';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-red-200 rounded-xl p-6 space-y-3">
            <h1 className="text-base font-bold text-red-700">Đã xảy ra lỗi ứng dụng</h1>
            <p className="text-xs text-slate-600 font-mono break-all">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg"
            >
              Tải lại trang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const DEFAULT_SETTINGS: BatchSettings = {
  sourceFolder: 'G:\\My Drive\\Video_Tai_Ve_Tu_Dong',
  outputFolder:
    'G:\\My Drive\\SANG\\Be Bros\\Be Bros Sự Kiện\\VNPTC 2026 Mùa Xuân\\Video Vòng Online 2027',
  format: 'mp4',
  codec: 'h264',
  resolution: '720p',
  fps: 30,
  localAgentUrl: 'http://127.0.0.1:47821',
};

const DEFAULT_MAPPING: TemplateMappingConfig = {
  mediaSlotMaterialId: '',
  mediaSlotName: '00000.jpg',
  compoundClipName: 'Clip Ghép2',
  topLineTemplate: '{hoTen}',
  bottomLineTemplate: 'SBD {sbd} · {nhom} · {bangThi}',
  topLineTextNodeId: '',
  bottomLineTextNodeId: '',
  blurredBackgroundEnabled: true,
  snapOutroAfterPerformance: true,
  popupStyle: DEFAULT_POPUP_STYLE,
  studioTheme: DEFAULT_STUDIO_THEME,
  customFields: [],
};

const SETTINGS_STORAGE_KEY = 'bebros_batch_settings_v1';
const MAPPING_STORAGE_KEY = 'bebros_template_mapping_v1';
const RULES_STORAGE_KEY = 'bebros_filename_rules_v1';

const ROLE_TO_THEME_KEY: Record<
  StudioAssetRoleKey,
  'intro' | 'outro' | 'logoOverlay' | 'popupGraphic'
> = {
  intro: 'intro',
  outro: 'outro',
  logo: 'logoOverlay',
  popup: 'popupGraphic',
};

function isImageAssetFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name);
}

function createDefaultAssetForRole(
  role: StudioAssetRoleKey,
  file: File,
  assetUrl: string,
  durationSec: number,
  popupStartSec: number,
  popupDurationSec: number,
  localWindowsPath?: string
): StudioAssetConfig {
  const mediaType: 'video' | 'image' = isImageAssetFile(file) ? 'image' : 'video';
  if (role === 'logo') {
    return {
      id: `studio-asset-logo`,
      role: 'logo',
      enabled: true,
      fileName: file.name.normalize('NFC'),
      localWindowsPath,
      assetUrl,
      mediaType,
      durationSec,
      alphaMode: 'auto_alpha',
      loopOverlay: true,
      startSec: 0,
      overlayDurationSec: durationSec,
      isContinuousSpan: true,
      xPct: 88,
      yPct: 14,
      scale: 0.25,
      opacity: 1,
    };
  }
  if (role === 'popup') {
    return {
      id: `studio-asset-popup`,
      role: 'popup',
      enabled: true,
      fileName: file.name.normalize('NFC'),
      localWindowsPath,
      assetUrl,
      mediaType,
      durationSec,
      alphaMode: 'auto_alpha',
      loopOverlay: false,
      startSec: popupStartSec,
      overlayDurationSec: mediaType === 'video' ? durationSec : popupDurationSec,
      isContinuousSpan: false,
      xPct: 24,
      yPct: 82,
      scale: 0.55,
      opacity: 1,
    };
  }
  return {
    id: `studio-asset-${role}`,
    role,
    enabled: true,
    fileName: file.name.normalize('NFC'),
    localWindowsPath,
    assetUrl,
    mediaType,
    durationSec,
    alphaMode: 'auto_alpha',
    loopOverlay: false,
    startSec: 0,
    overlayDurationSec: durationSec,
    isContinuousSpan: false,
    xPct: 50,
    yPct: 50,
    scale: 1,
    opacity: 1,
  };
}

function loadSavedSettings(): BatchSettings {
  const detectedRepo = detectGitHubRepoFromLocation();
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BatchSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        githubRepo: parsed.githubRepo || detectedRepo || '',
        format: ['mp4', 'mov', 'mkv', 'webm'].includes(String(parsed.format))
          ? (parsed.format as BatchSettings['format'])
          : DEFAULT_SETTINGS.format,
        codec: ['h264', 'h265', 'vp9'].includes(String(parsed.codec))
          ? (parsed.codec as BatchSettings['codec'])
          : DEFAULT_SETTINGS.codec,
        resolution: ['480p', '720p', '1080p'].includes(String(parsed.resolution))
          ? (parsed.resolution as BatchSettings['resolution'])
          : DEFAULT_SETTINGS.resolution,
        fps: [24, 25, 30, 50, 60].includes(Number(parsed.fps))
          ? (Number(parsed.fps) as BatchSettings['fps'])
          : 30,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    ...DEFAULT_SETTINGS,
    githubRepo: detectedRepo || '',
  };
}

function hasConfiguredStudioAssets(m: TemplateMappingConfig): boolean {
  const st = m.studioTheme;
  return Boolean(
    st.intro ||
      st.outro ||
      st.logoOverlay ||
      st.popupGraphic ||
      (st.extraLayers && st.extraLayers.length > 0) ||
      (st.extraTextLayers && st.extraTextLayers.length > 0)
  );
}

function loadSavedMapping(): TemplateMappingConfig {
  try {
    const raw = localStorage.getItem(MAPPING_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TemplateMappingConfig>;
      return sanitizeMappingForStorage(normalizeMappingConfig(DEFAULT_MAPPING, parsed));
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MAPPING;
}

function loadSavedFilenameRules(): FilenameParseRules {
  try {
    const raw = localStorage.getItem(RULES_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_FILENAME_RULES, ...JSON.parse(raw) };
    }
  } catch {
    // ignore
  }
  return DEFAULT_FILENAME_RULES;
}

function StudioApp() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('queue');
  const [settings, setSettings] = useState<BatchSettings>(loadSavedSettings);
  const [mapping, setMapping] = useState<TemplateMappingConfig>(loadSavedMapping);
  const [filenameRules, setFilenameRules] = useState<FilenameParseRules>(loadSavedFilenameRules);
  const [template, setTemplate] = useState<CapCutTemplateProject | null>(null);
  const [contestants, setContestants] = useState<ContestantItem[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [bridgeState, setBridgeState] = useState<BridgeConnectionState>('checking');
  const [bridgeHealth, setBridgeHealth] = useState<BridgeHealthInfo | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [firebaseSyncState, setFirebaseSyncState] = useState<'idle' | 'saving' | 'synced' | 'error'>('idle');

  const [noticeMessage, setNoticeMessage] = useState<{
    type: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);

  const stopRequestedRef = useRef(false);
  const contestantsRef = useRef(contestants);
  contestantsRef.current = contestants;
  const mappingRef = useRef(mapping);
  mappingRef.current = mapping;
  const syncingBridgeAssetsRef = useRef(false);
  const bridgePresetSyncedRef = useRef(false);
  const skipNextBridgeSaveRef = useRef(false);
  const workspaceUpdatedAtRef = useRef<number>(getLocalWorkspaceUpdatedAt());
  const skipNextCloudSaveRef = useRef(false);
  const studioAssetFilesRef = useRef<Partial<Record<StudioAssetRoleKey, File>>>({});
  const studioAssetUrlsRef = useRef<Partial<Record<StudioAssetRoleKey, string>>>({});
  const extraAssetFilesRef = useRef<Record<string, File>>({});
  const extraAssetUrlsRef = useRef<Record<string, string>>({});

  const updateSettings = useCallback((partial: Partial<BatchSettings>) => {
    workspaceUpdatedAtRef.current = setLocalWorkspaceUpdatedAt();
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const updateMapping = useCallback((partial: Partial<TemplateMappingConfig>) => {
    workspaceUpdatedAtRef.current = setLocalWorkspaceUpdatedAt();
    setMapping((prev) => {
      const next = normalizeMappingConfig(prev, partial);
      try {
        localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(sanitizeMappingForStorage(next)));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const updateFilenameRules = useCallback((partial: Partial<FilenameParseRules>) => {
    workspaceUpdatedAtRef.current = setLocalWorkspaceUpdatedAt();
    setFilenameRules((prev) => {
      const next = { ...prev, ...partial };
      try {
        localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Kiểm tra kết nối Firestore khi khởi động và khôi phục tư liệu .MOV/.PNG + template từ IndexedDB cục bộ
  useEffect(() => {
    void testFirestoreConnection();
    void (async () => {
      const [cachedTpl, cachedAssets, cachedExtraAssets] = await Promise.all([
        loadTemplateFromLocalCache(),
        loadStudioAssetFilesFromCache(),
        loadExtraAssetFilesFromCache(),
      ]);
      if (cachedTpl) {
        setTemplate((prev) => prev || cachedTpl);
      }

      const extraEntries = Object.entries(cachedExtraAssets);
      for (const [layerId, file] of extraEntries) {
        if (!file) continue;
        extraAssetFilesRef.current[layerId] = file;
        const prevExtraUrl = extraAssetUrlsRef.current[layerId];
        if (prevExtraUrl) URL.revokeObjectURL(prevExtraUrl);
        extraAssetUrlsRef.current[layerId] = URL.createObjectURL(file);
      }

      const entries = Object.entries(cachedAssets) as Array<[StudioAssetRoleKey, File | undefined]>;
      const hydratedAssets: Partial<Record<'intro' | 'outro' | 'logoOverlay' | 'popupGraphic', StudioAssetConfig>> = {};
      for (const [role, file] of entries) {
        if (!file) continue;
        studioAssetFilesRef.current[role] = file;
        const prevUrl = studioAssetUrlsRef.current[role];
        if (prevUrl) URL.revokeObjectURL(prevUrl);
        const blobUrl = URL.createObjectURL(file);
        studioAssetUrlsRef.current[role] = blobUrl;

        const isImg = isImageAssetFile(file);
        const probe = isImg
          ? { durationSec: role === 'intro' || role === 'outro' ? 3 : 5 }
          : await probeBrowserVideoFile(file);

        const themeKey = ROLE_TO_THEME_KEY[role];
        hydratedAssets[themeKey] = createDefaultAssetForRole(
          role,
          file,
          blobUrl,
          probe.durationSec,
          DEFAULT_POPUP_STYLE.startSec,
          DEFAULT_POPUP_STYLE.durationSec
        );
      }

      if (entries.length > 0 || extraEntries.length > 0) {
        setMapping((prev) => {
          const nextTheme: StudioThemeConfig = {
            ...prev.studioTheme,
            extraLayers: (prev.studioTheme.extraLayers || []).map((layer) => {
              const restoredUrl = extraAssetUrlsRef.current[layer.id];
              return restoredUrl ? { ...layer, assetUrl: restoredUrl } : layer;
            }),
          };
          (Object.keys(hydratedAssets) as Array<keyof typeof hydratedAssets>).forEach((themeKey) => {
            const fresh = hydratedAssets[themeKey];
            if (!fresh) return;
            const existing = prev.studioTheme[themeKey];
            nextTheme[themeKey] = existing
              ? {
                  ...existing,
                  fileName: fresh.fileName,
                  mediaType: fresh.mediaType,
                  assetUrl: fresh.assetUrl,
                  durationSec: existing.durationSec || fresh.durationSec,
                }
              : fresh;
          });
          const next = { ...prev, studioTheme: nextTheme };
          try {
            localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(sanitizeMappingForStorage(next)));
          } catch {
            // ignore
          }
          return next;
        });
      }
    })();
  }, []);

  // Theo dõi đăng nhập Firebase & tự động nạp dữ liệu đã lưu trên Firestore (videocapc)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setFirebaseReady(true);

      if (!user || !user.emailVerified) return;

      try {
        skipNextCloudSaveRef.current = true;
        const [cloudWorkspace, cloudTemplate] = await Promise.all([
          loadWorkspaceFromFirestore(),
          loadLatestTemplateFromFirestore(),
        ]);

        if (cloudWorkspace) {
          if (cloudWorkspace.settings) {
            updateSettings({
              sourceFolder: cloudWorkspace.settings.sourceFolder || DEFAULT_SETTINGS.sourceFolder,
              outputFolder: cloudWorkspace.settings.outputFolder || DEFAULT_SETTINGS.outputFolder,
              localAgentUrl: cloudWorkspace.settings.localAgentUrl || DEFAULT_SETTINGS.localAgentUrl,
              ...(cloudWorkspace.settings.format ? { format: cloudWorkspace.settings.format } : {}),
              ...(cloudWorkspace.settings.codec ? { codec: cloudWorkspace.settings.codec } : {}),
              ...(cloudWorkspace.settings.resolution
                ? { resolution: cloudWorkspace.settings.resolution }
                : {}),
              ...(cloudWorkspace.settings.fps ? { fps: cloudWorkspace.settings.fps } : {}),
            });
          }
          if (cloudWorkspace.mapping) {
            const normalizedCloud = normalizeMappingConfig(DEFAULT_MAPPING, cloudWorkspace.mapping);
            // Giữ lại blob URL cục bộ của .MOV/.PNG nếu đã nạp từ IndexedDB
            const attachLocalUrl = (
              role: StudioAssetRoleKey,
              cfg: StudioAssetConfig | null
            ): StudioAssetConfig | null => {
              if (!cfg) return null;
              const localUrl = studioAssetUrlsRef.current[role];
              return localUrl ? { ...cfg, assetUrl: localUrl } : cfg;
            };
            normalizedCloud.studioTheme = {
              ...normalizedCloud.studioTheme,
              intro: attachLocalUrl('intro', normalizedCloud.studioTheme.intro),
              outro: attachLocalUrl('outro', normalizedCloud.studioTheme.outro),
              logoOverlay: attachLocalUrl('logo', normalizedCloud.studioTheme.logoOverlay),
              popupGraphic: attachLocalUrl('popup', normalizedCloud.studioTheme.popupGraphic),
              extraLayers: (normalizedCloud.studioTheme.extraLayers || []).map((layer) => {
                const localUrl = extraAssetUrlsRef.current[layer.id];
                return localUrl ? { ...layer, assetUrl: localUrl } : layer;
              }),
            };
            updateMapping(normalizedCloud);
          }
          if (cloudWorkspace.filenameRules) {
            updateFilenameRules(cloudWorkspace.filenameRules);
          }
        }

        if (cloudTemplate) {
          setTemplate((prev) => {
            if (prev && prev.fileMap.size > 0 && prev.folderName === cloudTemplate.folderName) {
              return prev;
            }
            return cloudTemplate;
          });
        }
        setFirebaseSyncState('synced');
      } catch {
        setFirebaseSyncState('error');
      } finally {
        window.setTimeout(() => {
          skipNextCloudSaveRef.current = false;
        }, 400);
      }
    });
    return unsubscribe;
  }, [updateFilenameRules, updateMapping, updateSettings]);

  // Tự động lưu cấu hình & quy tắc lên Firestore (debounce 1s)
  useEffect(() => {
    if (!firebaseReady || !firebaseUser?.emailVerified) return;
    if (skipNextCloudSaveRef.current) return;

    const timer = window.setTimeout(() => {
      setFirebaseSyncState('saving');
      void saveWorkspaceToFirestore({
        settings,
        mapping,
        filenameRules,
        activeTemplateId: template?.id || '',
      })
        .then(() => setFirebaseSyncState('synced'))
        .catch(() => setFirebaseSyncState('error'));
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [firebaseReady, firebaseUser, settings, mapping, filenameRules, template?.id]);

  const checkBridge = useCallback(
    async (silent = false) => {
      if (!silent) {
        setBridgeState('checking');
      }
      const health = await checkWindowsBridgeHealth(settings.localAgentUrl);
      setBridgeHealth(health);
      setBridgeState(health.connected ? 'connected' : 'disconnected');
    },
    [settings.localAgentUrl]
  );

  // Tự động kiểm tra và kết nối lại Windows Bridge ngầm (không cần bấm nút thủ công)
  useEffect(() => {
    void checkBridge(false);
    const intervalMs = bridgeState === 'connected' ? 15000 : 2500;
    const timer = window.setInterval(() => {
      void checkBridge(true);
    }, intervalMs);

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkBridge(true);
      }
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [checkBridge, bridgeState]);

  // Tự động đồng bộ 2 chiều cấu hình & tư liệu .MOV/.PNG giữa trình duyệt Web/PC và ổ đĩa Windows Bridge
  useEffect(() => {
    if (bridgeState !== 'connected' || syncingBridgeAssetsRef.current) return;

    const uploadMissingAssetsAndSavePreset = async (activeMapping: TemplateMappingConfig) => {
      const theme = activeMapping.studioTheme;
      const rolePairs: Array<[StudioAssetRoleKey, 'intro' | 'outro' | 'logoOverlay' | 'popupGraphic']> = [
        ['intro', 'intro'],
        ['outro', 'outro'],
        ['logo', 'logoOverlay'],
        ['popup', 'popupGraphic'],
      ];

      const isVolatileTempPath = (p?: string) => Boolean(p && p.includes('bebros-theme-assets'));
      const missingRoles = rolePairs.filter(([role, key]) => {
        const cfg = theme[key];
        return Boolean(
          cfg &&
            (!cfg.localWindowsPath || isVolatileTempPath(cfg.localWindowsPath)) &&
            studioAssetFilesRef.current[role]
        );
      });
      const missingExtras = (theme.extraLayers || []).filter(
        (layer) =>
          (!layer.localWindowsPath || isVolatileTempPath(layer.localWindowsPath)) &&
          Boolean(extraAssetFilesRef.current[layer.id])
      );

      const uploadedRolePaths: Partial<Record<'intro' | 'outro' | 'logoOverlay' | 'popupGraphic', string>> = {};
      for (const [role, key] of missingRoles) {
        const file = studioAssetFilesRef.current[role];
        if (!file) continue;
        try {
          const up = await uploadThemeAssetToBridge(settings.localAgentUrl, file);
          if (up.ok && up.localPath) {
            uploadedRolePaths[key] = up.localPath;
          }
        } catch {
          // thử lại ở lần xuất hoặc kết nối kế tiếp
        }
      }

      const uploadedExtraPaths: Record<string, string> = {};
      for (const layer of missingExtras) {
        const file = extraAssetFilesRef.current[layer.id];
        if (!file) continue;
        try {
          const up = await uploadThemeAssetToBridge(settings.localAgentUrl, file);
          if (up.ok && up.localPath) {
            uploadedExtraPaths[layer.id] = up.localPath;
          }
        } catch {
          // thử lại sau
        }
      }

      let finalMapping = activeMapping;
      if (Object.keys(uploadedRolePaths).length > 0 || Object.keys(uploadedExtraPaths).length > 0) {
        const nextTheme: StudioThemeConfig = {
          ...activeMapping.studioTheme,
          intro:
            activeMapping.studioTheme.intro && uploadedRolePaths.intro
              ? {
                  ...activeMapping.studioTheme.intro,
                  localWindowsPath: uploadedRolePaths.intro,
                  assetUrl:
                    activeMapping.studioTheme.intro.assetUrl ||
                    getBridgeThemeAssetUrl(settings.localAgentUrl, uploadedRolePaths.intro),
                }
              : activeMapping.studioTheme.intro,
          outro:
            activeMapping.studioTheme.outro && uploadedRolePaths.outro
              ? {
                  ...activeMapping.studioTheme.outro,
                  localWindowsPath: uploadedRolePaths.outro,
                  assetUrl:
                    activeMapping.studioTheme.outro.assetUrl ||
                    getBridgeThemeAssetUrl(settings.localAgentUrl, uploadedRolePaths.outro),
                }
              : activeMapping.studioTheme.outro,
          logoOverlay:
            activeMapping.studioTheme.logoOverlay && uploadedRolePaths.logoOverlay
              ? {
                  ...activeMapping.studioTheme.logoOverlay,
                  localWindowsPath: uploadedRolePaths.logoOverlay,
                  assetUrl:
                    activeMapping.studioTheme.logoOverlay.assetUrl ||
                    getBridgeThemeAssetUrl(settings.localAgentUrl, uploadedRolePaths.logoOverlay),
                }
              : activeMapping.studioTheme.logoOverlay,
          popupGraphic:
            activeMapping.studioTheme.popupGraphic && uploadedRolePaths.popupGraphic
              ? {
                  ...activeMapping.studioTheme.popupGraphic,
                  localWindowsPath: uploadedRolePaths.popupGraphic,
                  assetUrl:
                    activeMapping.studioTheme.popupGraphic.assetUrl ||
                    getBridgeThemeAssetUrl(settings.localAgentUrl, uploadedRolePaths.popupGraphic),
                }
              : activeMapping.studioTheme.popupGraphic,
          extraLayers: (activeMapping.studioTheme.extraLayers || []).map((layer) =>
            uploadedExtraPaths[layer.id]
              ? {
                  ...layer,
                  localWindowsPath: uploadedExtraPaths[layer.id],
                  assetUrl:
                    layer.assetUrl ||
                    getBridgeThemeAssetUrl(settings.localAgentUrl, uploadedExtraPaths[layer.id]),
                }
              : layer
          ),
        };
        finalMapping = { ...activeMapping, studioTheme: nextTheme };
        skipNextBridgeSaveRef.current = true;
        setMapping(finalMapping);
        try {
          localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(sanitizeMappingForStorage(finalMapping)));
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          skipNextBridgeSaveRef.current = false;
        }, 400);
      }

      await saveWorkspacePresetToBridge(settings.localAgentUrl, {
        updatedAt: workspaceUpdatedAtRef.current || Date.now(),
        settings,
        mapping: sanitizeMappingForStorage(finalMapping),
        filenameRules,
      });
    };

    syncingBridgeAssetsRef.current = true;
    void (async () => {
      try {
        if (!bridgePresetSyncedRef.current) {
          const bridgeResp = await fetchWorkspacePresetFromBridge(settings.localAgentUrl);
          bridgePresetSyncedRef.current = true;

          const bridgePreset = bridgeResp.ok && bridgeResp.exists ? bridgeResp.preset : undefined;
          const bridgeTs = Number(bridgePreset?.updatedAt || 0);
          const localTs = workspaceUpdatedAtRef.current;
          const localHasAssets = hasConfiguredStudioAssets(mappingRef.current);
          const bridgeHasAssets = Boolean(
            bridgePreset?.mapping && hasConfiguredStudioAssets(bridgePreset.mapping)
          );

          const shouldPullFromBridge = Boolean(
            bridgePreset?.mapping &&
              (bridgeTs > localTs || (!localHasAssets && bridgeHasAssets))
          );

          if (shouldPullFromBridge && bridgePreset?.mapping) {
            skipNextBridgeSaveRef.current = true;
            const restoredMapping = normalizeMappingConfig(DEFAULT_MAPPING, bridgePreset.mapping);
            const attachAssetUrl = (
              role: StudioAssetRoleKey,
              cfg: StudioAssetConfig | null
            ): StudioAssetConfig | null => {
              if (!cfg) return null;
              const localBlob = studioAssetUrlsRef.current[role];
              const bridgeUrl = cfg.localWindowsPath
                ? getBridgeThemeAssetUrl(settings.localAgentUrl, cfg.localWindowsPath)
                : '';
              return {
                ...cfg,
                assetUrl: localBlob || cfg.assetUrl || bridgeUrl || undefined,
              };
            };

            restoredMapping.studioTheme = {
              ...restoredMapping.studioTheme,
              intro: attachAssetUrl('intro', restoredMapping.studioTheme.intro),
              outro: attachAssetUrl('outro', restoredMapping.studioTheme.outro),
              logoOverlay: attachAssetUrl('logo', restoredMapping.studioTheme.logoOverlay),
              popupGraphic: attachAssetUrl('popup', restoredMapping.studioTheme.popupGraphic),
              extraLayers: (restoredMapping.studioTheme.extraLayers || []).map((layer) => {
                const localBlob = extraAssetUrlsRef.current[layer.id];
                const bridgeUrl = layer.localWindowsPath
                  ? getBridgeThemeAssetUrl(settings.localAgentUrl, layer.localWindowsPath)
                  : '';
                return {
                  ...layer,
                  assetUrl: localBlob || layer.assetUrl || bridgeUrl || undefined,
                };
              }),
            };

            workspaceUpdatedAtRef.current = setLocalWorkspaceUpdatedAt(bridgeTs || Date.now());
            setMapping(restoredMapping);
            try {
              localStorage.setItem(
                MAPPING_STORAGE_KEY,
                JSON.stringify(sanitizeMappingForStorage(restoredMapping))
              );
            } catch {
              // ignore
            }

            if (bridgePreset.settings) {
              setSettings((prev) => {
                const nextSettings = {
                  ...prev,
                  ...bridgePreset.settings,
                  localAgentUrl: prev.localAgentUrl,
                  githubRepo: prev.githubRepo || bridgePreset.settings?.githubRepo || '',
                };
                try {
                  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(nextSettings));
                } catch {
                  // ignore
                }
                return nextSettings;
              });
            }

            if (bridgePreset.filenameRules) {
              setFilenameRules((prev) => {
                const nextRules = { ...prev, ...bridgePreset.filenameRules };
                try {
                  localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(nextRules));
                } catch {
                  // ignore
                }
                return nextRules;
              });
            }

            // Lưu bản sao tư liệu từ Windows Bridge vào IndexedDB của trình duyệt hiện tại để chạy offline
            const cacheRolePairs: Array<[StudioAssetRoleKey, StudioAssetConfig | null]> = [
              ['intro', restoredMapping.studioTheme.intro],
              ['outro', restoredMapping.studioTheme.outro],
              ['logo', restoredMapping.studioTheme.logoOverlay],
              ['popup', restoredMapping.studioTheme.popupGraphic],
            ];
            for (const [role, cfg] of cacheRolePairs) {
              if (!cfg?.localWindowsPath) continue;
              const existingFile = studioAssetFilesRef.current[role];
              if (!existingFile || existingFile.name !== cfg.fileName) {
                const downloaded = await fetchBridgeThemeAssetAsFile(
                  settings.localAgentUrl,
                  cfg.localWindowsPath,
                  cfg.fileName
                );
                if (downloaded) {
                  studioAssetFilesRef.current[role] = downloaded;
                  void saveStudioAssetFileToCache(role, downloaded);
                }
              }
            }
            for (const layer of restoredMapping.studioTheme.extraLayers || []) {
              if (!layer.localWindowsPath) continue;
              const existingFile = extraAssetFilesRef.current[layer.id];
              if (!existingFile || existingFile.name !== layer.fileName) {
                const downloaded = await fetchBridgeThemeAssetAsFile(
                  settings.localAgentUrl,
                  layer.localWindowsPath,
                  layer.fileName
                );
                if (downloaded) {
                  extraAssetFilesRef.current[layer.id] = downloaded;
                  void saveExtraAssetFileToCache(layer.id, downloaded);
                }
              }
            }

            window.setTimeout(() => {
              skipNextBridgeSaveRef.current = false;
            }, 500);
            return;
          }
        }

        await uploadMissingAssetsAndSavePreset(mappingRef.current);
      } finally {
        syncingBridgeAssetsRef.current = false;
      }
    })();
  }, [bridgeState, settings.localAgentUrl]);

  // Tự động lưu cấu hình thiết lập ra ổ đĩa Windows Bridge mỗi khi người dùng chỉnh sửa (Web <-> PC dùng chung)
  useEffect(() => {
    if (bridgeState !== 'connected' || !bridgePresetSyncedRef.current) return;
    if (skipNextBridgeSaveRef.current) return;

    const timer = window.setTimeout(() => {
      void saveWorkspacePresetToBridge(settings.localAgentUrl, {
        updatedAt: workspaceUpdatedAtRef.current || Date.now(),
        settings,
        mapping: sanitizeMappingForStorage(mapping),
        filenameRules,
      });
    }, 700);

    return () => window.clearTimeout(timer);
  }, [bridgeState, settings, mapping, filenameRules]);

  const handleSignInFirebase = async () => {
    try {
      await signInWithGoogleFirebase();
      setNoticeMessage({
        type: 'success',
        text: 'Đã đăng nhập Google và kết nối kho lưu trữ Firebase (videocapc).',
      });
    } catch (err) {
      setNoticeMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể đăng nhập Firebase.',
      });
    }
  };

  const handleSignOutFirebase = async () => {
    await signOutFirebase();
    setFirebaseSyncState('idle');
  };

  // Tải lên nguyên thư mục project CapCut mẫu & lưu bền vững (IndexedDB + Firestore)
  const handleUploadTemplateFiles = async (fileList: FileList) => {
    try {
      const parsed = await parseCapCutTemplateFromFiles(fileList);
      setTemplate(parsed);

      const primaryMedia =
        parsed.mediaSlots.find(
          (m) =>
            m.name.toLowerCase().includes('00000.jpg') ||
            m.path.toLowerCase().includes('00000.jpg')
        ) ||
        parsed.mediaSlots.find((m) => m.type === 'photo') ||
        parsed.mediaSlots[0];

      const clipGhepTexts = parsed.textNodes.filter((t) =>
        t.groupName.toLowerCase().includes('clip ghép')
      );
      const fallbackTexts = clipGhepTexts.length > 0 ? clipGhepTexts : parsed.textNodes;
      const topNode = fallbackTexts[0];
      const bottomNode = fallbackTexts[1];

      updateMapping({
        mediaSlotMaterialId: primaryMedia?.materialId || '',
        mediaSlotName: primaryMedia?.name || '00000.jpg',
        compoundClipName:
          parsed.compoundClips.find((c) => c.toLowerCase().includes('clip ghép')) ||
          parsed.compoundClips[0] ||
          'Clip Ghép2',
        topLineTextNodeId: topNode?.id || '',
        bottomLineTextNodeId: bottomNode?.id || '',
        popupStyle: {
          ...mapping.popupStyle,
          fontFamily: topNode?.fontName || mapping.popupStyle.fontFamily,
          fontSize: topNode?.fontSize || mapping.popupStyle.fontSize,
          textColor: topNode?.color || mapping.popupStyle.textColor,
          startSec: topNode ? topNode.startUs / 1_000_000 : mapping.popupStyle.startSec,
          durationSec: topNode
            ? Math.max(1, topNode.durationUs / 1_000_000)
            : mapping.popupStyle.durationSec,
        },
      });

      // Lưu vào IndexedDB cục bộ và đồng bộ lên Firestore nếu đã đăng nhập
      void saveTemplateToLocalCache(parsed);
      if (firebaseUser?.emailVerified) {
        setFirebaseSyncState('saving');
        void saveTemplateToFirestore(parsed)
          .then(() => setFirebaseSyncState('synced'))
          .catch(() => setFirebaseSyncState('error'));
      }

      if (parsed.draftParseStatus !== 'ok') {
        setActiveTab('template');
        setNoticeMessage({
          type: 'info',
          text: `Đã nạp "${parsed.folderName}" (${parsed.relativePaths.length} tệp). Phiên bản CapCut này mã hóa draft_content.json — hãy chọn trực tiếp Intro, Khung phủ, Popup và Outro ở mục bên dưới.`,
        });
      } else if (parsed.missingAssets.length > 0) {
        setActiveTab('template');
        setNoticeMessage({
          type: 'error',
          text: `Đã nạp mẫu "${parsed.folderName}" nhưng thiếu ${parsed.missingAssets.length} tư liệu ngoài thư mục. Vui lòng chọn lại đường dẫn bên dưới.`,
        });
      } else {
        setNoticeMessage({
          type: 'success',
          text: `Đã nạp và lưu thư mục CapCut mẫu "${parsed.folderName}" (${parsed.relativePaths.length} tệp).`,
        });
      }
    } catch (err) {
      setNoticeMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể đọc thư mục CapCut mẫu.',
      });
    }
  };

  const persistUpdatedTemplate = useCallback(
    (updated: CapCutTemplateProject) => {
      void saveTemplateToLocalCache(updated);
      if (firebaseUser?.emailVerified) {
        setFirebaseSyncState('saving');
        void saveTemplateToFirestore(updated)
          .then(() => setFirebaseSyncState('synced'))
          .catch(() => setFirebaseSyncState('error'));
      }
    },
    [firebaseUser]
  );

  const handleResolveMissingAssetFile = (assetId: string, file: File) => {
    if (!template) return;
    const nextMap = new Map(template.fileMap);
    const relKey = `resources/${file.name}`;
    nextMap.set(relKey.toLowerCase(), file);
    const nextBase: CapCutTemplateProject = {
      ...template,
      fileMap: nextMap,
      relativePaths: template.relativePaths.includes(relKey)
        ? template.relativePaths
        : [...template.relativePaths, relKey],
      missingAssets: template.missingAssets.map((a) =>
        a.id === assetId ? { ...a, resolvedFile: file } : a
      ),
    };
    void rebuildTemplateMediaUrls(nextBase).then((rebuilt) => {
      setTemplate(rebuilt);
      persistUpdatedTemplate(rebuilt);
    });
  };

  const handleResolveMissingAssetPath = (assetId: string, localPath: string) => {
    setTemplate((prev) => {
      if (!prev) return prev;
      const next: CapCutTemplateProject = {
        ...prev,
        missingAssets: prev.missingAssets.map((a) =>
          a.id === assetId ? { ...a, resolvedLocalPath: localPath } : a
        ),
      };
      persistUpdatedTemplate(next);
      return next;
    });
  };

  // Tải lên từng video .MOV tách nền / .PNG trực tiếp vào Studio Theme & lưu bền vững (IndexedDB + Bridge)
  const handleUploadStudioAsset = async (role: StudioAssetRoleKey, file: File) => {
    const prevUrl = studioAssetUrlsRef.current[role];
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
    }

    studioAssetFilesRef.current[role] = file;
    const assetUrl = URL.createObjectURL(file);
    studioAssetUrlsRef.current[role] = assetUrl;
    void saveStudioAssetFileToCache(role, file);

    const isImg = isImageAssetFile(file);
    const probe = isImg
      ? { durationSec: role === 'intro' || role === 'outro' ? 3 : 5 }
      : await probeBrowserVideoFile(file);

    let localWindowsPath: string | undefined;
    if (bridgeState === 'connected') {
      try {
        const up = await uploadThemeAssetToBridge(settings.localAgentUrl, file);
        if (up.ok && up.localPath) {
          localWindowsPath = up.localPath;
        }
      } catch {
        // Sẽ thử tải lại lúc xuất hàng loạt
      }
    }

    workspaceUpdatedAtRef.current = setLocalWorkspaceUpdatedAt();
    const themeKey = ROLE_TO_THEME_KEY[role];
    setMapping((prev) => {
      const nextAsset = createDefaultAssetForRole(
        role,
        file,
        assetUrl,
        probe.durationSec,
        prev.popupStyle.startSec,
        prev.popupStyle.durationSec,
        localWindowsPath
      );
      const next: TemplateMappingConfig = {
        ...prev,
        studioTheme: {
          ...prev.studioTheme,
          [themeKey]: nextAsset,
        },
      };
      try {
        localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(sanitizeMappingForStorage(next)));
      } catch {
        // ignore
      }
      return next;
    });

    const roleText =
      role === 'intro'
        ? 'Intro'
        : role === 'outro'
        ? 'Outro'
        : role === 'logo'
        ? 'Logo / Khung phủ'
        : 'Đồ họa Bảng tên';

    setNoticeMessage({
      type: 'success',
      text: `Đã nạp tệp ${roleText} "${file.name}" và tự động lưu cho các lần mở sau.`,
    });
  };

  const handleRemoveStudioAsset = (role: StudioAssetRoleKey) => {
    const prevUrl = studioAssetUrlsRef.current[role];
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
    }
    delete studioAssetUrlsRef.current[role];
    delete studioAssetFilesRef.current[role];
    void saveStudioAssetFileToCache(role, null);

    workspaceUpdatedAtRef.current = setLocalWorkspaceUpdatedAt();
    const themeKey = ROLE_TO_THEME_KEY[role];
    setMapping((prev) => {
      const next: TemplateMappingConfig = {
        ...prev,
        studioTheme: {
          ...prev.studioTheme,
          [themeKey]: null,
        },
      };
      try {
        localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(sanitizeMappingForStorage(next)));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Thêm lớp đồ họa/video tự động mới trên timeline & lưu bền vững (IndexedDB + Bridge)
  const handleAddExtraMediaLayer = async (file: File) => {
    const layerId = `extra-media-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    extraAssetFilesRef.current[layerId] = file;
    const assetUrl = URL.createObjectURL(file);
    extraAssetUrlsRef.current[layerId] = assetUrl;
    void saveExtraAssetFileToCache(layerId, file);

    const isImg = isImageAssetFile(file);
    const probe = isImg ? { durationSec: 5 } : await probeBrowserVideoFile(file);

    let localWindowsPath: string | undefined;
    if (bridgeState === 'connected') {
      try {
        const up = await uploadThemeAssetToBridge(settings.localAgentUrl, file);
        if (up.ok && up.localPath) {
          localWindowsPath = up.localPath;
        }
      } catch {
        // Thử lại khi xuất hàng loạt
      }
    }

    const newLayer: StudioAssetConfig = {
      id: layerId,
      role: 'extra',
      label: file.name.normalize('NFC'),
      enabled: true,
      fileName: file.name.normalize('NFC'),
      localWindowsPath,
      assetUrl,
      mediaType: isImg ? 'image' : 'video',
      durationSec: probe.durationSec,
      alphaMode: 'auto_alpha',
      loopOverlay: !isImg,
      anchorMode: 'start',
      startSec: 0,
      overlayDurationSec: isImg ? 5 : probe.durationSec,
      isContinuousSpan: false,
      xPct: 50,
      yPct: 50,
      scale: 0.45,
      opacity: 1,
    };

    workspaceUpdatedAtRef.current = setLocalWorkspaceUpdatedAt();
    setMapping((prev) => {
      const next: TemplateMappingConfig = {
        ...prev,
        studioTheme: {
          ...prev.studioTheme,
          extraLayers: [...(prev.studioTheme.extraLayers || []), newLayer],
        },
      };
      try {
        localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(sanitizeMappingForStorage(next)));
      } catch {
        // ignore
      }
      return next;
    });

    setNoticeMessage({
      type: 'success',
      text: `Đã thêm lớp tự động "${file.name}" lên timeline và lưu cho các lần mở sau.`,
    });
  };

  const handleRemoveExtraMediaLayer = (layerId: string) => {
    const prevUrl = extraAssetUrlsRef.current[layerId];
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
    }
    delete extraAssetUrlsRef.current[layerId];
    delete extraAssetFilesRef.current[layerId];
    void saveExtraAssetFileToCache(layerId, null);

    workspaceUpdatedAtRef.current = setLocalWorkspaceUpdatedAt();
    setMapping((prev) => {
      const next: TemplateMappingConfig = {
        ...prev,
        studioTheme: {
          ...prev.studioTheme,
          extraLayers: (prev.studioTheme.extraLayers || []).filter((l) => l.id !== layerId),
        },
      };
      try {
        localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(sanitizeMappingForStorage(next)));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Nạp video từ trình duyệt theo quy tắc tách tên file hiện tại
  const ingestBrowserVideoFiles = async (fileList: FileList) => {
    const videoFiles = Array.from(fileList).filter((f) => isSupportedVideoFile(f.name));
    if (videoFiles.length === 0) {
      setNoticeMessage({
        type: 'error',
        text: 'Không tìm thấy tệp video (.mp4, .mov, .mkv, .avi) nào trong lựa chọn vừa rồi.',
      });
      return;
    }

    const parsedItems: ContestantItem[] = [];
    for (let i = 0; i < videoFiles.length; i++) {
      const file = videoFiles[i];
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const meta = await probeBrowserVideoFile(file);
      const parsed = parseContestantFilename(file.name, filenameRules);
      const baseName = stripVideoExtension(file.name).normalize('NFC');

      const defaultExtra = Object.fromEntries(
        mapping.customFields.map((f) => [f.key, f.defaultValue])
      );

      parsedItems.push({
        id: `c-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        fileName: file.name.normalize('NFC'),
        baseName,
        filePath: `${settings.sourceFolder.replace(/[\\/]+$/, '')}\\${file.name}`,
        fileSizeBytes: file.size,
        durationSec: meta.durationSec,
        videoWidth: meta.videoWidth,
        videoHeight: meta.videoHeight,
        fileHandle: file,
        previewUrl: URL.createObjectURL(file),
        hoTen: parsed.hoTen,
        sbd: parsed.sbd,
        nhom: parsed.nhom,
        bangThi: parsed.bangThi,
        extraFields: { ...defaultExtra, ...parsed.extraFields },
        status: parsed.needsReview ? 'needs_review' : 'ready',
        parseNotes: parsed.parseNotes,
        progressPercent: 0,
        stageMessage: rel !== file.name ? rel : undefined,
      });
    }

    setContestants(parsedItems);
    setActiveTab('queue');
    const reviewCount = parsedItems.filter((x) => x.status === 'needs_review').length;
    setNoticeMessage({
      type: reviewCount > 0 ? 'info' : 'success',
      text:
        reviewCount > 0
          ? `Đã nạp ${parsedItems.length} video thí sinh (${reviewCount} dòng cần kiểm tra lại thông tin).`
          : `Đã nạp ${parsedItems.length} video thí sinh và tách thông tin đầy đủ.`,
    });
  };

  // Áp dụng lại quy tắc tách tên file cho toàn bộ danh sách đang nạp
  const handleReapplyFilenameRules = () => {
    if (contestants.length === 0) return;
    setContestants((prev) =>
      prev.map((item) => {
        const parsed = parseContestantFilename(item.fileName, filenameRules);
        const keepStatus =
          item.status === 'completed' || item.status === 'building' || item.status === 'exporting'
            ? item.status
            : parsed.needsReview
            ? 'needs_review'
            : 'ready';
        return {
          ...item,
          hoTen: parsed.hoTen,
          sbd: parsed.sbd,
          nhom: parsed.nhom,
          bangThi: parsed.bangThi,
          extraFields: { ...item.extraFields, ...parsed.extraFields },
          parseNotes: parsed.parseNotes,
          status: keepStatus,
        };
      })
    );
    setActiveTab('queue');
    setNoticeMessage({
      type: 'success',
      text: `Đã áp dụng lại quy tắc tách tên file cho ${contestants.length} video trong danh sách.`,
    });
  };

  // Quét video từ ổ G: qua Windows Bridge
  const handleScanWindowsFolder = async () => {
    try {
      const { files } = await scanVideosViaBridge(settings.localAgentUrl, settings.sourceFolder);
      if (files.length === 0) {
        setNoticeMessage({
          type: 'info',
          text: `Không thấy video nào trong thư mục ${settings.sourceFolder}.`,
        });
        return;
      }

      const items: ContestantItem[] = files.map((f, idx) => {
        const parsed = parseContestantFilename(f.fileName, filenameRules);
        const defaultExtra = Object.fromEntries(
          mapping.customFields.map((cf) => [cf.key, cf.defaultValue])
        );
        return {
          id: `win-${Date.now()}-${idx}`,
          fileName: f.fileName.normalize('NFC'),
          baseName: stripVideoExtension(f.fileName).normalize('NFC'),
          filePath: f.filePath,
          fileSizeBytes: f.fileSizeBytes,
          durationSec: f.durationSec,
          videoWidth: f.videoWidth,
          videoHeight: f.videoHeight,
          hoTen: parsed.hoTen,
          sbd: parsed.sbd,
          nhom: parsed.nhom,
          bangThi: parsed.bangThi,
          extraFields: { ...defaultExtra, ...parsed.extraFields },
          status: parsed.needsReview ? 'needs_review' : 'ready',
          parseNotes: parsed.parseNotes,
          progressPercent: 0,
        };
      });

      setContestants(items);
      setActiveTab('queue');
      setNoticeMessage({
        type: 'success',
        text: `Đã quét ${items.length} video từ ${settings.sourceFolder}.`,
      });
    } catch (err) {
      setNoticeMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi quét thư mục Windows.',
      });
    }
  };

  const updateContestantById = useCallback(
    (id: string, partial: Partial<ContestantItem>) => {
      setContestants((prev) => prev.map((c) => (c.id === id ? { ...c, ...partial } : c)));
    },
    []
  );

  // Xử lý tuần tự một thí sinh (tùy biến theo đúng độ dài video từng thí sinh)
  const processSingleContestant = useCallback(
    async (id: string) => {
      const item = contestantsRef.current.find((c) => c.id === id);
      if (!item) return;

      try {
        updateContestantById(id, {
          status: 'building',
          progressPercent: 18,
          stageMessage: 'Đang nhân bản mẫu CapCut...',
          errorMessage: undefined,
        });

        const fallbackTpl: CapCutTemplateProject = template || {
          id: 'default-tpl',
          folderName: 'Video Mẫu Thí Sinh',
          sourceMode: bridgeState === 'connected' ? 'windows_path' : 'browser_folder',
          canvasWidth: 1280,
          canvasHeight: 720,
          totalDurationSec: item.durationSec || 10,
          fileMap: new Map(),
          relativePaths: [],
          draftContentRaw: null,
          draftMetaRaw: null,
          draftParseStatus: 'ok',
          draftContentPath: 'draft_content.json',
          draftMetaPath: 'draft_meta_info.json',
          mediaSlots: [],
          textNodes: [],
          visualLayers: [],
          compoundClips: ['Clip Ghép2'],
          hasIntro: false,
          introDurationSec: 0,
          hasOutro: false,
          outroStartSec: null,
          outroDurationSec: 0,
          missingAssets: [],
          uploadedAt: '',
        };

        const patched = buildPatchedCapCutDraft(
          fallbackTpl,
          item,
          mapping,
          settings.outputFolder
        );

        const topLineText = formatClipGhepLine(mapping.topLineTemplate, item, mapping);
        const bottomLineText = formatClipGhepLine(mapping.bottomLineTemplate, item, mapping);

        const overlayLayers = fallbackTpl.visualLayers
          .filter((l) => l.kind !== 'main_slot' && !l.isIntro && !l.isOutro)
          .map((l) => {
            const isText = l.kind === 'text' || l.kind === 'subdraft_text';
            const textLayers = fallbackTpl.visualLayers.filter(
              (x) => x.kind === 'text' || x.kind === 'subdraft_text'
            );
            let resolvedText = l.rawText || '';
            if (isText) {
              const nid = l.textNodeId || l.materialId;
              const idx = textLayers.findIndex((x) => x.id === l.id);
              if (mapping.topLineTextNodeId && nid === mapping.topLineTextNodeId) {
                resolvedText = topLineText;
              } else if (mapping.bottomLineTextNodeId && nid === mapping.bottomLineTextNodeId) {
                resolvedText = bottomLineText;
              } else if (!mapping.topLineTextNodeId && idx === 0) {
                resolvedText = topLineText;
              } else if (!mapping.bottomLineTextNodeId && idx === 1) {
                resolvedText = bottomLineText;
              }
            }
            return {
              kind: isText ? ('text' as const) : ('media' as const),
              assetRelativePath: l.assetRelativePath,
              text: resolvedText,
              textColor: l.textColor,
              fontSize: l.fontSize,
              transformX: l.transformX,
              transformY: l.transformY,
              scaleX: l.scaleX,
              scaleY: l.scaleY,
              startSec: l.startSec,
              durationSec: l.durationSec,
              isContinuousSpan: l.isContinuousSpan,
            };
          });

        if (
          !mapping.studioTheme.popupGraphic?.enabled &&
          fallbackTpl.popupAssetRelativePath &&
          !overlayLayers.some((o) => o.assetRelativePath === fallbackTpl.popupAssetRelativePath)
        ) {
          overlayLayers.push({
            kind: 'media',
            assetRelativePath: fallbackTpl.popupAssetRelativePath,
            text: '',
            textColor: undefined,
            fontSize: undefined,
            transformX: 0,
            transformY: 0,
            scaleX: 1,
            scaleY: 1,
            startSec: mapping.popupStyle.startSec,
            durationSec: mapping.popupStyle.durationSec,
            isContinuousSpan: false,
          });
        }

        // Nhánh 1: Windows Local Agent (xuất theo đúng định dạng, codec, độ phân giải & FPS)
        if (bridgeState === 'connected') {
          updateContestantById(id, {
            status: 'exporting',
            progressPercent: 45,
            stageMessage: `Đang xuất ${settings.format.toUpperCase()} (${settings.resolution} · ${settings.fps}fps)...`,
          });

          // Đảm bảo mọi tệp .MOV/.PNG đã nạp từ trình duyệt (bao gồm lớp bổ sung) được gửi sang Windows Bridge
          const resolvedWindowsPaths: Partial<Record<StudioAssetRoleKey, string>> = {};
          const rolesToSync: Array<[StudioAssetRoleKey, StudioAssetConfig | null]> = [
            ['intro', mapping.studioTheme.intro],
            ['outro', mapping.studioTheme.outro],
            ['logo', mapping.studioTheme.logoOverlay],
            ['popup', mapping.studioTheme.popupGraphic],
          ];
          for (const [role, cfg] of rolesToSync) {
            if (!cfg || !cfg.enabled) continue;
            if (cfg.localWindowsPath) {
              resolvedWindowsPaths[role] = cfg.localWindowsPath;
              continue;
            }
            const file = studioAssetFilesRef.current[role];
            if (file) {
              try {
                const uploaded = await uploadThemeAssetToBridge(settings.localAgentUrl, file);
                if (uploaded.ok && uploaded.localPath) {
                  resolvedWindowsPaths[role] = uploaded.localPath;
                }
              } catch {
                // ignore individual upload failure
              }
            }
          }

          const resolvedExtraPaths: Record<string, string> = {};
          for (const extraCfg of mapping.studioTheme.extraLayers || []) {
            if (!extraCfg.enabled) continue;
            if (extraCfg.localWindowsPath) {
              resolvedExtraPaths[extraCfg.id] = extraCfg.localWindowsPath;
              continue;
            }
            const file = extraAssetFilesRef.current[extraCfg.id];
            if (file) {
              try {
                const uploaded = await uploadThemeAssetToBridge(settings.localAgentUrl, file);
                if (uploaded.ok && uploaded.localPath) {
                  resolvedExtraPaths[extraCfg.id] = uploaded.localPath;
                }
              } catch {
                // ignore individual upload failure
              }
            }
          }

          const studioOverlays: BridgeStudioOverlayPayload[] = [];
          const pushStudioOverlay = (
            roleKey: 'logo' | 'popup',
            cfg: StudioAssetConfig | null
          ) => {
            if (!cfg || !cfg.enabled) return;
            const localPath = resolvedWindowsPaths[roleKey] || cfg.localWindowsPath;
            if (!localPath) return;
            studioOverlays.push({
              role: roleKey,
              fileName: cfg.fileName,
              localPath,
              mediaType: cfg.mediaType,
              alphaMode: cfg.alphaMode,
              regionKey: cfg.regionKey,
              loopOverlay: cfg.loopOverlay,
              anchorMode: cfg.anchorMode,
              startSec: cfg.startSec,
              overlayDurationSec: cfg.overlayDurationSec,
              isContinuousSpan: cfg.isContinuousSpan,
              xPct: cfg.xPct,
              yPct: cfg.yPct,
              scale: cfg.scale,
              opacity: cfg.opacity,
            });
          };
          pushStudioOverlay('logo', mapping.studioTheme.logoOverlay);
          pushStudioOverlay('popup', mapping.studioTheme.popupGraphic);

          for (const extraCfg of mapping.studioTheme.extraLayers || []) {
            if (!extraCfg.enabled) continue;
            const localPath = resolvedExtraPaths[extraCfg.id] || extraCfg.localWindowsPath;
            if (!localPath) continue;
            studioOverlays.push({
              role: 'extra',
              fileName: extraCfg.fileName,
              localPath,
              mediaType: extraCfg.mediaType,
              alphaMode: extraCfg.alphaMode,
              regionKey: extraCfg.regionKey,
              loopOverlay: extraCfg.loopOverlay,
              anchorMode: extraCfg.anchorMode,
              startSec: extraCfg.startSec,
              overlayDurationSec: extraCfg.overlayDurationSec,
              isContinuousSpan: extraCfg.isContinuousSpan,
              xPct: extraCfg.xPct,
              yPct: extraCfg.yPct,
              scale: extraCfg.scale,
              opacity: extraCfg.opacity,
            });
          }

          const extraTextLayers: BridgeExtraTextPayload[] = (
            mapping.studioTheme.extraTextLayers || []
          )
            .filter((t) => t.enabled)
            .map((t) => ({
              ...t,
              resolvedText: formatClipGhepLine(t.template, item, mapping),
            }));

          const introLocalPath = mapping.studioTheme.intro?.enabled
            ? resolvedWindowsPaths.intro || mapping.studioTheme.intro.localWindowsPath
            : fallbackTpl.hasIntro
            ? fallbackTpl.introAssetRelativePath
            : undefined;

          const outroLocalPath =
            mapping.studioTheme.outro?.enabled && mapping.snapOutroAfterPerformance
              ? resolvedWindowsPaths.outro || mapping.studioTheme.outro.localWindowsPath
              : fallbackTpl.hasOutro && mapping.snapOutroAfterPerformance
              ? fallbackTpl.outroAssetRelativePath
              : undefined;

          const res = await processContestantViaBridge(settings.localAgentUrl, {
            contestantId: item.id,
            baseName: item.baseName,
            sourceVideoPath: item.filePath,
            outputFolder: settings.outputFolder,
            templateFolderName: fallbackTpl.folderName,
            windowsTemplatePath: fallbackTpl.windowsFolderPath,
            canvasWidth: mapping.studioTheme.canvasWidth || fallbackTpl.canvasWidth,
            canvasHeight: mapping.studioTheme.canvasHeight || fallbackTpl.canvasHeight,
            exportFormat: settings.format,
            exportCodec: settings.codec,
            exportResolution: settings.resolution,
            exportFps: settings.fps,
            draftContentJson: patched.draftContentJson,
            draftMetaJson: patched.draftMetaJson,
            overlayLayers,
            studioOverlays,
            extraTextLayers,
            popupConfig: mapping.popupStyle,
            blurredBackgroundEnabled: mapping.blurredBackgroundEnabled,
            blurAmount: mapping.blurAmount,
            blurBrightness: mapping.blurBrightness,
            blurScale: mapping.blurScale,
            foregroundScalePct: mapping.foregroundScalePct,
            expectedTimelineDurationSec: patched.expectedTimelineDurationSec,
            introLocalPath,
            outroLocalPath,
            fallbackTopLine: topLineText,
            fallbackBottomLine: bottomLineText,
            popupStartSec: mapping.popupStyle.startSec,
            popupDurationSec: mapping.popupStyle.durationSec,
            popupPositionLabel: mapping.popupStyle.positionLabel,
            popupFontSize: mapping.popupStyle.fontSize,
            popupTextColor: mapping.popupStyle.textColor,
          });

          if (!res.ok) {
            updateContestantById(id, {
              status: 'error',
              progressPercent: 0,
              stageMessage: undefined,
              errorMessage: res.error || 'Lỗi xuất video trên Windows.',
              keptProjectCopyPath: res.keptProjectCopyPath,
            });
            return;
          }

          updateContestantById(id, {
            status: 'completed',
            progressPercent: 100,
            stageMessage: undefined,
            outputFilePath: res.outputFilePath,
            exportedExt: settings.format,
            verifiedDurationSec: res.verifiedDurationSec,
            verifiedPlayable: res.verifiedPlayable,
            keptProjectCopyPath: undefined,
            errorMessage: undefined,
          });
          return;
        }

        // Nhánh 2: Chế độ trình duyệt — so khớp thời lượng thực tế của video thí sinh (+ outro nếu đã phát)
        updateContestantById(id, {
          status: 'building',
          progressPercent: 30,
          stageMessage: 'Đang dựng bản sao CapCut...',
        });

        const { zipBlob } = await buildClonedCapCutProjectZip(
          template,
          item,
          mapping,
          settings.outputFolder
        );
        const zipUrl = URL.createObjectURL(zipBlob);

        updateContestantById(id, {
          status: 'exporting',
          progressPercent: 45,
          stageMessage: `Đang xuất ${settings.format.toUpperCase()} (${settings.resolution} · ${settings.fps}fps)...`,
        });

        const rendered = await renderBrowserPreviewVideo(
          item,
          mapping,
          template,
          (pct, stage) => {
            updateContestantById(id, {
              progressPercent: pct,
              stageMessage: stage,
            });
          },
          {
            format: settings.format,
            codec: settings.codec,
            resolution: settings.resolution,
            fps: settings.fps,
          }
        );

        const allowedTolerance = Math.max(2.5, rendered.expectedRenderDurationSec * 0.04);
        if (
          !rendered.blobUrl ||
          rendered.verifiedDurationSec <= 0.5 ||
          Math.abs(rendered.verifiedDurationSec - rendered.expectedRenderDurationSec) > allowedTolerance
        ) {
          updateContestantById(id, {
            status: 'error',
            progressPercent: 0,
            stageMessage: undefined,
            exportedProjectZipUrl: zipUrl,
            errorMessage: `Hậu kiểm thất bại: thời lượng đầu ra (${rendered.verifiedDurationSec.toFixed(
              1
            )}s) không khớp video nguồn (${rendered.expectedRenderDurationSec.toFixed(1)}s).`,
          });
          return;
        }

        updateContestantById(id, {
          status: 'completed',
          progressPercent: 100,
          stageMessage: undefined,
          exportedBlobUrl: rendered.blobUrl,
          exportedExt: rendered.actualExt,
          exportedProjectZipUrl: zipUrl,
          outputFilePath: `${settings.outputFolder.replace(/[\\/]+$/, '')}\\${item.baseName}.${rendered.actualExt}`,
          verifiedDurationSec: rendered.verifiedDurationSec,
          verifiedPlayable: true,
          errorMessage: undefined,
        });
      } catch (err) {
        updateContestantById(id, {
          status: 'error',
          progressPercent: 0,
          stageMessage: undefined,
          errorMessage: err instanceof Error ? err.message : 'Lỗi không xác định khi xử lý video.',
        });
      }
    },
    [
      bridgeState,
      mapping,
      settings.codec,
      settings.format,
      settings.fps,
      settings.localAgentUrl,
      settings.outputFolder,
      settings.resolution,
      template,
      updateContestantById,
    ]
  );

  const runSequentialBatch = async (targetIds: string[]) => {
    if (targetIds.length === 0 || isBatchRunning) return;
    stopRequestedRef.current = false;
    setIsBatchRunning(true);

    setContestants((prev) =>
      prev.map((c) =>
        targetIds.includes(c.id)
          ? { ...c, status: 'queued', progressPercent: 0, errorMessage: undefined }
          : c
      )
    );

    for (const id of targetIds) {
      if (stopRequestedRef.current) break;
      await processSingleContestant(id);
    }

    setIsBatchRunning(false);
    setNoticeMessage({
      type: stopRequestedRef.current ? 'info' : 'success',
      text: stopRequestedRef.current
        ? 'Đã dừng đợt sản xuất theo yêu cầu.'
        : 'Đã hoàn tất lượt sản xuất hàng loạt. Kiểm tra kết quả ở cột Trạng thái.',
    });
  };

  const handleStartBatch = () => {
    const ids = contestantsRef.current
      .filter((c) => c.status !== 'completed')
      .map((c) => c.id);
    if (ids.length === 0) {
      setNoticeMessage({
        type: 'info',
        text: 'Tất cả thí sinh trong danh sách đã hoàn tất.',
      });
      return;
    }
    setActiveTab('queue');
    void runSequentialBatch(ids);
  };

  const handleTestExportOne = async (id: string) => {
    if (isBatchRunning) return;
    stopRequestedRef.current = false;
    setIsBatchRunning(true);
    await processSingleContestant(id);
    setIsBatchRunning(false);
  };

  const handleRetryFailedRows = () => {
    const failedIds = contestantsRef.current
      .filter((c) => c.status === 'error')
      .map((c) => c.id);
    if (failedIds.length > 0) {
      void runSequentialBatch(failedIds);
    }
  };

  const handleRetrySingleRow = async (id: string) => {
    if (isBatchRunning) return;
    setIsBatchRunning(true);
    await processSingleContestant(id);
    setIsBatchRunning(false);
  };

  const handleSaveEditor = (
    id: string,
    updates: Partial<ContestantItem>,
    moveToNext: boolean
  ) => {
    updateContestantById(id, updates);
    if (!moveToNext) {
      setEditingId(null);
      return;
    }
    const currentIndex = contestants.findIndex((c) => c.id === id);
    if (currentIndex >= 0 && currentIndex + 1 < contestants.length) {
      const nextId = contestants[currentIndex + 1].id;
      setSelectedId(nextId);
      setEditingId(nextId);
    } else {
      setEditingId(null);
    }
  };

  const handleDownloadAllVideos = async () => {
    if (isDownloadingAll) return;
    const targets = contestantsRef.current.filter(
      (c) =>
        c.status === 'completed' &&
        (Boolean(c.exportedBlobUrl) || (bridgeState === 'connected' && Boolean(c.outputFilePath)))
    );
    if (targets.length === 0) {
      setNoticeMessage({
        type: 'info',
        text: 'Chưa có video nào hoàn tất để tải về.',
      });
      return;
    }

    setIsDownloadingAll(true);
    try {
      const collected: Array<{ fileName: string; blob: Blob }> = [];
      const usedNames = new Set<string>();

      for (const item of targets) {
        let blob: Blob | null = null;
        if (item.exportedBlobUrl) {
          const resp = await fetch(item.exportedBlobUrl);
          blob = await resp.blob();
        } else if (bridgeState === 'connected' && item.outputFilePath) {
          blob = await fetchOutputVideoBlobViaBridge(settings.localAgentUrl, item.outputFilePath);
        }
        if (!blob) continue;

        const extFromPath = item.outputFilePath?.split('.').pop()?.toLowerCase();
        const validExt =
          item.exportedExt ||
          (extFromPath && ['mp4', 'mov', 'mkv', 'webm'].includes(extFromPath)
            ? extFromPath
            : undefined);
        const ext =
          validExt ||
          (blob.type.toLowerCase().includes('webm')
            ? 'webm'
            : blob.type.toLowerCase().includes('matroska')
            ? 'mkv'
            : blob.type.toLowerCase().includes('quicktime')
            ? 'mov'
            : 'mp4');

        const safeBase = (item.baseName || item.hoTen || item.id).replace(/[\\/:*?"<>|]/g, '_');
        let finalName = `${safeBase}.${ext}`;
        let dupIdx = 2;
        while (usedNames.has(finalName.toLowerCase())) {
          finalName = `${safeBase}_${dupIdx}.${ext}`;
          dupIdx++;
        }
        usedNames.add(finalName.toLowerCase());
        collected.push({ fileName: finalName, blob });
      }

      if (collected.length === 0) {
        setNoticeMessage({
          type: 'error',
          text: 'Không đọc được tệp video đã xuất nào để tải xuống.',
        });
        return;
      }

      if (collected.length === 1) {
        const single = collected[0];
        const url = URL.createObjectURL(single.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = single.fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        setNoticeMessage({
          type: 'success',
          text: `Đã tải video "${single.fileName}".`,
        });
        return;
      }

      setNoticeMessage({
        type: 'info',
        text: `Đang đóng gói ${collected.length} video thành tệp ZIP...`,
      });
      const zip = new JSZip();
      for (const entry of collected) {
        zip.file(entry.fileName, entry.blob);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      const dateStr = new Date().toISOString().slice(0, 10);
      const zipName = `VideoAutoDesign_Videos_Da_Tao_${dateStr}.zip`;
      const zipUrl = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = zipUrl;
      a.download = zipName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(zipUrl), 10000);
      setNoticeMessage({
        type: 'success',
        text: `Đã tải xuống toàn bộ ${collected.length} video (${zipName}).`,
      });
    } catch (err) {
      setNoticeMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi khi tải toàn bộ video đã tạo.',
      });
    } finally {
      setIsDownloadingAll(false);
    }
  };

  const editingContestant = contestants.find((c) => c.id === editingId) || null;
  const editingIndex = editingContestant
    ? contestants.findIndex((c) => c.id === editingContestant.id)
    : -1;
  const hasNextInList = editingIndex >= 0 && editingIndex + 1 < contestants.length;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <TopNavBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isBatchRunning={isBatchRunning}
        canStartBatch={contestants.length > 0}
        onStartBatch={handleStartBatch}
        onStopBatch={() => {
          stopRequestedRef.current = true;
        }}
      />

      <div className="flex-1 flex min-h-0">
        <main className="flex-1 min-w-0 overflow-y-auto">
          {noticeMessage && (
            <div
              className={`mx-6 mt-5 px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-4 ${
                noticeMessage.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : noticeMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-orange-50 border-orange-200 text-orange-900'
              }`}
            >
              <span>{noticeMessage.text}</span>
              <button
                type="button"
                onClick={() => setNoticeMessage(null)}
                className="text-current opacity-70 hover:opacity-100 font-semibold"
              >
                Đóng
              </button>
            </div>
          )}

          {activeTab === 'queue' && (
            <ContestantQueueView
              contestants={contestants}
              selectedId={selectedId}
              isBatchRunning={isBatchRunning}
              isDownloadingAll={isDownloadingAll}
              defaultExportFormat={settings.format}
              exportSummaryLabel={`${settings.format.toUpperCase()} · ${
                settings.codec === 'h265'
                  ? 'H.265'
                  : settings.codec === 'vp9'
                  ? 'VP9'
                  : 'H.264'
              } · ${settings.resolution} · ${settings.fps}fps CFR`}
              bridgeConnected={bridgeState === 'connected'}
              onScanWindowsFolder={handleScanWindowsFolder}
              hasTemplate={Boolean(
                template ||
                  mapping.studioTheme.intro?.enabled ||
                  mapping.studioTheme.outro?.enabled ||
                  mapping.studioTheme.logoOverlay?.enabled ||
                  mapping.studioTheme.popupGraphic?.enabled ||
                  mapping.studioTheme.extraLayers?.some((l) => l.enabled) ||
                  mapping.studioTheme.extraTextLayers?.some((t) => t.enabled)
              )}
              onSelectContestant={(id) => {
                setSelectedId(id);
                setEditingId(id);
              }}
              onPickBrowserVideos={ingestBrowserVideoFiles}
              onAddIndividualVideos={ingestBrowserVideoFiles}
              onTestExportOne={handleTestExportOne}
              onDownloadAllVideos={() => {
                void handleDownloadAllVideos();
              }}
              onRetryFailedRows={handleRetryFailedRows}
              onRetrySingleRow={handleRetrySingleRow}
              onOpenTemplateTab={() => setActiveTab('template')}
            />
          )}

          {activeTab === 'template' && (
            <ThemeTimelineStudioView
              template={template}
              mapping={mapping}
              contestants={contestants}
              onUpdateMapping={updateMapping}
              onUploadStudioAsset={handleUploadStudioAsset}
              onRemoveStudioAsset={handleRemoveStudioAsset}
              onAddExtraMediaLayer={handleAddExtraMediaLayer}
              onRemoveExtraMediaLayer={handleRemoveExtraMediaLayer}
              onUploadTemplateFiles={handleUploadTemplateFiles}
              onResolveMissingAssetFile={handleResolveMissingAssetFile}
              onResolveMissingAssetPath={handleResolveMissingAssetPath}
            />
          )}

          {activeTab === 'rules' && (
            <div className="p-6 max-w-5xl mx-auto space-y-5">
              <StudioSubBanner
                kicker="Tự Động Nhận Diện Tên File"
                title="Thiết lập quy tắc lấy dữ liệu từ tên file"
                description="Cấu hình tự động lưu và giữ nguyên sau khi tải lại trang hoặc đồng bộ Firebase (videocapc)."
                metaText={`Đang áp dụng cho ${contestants.length} video trong hàng đợi`}
                tone="amber"
              />
              <FilenameRulesPanel
                rules={filenameRules}
                customFields={mapping.customFields}
                contestantCount={contestants.length}
                onUpdateRules={updateFilenameRules}
                onReapplyRulesToQueue={handleReapplyFilenameRules}
              />
            </div>
          )}

          {activeTab === 'export' && (
            <ExportSettingsView
              settings={settings}
              bridgeConnected={bridgeState === 'connected'}
              onScanWindowsFolder={handleScanWindowsFolder}
              firebaseUser={firebaseUser}
              firebaseSyncState={firebaseSyncState}
              onSignInFirebase={handleSignInFirebase}
              onSignOutFirebase={handleSignOutFirebase}
              onUpdateSettings={updateSettings}
              onResetDefaults={() => updateSettings(DEFAULT_SETTINGS)}
            />
          )}

          {activeTab === 'bridge' && (
            <WindowsBridgeView
              settings={settings}
              bridgeState={bridgeState}
              bridgeHealth={bridgeHealth}
              onUpdateSettings={updateSettings}
              onCheckBridge={() => {
                void checkBridge(false);
              }}
            />
          )}
        </main>
      </div>

      <ContestantEditorModal
        contestant={editingContestant}
        template={template}
        mapping={mapping}
        hasNext={hasNextInList}
        isBatchRunning={isBatchRunning}
        onClose={() => setEditingId(null)}
        onSave={handleSaveEditor}
        onTestExport={handleTestExportOne}
      />

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <StudioApp />
    </AppErrorBoundary>
  );
}
