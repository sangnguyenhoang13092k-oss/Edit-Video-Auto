import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  BatchSettings,
  CapCutTemplateProject,
  ExportFps,
  ExportResolution,
  ExportVideoCodec,
  ExportVideoFormat,
  FilenameParseRules,
  StudioAssetConfig,
  TemplateMappingConfig,
} from '../types/studio';
import { parseCapCutTemplateFromFiles, rebuildTemplateMediaUrls } from './capcutParser';

const IDB_NAME = 'bebros_studio_cache_v1';
const IDB_STORE = 'templates';
const IDB_KEY = 'active_template';
const IDB_STUDIO_ASSETS_KEY = 'studio_theme_assets_v1';
const IDB_EXTRA_ASSETS_KEY = 'studio_extra_assets_v1';
const WORKSPACE_UPDATED_AT_KEY = 'bebros_workspace_updated_at_v1';

interface SerializedAssetBlobRecord {
  name: string;
  type: string;
  lastModified: number;
  blob: Blob;
}

type StoredAssetEntry = File | SerializedAssetBlobRecord;

interface SerializedLocalTemplate {
  folderName: string;
  windowsFolderPath?: string;
  uploadedAt: string;
  files: Array<{ relativePath: string; file: File }>;
  resolvedMissingPaths: Array<{ id: string; localPath?: string; file?: File }>;
  hasIntro?: boolean;
  introDurationSec?: number;
  introAssetRelativePath?: string;
  hasOutro?: boolean;
  outroDurationSec?: number;
  outroAssetRelativePath?: string;
  popupAssetRelativePath?: string;
  manualOverlayRelativePath?: string;
}

export type StudioAssetRoleKey = 'intro' | 'outro' | 'logo' | 'popup';

