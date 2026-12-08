import {
  CapCutTemplateProject,
  ContestantItem,
  DetectedMediaSlot,
  DetectedTextNode,
  MissingAsset,
  TemplateMappingConfig,
  TemplateVisualLayer,
} from '../types/studio';
import { formatClipGhepLine } from './filenameParser';

function normalizeSlash(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

function getBaseName(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || p;
}

function isExternalSystemPath(rawPath: string): boolean {
  if (!rawPath) return false;
  return (
    /^[a-zA-Z]:[\\/]/.test(rawPath) ||
    rawPath.startsWith('\\\\') ||
    rawPath.startsWith('/Users/') ||
    rawPath.startsWith('/Volumes/')
  );
}

function isVideoExt(name: string): boolean {
  return /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(name);
}

function isImageExt(name: string): boolean {
  return /\.(png|jpg|jpeg|webp|gif|bmp)$/i.test(name);
}

function probeMediaDurationFromFile(file: File): Promise<number> {
  if (typeof document === 'undefined' || !isVideoExt(file.name)) {
    return Promise.resolve(0);
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const done = (dur: number) => {
      URL.revokeObjectURL(url);
      v.remove();
      resolve(dur);
    };
    v.onloadedmetadata = () => {
      done(Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0);
    };
    v.onerror = () => done(0);
    v.src = url;
  });
}

function rgbArrayToHex(rgb: unknown): string | undefined {
  if (!Array.isArray(rgb) || rgb.length < 3) return undefined;
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(Number(n) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

interface ParsedCapCutTextStyle {
  text: string;
  fontSize?: number;
  fontName?: string;
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  backgroundColor?: string;
  backgroundAlpha?: number;
  alignment?: 'left' | 'center' | 'right';
}

function parseCapCutTextContent(tMat: Record<string, unknown>): ParsedCapCutTextStyle {
  const rawContent = tMat.content;
  const alignmentNum = Number(tMat.alignment ?? 1);
  const alignment: 'left' | 'center' | 'right' =
    alignmentNum === 0 ? 'left' : alignmentNum === 2 ? 'right' : 'center';
  const bgColor =
    typeof tMat.background_color === 'string' && tMat.background_color
      ? tMat.background_color
      : undefined;
  const bgAlpha = typeof tMat.background_alpha === 'number' ? tMat.background_alpha : undefined;

  if (typeof rawContent !== 'string') {
    return {
      text: String(tMat.text || ''),
      fontSize: typeof tMat.font_size === 'number' ? tMat.font_size : undefined,
      fontName: typeof tMat.font_name === 'string' ? tMat.font_name : undefined,
      backgroundColor: bgColor,
      backgroundAlpha: bgAlpha,
      alignment,
    };
  }

  const trimmed = rawContent.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        text?: string;
        styles?: Array<{
          size?: number;
          font?: { path?: string; id?: string };
          fill?: { content?: { solid?: { color?: number[] } } };
          strokes?: Array<{ width?: number; content?: { solid?: { color?: number[] } } }>;
        }>;
      };
      const firstStyle = parsed.styles?.[0];
      const hexColor = rgbArrayToHex(firstStyle?.fill?.content?.solid?.color);
      const firstStroke = firstStyle?.strokes?.[0];
      const strokeColor = rgbArrayToHex(firstStroke?.content?.solid?.color);
      const strokeWidth = typeof firstStroke?.width === 'number' ? firstStroke.width : undefined;

      const rawSize =
        typeof firstStyle?.size === 'number'
          ? firstStyle.size
          : typeof tMat.font_size === 'number'
          ? tMat.font_size
          : undefined;

      const fontPath = firstStyle?.font?.path || String(tMat.font_path || '');
      const fontName =
        (typeof tMat.font_name === 'string' && tMat.font_name) ||
        (fontPath ? getBaseName(fontPath).replace(/\.(ttf|otf|woff2?)$/i, '') : undefined);

      return {
        text: parsed.text ?? '',
        fontSize: rawSize,
        fontName,
        color: hexColor,
        strokeColor,
        strokeWidth,
        backgroundColor: bgColor,
        backgroundAlpha: bgAlpha,
        alignment,
      };
    } catch {
      return { text: rawContent, backgroundColor: bgColor, backgroundAlpha: bgAlpha, alignment };
    }
  }
  return {
    text: rawContent,
    fontSize: typeof tMat.font_size === 'number' ? tMat.font_size : undefined,
    fontName: typeof tMat.font_name === 'string' ? tMat.font_name : undefined,
    backgroundColor: bgColor,
    backgroundAlpha: bgAlpha,
    alignment,
  };
}

function updateCapCutTextContent(rawContent: unknown, nextText: string): string {
  if (typeof rawContent === 'string' && rawContent.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawContent) as {
        text?: string;
        styles?: Array<{ range?: [number, number]; [k: string]: unknown }>;
        [k: string]: unknown;
      };
      parsed.text = nextText;
      if (Array.isArray(parsed.styles) && parsed.styles.length > 0) {
        parsed.styles = parsed.styles.map((style, idx) =>
          idx === 0 ? { ...style, range: [0, nextText.length] } : style
        );
      }
      return JSON.stringify(parsed);
    } catch {
      return nextText;
    }
  }
  return nextText;
}

function resolveFileInTemplateMap(
  rawPath: string,
  fileMap: Map<string, File>,
  baseNameMap: Map<string, string>
): { file?: File; relPath?: string } {
  if (!rawPath) return {};
  const normalized = normalizeSlash(rawPath);
  const cleanedPlaceholder = normalized.replace(/##_draftpath_placeholder_[^#]+_##\/?/gi, '');
  const exact = fileMap.get(cleanedPlaceholder.toLowerCase());
  if (exact) return { file: exact, relPath: cleanedPlaceholder };

  const base = getBaseName(cleanedPlaceholder).toLowerCase();
  const matchedRel = baseNameMap.get(base);
  if (matchedRel) {
    const f = fileMap.get(matchedRel.toLowerCase());
    if (f) return { file: f, relPath: matchedRel };
  }
  return {};
}

function createFileUrlCache() {
  const cache = new Map<string, string>();
  return (file?: File, relKey?: string): string | undefined => {
    if (!file || file.size === 0) return undefined;
    const key = relKey || file.name;
    const existing = cache.get(key);
    if (existing) return existing;
    const url = URL.createObjectURL(file);
    cache.set(key, url);
    return url;
  };
}

export async function parseCapCutTemplateFromFiles(
  fileList: FileList | File[],
  windowsFolderPath?: string
): Promise<CapCutTemplateProject> {
  const files = Array.from(fileList);
  const fileMap = new Map<string, File>();
  const baseNameMap = new Map<string, string>();
  const relativePaths: string[] = [];

  let rootFolderName = 'Video Mẫu Thí Sinh';

  for (const file of files) {
    const rel = normalizeSlash(
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    );
    const parts = rel.split('/');
    if (parts.length > 1) {
      rootFolderName = parts[0];
    }
    const innerRel = parts.length > 1 ? parts.slice(1).join('/') : rel;
    fileMap.set(innerRel.toLowerCase(), file);
    if (!baseNameMap.has(getBaseName(innerRel).toLowerCase())) {
      baseNameMap.set(getBaseName(innerRel).toLowerCase(), innerRel);
    }
    relativePaths.push(innerRel);
  }

  // Tìm danh sách ứng viên JSON gốc (không nằm trong subdraft/)
  const rootJsonCandidates: string[] = [];
  const preferredOrder = [
    'draft_content.json',
    'draft_info.json',
    'draft_content.json.bak',
    'template.json',
  ];
  for (const targetName of preferredOrder) {
    for (const p of relativePaths) {
      const lower = p.toLowerCase();
      if (lower.includes('subdraft/')) continue;
      if (lower === targetName || lower.endsWith(`/${targetName}`)) {
        if (!rootJsonCandidates.includes(p)) rootJsonCandidates.push(p);
      }
    }
  }

  let draftContentPath = rootJsonCandidates[0] || '';
  let draftMetaPath = '';
  for (const p of relativePaths) {
    const lower = p.toLowerCase();
    if (lower === 'draft_meta_info.json') {
      draftMetaPath = p;
    } else if (
      !draftMetaPath &&
      !lower.includes('subdraft/') &&
      lower.endsWith('/draft_meta_info.json')
    ) {
      draftMetaPath = p;
    }
  }

  let draftContentRaw: Record<string, unknown> | null = null;
  let draftMetaRaw: Record<string, unknown> | null = null;
  let draftParseStatus: CapCutTemplateProject['draftParseStatus'] = 'missing_json';
  let draftParseNote: string | undefined;

  if (rootJsonCandidates.length === 0) {
    draftParseStatus = 'missing_json';
    draftParseNote =
      'Không tìm thấy tệp draft_content.json hoặc draft_info.json trong thư mục vừa chọn. Bạn vẫn có thể chọn thủ công Intro, Khung phủ, Popup và Outro bên dưới.';
  } else {
    for (const candidatePath of rootJsonCandidates) {
      const f = fileMap.get(candidatePath.toLowerCase());
      if (!f) continue;
      try {
        const text = (await f.text()).trim();
        if (text.startsWith('{') || text.startsWith('[')) {
          draftContentRaw = JSON.parse(text) as Record<string, unknown>;
          draftContentPath = candidatePath;
          draftParseStatus = 'ok';
          break;
        }
      } catch {
        // Thử tiếp ứng viên khác (ví dụ draft_info.json hoặc draft_content.json.bak)
      }
    }

    if (!draftContentRaw) {
      draftParseStatus = 'encrypted_or_invalid';
      draftParseNote =
        'Phiên bản CapCut PC này mã hóa tệp draft_content.json nên trình duyệt không đọc tự động được cây timeline. Hãy chọn trực tiếp tệp Intro, Khung viền, Popup và Outro từ danh sách tệp trong thư mục mẫu bên dưới.';
    }
  }

  if (draftMetaPath) {
    const f = fileMap.get(draftMetaPath.toLowerCase());
    if (f) {
      try {
        const text = (await f.text()).trim();
        if (text.startsWith('{')) {
          draftMetaRaw = JSON.parse(text) as Record<string, unknown>;
        }
      } catch {
        draftMetaRaw = null;
      }
    }
  }

  // Đọc thêm các file subdraft/*/draft_content.json nếu CapCut lưu compound clip thành thư mục con
  const externalSubdraftMap = new Map<string, Record<string, unknown>>();
  for (const rel of relativePaths) {
    const lower = rel.toLowerCase();
    if (
      lower.includes('subdraft/') &&
      (lower.endsWith('draft_content.json') || lower.endsWith('draft_info.json'))
    ) {
      const f = fileMap.get(lower);
      if (f) {
        try {
          const text = (await f.text()).trim();
          if (text.startsWith('{')) {
            const parsedSub = JSON.parse(text) as Record<string, unknown>;
            const parts = rel.split('/');
            const subIdx = parts.findIndex((s) => s.toLowerCase() === 'subdraft');
            const subFolderId = subIdx >= 0 && parts[subIdx + 1] ? parts[subIdx + 1] : rel;
            externalSubdraftMap.set(subFolderId.toLowerCase(), parsedSub);
            if (typeof parsedSub.id === 'string') {
              externalSubdraftMap.set(parsedSub.id.toLowerCase(), parsedSub);
            }
          }
        } catch {
          // ignore encrypted subdraft
        }
      }
    }
  }

  const missingAssets: MissingAsset[] = [];
  const seenMissing = new Set<string>();
  const mediaSlots: DetectedMediaSlot[] = [];
  const textNodes: DetectedTextNode[] = [];
  const visualLayers: TemplateVisualLayer[] = [];
  const compoundClips: string[] = [];

  const getAssetUrl = createFileUrlCache();

  let canvasWidth = 1280;
  let canvasHeight = 720;
  let totalDurationUs = 0;

  if (draftContentRaw) {
    const canvas = draftContentRaw.canvas_config as { width?: number; height?: number } | undefined;
    if (canvas?.width && canvas?.height) {
      canvasWidth = canvas.width;
      canvasHeight = canvas.height;
    }
    if (typeof draftContentRaw.duration === 'number') {
      totalDurationUs = draftContentRaw.duration;
    }

    const materials = (draftContentRaw.materials || {}) as Record<string, unknown[]>;
    const videoMaterials = (materials.videos || []) as Array<Record<string, unknown>>;
    const audioMaterials = (materials.audios || []) as Array<Record<string, unknown>>;
    const imageMaterials = (materials.images || []) as Array<Record<string, unknown>>;
    const textMaterials = (materials.texts || []) as Array<Record<string, unknown>>;
    const stickerMaterials = (materials.stickers || []) as Array<Record<string, unknown>>;
    const draftMaterials = (materials.drafts || []) as Array<Record<string, unknown>>;
    const tracks = (draftContentRaw.tracks || []) as Array<Record<string, unknown>>;

    const videoMatById = new Map<string, Record<string, unknown>>();
    const imageMatById = new Map<string, Record<string, unknown>>();
    const textMatById = new Map<string, Record<string, unknown>>();
    const stickerMatById = new Map<string, Record<string, unknown>>();

    videoMaterials.forEach((m) => m.id && videoMatById.set(String(m.id), m));
    imageMaterials.forEach((m) => m.id && imageMatById.set(String(m.id), m));
    textMaterials.forEach((m) => m.id && textMatById.set(String(m.id), m));
    stickerMaterials.forEach((m) => m.id && stickerMatById.set(String(m.id), m));

    const subdraftById = new Map<string, { name: string; draft: Record<string, unknown> }>();
    const rawSubdrafts = (draftContentRaw.subdrafts || []) as Array<Record<string, unknown>>;
    for (const sub of rawSubdrafts) {
      const subId = String(sub.id || sub.combination_id || '');
      const subName = String(sub.name || sub.type || 'Clip Ghép');
      const innerDraft = (sub.draft || sub) as Record<string, unknown>;
      if (subId) subdraftById.set(subId.toLowerCase(), { name: subName, draft: innerDraft });
      if (sub.combination_id) {
        subdraftById.set(String(sub.combination_id).toLowerCase(), {
          name: subName,
          draft: innerDraft,
        });
      }
      if (!compoundClips.includes(subName)) compoundClips.push(subName);
    }

    for (const dm of draftMaterials) {
      const dmId = String(dm.id || '');
      const dmDraftId = String(dm.draft_id || dm.combination_id || '');
      const dmPath = String(dm.draft_file_path || dm.path || '');
      const dmFolderKey = dmPath ? dmPath.replace(/\\/g, '/').split('/').slice(-2, -1)[0] || '' : '';
      const dmName = String(dm.name || dm.draft_name || 'Clip Ghép');

      const innerDraft =
        (dm.draft as Record<string, unknown> | undefined) ||
        externalSubdraftMap.get(dmDraftId.toLowerCase()) ||
        externalSubdraftMap.get(dmId.toLowerCase()) ||
        (dmFolderKey ? externalSubdraftMap.get(dmFolderKey.toLowerCase()) : undefined);

      if (innerDraft) {
        if (dmId) subdraftById.set(dmId.toLowerCase(), { name: dmName, draft: innerDraft });
        if (dmDraftId) {
          subdraftById.set(dmDraftId.toLowerCase(), { name: dmName, draft: innerDraft });
        }
      }
      if (!compoundClips.includes(dmName)) compoundClips.push(dmName);
    }

    const segmentByMaterial = new Map<
      string,
      { segmentId: string; trackId: string; startUs: number; durationUs: number; seg: Record<string, unknown> }
    >();
    for (const track of tracks) {
      const segs = (track.segments || []) as Array<Record<string, unknown>>;
      for (const seg of segs) {
        const mid = String(seg.material_id || '');
        const tr = (seg.target_timerange || {}) as { start?: number; duration?: number };
        if (mid) {
          segmentByMaterial.set(mid, {
            segmentId: String(seg.id || ''),
            trackId: String(track.id || ''),
            startUs: Number(tr.start || 0),
            durationUs: Number(tr.duration || 0),
            seg,
          });
        }
      }
    }

    const checkAssetExists = (id: string, rawPath: string, type: MissingAsset['type']) => {
      if (!rawPath) return;
      const resolved = resolveFileInTemplateMap(rawPath, fileMap, baseNameMap);
      if (resolved.file) return;
      const normalized = normalizeSlash(rawPath);
      const base = getBaseName(normalized).toLowerCase();
      const cleanedPlaceholder = normalized.replace(/##_draftpath_placeholder_[^#]+_##\/?/gi, '');
      if (isExternalSystemPath(rawPath) || cleanedPlaceholder.includes('/')) {
        if (!seenMissing.has(base)) {
          seenMissing.add(base);
          missingAssets.push({
            id: `miss-${id}-${base}`,
            materialId: id,
            fileName: getBaseName(rawPath),
            referencedPath: rawPath,
            type,
          });
        }
      }
    };

    for (const mat of videoMaterials) {
      const id = String(mat.id || '');
      const matPath = String(mat.path || '');
      const matName = String(mat.material_name || getBaseName(matPath) || 'video');
      const matType = String(mat.type || 'video') === 'photo' ? 'photo' : 'video';
      const segInfo = segmentByMaterial.get(id);

      mediaSlots.push({
        materialId: id,
        segmentId: segInfo?.segmentId || '',
        trackId: segInfo?.trackId || '',
        name: matName,
        path: matPath,
        type: matType,
        startUs: segInfo?.startUs ?? 0,
        durationUs: segInfo?.durationUs ?? Number(mat.duration || 5000000),
      });

      checkAssetExists(id, matPath, matType === 'photo' ? 'image' : 'video');
    }

    for (const mat of audioMaterials) {
      checkAssetExists(String(mat.id || ''), String(mat.path || ''), 'audio');
    }

    for (const mat of imageMaterials) {
      checkAssetExists(String(mat.id || ''), String(mat.path || ''), 'image');
    }

    const primarySlotCandidate =
      mediaSlots.find(
        (m) => m.name.toLowerCase().includes('00000.jpg') || m.path.toLowerCase().includes('00000.jpg')
      ) ||
      mediaSlots.find((m) => m.type === 'photo') ||
      mediaSlots[0];
    const primaryStartUs = primarySlotCandidate?.startUs ?? 0;
    const primaryDurationUs = primarySlotCandidate?.durationUs ?? totalDurationUs;
    const primaryEndUs = primaryStartUs + primaryDurationUs;

    for (const t of textMaterials) {
      const id = String(t.id || '');
      const parsed = parseCapCutTextContent(t);
      const segInfo = segmentByMaterial.get(id);
      const segClip = (segInfo?.seg?.clip || {}) as Record<string, Record<string, number>>;
      const fontRes = resolveFileInTemplateMap(String(t.font_path || ''), fileMap, baseNameMap);

      textNodes.push({
        id,
        location: 'materials',
        groupName: 'Timeline chính',
        rawText: parsed.text,
        fontSize: parsed.fontSize,
        fontName: parsed.fontName,
        fontUrl: getAssetUrl(fontRes.file, fontRes.relPath),
        color: parsed.color,
        strokeColor: parsed.strokeColor,
        strokeWidth: parsed.strokeWidth,
        backgroundColor: parsed.backgroundColor,
        backgroundAlpha: parsed.backgroundAlpha,
        alignment: parsed.alignment,
        transformX: segClip.transform?.x ?? 0,
        transformY: segClip.transform?.y ?? 0,
        scaleX: segClip.scale?.x ?? 1,
        scaleY: segClip.scale?.y ?? 1,
        startUs: segInfo?.startUs ?? 0,
        durationUs: segInfo?.durationUs ?? 5000000,
      });
    }

    tracks.forEach((track, trackIdx) => {
      const segs = (track.segments || []) as Array<Record<string, unknown>>;
      const trackType = String(track.type || '');

      for (const seg of segs) {
        const mid = String(seg.material_id || '');
        const tr = (seg.target_timerange || {}) as { start?: number; duration?: number };
        const startUs = Number(tr.start || 0);
        const durationUs = Number(tr.duration || 5000000);
        const clip = (seg.clip || {}) as {
          transform?: { x?: number; y?: number };
          scale?: { x?: number; y?: number };
          alpha?: number;
          rotation?: number;
        };
        const transformX = Number(clip.transform?.x ?? 0);
        const transformY = Number(clip.transform?.y ?? 0);
        const scaleX = Number(clip.scale?.x ?? 1);
        const scaleY = Number(clip.scale?.y ?? 1);
        const alpha = typeof clip.alpha === 'number' ? clip.alpha : 1;
        const rotation = Number(clip.rotation ?? 0);

        const isContinuousSpan =
          primaryDurationUs > 0 &&
          startUs <= primaryStartUs + 250_000 &&
          startUs + durationUs >= primaryEndUs - 250_000;
        const isIntroSeg =
          Boolean(primarySlotCandidate) &&
          mid !== primarySlotCandidate?.materialId &&
          !isContinuousSpan &&
          primaryStartUs > 150_000 &&
          startUs + durationUs <= primaryStartUs + 150_000;
        const isOutroSeg =
          Boolean(primarySlotCandidate) &&
          mid !== primarySlotCandidate?.materialId &&
          !isContinuousSpan &&
          startUs >= primaryEndUs - 150_000;

        const subInfo = subdraftById.get(mid.toLowerCase());
        if (subInfo) {
          const innerDraft = subInfo.draft;
          const innerMats = (innerDraft.materials || {}) as Record<string, unknown[]>;
          const innerVideos = (innerMats.videos || []) as Array<Record<string, unknown>>;
          const innerImages = (innerMats.images || []) as Array<Record<string, unknown>>;
          const innerTexts = (innerMats.texts || []) as Array<Record<string, unknown>>;
          const innerTracks = (innerDraft.tracks || []) as Array<Record<string, unknown>>;

          const innerVideoById = new Map<string, Record<string, unknown>>();
          const innerImageById = new Map<string, Record<string, unknown>>();
          const innerTextById = new Map<string, Record<string, unknown>>();
          innerVideos.forEach((v) => v.id && innerVideoById.set(String(v.id), v));
          innerImages.forEach((im) => im.id && innerImageById.set(String(im.id), im));
          innerTexts.forEach((tx) => tx.id && innerTextById.set(String(tx.id), tx));

          const pushInnerMedia = (mat: Record<string, unknown>, iseg?: Record<string, unknown>) => {
            const p = String(mat.path || '');
            const resolved = resolveFileInTemplateMap(p, fileMap, baseNameMap);
            const iclip = (iseg?.clip || {}) as {
              transform?: { x?: number; y?: number };
              scale?: { x?: number; y?: number };
              alpha?: number;
              rotation?: number;
            };
            const itr = (iseg?.target_timerange || {}) as { start?: number; duration?: number };
            visualLayers.push({
              id: `layer-sub-media-${seg.id || mid}-${mat.id}`,
              trackIndex: trackIdx,
              kind: 'subdraft_media',
              groupName: subInfo.name,
              name: String(mat.material_name || getBaseName(p) || 'Popup Graphic'),
              materialId: String(mat.id || ''),
              assetUrl: getAssetUrl(resolved.file, resolved.relPath),
              assetRelativePath: resolved.relPath,
              isContinuousSpan: false,
              isIntro: isIntroSeg,
              isOutro: isOutroSeg,
              startSec: (startUs + Number(itr.start || 0)) / 1_000_000,
              durationSec: Number(itr.duration || durationUs) / 1_000_000,
              transformX: transformX + Number(iclip.transform?.x ?? 0) * scaleX,
              transformY: transformY + Number(iclip.transform?.y ?? 0) * scaleY,
              scaleX: scaleX * Number(iclip.scale?.x ?? 1),
              scaleY: scaleY * Number(iclip.scale?.y ?? 1),
              alpha: alpha * (typeof iclip.alpha === 'number' ? iclip.alpha : 1),
              rotation: rotation + Number(iclip.rotation ?? 0),
              width: Number(mat.width || 0) || undefined,
              height: Number(mat.height || 0) || undefined,
            });
          };

          const pushInnerText = (tMat: Record<string, unknown>, iseg?: Record<string, unknown>) => {
            const tId = String(tMat.id || `${subInfo.name}-text-${textNodes.length}`);
            const parsed = parseCapCutTextContent(tMat);
            const iclip = (iseg?.clip || {}) as {
              transform?: { x?: number; y?: number };
              scale?: { x?: number; y?: number };
              alpha?: number;
              rotation?: number;
            };
            const itr = (iseg?.target_timerange || {}) as { start?: number; duration?: number };
            const fontRes = resolveFileInTemplateMap(String(tMat.font_path || ''), fileMap, baseNameMap);
            const fontUrl = getAssetUrl(fontRes.file, fontRes.relPath);
            const combinedX = transformX + Number(iclip.transform?.x ?? 0) * scaleX;
            const combinedY = transformY + Number(iclip.transform?.y ?? 0) * scaleY;
            const combinedScaleX = scaleX * Number(iclip.scale?.x ?? 1);
            const combinedScaleY = scaleY * Number(iclip.scale?.y ?? 1);
            const nodeStartUs = startUs + Number(itr.start || 0);
            const nodeDurUs = Number(itr.duration || durationUs);

            if (!textNodes.some((tn) => tn.id === tId)) {
              textNodes.push({
                id: tId,
                location: 'subdraft',
                groupName: subInfo.name,
                rawText: parsed.text,
                fontSize: parsed.fontSize,
                fontName: parsed.fontName,
                fontUrl,
                color: parsed.color,
                strokeColor: parsed.strokeColor,
                strokeWidth: parsed.strokeWidth,
                backgroundColor: parsed.backgroundColor,
                backgroundAlpha: parsed.backgroundAlpha,
                alignment: parsed.alignment,
                transformX: combinedX,
                transformY: combinedY,
                scaleX: combinedScaleX,
                scaleY: combinedScaleY,
                startUs: nodeStartUs,
                durationUs: nodeDurUs,
              });
            }

            visualLayers.push({
              id: `layer-sub-text-${tId}`,
              trackIndex: trackIdx,
              kind: 'subdraft_text',
              groupName: subInfo.name,
              name: parsed.text || 'Chữ trong Clip Ghép',
              materialId: tId,
              textNodeId: tId,
              isContinuousSpan: false,
              isIntro: isIntroSeg,
              isOutro: isOutroSeg,
              startSec: nodeStartUs / 1_000_000,
              durationSec: nodeDurUs / 1_000_000,
              transformX: combinedX,
              transformY: combinedY,
              scaleX: combinedScaleX,
              scaleY: combinedScaleY,
              alpha: alpha * (typeof iclip.alpha === 'number' ? iclip.alpha : 1),
              rotation: rotation + Number(iclip.rotation ?? 0),
              rawText: parsed.text,
              fontSize: parsed.fontSize,
              fontName: parsed.fontName,
              fontUrl,
              textColor: parsed.color,
              strokeColor: parsed.strokeColor,
              strokeWidth: parsed.strokeWidth,
              backgroundColor: parsed.backgroundColor,
              backgroundAlpha: parsed.backgroundAlpha,
              alignment: parsed.alignment,
            });
          };

          if (innerTracks.length > 0) {
            for (const itrack of innerTracks) {
              const isegs = (itrack.segments || []) as Array<Record<string, unknown>>;
              for (const iseg of isegs) {
                const imid = String(iseg.material_id || '');
                const vMat = innerVideoById.get(imid) || innerImageById.get(imid);
                const tMat = innerTextById.get(imid);
                if (vMat) pushInnerMedia(vMat, iseg);
                if (tMat) pushInnerText(tMat, iseg);
              }
            }
          } else {
            innerVideos.forEach((v) => pushInnerMedia(v));
            innerImages.forEach((im) => pushInnerMedia(im));
            innerTexts.forEach((tx) => pushInnerText(tx));
          }
          continue;
        }

        const vidMat = videoMatById.get(mid);
        const imgMat = imageMatById.get(mid);
        const txtMat = textMatById.get(mid);
        const stkMat = stickerMatById.get(mid);

        if (vidMat || imgMat || stkMat) {
          const mat = (vidMat || imgMat || stkMat)!;
          const p = String(mat.path || '');
          const resolved = resolveFileInTemplateMap(p, fileMap, baseNameMap);
          const isMain = mid === primarySlotCandidate?.materialId;
          const matType = String(mat.type || (imgMat || stkMat ? 'photo' : 'video'));

          visualLayers.push({
            id: `layer-${seg.id || mid}-${trackIdx}`,
            trackIndex: trackIdx,
            kind: isMain ? 'main_slot' : matType === 'photo' ? 'image' : 'video',
            groupName: isMain ? 'Vị trí 00000.jpg' : 'Timeline chính',
            name: String(mat.material_name || getBaseName(p) || 'Tư liệu'),
            materialId: mid,
            assetUrl: getAssetUrl(resolved.file, resolved.relPath),
            assetRelativePath: resolved.relPath,
            isContinuousSpan,
            isIntro: isIntroSeg,
            isOutro: isOutroSeg,
            startSec: startUs / 1_000_000,
            durationSec: durationUs / 1_000_000,
            transformX,
            transformY,
            scaleX,
            scaleY,
            alpha,
            rotation,
            width: Number(mat.width || 0) || undefined,
            height: Number(mat.height || 0) || undefined,
          });
        } else if (txtMat && (trackType === 'text' || txtMat)) {
          const parsed = parseCapCutTextContent(txtMat);
          const fontRes = resolveFileInTemplateMap(String(txtMat.font_path || ''), fileMap, baseNameMap);
          visualLayers.push({
            id: `layer-text-${seg.id || mid}`,
            trackIndex: trackIdx,
            kind: 'text',
            groupName: 'Timeline chính',
            name: parsed.text || 'Chữ',
            materialId: mid,
            textNodeId: mid,
            isContinuousSpan,
            isIntro: isIntroSeg,
            isOutro: isOutroSeg,
            startSec: startUs / 1_000_000,
            durationSec: durationUs / 1_000_000,
            transformX,
            transformY,
            scaleX,
            scaleY,
            alpha,
            rotation,
            rawText: parsed.text,
            fontSize: parsed.fontSize,
            fontName: parsed.fontName,
            fontUrl: getAssetUrl(fontRes.file, fontRes.relPath),
            textColor: parsed.color,
            strokeColor: parsed.strokeColor,
            strokeWidth: parsed.strokeWidth,
            backgroundColor: parsed.backgroundColor,
            backgroundAlpha: parsed.backgroundAlpha,
            alignment: parsed.alignment,
          });
        }
      }
    });

    for (const sub of rawSubdrafts) {
      const subName = String(sub.name || sub.type || 'Clip Ghép');
      const innerDraft = (sub.draft || sub) as Record<string, unknown>;
      const innerMats = (innerDraft.materials || {}) as Record<string, unknown[]>;
      const innerTexts = (innerMats.texts || []) as Array<Record<string, unknown>>;
      const subSeg = segmentByMaterial.get(String(sub.id || sub.combination_id || ''));

      for (const t of innerTexts) {
        const tId = String(t.id || `${subName}-text-${textNodes.length}`);
        if (textNodes.some((tn) => tn.id === tId)) continue;
        const parsed = parseCapCutTextContent(t);
        const fontRes = resolveFileInTemplateMap(String(t.font_path || ''), fileMap, baseNameMap);
        const fontUrl = getAssetUrl(fontRes.file, fontRes.relPath);
        const nodeStartUs = subSeg?.startUs ?? 0;
        const nodeDurUs = subSeg?.durationUs ?? 5000000;

        textNodes.push({
          id: tId,
          location: 'subdraft',
          groupName: subName,
          rawText: parsed.text,
          fontSize: parsed.fontSize,
          fontName: parsed.fontName,
          fontUrl,
          color: parsed.color,
          strokeColor: parsed.strokeColor,
          strokeWidth: parsed.strokeWidth,
          backgroundColor: parsed.backgroundColor,
          backgroundAlpha: parsed.backgroundAlpha,
          alignment: parsed.alignment,
          startUs: nodeStartUs,
          durationUs: nodeDurUs,
        });

        visualLayers.push({
          id: `layer-sub-fallback-${tId}`,
          trackIndex: tracks.length,
          kind: 'subdraft_text',
          groupName: subName,
          name: parsed.text || 'Chữ Clip Ghép',
          materialId: tId,
          textNodeId: tId,
          isContinuousSpan: false,
          isIntro: false,
          isOutro: false,
          startSec: nodeStartUs / 1_000_000,
          durationSec: nodeDurUs / 1_000_000,
          transformX: 0,
          transformY: -0.65,
          scaleX: 1,
          scaleY: 1,
          alpha: 1,
          rotation: 0,
          rawText: parsed.text,
          fontSize: parsed.fontSize,
          fontName: parsed.fontName,
          fontUrl,
          textColor: parsed.color,
          strokeColor: parsed.strokeColor,
          strokeWidth: parsed.strokeWidth,
          backgroundColor: parsed.backgroundColor,
          backgroundAlpha: parsed.backgroundAlpha,
          alignment: parsed.alignment,
        });
      }
    }
  }

  const primarySlot =
    mediaSlots.find((m) => m.name.toLowerCase().includes('00000.jpg') || m.path.toLowerCase().includes('00000.jpg')) ||
    mediaSlots.find((m) => m.type === 'photo') ||
    mediaSlots[0];

  // 1. Phát hiện Intro (trước 00000.jpg trong timeline hoặc tệp tên intro.* trong thư mục)
  let hasIntro = false;
  let introDurationSec = 0;
  let introAssetUrl: string | undefined;
  let introAssetRelativePath: string | undefined;

  if (primarySlot && primarySlot.startUs > 150_000) {
    const introCandidate = mediaSlots.find(
      (m) =>
        m.materialId !== primarySlot.materialId &&
        m.startUs + m.durationUs <= primarySlot.startUs + 150_000
    );
    if (introCandidate) {
      const resolved = resolveFileInTemplateMap(
        introCandidate.path || introCandidate.name,
        fileMap,
        baseNameMap
      );
      if (resolved.file && resolved.file.size > 0) {
        hasIntro = true;
        introDurationSec = introCandidate.durationUs / 1_000_000;
        introAssetUrl = getAssetUrl(resolved.file, resolved.relPath);
        introAssetRelativePath = resolved.relPath;
      }
    }
  }

  if (!hasIntro) {
    for (const rel of relativePaths) {
      const base = getBaseName(rel);
      if (/^intro.*\.(mp4|mov|mkv|webm|png|jpg|jpeg)$/i.test(base)) {
        const introFile = fileMap.get(rel.toLowerCase());
        if (introFile && introFile.size > 0) {
          hasIntro = true;
          introAssetUrl = getAssetUrl(introFile, rel);
          introAssetRelativePath = rel;
          const probed = await probeMediaDurationFromFile(introFile);
          introDurationSec = probed > 0 ? probed : isImageExt(base) ? 3 : 4;
          break;
        }
      }
    }
  }

  // 2. Phát hiện Outro (sau 00000.jpg trong timeline hoặc tệp tên outro.* trong thư mục)
  let hasOutro = false;
  let outroStartSec: number | null = null;
  let outroDurationSec = 0;
  let outroAssetUrl: string | undefined;
  let outroAssetRelativePath: string | undefined;

  if (primarySlot) {
    const primaryEndUs = primarySlot.startUs + primarySlot.durationUs;
    const outroCandidate = mediaSlots.find(
      (m) => m.materialId !== primarySlot.materialId && m.startUs >= primaryEndUs - 100_000
    );
    if (outroCandidate) {
      const resolved = resolveFileInTemplateMap(
        outroCandidate.path || outroCandidate.name,
        fileMap,
        baseNameMap
      );
      if (resolved.file && resolved.file.size > 0) {
        hasOutro = true;
        outroStartSec = outroCandidate.startUs / 1_000_000;
        outroDurationSec = outroCandidate.durationUs / 1_000_000;
        outroAssetUrl = getAssetUrl(resolved.file, resolved.relPath);
        outroAssetRelativePath = resolved.relPath;
      }
    }
  }

  if (!hasOutro) {
    for (const rel of relativePaths) {
      const base = getBaseName(rel);
      if (/^outro.*\.(mp4|mov|mkv|webm|png|jpg|jpeg)$/i.test(base)) {
        const outroFile = fileMap.get(rel.toLowerCase());
        if (outroFile && outroFile.size > 0) {
          hasOutro = true;
          outroAssetUrl = getAssetUrl(outroFile, rel);
          outroAssetRelativePath = rel;
          const probed = await probeMediaDurationFromFile(outroFile);
          outroDurationSec = probed > 0 ? probed : isImageExt(base) ? 3 : 4;
          break;
        }
      }
    }
  }

  // 3. Phát hiện đồ họa Popup (Clip Ghép2)
  let popupAssetUrl: string | undefined;
  let popupAssetRelativePath: string | undefined;
  const subMediaLayer =
    visualLayers.find(
      (l) =>
        l.kind === 'subdraft_media' &&
        l.groupName.toLowerCase().includes('clip ghép') &&
        l.assetUrl
    ) || visualLayers.find((l) => l.kind === 'subdraft_media' && l.assetUrl);
  if (subMediaLayer) {
    popupAssetUrl = subMediaLayer.assetUrl;
    popupAssetRelativePath = subMediaLayer.assetRelativePath;
  } else {
    for (const rel of relativePaths) {
      const base = getBaseName(rel);
      if (/^popup.*\.(mp4|mov|webm|png|jpg|jpeg|webp)$/i.test(base)) {
        const pf = fileMap.get(rel.toLowerCase());
        if (pf && pf.size > 0) {
          popupAssetUrl = getAssetUrl(pf, rel);
          popupAssetRelativePath = rel;
          break;
        }
      }
    }
  }

  if (draftMetaRaw && Array.isArray(draftMetaRaw.draft_materials)) {
    const groups = draftMetaRaw.draft_materials as Array<{
      value?: Array<{ file_Path?: string; extra_info?: string; type?: number }>;
    }>;
    for (const grp of groups) {
      for (const item of grp.value || []) {
        const p = item.file_Path || '';
        if (p && isExternalSystemPath(p)) {
          const base = getBaseName(p).toLowerCase();
          if (!baseNameMap.has(base) && !seenMissing.has(base)) {
            seenMissing.add(base);
            missingAssets.push({
              id: `meta-${base}`,
              materialId: base,
              fileName: getBaseName(p),
              referencedPath: p,
              type: /\.(mp3|wav|aac|m4a)$/i.test(base)
                ? 'audio'
                : /\.(jpg|jpeg|png|webp)$/i.test(base)
                ? 'image'
                : 'video',
            });
          }
        }
      }
    }
  }

  return {
    id: `tpl-${Date.now()}`,
    folderName: rootFolderName,
    sourceMode: windowsFolderPath ? 'windows_path' : 'browser_folder',
    windowsFolderPath,
    canvasWidth,
    canvasHeight,
    totalDurationSec: totalDurationUs > 0 ? totalDurationUs / 1_000_000 : 15,
    fileMap,
    relativePaths,
    draftContentRaw,
    draftMetaRaw,
    draftParseStatus,
    draftParseNote,
    draftContentPath: draftContentPath || 'draft_content.json',
    draftMetaPath: draftMetaPath || 'draft_meta_info.json',
    mediaSlots,
    textNodes,
    visualLayers,
    compoundClips: compoundClips.length > 0 ? compoundClips : ['Clip Ghép2'],
    hasIntro,
    introDurationSec,
    introAssetUrl,
    introAssetRelativePath,
    hasOutro,
    outroStartSec,
    outroDurationSec,
    outroAssetUrl,
    outroAssetRelativePath,
    popupAssetUrl,
    popupAssetRelativePath,
    missingAssets,
    uploadedAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
  };
}

/**
 * Làm mới lại toàn bộ assetUrl cho Intro, Outro, Popup và các lớp visualLayers
 * sau khi người dùng chọn lại tư liệu bị thiếu hoặc gán thủ công tệp trong thư mục mẫu.
 */
export async function rebuildTemplateMediaUrls(
  template: CapCutTemplateProject
): Promise<CapCutTemplateProject> {
  const getAssetUrl = createFileUrlCache();
  const baseMap = new Map<string, File>();

  for (const [rel, f] of template.fileMap.entries()) {
    baseMap.set(getBaseName(rel).toLowerCase(), f);
  }
  for (const m of template.missingAssets) {
    if (m.resolvedFile) {
      baseMap.set(m.fileName.toLowerCase(), m.resolvedFile);
      baseMap.set(m.resolvedFile.name.toLowerCase(), m.resolvedFile);
    }
  }

  const lookupFile = (relPath?: string, fallbackName?: string): File | undefined => {
    if (relPath) {
      const f = template.fileMap.get(relPath.toLowerCase());
      if (f) return f;
      const byBase = baseMap.get(getBaseName(relPath).toLowerCase());
      if (byBase) return byBase;
    }
    if (fallbackName) {
      const byName = baseMap.get(getBaseName(fallbackName).toLowerCase());
      if (byName) return byName;
    }
    return undefined;
  };

  let introDurationSec = template.introDurationSec;
  let introAssetUrl = template.introAssetUrl;
  if (template.hasIntro && template.introAssetRelativePath) {
    const f = lookupFile(template.introAssetRelativePath);
    if (f) {
      introAssetUrl = getAssetUrl(f, template.introAssetRelativePath);
      if (introDurationSec <= 0) {
        const d = await probeMediaDurationFromFile(f);
        introDurationSec = d > 0 ? d : isImageExt(f.name) ? 3 : 4;
      }
    }
  } else if (!template.hasIntro) {
    introAssetUrl = undefined;
    introDurationSec = 0;
  }

  let outroDurationSec = template.outroDurationSec;
  let outroAssetUrl = template.outroAssetUrl;
  if (template.hasOutro && template.outroAssetRelativePath) {
    const f = lookupFile(template.outroAssetRelativePath);
    if (f) {
      outroAssetUrl = getAssetUrl(f, template.outroAssetRelativePath);
      if (outroDurationSec <= 0) {
        const d = await probeMediaDurationFromFile(f);
        outroDurationSec = d > 0 ? d : isImageExt(f.name) ? 3 : 4;
      }
    }
  } else if (!template.hasOutro) {
    outroAssetUrl = undefined;
    outroDurationSec = 0;
  }

  let popupAssetUrl = template.popupAssetUrl;
  if (template.popupAssetRelativePath) {
    const f = lookupFile(template.popupAssetRelativePath);
    if (f) {
      popupAssetUrl = getAssetUrl(f, template.popupAssetRelativePath);
    }
  } else {
    popupAssetUrl = undefined;
  }

  const nextLayers = template.visualLayers.map((layer) => {
    if (layer.kind === 'image' || layer.kind === 'video' || layer.kind === 'subdraft_media') {
      const f = lookupFile(layer.assetRelativePath, layer.name);
      if (f) {
        return {
          ...layer,
          assetUrl: getAssetUrl(f, layer.assetRelativePath || layer.name),
        };
      }
    }
    return layer;
  });

  return {
    ...template,
    hasIntro: Boolean(template.hasIntro && (introAssetUrl || template.introAssetRelativePath)),
    introDurationSec,
    introAssetUrl,
    hasOutro: Boolean(template.hasOutro && (outroAssetUrl || template.outroAssetRelativePath)),
    outroDurationSec,
    outroAssetUrl,
    popupAssetUrl,
    visualLayers: nextLayers,
  };
}

export function buildPatchedCapCutDraft(
  template: CapCutTemplateProject,
  contestant: ContestantItem,
  mapping: TemplateMappingConfig,
  outputFolder: string
): {
  draftContentJson: string;
  draftMetaJson: string;
  expectedTimelineDurationSec: number;
} {
  const newPerfDurationUs = Math.max(
    1_000_000,
    Math.round((contestant.durationSec || 10) * 1_000_000)
  );

  const baseDraft = template.draftContentRaw
    ? JSON.parse(JSON.stringify(template.draftContentRaw))
    : {
        canvas_config: { width: template.canvasWidth, height: template.canvasHeight, ratio: '16:9' },
        duration: newPerfDurationUs,
        materials: { videos: [], texts: [], canvases: [], audios: [] },
        tracks: [],
        subdrafts: [],
      };

  const baseMeta = template.draftMetaRaw
    ? JSON.parse(JSON.stringify(template.draftMetaRaw))
    : {
        draft_name: contestant.baseName,
        draft_fold_path: '',
        draft_materials: [],
      };

  baseMeta.draft_name = contestant.baseName;
  baseMeta.tm_draft_modified = Date.now() * 1000;

  let oldPerfStartUs = template.hasIntro
    ? Math.round((template.introDurationSec || 0) * 1_000_000)
    : 0;
  let oldPerfDurationUs = newPerfDurationUs;

  const materials = (baseDraft.materials || (baseDraft.materials = {})) as Record<string, unknown[]>;
  const videos = (materials.videos || (materials.videos = [])) as Array<Record<string, unknown>>;
  const canvases = (materials.canvases || (materials.canvases = [])) as Array<Record<string, unknown>>;
  const tracks = (baseDraft.tracks || (baseDraft.tracks = [])) as Array<Record<string, unknown>>;

  const targetVideoPath = contestant.filePath || contestant.fileName;

  let targetMatId = mapping.mediaSlotMaterialId;
  const targetMat = videos.find(
    (v) =>
      String(v.id || '') === targetMatId ||
      String(v.material_name || '').toLowerCase().includes('00000.jpg') ||
      String(v.path || '').toLowerCase().includes('00000.jpg')
  );

  if (targetMat) {
    targetMatId = String(targetMat.id || targetMatId);
    targetMat.type = 'video';
    targetMat.path = targetVideoPath;
    targetMat.material_name = contestant.fileName;
    targetMat.duration = newPerfDurationUs;
    targetMat.has_audio = true;
  } else {
    targetMatId = `mat-perf-${contestant.id}`;
    videos.push({
      id: targetMatId,
      type: 'video',
      path: targetVideoPath,
      material_name: contestant.fileName,
      duration: newPerfDurationUs,
      width: contestant.videoWidth || 1280,
      height: contestant.videoHeight || 720,
      has_audio: true,
    });
  }

  let mainTrackIndex = -1;
  tracks.forEach((track, tIdx) => {
    const segs = (track.segments || []) as Array<Record<string, unknown>>;
    for (const seg of segs) {
      if (String(seg.material_id || '') === targetMatId) {
        mainTrackIndex = tIdx;
        const tr = (seg.target_timerange || {
          start: oldPerfStartUs,
          duration: newPerfDurationUs,
        }) as {
          start: number;
          duration: number;
        };
        oldPerfStartUs = Number(tr.start || 0);
        oldPerfDurationUs = Number(tr.duration || newPerfDurationUs);
        seg.target_timerange = { start: oldPerfStartUs, duration: newPerfDurationUs };
        seg.source_timerange = { start: 0, duration: newPerfDurationUs };
        seg.volume = 1.0;
      }
    }
  });

  if (mapping.blurredBackgroundEnabled) {
    const bgCanvasId = `canvas-blur-${contestant.id}`;
    canvases.push({
      id: bgCanvasId,
      type: 'canvas_blur',
      blur: 0.72,
      color: '',
      image: '',
    });

    const bgMatId = `mat-bg-blur-${contestant.id}`;
    videos.push({
      id: bgMatId,
      type: 'video',
      path: targetVideoPath,
      material_name: `${contestant.baseName}_blur_bg`,
      duration: newPerfDurationUs,
      width: contestant.videoWidth || 1280,
      height: contestant.videoHeight || 720,
      has_audio: false,
    });

    const bgTrack = {
      id: `track-blur-bg-${contestant.id}`,
      type: 'video',
      name: 'Blurred Background',
      attribute: 0,
      segments: [
        {
          id: `seg-blur-bg-${contestant.id}`,
          material_id: bgMatId,
          extra_material_refs: [bgCanvasId],
          target_timerange: { start: oldPerfStartUs, duration: newPerfDurationUs },
          source_timerange: { start: 0, duration: newPerfDurationUs },
          volume: 0.0,
          clip: {
            scale: { x: 1.75, y: 1.75 },
            transform: { x: 0, y: 0 },
            rotation: 0,
          },
        },
      ],
    };

    if (mainTrackIndex >= 0) {
      tracks.splice(mainTrackIndex, 0, bgTrack);
    } else {
      tracks.unshift(bgTrack);
    }
  }

  const topLineText = formatClipGhepLine(mapping.topLineTemplate, contestant, mapping);
  const bottomLineText = formatClipGhepLine(mapping.bottomLineTemplate, contestant, mapping);

  const patchTextArray = (textArr: Array<Record<string, unknown>>) => {
    textArr.forEach((tNode, idx) => {
      const nid = String(tNode.id || '');
      if (mapping.topLineTextNodeId && nid === mapping.topLineTextNodeId) {
        tNode.content = updateCapCutTextContent(tNode.content, topLineText);
      } else if (mapping.bottomLineTextNodeId && nid === mapping.bottomLineTextNodeId) {
        tNode.content = updateCapCutTextContent(tNode.content, bottomLineText);
      } else {
        const customMatch = mapping.customFields.find((cf) => cf.targetTextNodeId === nid);
        if (customMatch) {
          const val = contestant.extraFields[customMatch.key] ?? customMatch.defaultValue;
          tNode.content = updateCapCutTextContent(tNode.content, val);
        } else if (!mapping.topLineTextNodeId && idx === 0) {
          tNode.content = updateCapCutTextContent(tNode.content, topLineText);
        } else if (!mapping.bottomLineTextNodeId && idx === 1) {
          tNode.content = updateCapCutTextContent(tNode.content, bottomLineText);
        }
      }
    });
  };

  if (Array.isArray(materials.texts)) {
    patchTextArray(materials.texts as Array<Record<string, unknown>>);
  }

  const subdrafts = (baseDraft.subdrafts || []) as Array<Record<string, unknown>>;
  for (const sub of subdrafts) {
    const subName = String(sub.name || '');
    if (
      !mapping.compoundClipName ||
      subName.toLowerCase() === mapping.compoundClipName.toLowerCase() ||
      subName.toLowerCase().includes('clip ghép')
    ) {
      const innerDraft = (sub.draft || sub) as Record<string, unknown>;
      const innerMats = (innerDraft.materials || {}) as Record<string, unknown[]>;
      if (Array.isArray(innerMats.texts)) {
        patchTextArray(innerMats.texts as Array<Record<string, unknown>>);
      }
    }
  }

  if (Array.isArray(materials.drafts)) {
    for (const dm of materials.drafts as Array<Record<string, unknown>>) {
      const dmName = String(dm.name || dm.draft_name || '');
      if (
        !mapping.compoundClipName ||
        dmName.toLowerCase() === mapping.compoundClipName.toLowerCase() ||
        dmName.toLowerCase().includes('clip ghép')
      ) {
        const innerDraft = dm.draft as Record<string, unknown> | undefined;
        const innerMats = (innerDraft?.materials || {}) as Record<string, unknown[]>;
        if (Array.isArray(innerMats.texts)) {
          patchTextArray(innerMats.texts as Array<Record<string, unknown>>);
        }
      }
    }
  }

  const deltaUs = newPerfDurationUs - oldPerfDurationUs;
  const oldPerfEndUs = oldPerfStartUs + oldPerfDurationUs;
  const newPerfEndUs = oldPerfStartUs + newPerfDurationUs;
  let outroAddedUs = 0;

  for (const track of tracks) {
    const segs = (track.segments || []) as Array<Record<string, unknown>>;
    const trackType = String(track.type || '');
    for (const seg of segs) {
      if (String(seg.material_id || '') === targetMatId) continue;
      if (String(seg.id || '').startsWith('seg-blur-bg-')) continue;

      const tr = seg.target_timerange as { start?: number; duration?: number } | undefined;
      if (!tr || typeof tr.start !== 'number' || typeof tr.duration !== 'number') continue;

      if (tr.start >= oldPerfEndUs - 150_000) {
        if (mapping.snapOutroAfterPerformance) {
          tr.start = Math.max(newPerfEndUs, tr.start + deltaUs);
          if (trackType === 'video' && template.hasOutro) {
            outroAddedUs = Math.max(outroAddedUs, tr.duration);
          }
        }
      } else if (
        tr.start <= oldPerfStartUs + 200_000 &&
        tr.start + tr.duration >= oldPerfEndUs - 200_000
      ) {
        tr.duration = Math.max(1_000_000, newPerfEndUs - tr.start);
      } else if (tr.start + tr.duration > newPerfEndUs && trackType !== 'text') {
        tr.duration = Math.max(500_000, newPerfEndUs - tr.start);
      }
    }
  }

  const effectiveOutroUs =
    template.hasOutro && mapping.snapOutroAfterPerformance
      ? Math.max(outroAddedUs, Math.round((template.outroDurationSec || 0) * 1_000_000))
      : 0;

  const finalDurationUs = newPerfEndUs + effectiveOutroUs;
  baseDraft.duration = finalDurationUs;
  baseDraft._bebros_export_target = {
    outputFolder,
    outputFileName: `${contestant.baseName}.mp4`,
    format: 'mp4',
    codec: 'h264',
    resolution: '720p',
  };

  return {
    draftContentJson: JSON.stringify(baseDraft, null, 2),
    draftMetaJson: JSON.stringify(baseMeta, null, 2),
    expectedTimelineDurationSec: finalDurationUs / 1_000_000,
  };
}