export function getLocalWorkspaceUpdatedAt(): number {
  try {
    const raw = localStorage.getItem(WORKSPACE_UPDATED_AT_KEY);
    const num = Number(raw || 0);
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

export function setLocalWorkspaceUpdatedAt(ts = Date.now()): number {
  try {
    localStorage.setItem(WORKSPACE_UPDATED_AT_KEY, String(ts));
  } catch {
    // ignore
  }
  return ts;
}

export function stripDeadBlobUrlsFromAsset(
  asset: StudioAssetConfig | null
): StudioAssetConfig | null {
  if (!asset) return null;
  if (asset.assetUrl && asset.assetUrl.startsWith('blob:')) {
    const { assetUrl: _dead, ...rest } = asset;
    return rest;
  }
  return asset;
}

export function sanitizeMappingForStorage(
  mapping: TemplateMappingConfig
): TemplateMappingConfig {
  return {
    ...mapping,
    studioTheme: {
      ...mapping.studioTheme,
      intro: stripDeadBlobUrlsFromAsset(mapping.studioTheme.intro),
      outro: stripDeadBlobUrlsFromAsset(mapping.studioTheme.outro),
      logoOverlay: stripDeadBlobUrlsFromAsset(mapping.studioTheme.logoOverlay),
      popupGraphic: stripDeadBlobUrlsFromAsset(mapping.studioTheme.popupGraphic),
      extraLayers: (mapping.studioTheme.extraLayers || [])
        .map((l) => stripDeadBlobUrlsFromAsset(l))
        .filter((l): l is StudioAssetConfig => Boolean(l)),
    },
  };
}

async function serializeFileForIdb(file: File): Promise<SerializedAssetBlobRecord> {
  const buf = await file.arrayBuffer();
  return {
    name: file.name,
    type: file.type || 'application/octet-stream',
    lastModified: file.lastModified || Date.now(),
    blob: new Blob([buf], { type: file.type || 'application/octet-stream' }),
  };
}

function hydrateFileFromIdb(entry: StoredAssetEntry | undefined): File | null {
  if (!entry) return null;
  if (entry instanceof File) return entry;
  if (entry && typeof entry === 'object' && 'blob' in entry && entry.blob instanceof Blob) {
    return new File([entry.blob], entry.name || 'asset.bin', {
      type: entry.type || entry.blob.type || 'application/octet-stream',
      lastModified: entry.lastModified || Date.now(),
    });
  }
  return null;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveStudioAssetFileToCache(
  role: StudioAssetRoleKey,
  file: File | null
): Promise<void> {
  try {
    const serialized = file ? await serializeFileForIdb(file) : null;
    const database = await openIdb();
    const existing =
      (await new Promise<Record<string, StoredAssetEntry> | undefined>((resolve, reject) => {
        const tx = database.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_STUDIO_ASSETS_KEY);
        req.onsuccess = () => resolve(req.result as Record<string, StoredAssetEntry> | undefined);
        req.onerror = () => reject(req.error);
      })) || {};

    const next: Record<string, StoredAssetEntry> = { ...existing };
    if (serialized) next[role] = serialized;
    else delete next[role];

    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(next, IDB_STUDIO_ASSETS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  } catch {
    // Ignore IndexedDB quota/private mode errors gracefully
  }
}

export async function loadStudioAssetFilesFromCache(): Promise<Partial<Record<StudioAssetRoleKey, File>>> {
  try {
    const database = await openIdb();
    const saved = await new Promise<Partial<Record<StudioAssetRoleKey, StoredAssetEntry>> | undefined>(
      (resolve, reject) => {
        const tx = database.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_STUDIO_ASSETS_KEY);
        req.onsuccess = () =>
          resolve(req.result as Partial<Record<StudioAssetRoleKey, StoredAssetEntry>> | undefined);
        req.onerror = () => reject(req.error);
      }
    );
    database.close();
    const result: Partial<Record<StudioAssetRoleKey, File>> = {};
    if (saved) {
      for (const role of ['intro', 'outro', 'logo', 'popup'] as StudioAssetRoleKey[]) {
        const f = hydrateFileFromIdb(saved[role]);
        if (f) result[role] = f;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export async function saveExtraAssetFileToCache(
  layerId: string,
  file: File | null
): Promise<void> {
  try {
    const serialized = file ? await serializeFileForIdb(file) : null;
    const database = await openIdb();
    const existing =
      (await new Promise<Record<string, StoredAssetEntry> | undefined>((resolve, reject) => {
        const tx = database.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_EXTRA_ASSETS_KEY);
        req.onsuccess = () => resolve(req.result as Record<string, StoredAssetEntry> | undefined);
        req.onerror = () => reject(req.error);
      })) || {};

    const next: Record<string, StoredAssetEntry> = { ...existing };
    if (serialized) next[layerId] = serialized;
    else delete next[layerId];

    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(next, IDB_EXTRA_ASSETS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  } catch {
    // ignore
  }
}

export async function loadExtraAssetFilesFromCache(): Promise<Record<string, File>> {
  try {
    const database = await openIdb();
    const saved = await new Promise<Record<string, StoredAssetEntry> | undefined>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_EXTRA_ASSETS_KEY);
      req.onsuccess = () => resolve(req.result as Record<string, StoredAssetEntry> | undefined);
      req.onerror = () => reject(req.error);
    });
    database.close();
    const out: Record<string, File> = {};
    if (saved) {
      for (const [k, v] of Object.entries(saved)) {
        const f = hydrateFileFromIdb(v);
        if (f) out[k] = f;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function saveTemplateToLocalCache(template: CapCutTemplateProject): Promise<void> {
  try {
    const database = await openIdb();
    const files: Array<{ relativePath: string; file: File }> = [];
    for (const [relPath, file] of template.fileMap.entries()) {
      files.push({ relativePath: relPath, file });
    }
    const manualOverlay = template.visualLayers.find((l) => l.id === 'manual-overlay-frame');
    const payload: SerializedLocalTemplate = {
      folderName: template.folderName,
      windowsFolderPath: template.windowsFolderPath,
      uploadedAt: template.uploadedAt,
      files,
      resolvedMissingPaths: template.missingAssets.map((m) => ({
        id: m.id,
        localPath: m.resolvedLocalPath,
        file: m.resolvedFile,
      })),
      hasIntro: template.hasIntro,
      introDurationSec: template.introDurationSec,
      introAssetRelativePath: template.introAssetRelativePath,
      hasOutro: template.hasOutro,
      outroDurationSec: template.outroDurationSec,
      outroAssetRelativePath: template.outroAssetRelativePath,
      popupAssetRelativePath: template.popupAssetRelativePath,
      manualOverlayRelativePath: manualOverlay?.assetRelativePath,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  } catch {
    // Ignore IndexedDB quota/private mode errors gracefully
  }
}

export async function loadTemplateFromLocalCache(): Promise<CapCutTemplateProject | null> {
  try {
    const database = await openIdb();
    const saved = await new Promise<SerializedLocalTemplate | undefined>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result as SerializedLocalTemplate | undefined);
      req.onerror = () => reject(req.error);
    });
    database.close();

    if (!saved || !saved.files || saved.files.length === 0) return null;

    const restoredFiles = saved.files.map((item) => {
      const f = item.file;
      const fullRel = `${saved.folderName}/${item.relativePath}`;
      Object.defineProperty(f, 'webkitRelativePath', {
        value: fullRel,
        configurable: true,
      });
      return f;
    });

    let parsed = await parseCapCutTemplateFromFiles(restoredFiles, saved.windowsFolderPath);
    parsed.folderName = saved.folderName || parsed.folderName;
    parsed.uploadedAt = saved.uploadedAt || parsed.uploadedAt;

    if (saved.resolvedMissingPaths?.length) {
      parsed.missingAssets = parsed.missingAssets.map((m) => {
        const match = saved.resolvedMissingPaths.find((r) => r.id === m.id);
        return match
          ? {
              ...m,
              resolvedLocalPath: match.localPath,
              resolvedFile: match.file,
            }
          : m;
      });
    }

    if (typeof saved.hasIntro === 'boolean') {
      parsed.hasIntro = saved.hasIntro;
      parsed.introDurationSec = saved.introDurationSec ?? parsed.introDurationSec;
      parsed.introAssetRelativePath = saved.introAssetRelativePath;
    }
    if (typeof saved.hasOutro === 'boolean') {
      parsed.hasOutro = saved.hasOutro;
      parsed.outroDurationSec = saved.outroDurationSec ?? parsed.outroDurationSec;
      parsed.outroAssetRelativePath = saved.outroAssetRelativePath;
    }
    if (saved.popupAssetRelativePath !== undefined) {
      parsed.popupAssetRelativePath = saved.popupAssetRelativePath;
    }
    if (saved.manualOverlayRelativePath) {
      parsed.visualLayers = [
        ...parsed.visualLayers.filter((l) => l.id !== 'manual-overlay-frame'),
        {
          id: 'manual-overlay-frame',
          trackIndex: 99,
          kind: 'image',
          groupName: 'Khung phủ thủ công',
          name: saved.manualOverlayRelativePath,
          materialId: 'manual-overlay-frame',
          assetRelativePath: saved.manualOverlayRelativePath,
          isContinuousSpan: true,
          isIntro: false,
          isOutro: false,
          startSec: 0,
          durationSec: 10,
          transformX: 0,
          transformY: 0,
          scaleX: 1,
          scaleY: 1,
          alpha: 1,
          rotation: 0,
        },
      ];
    }

    parsed = await rebuildTemplateMediaUrls(parsed);
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Làm sạch object thuần để gửi lên Firestore:
 * - Bỏ undefined
 * - Bảo toàn FieldValue như serverTimestamp()
 * - Tránh mảng lồng mảng trực tiếp
 */
function sanitizeForFirestore<T>(val: T): T {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => {
        const cleaned = sanitizeForFirestore(item);
        return Array.isArray(cleaned) ? { items: cleaned } : cleaned;
      }) as unknown as T;
  }
  if (typeof val === 'object') {
    const proto = Object.getPrototypeOf(val);
    if (proto !== Object.prototype && proto !== null) {
      return val;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined && k !== '') {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return val;
}

function stripAssetBlobUrl(asset: StudioAssetConfig | null): StudioAssetConfig | null {
  if (!asset) return null;
  const { assetUrl: _ignored, ...rest } = asset;
  return rest;
}

function sanitizeTemplateId(id: string): string {
  const clean = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return clean || 'tpl_default';
}

export async function saveWorkspaceToFirestore(params: {
  settings: BatchSettings;
  mapping: TemplateMappingConfig;
  filenameRules: FilenameParseRules;
  activeTemplateId: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;

  const docPath = `users/${uid}/workspaces`;
  const docRef = doc(db, docPath, 'default');

  const mappingForCloud = {
    ...params.mapping,
    exportPreset: {
      format: params.settings.format,
      codec: params.settings.codec,
      resolution: params.settings.resolution,
      fps: params.settings.fps,
    },
    studioTheme: {
      ...params.mapping.studioTheme,
      intro: stripAssetBlobUrl(params.mapping.studioTheme.intro),
      outro: stripAssetBlobUrl(params.mapping.studioTheme.outro),
      logoOverlay: stripAssetBlobUrl(params.mapping.studioTheme.logoOverlay),
      popupGraphic: stripAssetBlobUrl(params.mapping.studioTheme.popupGraphic),
      extraLayers: (params.mapping.studioTheme.extraLayers || [])
        .map((l) => stripAssetBlobUrl(l))
        .filter((l): l is StudioAssetConfig => Boolean(l)),
    },
  };

  try {
    const existingSnap = await getDoc(docRef);
    const mutableFields = sanitizeForFirestore({
      sourceFolder: params.settings.sourceFolder.slice(0, 500),
      outputFolder: params.settings.outputFolder.slice(0, 500),
      localAgentUrl: params.settings.localAgentUrl.slice(0, 200),
      activeTemplateId: (params.activeTemplateId || '').slice(0, 128),
      mappingConfig: mappingForCloud,
      filenameRules: params.filenameRules,
    });

    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: uid,
        ...mutableFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${docPath}/default`);
  }
}

export async function loadWorkspaceFromFirestore(): Promise<{
  settings?: Partial<BatchSettings>;
  mapping?: TemplateMappingConfig;
  filenameRules?: FilenameParseRules;
  activeTemplateId?: string;
} | null> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return null;

  const docPath = `users/${uid}/workspaces`;
  const docRef = doc(db, docPath, 'default');
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    const data = snap.data();
    const rawMapping = data.mappingConfig as
      | (TemplateMappingConfig & {
          exportPreset?: {
            format?: ExportVideoFormat;
            codec?: ExportVideoCodec;
            resolution?: ExportResolution;
            fps?: ExportFps;
          };
        })
      | undefined;
    const exportPreset = rawMapping?.exportPreset;
    let cleanMapping: TemplateMappingConfig | undefined;
    if (rawMapping) {
      const { exportPreset: _ignoredPreset, ...restMapping } = rawMapping;
      cleanMapping = restMapping as TemplateMappingConfig;
    }
    return {
      settings: {
        sourceFolder: String(data.sourceFolder || ''),
        outputFolder: String(data.outputFolder || ''),
        localAgentUrl: String(data.localAgentUrl || ''),
        format: exportPreset?.format,
        codec: exportPreset?.codec,
        resolution: exportPreset?.resolution,
        fps: exportPreset?.fps,
      },
      mapping: cleanMapping,
      filenameRules: data.filenameRules as FilenameParseRules | undefined,
      activeTemplateId: String(data.activeTemplateId || ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${docPath}/default`);
  }
}

export async function saveTemplateToFirestore(
  template: CapCutTemplateProject
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;

  const tplId = sanitizeTemplateId(template.id);
  const colPath = `users/${uid}/templates`;
  const docRef = doc(db, colPath, tplId);

  const draftContentApproxSize = template.draftContentRaw
    ? JSON.stringify(template.draftContentRaw).length
    : 0;
  const draftMetaApproxSize = template.draftMetaRaw
    ? JSON.stringify(template.draftMetaRaw).length
    : 0;

  try {
    const existingSnap = await getDoc(docRef);
    // Giữ đúng danh sách trường được firestore.rules cho phép trên templates/{templateId}
    const mutableFields: Record<string, unknown> = sanitizeForFirestore({
      folderName: (template.folderName || 'Video Mẫu Thí Sinh').slice(0, 200),
      canvasWidth: template.canvasWidth,
      canvasHeight: template.canvasHeight,
      totalDurationSec: template.totalDurationSec,
      draftContentPath: template.draftContentPath.slice(0, 300),
      draftMetaPath: template.draftMetaPath.slice(0, 300),
      relativePaths: template.relativePaths.slice(0, 250),
      mediaSlots: template.mediaSlots.slice(0, 50),
      textNodes: template.textNodes.slice(0, 100),
      compoundClips: template.compoundClips.slice(0, 30),
      hasOutro: template.hasOutro,
      outroDurationSec: template.outroDurationSec,
      missingAssets: template.missingAssets.slice(0, 50).map((m) => ({
        id: m.id,
        materialId: m.materialId,
        fileName: m.fileName,
        referencedPath: m.referencedPath,
        type: m.type,
        resolvedLocalPath: m.resolvedLocalPath || '',
      })),
      uploadedAt: (template.uploadedAt || '').slice(0, 64),
    });

    if (template.windowsFolderPath) {
      mutableFields.windowsFolderPath = template.windowsFolderPath.slice(0, 500);
    }
    if (typeof template.outroStartSec === 'number') {
      mutableFields.outroStartSec = template.outroStartSec;
    }
    if (template.draftContentRaw && draftContentApproxSize < 650_000) {
      mutableFields.draftContent = sanitizeForFirestore(template.draftContentRaw);
    }
    if (template.draftMetaRaw && draftMetaApproxSize < 200_000) {
      mutableFields.draftMeta = sanitizeForFirestore(template.draftMetaRaw);
    }

    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: uid,
        templateId: tplId,
        ...mutableFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${colPath}/${tplId}`);
  }
}

export async function loadLatestTemplateFromFirestore(): Promise<CapCutTemplateProject | null> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return null;

  const colPath = `users/${uid}/templates`;
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', uid),
      limit(10)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;

    const sortedDocs = snap.docs.slice().sort((a, b) => {
      const ta = a.data().updatedAt?.toMillis?.() ?? 0;
      const tb = b.data().updatedAt?.toMillis?.() ?? 0;
      return tb - ta;
    });

    const latest = sortedDocs[0];
    const d = latest.data();
    return {
      id: String(d.templateId || latest.id),
      folderName: String(d.folderName || 'Video Mẫu Thí Sinh'),
      sourceMode: d.windowsFolderPath ? 'windows_path' : 'browser_folder',
      windowsFolderPath: d.windowsFolderPath ? String(d.windowsFolderPath) : undefined,
      canvasWidth: Number(d.canvasWidth || 1280),
      canvasHeight: Number(d.canvasHeight || 720),
      totalDurationSec: Number(d.totalDurationSec || 15),
      fileMap: new Map(),
      relativePaths: Array.isArray(d.relativePaths) ? (d.relativePaths as string[]) : [],
      draftContentRaw: (d.draftContent as Record<string, unknown>) || null,
      draftMetaRaw: (d.draftMeta as Record<string, unknown>) || null,
      draftParseStatus: 'ok',
      draftContentPath: String(d.draftContentPath || 'draft_content.json'),
      draftMetaPath: String(d.draftMetaPath || 'draft_meta_info.json'),
      mediaSlots: Array.isArray(d.mediaSlots) ? d.mediaSlots : [],
      textNodes: Array.isArray(d.textNodes) ? d.textNodes : [],
      visualLayers: [],
      compoundClips: Array.isArray(d.compoundClips) ? d.compoundClips : ['Clip Ghép2'],
      hasIntro: false,
      introDurationSec: 0,
      hasOutro: Boolean(d.hasOutro),
      outroStartSec: typeof d.outroStartSec === 'number' ? d.outroStartSec : null,
      outroDurationSec: Number(d.outroDurationSec || 0),
      missingAssets: Array.isArray(d.missingAssets) ? d.missingAssets : [],
      uploadedAt: String(d.uploadedAt || ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}
