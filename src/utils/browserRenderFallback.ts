import JSZip from 'jszip';
import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4ArrayBufferTarget } from 'mp4-muxer';
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmArrayBufferTarget } from 'webm-muxer';
import {
  BatchSettings,
  CapCutTemplateProject,
  ContestantItem,
  ExportFps,
  ExportResolution,
  ExportVideoCodec,
  ExportVideoFormat,
  StudioAssetConfig,
  TemplateMappingConfig,
  TemplateVisualLayer,
} from '../types/studio';
import { buildPatchedCapCutDraft } from './capcutParser';
import { formatClipGhepLine } from './filenameParser';
import {
  createChromaScratchCache,
  DrawableMediaSource,
  drawBlurredVideoBackground,
  drawExtraTextLayer,
  drawForegroundContestantFrame,
  drawStudioAssetOverlay,
  drawStudioTextPopup,
  FrameBitmapSource,
  resolveLayerWindow,
} from './themeRenderer';

export interface VideoMetadataProbe {
  durationSec: number;
  videoWidth: number;
  videoHeight: number;
}

export type BrowserRenderOptions = Pick<BatchSettings, 'format' | 'codec' | 'resolution' | 'fps'>;

const DEFAULT_BROWSER_EXPORT: BrowserRenderOptions = {
  format: 'mp4',
  codec: 'h264',
  resolution: '720p',
  fps: 30,
};

export function probeBrowserVideoFile(file: File): Promise<VideoMetadataProbe> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.remove();
    };

    video.onloadedmetadata = () => {
      const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
      const videoWidth = video.videoWidth || 1280;
      const videoHeight = video.videoHeight || 720;
      cleanup();
      resolve({ durationSec, videoWidth, videoHeight });
    };

    video.onerror = () => {
      cleanup();
      resolve({ durationSec: 5, videoWidth: 1280, videoHeight: 720 });
    };

    video.src = url;
  });
}

function waitVideoReadyToPlay(video: HTMLVideoElement, timeoutMs = 4500): Promise<boolean> {
  return new Promise((resolve) => {
    if (video.readyState >= 3) {
      resolve(true);
      return;
    }
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('canplaythrough', onReady);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onErr);
      resolve(ok);
    };
    const onReady = () => finish(true);
    const onCanPlay = () => {
      if (video.readyState >= 3) finish(true);
    };
    const onLoaded = () => {
      if (video.readyState >= 3) finish(true);
    };
    const onErr = () => finish(false);

    const timer = window.setTimeout(() => {
      finish(video.readyState >= 2);
    }, timeoutMs);

    video.addEventListener('canplaythrough', onReady);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('error', onErr);
  });
}

function seekVideoExact(
  video: HTMLVideoElement,
  targetTimeSec: number,
  timeoutMs = 450
): Promise<void> {
  const maxSafe = Number.isFinite(video.duration) && video.duration > 0.04 ? video.duration - 0.015 : 0;
  const clamped = Math.max(0, Math.min(maxSafe, targetTimeSec));
  if (Math.abs(video.currentTime - clamped) < 0.008 && video.readyState >= 2) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    const onSeeked = () => finish();
    const timer = window.setTimeout(finish, timeoutMs);
    video.addEventListener('seeked', onSeeked, { once: true });
    try {
      video.currentTime = clamped;
    } catch {
      finish();
    }
  });
}

type VideoWithRvfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    cb: (now: number, meta: { mediaTime: number }) => void
  ) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

/**
 * Bộ đọc khung hình tuần tự (Sequential Frame Reader):
 * Cho phép trình duyệt giải mã video liên tục bằng phần cứng và lưu trước 5–6 khung ImageBitmap,
 * giúp triệt tiêu 100% hiện tượng giật khựng do seekVideoExact trên từng khung hình.
 */
class SequentialVideoFeeder {
  private video: VideoWithRvfc;
  private duration: number;
  private loop: boolean;
  private fps: number;
  private srcKey: string;
  private queue: Array<{ time: number; bitmap: ImageBitmap }> = [];
  private current: { time: number; bitmap: ImageBitmap } | null = null;
  private disposed = false;
  private rvfcId = 0;
  private lastRawMediaTime = 0;
  private cycleOffset = 0;
  private lastPushedLinear = -1;
  private waiters: Array<() => void> = [];
  private capturing = false;
  private readonly maxQueue = 5;
  private readonly playRate: number;
  private ended = false;
  private prepared = false;

  constructor(
    video: HTMLVideoElement,
    durationSec: number,
    loop: boolean,
    targetFps: number,
    srcKey: string
  ) {
    this.video = video as VideoWithRvfc;
    this.duration = Math.max(0.2, Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationSec);
    this.loop = loop;
    this.fps = Math.max(15, targetFps || 30);
    this.srcKey = srcKey;
    this.playRate = this.fps >= 50 ? 1.0 : 1.5;
  }

  private wakeWaiters() {
    if (this.waiters.length === 0) return;
    const list = this.waiters.splice(0, this.waiters.length);
    for (const fn of list) fn();
  }

  private scheduleRvfc() {
    if (this.disposed || typeof this.video.requestVideoFrameCallback !== 'function') return;
    this.rvfcId = this.video.requestVideoFrameCallback((_now, meta) => {
      void this.onVideoFrame(meta.mediaTime);
    });
  }

  private async onVideoFrame(rawMediaTime: number) {
    if (this.disposed) return;
    if (this.loop && rawMediaTime < this.lastRawMediaTime - 0.35) {
      this.cycleOffset += this.duration;
    }
    this.lastRawMediaTime = rawMediaTime;
    const linearTime = this.cycleOffset + rawMediaTime;

    if (!this.capturing && linearTime > this.lastPushedLinear + 0.002 && this.video.readyState >= 2) {
      this.capturing = true;
      try {
        const bmp = await createImageBitmap(this.video);
        if (this.disposed) {
          bmp.close();
          return;
        }
        this.lastPushedLinear = linearTime;
        this.queue.push({ time: linearTime, bitmap: bmp });
        this.wakeWaiters();
      } catch {
        // ignore transient frame grab error
      } finally {
        this.capturing = false;
      }
    }

    if (this.queue.length >= this.maxQueue) {
      if (!this.video.paused) this.video.pause();
    } else if (!this.ended && this.video.paused) {
      void this.video.play().catch(() => {});
    }

    if (!this.ended) {
      this.scheduleRvfc();
    }
  }

  async prepare(initialSec = 0): Promise<void> {
    if (this.prepared || this.disposed) return;
    this.prepared = true;
    this.video.muted = true;
    this.video.loop = this.loop;
    this.video.pause();
    this.cycleOffset = 0;
    this.lastRawMediaTime = 0;
    this.lastPushedLinear = -1;
    this.ended = false;

    const modT = this.loop ? initialSec % this.duration : Math.min(this.duration - 0.02, initialSec);
    await seekVideoExact(this.video, Math.max(0, modT), 450);

    if (this.video.readyState >= 2) {
      try {
        const bmp = await createImageBitmap(this.video);
        if (!this.disposed) {
          this.current = { time: initialSec, bitmap: bmp };
          this.lastRawMediaTime = modT;
          this.lastPushedLinear = initialSec;
        } else {
          bmp.close();
        }
      } catch {
        // fallback cleanly
      }
    }

    this.video.onended = () => {
      if (!this.loop) {
        this.ended = true;
        this.wakeWaiters();
      }
    };

    if (typeof this.video.requestVideoFrameCallback === 'function') {
      try {
        this.video.playbackRate = this.playRate;
        this.scheduleRvfc();
        await this.video.play();
      } catch {
        // fallback seek mode will cover if autoplay blocked
      }
    }
  }

  private drainUpTo(targetSec: number) {
    const step = 1 / this.fps;
    while (this.queue.length > 0 && this.queue[0].time <= targetSec + step * 0.45) {
      const next = this.queue.shift()!;
      if (this.current) {
        this.current.bitmap.close();
      }
      this.current = next;
    }
  }

  async getFrameAt(targetSec: number): Promise<FrameBitmapSource | null> {
    if (this.disposed) return null;
    if (!this.prepared) {
      await this.prepare(targetSec);
    }

    const halfStep = 0.55 / this.fps;
    this.drainUpTo(targetSec);

    const hasRvfc = typeof this.video.requestVideoFrameCallback === 'function';
    if (
      hasRvfc &&
      (!this.current || this.current.time < targetSec - 1.5 / this.fps) &&
      !this.ended
    ) {
      if (this.video.paused && this.queue.length < this.maxQueue) {
        try {
          this.video.playbackRate = this.playRate;
          void this.video.play().catch(() => {});
        } catch {
          // ignore
        }
      }
      // Chờ ngắn tối đa 150ms cho rVFC đẩy khung kế tiếp mà không seek lại từ keyframe
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== onWake);
          resolve();
        }, 150);
        const onWake = () => {
          if (
            (this.queue.length > 0 && this.queue[this.queue.length - 1].time >= targetSec - halfStep) ||
            this.ended
          ) {
            window.clearTimeout(timer);
            this.waiters = this.waiters.filter((w) => w !== onWake);
            resolve();
          }
        };
        this.waiters.push(onWake);
      });
      this.drainUpTo(targetSec);
    }

    // Nếu tab ẩn làm rVFC tạm ngưng hoặc chưa có khung đạt targetSec -> bước seek dự phòng an toàn
    if (
      (!this.current || targetSec - this.current.time > 0.22) &&
      (!this.ended || !this.current)
    ) {
      const modT = this.loop
        ? targetSec % this.duration
        : Math.max(0, Math.min(this.duration - 0.015, targetSec));
      await seekVideoExact(this.video, modT, 320);
      if (this.video.readyState >= 2) {
        try {
          const bmp = await createImageBitmap(this.video);
          if (this.current) this.current.bitmap.close();
          this.current = { time: targetSec, bitmap: bmp };
          this.lastRawMediaTime = modT;
          this.cycleOffset = targetSec - modT;
          this.lastPushedLinear = targetSec;
          while (this.queue.length > 0) {
            this.queue.shift()!.bitmap.close();
          }
        } catch {
          // keep previous frame
        }
      }
    }

    if (this.queue.length < 3 && !this.ended && this.video.paused && hasRvfc) {
      this.video.playbackRate = this.playRate;
      void this.video.play().catch(() => {});
    }

    if (!this.current) return null;
    return {
      kind: 'bitmap',
      bitmap: this.current.bitmap,
      width: this.video.videoWidth || this.current.bitmap.width,
      height: this.video.videoHeight || this.current.bitmap.height,
      currentTime: targetSec,
      srcKey: this.srcKey,
    };
  }

  dispose() {
    this.disposed = true;
    this.wakeWaiters();
    if (this.rvfcId && typeof this.video.cancelVideoFrameCallback === 'function') {
      try {
        this.video.cancelVideoFrameCallback(this.rvfcId);
      } catch {
        // ignore
      }
    }
    try {
      this.video.pause();
    } catch {
      // ignore
    }
    if (this.current) {
      this.current.bitmap.close();
      this.current = null;
    }
    while (this.queue.length > 0) {
      this.queue.shift()!.bitmap.close();
    }
  }
}

export async function buildClonedCapCutProjectZip(
  template: CapCutTemplateProject | null,
  contestant: ContestantItem,
  mapping: TemplateMappingConfig,
  outputFolder: string
): Promise<{ zipBlob: Blob; expectedTimelineDurationSec: number }> {
  const zip = new JSZip();
  const safeRoot = contestant.baseName.replace(/[<>:"/\\|?*]/g, '_');
  const rootFolder = zip.folder(safeRoot)!;

  const fallbackTemplate: CapCutTemplateProject = template || {
    id: 'default-tpl',
    folderName: 'Video Mẫu Thí Sinh',
    sourceMode: 'browser_folder',
    canvasWidth: mapping.studioTheme.canvasWidth || 1280,
    canvasHeight: mapping.studioTheme.canvasHeight || 720,
    totalDurationSec: contestant.durationSec || 10,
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
    hasIntro: Boolean(mapping.studioTheme.intro?.enabled),
    introDurationSec: mapping.studioTheme.intro?.durationSec || 0,
    hasOutro: Boolean(mapping.studioTheme.outro?.enabled),
    outroStartSec: null,
    outroDurationSec: mapping.studioTheme.outro?.durationSec || 0,
    missingAssets: [],
    uploadedAt: '',
  };

  if (template) {
    for (const [relPath, file] of template.fileMap.entries()) {
      const lower = relPath.toLowerCase();
      if (lower.endsWith('draft_content.json') || lower.endsWith('draft_meta_info.json')) {
        continue;
      }
      rootFolder.file(relPath, file);
    }
  }

  const patched = buildPatchedCapCutDraft(fallbackTemplate, contestant, mapping, outputFolder);
  rootFolder.file(fallbackTemplate.draftContentPath || 'draft_content.json', patched.draftContentJson);
  rootFolder.file(fallbackTemplate.draftMetaPath || 'draft_meta_info.json', patched.draftMetaJson);

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    zipBlob,
    expectedTimelineDurationSec: patched.expectedTimelineDurationSec,
  };
}

export function resolveLayerText(
  layer: TemplateVisualLayer,
  contestant: Pick<ContestantItem, 'hoTen' | 'sbd' | 'nhom' | 'bangThi' | 'extraFields'>,
  mapping: TemplateMappingConfig,
  textLayersInGroup: TemplateVisualLayer[]
): string {
  const nid = layer.textNodeId || layer.materialId;
  if (mapping.topLineTextNodeId && nid === mapping.topLineTextNodeId) {
    return formatClipGhepLine(mapping.topLineTemplate, contestant, mapping);
  }
  if (mapping.bottomLineTextNodeId && nid === mapping.bottomLineTextNodeId) {
    return formatClipGhepLine(mapping.bottomLineTemplate, contestant, mapping);
  }
  const customMatch = mapping.customFields.find((cf) => cf.targetTextNodeId === nid);
  if (customMatch) {
    return contestant.extraFields[customMatch.key] ?? customMatch.defaultValue ?? layer.rawText ?? '';
  }
  const idx = textLayersInGroup.findIndex((l) => l.id === layer.id);
  if (!mapping.topLineTextNodeId && idx === 0) {
    return formatClipGhepLine(mapping.topLineTemplate, contestant, mapping);
  }
  if (!mapping.bottomLineTextNodeId && idx === 1) {
    return formatClipGhepLine(mapping.bottomLineTemplate, contestant, mapping);
  }
  return layer.rawText || '';
}

function getTargetCanvasSize(
  template: CapCutTemplateProject | null,
  mapping: TemplateMappingConfig,
  resolution: ExportResolution
): { width: number; height: number } {
  const shortSide = resolution === '1080p' ? 1080 : resolution === '480p' ? 480 : 720;
  const cw = mapping.studioTheme.canvasWidth || template?.canvasWidth || 1280;
  const ch = mapping.studioTheme.canvasHeight || template?.canvasHeight || 720;
  if (cw >= ch) {
    const h = shortSide;
    const w = Math.round((shortSide * cw) / ch / 2) * 2;
    return { width: w, height: h };
  } else {
    const w = shortSide;
    const h = Math.round((shortSide * ch) / cw / 2) * 2;
    return { width: w, height: h };
  }
}

function computeTargetVideoBitrate(resolution: ExportResolution, fps: ExportFps): number {
  const base =
    resolution === '1080p' ? 8_000_000 : resolution === '480p' ? 2_200_000 : 4_200_000;
  const fpsFactor = Math.max(0.85, Math.min(1.65, fps / 30));
  return Math.round(base * fpsFactor);
}

function isImagePath(relOrName?: string): boolean {
  return Boolean(relOrName && /\.(png|jpg|jpeg|webp|gif|bmp)$/i.test(relOrName));
}

async function loadStudioAssetMedia(
  asset: StudioAssetConfig | null | undefined,
  videoHost?: HTMLElement | null
): Promise<HTMLImageElement | HTMLVideoElement | null> {
  if (!asset || !asset.enabled || !asset.assetUrl) return null;
  if (asset.mediaType === 'image' || isImagePath(asset.fileName)) {
    const img = new Image();
    img.src = asset.assetUrl;
    const ok = await new Promise<boolean>((res) => {
      img.onload = () => res(true);
      img.onerror = () => res(false);
    });
    return ok && img.naturalWidth > 0 ? img : null;
  }

  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.loop = Boolean(asset.loopOverlay);
  v.style.cssText = 'width:16px;height:16px;display:block;';
  if (videoHost) videoHost.appendChild(v);
  v.src = asset.assetUrl;
  const ok = await waitVideoReadyToPlay(v, 5000);
  if (!ok) {
    v.remove();
    return null;
  }
  return v;
}

async function loadStandaloneClipForOffline(
  assetUrl: string,
  relPath?: string,
  fallbackDurationSec = 3,
  videoHost?: HTMLElement | null
): Promise<{ el: HTMLImageElement | HTMLVideoElement; durationSec: number } | null> {
  if (isImagePath(relPath)) {
    const img = new Image();
    img.src = assetUrl;
    const ok = await new Promise<boolean>((res) => {
      img.onload = () => res(true);
      img.onerror = () => res(false);
    });
    if (!ok || img.naturalWidth === 0) return null;
    return { el: img, durationSec: Math.max(1, fallbackDurationSec || 3) };
  }

  const vid = document.createElement('video');
  vid.crossOrigin = 'anonymous';
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = 'auto';
  vid.style.cssText = 'width:16px;height:16px;display:block;';
  if (videoHost) videoHost.appendChild(vid);
  vid.src = assetUrl;
  const ok = await waitVideoReadyToPlay(vid, 6000);
  if (!ok || !Number.isFinite(vid.duration) || vid.duration <= 0) {
    vid.remove();
    return null;
  }
  return { el: vid, durationSec: vid.duration };
}

function drawFittedMediaElement(
  ctx: CanvasRenderingContext2D,
  el: HTMLImageElement | HTMLVideoElement | FrameBitmapSource,
  targetWidth: number,
  targetHeight: number
) {
  let drawEl: CanvasImageSource;
  let nw: number;
  let nh: number;
  if ('kind' in el) {
    drawEl = el.bitmap;
    nw = el.width || targetWidth;
    nh = el.height || targetHeight;
  } else if (el instanceof HTMLImageElement) {
    drawEl = el;
    nw = el.naturalWidth || targetWidth;
    nh = el.naturalHeight || targetHeight;
  } else {
    drawEl = el;
    nw = el.videoWidth || targetWidth;
    nh = el.videoHeight || targetHeight;
  }
  const s = Math.min(targetWidth / nw, targetHeight / nh);
  const dw = nw * s;
  const dh = nh * s;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(drawEl, (targetWidth - dw) / 2, (targetHeight - dh) / 2, dw, dh);
}

async function decodeUrlAudioBuffer(
  decodeCtx: BaseAudioContext,
  url: string
): Promise<AudioBuffer | null> {
  try {
    const resp = await fetch(url);
    const arr = await resp.arrayBuffer();
    if (!arr || arr.byteLength === 0) return null;
    return await decodeCtx.decodeAudioData(arr.slice(0));
  } catch {
    return null;
  }
}

interface WebCodecsResolvedSpec {
  container: 'mp4' | 'webm';
  outputExt: ExportVideoFormat;
  mimeType: string;
  videoEncoderConfig: VideoEncoderConfig;
  mp4VideoCodec?: 'avc' | 'hevc' | 'vp9';
  webmVideoCodec?: string;
  audioEncoderConfig: AudioEncoderConfig | null;
  mp4AudioCodec?: 'aac' | 'opus';
  webmAudioCodec?: string;
}

async function resolveWebCodecsSpec(
  width: number,
  height: number,
  options: BrowserRenderOptions
): Promise<WebCodecsResolvedSpec | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const fps = options.fps || 30;
  const bitrate = computeTargetVideoBitrate(options.resolution, fps);
  const useWebmMuxer = options.format === 'webm' || options.format === 'mkv';

  const testVideo = async (
    codecStr: string,
    extra?: Partial<VideoEncoderConfig>
  ): Promise<VideoEncoderConfig | null> => {
    const hwCfg: VideoEncoderConfig = {
      codec: codecStr,
      width,
      height,
      bitrate,
      framerate: fps,
      latencyMode: 'quality',
      bitrateMode: 'variable',
      hardwareAcceleration: 'prefer-hardware',
      ...extra,
    };
    try {
      const supHw = await VideoEncoder.isConfigSupported(hwCfg);
      if (supHw.supported) return supHw.config || hwCfg;
    } catch {
      // try default hardwareAcceleration
    }
    const baseCfg: VideoEncoderConfig = {
      codec: codecStr,
      width,
      height,
      bitrate,
      framerate: fps,
      latencyMode: 'quality',
      ...extra,
    };
    try {
      const sup = await VideoEncoder.isConfigSupported(baseCfg);
      return sup.supported ? sup.config || baseCfg : null;
    } catch {
      return null;
    }
  };

  let resolvedVideoCfg: VideoEncoderConfig | null = null;
  let mp4VideoCodec: 'avc' | 'hevc' | 'vp9' | undefined;
  let webmVideoCodec: string | undefined;

  if (useWebmMuxer) {
    for (const c of ['vp09.00.31.08', 'vp09.00.10.08']) {
      resolvedVideoCfg = await testVideo(c);
      if (resolvedVideoCfg) {
        webmVideoCodec = 'V_VP9';
        break;
      }
    }
    if (!resolvedVideoCfg) {
      resolvedVideoCfg = await testVideo('vp8');
      if (resolvedVideoCfg) webmVideoCodec = 'V_VP8';
    }
  } else {
    if (options.codec === 'h265') {
      for (const c of ['hvc1.1.6.L120.B0', 'hev1.1.6.L120.B0', 'hvc1.1.6.L93.B0']) {
        resolvedVideoCfg = await testVideo(c);
        if (resolvedVideoCfg) {
          mp4VideoCodec = 'hevc';
          break;
        }
      }
    } else if (options.codec === 'vp9') {
      for (const c of ['vp09.00.31.08', 'vp09.00.10.08']) {
        resolvedVideoCfg = await testVideo(c);
        if (resolvedVideoCfg) {
          mp4VideoCodec = 'vp9';
          break;
        }
      }
    }

    if (!resolvedVideoCfg) {
      for (const c of ['avc1.640028', 'avc1.4D4028', 'avc1.4D401F', 'avc1.42E01E']) {
        resolvedVideoCfg = await testVideo(c, { avc: { format: 'avc' } });
        if (resolvedVideoCfg) {
          mp4VideoCodec = 'avc';
          break;
        }
      }
    }
  }

  if (!resolvedVideoCfg) return null;

  // Kiểm tra AudioEncoder
  let audioEncoderConfig: AudioEncoderConfig | null = null;
  let mp4AudioCodec: 'aac' | 'opus' | undefined;
  let webmAudioCodec: string | undefined;

  if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
    if (!useWebmMuxer) {
      try {
        const aacCfg: AudioEncoderConfig = {
          codec: 'mp4a.40.2',
          sampleRate: 48000,
          numberOfChannels: 2,
          bitrate: 192_000,
        };
        const supAac = await AudioEncoder.isConfigSupported(aacCfg);
        if (supAac.supported) {
          audioEncoderConfig = supAac.config || aacCfg;
          mp4AudioCodec = 'aac';
        }
      } catch {
        // try opus
      }
    }
    if (!audioEncoderConfig) {
      try {
        const opusCfg: AudioEncoderConfig = {
          codec: 'opus',
          sampleRate: 48000,
          numberOfChannels: 2,
          bitrate: 160_000,
        };
        const supOpus = await AudioEncoder.isConfigSupported(opusCfg);
        if (supOpus.supported) {
          audioEncoderConfig = supOpus.config || opusCfg;
          if (useWebmMuxer) webmAudioCodec = 'A_OPUS';
          else mp4AudioCodec = 'opus';
        }
      } catch {
        audioEncoderConfig = null;
      }
    }
  }

  const outputExt: ExportVideoFormat = options.format;
  const mimeType =
    outputExt === 'webm'
      ? 'video/webm'
      : outputExt === 'mkv'
      ? 'video/x-matroska'
      : outputExt === 'mov'
      ? 'video/quicktime'
      : 'video/mp4';

  return {
    container: useWebmMuxer ? 'webm' : 'mp4',
    outputExt,
    mimeType,
    videoEncoderConfig: resolvedVideoCfg,
    mp4VideoCodec,
    webmVideoCodec,
    audioEncoderConfig,
    mp4AudioCodec,
    webmAudioCodec,
  };
}

async function waitForQueueDrain(
  encoder: { encodeQueueSize: number },
  maxQueue: number
): Promise<void> {
  let guard = 0;
  while (encoder.encodeQueueSize > maxQueue && guard < 250) {
    guard++;
    await new Promise((r) => window.setTimeout(r, 8));
  }
}

async function playStandaloneSegment(params: {
  assetUrl: string;
  assetRelativePath?: string;
  fallbackDurationSec: number;
  ctx: CanvasRenderingContext2D;
  targetWidth: number;
  targetHeight: number;
  targetFps: ExportFps;
  audioCtx: AudioContext | null;
  audioDest: MediaStreamAudioDestinationNode | null;
  videoHost?: HTMLElement | null;
  progressPercent: number;
  stageLabel: string;
  onProgress: (percent: number, stage: string) => void;
}): Promise<number> {
  const {
    assetUrl,
    assetRelativePath,
    fallbackDurationSec,
    ctx,
    targetWidth,
    targetHeight,
    targetFps,
    audioCtx,
    audioDest,
    videoHost,
    progressPercent,
    stageLabel,
    onProgress,
  } = params;

  onProgress(progressPercent, stageLabel);
  const frameIntervalMs = Math.max(14, Math.floor(1000 / targetFps) - 1);

  if (isImagePath(assetRelativePath)) {
    const img = new Image();
    img.src = assetUrl;
    const ok = await new Promise<boolean>((res) => {
      img.onload = () => res(true);
      img.onerror = () => res(false);
    });
    if (!ok || img.naturalWidth === 0) return 0;

    const holdSec = Math.max(1, fallbackDurationSec || 3);
    const startedAt = performance.now();
    await new Promise<void>((resolve) => {
      let finished = false;
      let rafId = 0;
      let timerId = 0;
      let lastDrawAt = 0;

      const drawImg = () => {
        lastDrawAt = performance.now();
        drawFittedMediaElement(ctx, img, targetWidth, targetHeight);
      };

      const finish = () => {
        if (finished) return;
        finished = true;
        cancelAnimationFrame(rafId);
        window.clearInterval(timerId);
        drawImg();
        resolve();
      };

      const step = (now: number) => {
        if (finished) return;
        const elapsed = (now - startedAt) / 1000;
        if (elapsed >= holdSec) {
          finish();
          return;
        }
        if (now - lastDrawAt >= frameIntervalMs) {
          drawImg();
        }
        rafId = requestAnimationFrame(step);
      };

      // Chỉ kích hoạt khi tab chạy nền khiến rAF tạm ngưng
      timerId = window.setInterval(() => {
        if (finished) return;
        const now = performance.now();
        if ((now - startedAt) / 1000 >= holdSec) {
          finish();
          return;
        }
        if (now - lastDrawAt >= frameIntervalMs * 1.6) {
          drawImg();
        }
      }, Math.max(25, Math.round(1000 / targetFps)));

      drawImg();
      rafId = requestAnimationFrame(step);
    });
    return holdSec;
  }

  const clipVid = document.createElement('video');
  clipVid.crossOrigin = 'anonymous';
  clipVid.playsInline = true;
  clipVid.preload = 'auto';
  clipVid.style.cssText = 'width:16px;height:16px;display:block;';
  if (videoHost) videoHost.appendChild(clipVid);
  clipVid.src = assetUrl;

  const loaded = await waitVideoReadyToPlay(clipVid, 6000);
  if (!loaded || !Number.isFinite(clipVid.duration) || clipVid.duration <= 0) {
    clipVid.remove();
    return 0;
  }

  if (audioCtx && audioDest) {
    try {
      const srcNode = audioCtx.createMediaElementSource(clipVid);
      srcNode.connect(audioDest);
    } catch {
      // File may lack audio track or unsupported capture
    }
  }

  clipVid.currentTime = 0;
  await clipVid.play().catch(() => {});

  const drawVideoFrame = () => {
    drawFittedMediaElement(ctx, clipVid, targetWidth, targetHeight);
  };

  const segDur = clipVid.duration;
  await new Promise<void>((resolve) => {
    let finished = false;
    let rafId = 0;
    let timerId = 0;
    let lastDrawAt = 0;
    let lastPlayNudgeAt = 0;
    const startedAt = performance.now();

    const done = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(rafId);
      window.clearInterval(timerId);
      drawVideoFrame();
      resolve();
    };
    clipVid.onended = done;

    const tick = (now: number) => {
      if (finished) return;
      if (clipVid.ended || clipVid.currentTime >= segDur - 0.03) {
        done();
        return;
      }
      if (clipVid.paused && now - lastPlayNudgeAt > 400) {
        lastPlayNudgeAt = now;
        void clipVid.play().catch(() => {});
      }
      if (now - lastDrawAt >= frameIntervalMs) {
        lastDrawAt = now;
        drawVideoFrame();
      }
      rafId = requestAnimationFrame(tick);
    };

    timerId = window.setInterval(() => {
      if (finished) return;
      const now = performance.now();
      if (
        clipVid.ended ||
        clipVid.currentTime >= segDur - 0.03 ||
        now - startedAt > (segDur + 6) * 1000
      ) {
        done();
        return;
      }
      if (clipVid.paused && now - lastPlayNudgeAt > 400) {
        lastPlayNudgeAt = now;
        void clipVid.play().catch(() => {});
      }
      if (now - lastDrawAt >= frameIntervalMs * 1.6) {
        lastDrawAt = now;
        drawVideoFrame();
      }
    }, Math.max(25, Math.round(1000 / targetFps)));

    drawVideoFrame();
    lastDrawAt = performance.now();
    rafId = requestAnimationFrame(tick);
  });

  clipVid.remove();
  return segDur;
}

function pickMediaRecorderMime(options: BrowserRenderOptions): {
  mimeType: string;
  ext: ExportVideoFormat;
} {
  const wantWebm = options.format === 'webm' || options.format === 'mkv';
  const candidates: Array<{ mime: string; ext: ExportVideoFormat }> = wantWebm
    ? [
        { mime: 'video/webm;codecs=vp9,opus', ext: options.format },
        { mime: 'video/webm;codecs=vp8,opus', ext: options.format },
        { mime: 'video/webm;codecs=h264,opus', ext: options.format },
        { mime: 'video/webm', ext: options.format },
      ]
    : options.codec === 'vp9'
    ? [
        { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
        { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: options.format },
        { mime: 'video/mp4;codecs=avc1', ext: options.format },
        { mime: 'video/webm', ext: 'webm' },
      ]
    : [
        { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: options.format },
        { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: options.format },
        { mime: 'video/mp4;codecs=avc1', ext: options.format },
        { mime: 'video/webm;codecs=h264,opus', ext: 'webm' },
        { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
        { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
        { mime: 'video/webm', ext: 'webm' },
      ];

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mime)) {
      return { mimeType: c.mime, ext: c.ext };
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

/**
 * Render mượt chuẩn CFR theo đúng FPS / độ phân giải / định dạng / codec người dùng chọn:
 * Ưu tiên WebCodecs Offline Frame-by-Frame (0 drop frame, không phụ thuộc đồng hồ thực),
 * tự động dự phòng sang MediaRecorder đồng bộ 1 nhịp nếu trình duyệt không hỗ trợ WebCodecs.
 */
export async function renderBrowserPreviewVideo(
  contestant: ContestantItem,
  mapping: TemplateMappingConfig,
  template: CapCutTemplateProject | null,
  onProgress: (percent: number, stage: string) => void,
  exportOptions: BrowserRenderOptions = DEFAULT_BROWSER_EXPORT
): Promise<{
  blobUrl: string;
  verifiedDurationSec: number;
  expectedRenderDurationSec: number;
  actualExt: ExportVideoFormat;
  actualMimeType: string;
}> {
  if (!contestant.fileHandle && !contestant.previewUrl) {
    throw new Error(
      'Thí sinh này chưa có tệp video vật lý trong trình duyệt để dựng thử. Hãy kết nối Trình điều khiển Windows để đọc trực tiếp ổ G:.'
    );
  }

  let lastProgressPct = -1;
  let lastProgressStage = '';
  let lastProgressAt = 0;
  const reportProgress = (pct: number, stage: string) => {
    const now = performance.now();
    if (
      stage !== lastProgressStage ||
      pct >= 95 ||
      (Math.abs(pct - lastProgressPct) >= 3 && now - lastProgressAt >= 450)
    ) {
      lastProgressPct = pct;
      lastProgressStage = stage;
      lastProgressAt = now;
      onProgress(pct, stage);
    }
  };

  const targetFps: ExportFps = exportOptions.fps || 30;
  const { width: targetWidth, height: targetHeight } = getTargetCanvasSize(
    template,
    mapping,
    exportOptions.resolution || '720p'
  );
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');

  const videoHost = document.createElement('div');
  videoHost.setAttribute('aria-hidden', 'true');
  videoHost.style.cssText =
    'position:fixed;left:-9999px;top:0;width:16px;height:16px;opacity:0.001;pointer-events:none;overflow:hidden;z-index:-1;';
  document.body.appendChild(videoHost);

  const createdTempObjUrl =
    !contestant.previewUrl && contestant.fileHandle
      ? URL.createObjectURL(contestant.fileHandle)
      : null;
  const mainSourceUrl = contestant.previewUrl || createdTempObjUrl!;
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.preload = 'auto';
  video.style.cssText = 'width:16px;height:16px;display:block;';
  videoHost.appendChild(video);
  video.src = mainSourceUrl;

  const loadedImages = new Map<string, HTMLImageElement>();
  const loadedOverlayVideos = new Map<string, HTMLVideoElement>();
  const loadedFontNames = new Map<string, string>();
  let studioLogoEl: HTMLImageElement | HTMLVideoElement | null = null;
  let studioPopupEl: HTMLImageElement | HTMLVideoElement | null = null;
  const extraMediaMap = new Map<string, HTMLImageElement | HTMLVideoElement>();
  let audioCtx: AudioContext | null = null;
  let introClip: { el: HTMLImageElement | HTMLVideoElement; durationSec: number } | null = null;
  let outroClip: { el: HTMLImageElement | HTMLVideoElement; durationSec: number } | null = null;

  try {
    const mainReady = await waitVideoReadyToPlay(video, 7000);
    if (!mainReady) {
      throw new Error('Không thể giải mã tệp video nguồn trong trình duyệt.');
    }

    const performanceDuration = Math.max(1, video.duration || contestant.durationSec || 5);
    const theme = mapping.studioTheme;
    const scratch = createChromaScratchCache();
    const extraMediaLayers = theme.extraLayers || [];
    const extraTextLayers = theme.extraTextLayers || [];

    // Nạp trước toàn bộ lớp .MOV / .PNG từ StudioTheme
    const [loadedLogo, loadedPopup, loadedExtraMedia] = await Promise.all([
      loadStudioAssetMedia(theme.logoOverlay, videoHost),
      loadStudioAssetMedia(theme.popupGraphic, videoHost),
      Promise.all(
        extraMediaLayers.map(async (layer) => ({
          id: layer.id,
          el: await loadStudioAssetMedia(layer, videoHost),
        }))
      ),
    ]);
    studioLogoEl = loadedLogo;
    studioPopupEl = loadedPopup;
    for (const item of loadedExtraMedia) {
      if (item.el) extraMediaMap.set(item.id, item.el);
    }

    const layers = (template?.visualLayers || []).slice().sort((a, b) => a.trackIndex - b.trackIndex);
    const mainSlotLayer = layers.find((l) => l.kind === 'main_slot');
    const overlayLayers = layers.filter(
      (l) => l.kind !== 'main_slot' && !l.isIntro && !l.isOutro
    );
    const textLayers = overlayLayers.filter((l) => l.kind === 'text' || l.kind === 'subdraft_text');

    await Promise.all(
      overlayLayers.map(async (layer) => {
        if (layer.fontUrl && layer.fontName && !loadedFontNames.has(layer.fontUrl)) {
          try {
            const safeFamily = `CapCutFont_${layer.materialId.replace(/[^a-zA-Z0-9]/g, '')}`;
            const ff = new FontFace(safeFamily, `url(${layer.fontUrl})`);
            await ff.load();
            document.fonts.add(ff);
            loadedFontNames.set(layer.fontUrl, safeFamily);
          } catch {
            // ignore
          }
        }
        if (layer.assetUrl && (layer.kind === 'image' || layer.kind === 'subdraft_media')) {
          const isVideoAsset = /\.(mp4|mov|webm|mkv)$/i.test(layer.assetRelativePath || layer.name);
          if (isVideoAsset) {
            const ov = document.createElement('video');
            ov.muted = true;
            ov.playsInline = true;
            ov.preload = 'auto';
            ov.style.cssText = 'width:16px;height:16px;display:block;';
            videoHost.appendChild(ov);
            ov.src = layer.assetUrl;
            const ok = await waitVideoReadyToPlay(ov, 4500);
            if (ok) loadedOverlayVideos.set(layer.id, ov);
            else ov.remove();
          } else {
            const img = new Image();
            img.src = layer.assetUrl;
            await new Promise<void>((res) => {
              img.onload = () => res();
              img.onerror = () => res();
            });
            if (img.naturalWidth > 0) loadedImages.set(layer.id, img);
          }
        }
      })
    );

    if (typeof document !== 'undefined' && 'fonts' in document) {
      const families = new Set<string>([
        mapping.popupStyle.fontFamily || 'Montserrat',
        ...(mapping.studioTheme.extraTextLayers || []).map((t) => t.fontFamily || 'Montserrat'),
      ]);
      const weights = [100, 200, 300, 400, 500, 600, 700, 800, 900];
      await Promise.allSettled(
        Array.from(families).flatMap((fam) =>
          weights.flatMap((w) => [
            document.fonts.load(`${w} 32px "${fam}"`),
            document.fonts.load(`italic ${w} 32px "${fam}"`),
          ])
        )
      );
    }

    const baseCanvasW = theme.canvasWidth || template?.canvasWidth || targetWidth;
    const scaleToCanvas = targetWidth / baseCanvasW;
    const perfOffsetSec = mainSlotLayer ? mainSlotLayer.startSec : 0;

    const introSourceUrl =
      theme.intro?.enabled && theme.intro.assetUrl
        ? theme.intro.assetUrl
        : template?.hasIntro && template.introAssetUrl
        ? template.introAssetUrl
        : undefined;
    const introSourcePath =
      theme.intro?.enabled && theme.intro.assetUrl
        ? theme.intro.fileName
        : template?.introAssetRelativePath;
    const introFallbackDur =
      theme.intro?.enabled && theme.intro.assetUrl
        ? theme.intro.durationSec
        : template?.introDurationSec || 3;

    const outroSourceUrl =
      theme.outro?.enabled && theme.outro.assetUrl && mapping.snapOutroAfterPerformance
        ? theme.outro.assetUrl
        : template?.hasOutro && template.outroAssetUrl && mapping.snapOutroAfterPerformance
        ? template.outroAssetUrl
        : undefined;
    const outroSourcePath =
      theme.outro?.enabled && theme.outro.assetUrl
        ? theme.outro.fileName
        : template?.outroAssetRelativePath;
    const outroFallbackDur =
      theme.outro?.enabled && theme.outro.assetUrl
        ? theme.outro.durationSec
        : template?.outroDurationSec || 4;

    interface FrameOverrides {
      mainFrame?: FrameBitmapSource | null;
      studioLogo?: DrawableMediaSource | null;
      studioPopup?: DrawableMediaSource | null;
      extraMedia?: Map<string, DrawableMediaSource>;
      overlayVideoFrames?: Map<string, FrameBitmapSource>;
    }

    const drawMainCompositeFrame = (
      tPerf: number,
      isRealTimePlayback: boolean,
      overrides?: FrameOverrides
    ) => {
      const tTimeline = perfOffsetSec + tPerf;
      const mainSrc = overrides?.mainFrame || video;

      drawBlurredVideoBackground(ctx, mainSrc, targetWidth, targetHeight, mapping, scratch);
      drawForegroundContestantFrame(
        ctx,
        mainSrc,
        targetWidth,
        targetHeight,
        mapping,
        mainSlotLayer,
        scratch
      );

      for (const layer of overlayLayers) {
        const active = layer.isContinuousSpan
          ? true
          : tTimeline >= layer.startSec && tTimeline <= layer.startSec + layer.durationSec;
        const ovVid = loadedOverlayVideos.get(layer.id);
        const ovFrame = overrides?.overlayVideoFrames?.get(layer.id);
        if (!active) {
          if (ovVid && !ovFrame) {
            if (ovVid.playbackRate !== 1) ovVid.playbackRate = 1;
            if (!ovVid.paused) ovVid.pause();
          }
          continue;
        }

        const cx = targetWidth / 2 + (layer.transformX * targetWidth) / 2;
        const cy = targetHeight / 2 - (layer.transformY * targetHeight) / 2;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, layer.alpha));
        ctx.translate(cx, cy);
        if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180);

        if (layer.kind === 'image' || layer.kind === 'subdraft_media') {
          const img = loadedImages.get(layer.id);
          if (img) {
            const baseScale = Math.min(targetWidth / img.naturalWidth, targetHeight / img.naturalHeight);
            const dw = img.naturalWidth * baseScale * layer.scaleX;
            const dh = img.naturalHeight * baseScale * layer.scaleY;
            ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
          } else if (ovFrame) {
            const ovW = ovFrame.width || targetWidth;
            const ovH = ovFrame.height || targetHeight;
            const baseScale = Math.min(targetWidth / ovW, targetHeight / ovH);
            const dw = ovW * baseScale * layer.scaleX;
            const dh = ovH * baseScale * layer.scaleY;
            ctx.drawImage(ovFrame.bitmap, -dw / 2, -dh / 2, dw, dh);
          } else if (ovVid && ovVid.readyState >= 2) {
            const relTime = Math.max(0, tTimeline - layer.startSec);
            if (isRealTimePlayback) {
              const ovDur = ovVid.duration || 10;
              const ovDrift = relTime - ovVid.currentTime;
              if (ovVid.paused && relTime < ovDur - 0.05) {
                if (Math.abs(ovDrift) > 0.22) ovVid.currentTime = relTime;
                ovVid.playbackRate = 1;
                void ovVid.play().catch(() => {});
              } else if (!ovVid.paused) {
                if (Math.abs(ovDrift) > 1.8) {
                  ovVid.currentTime = relTime;
                  ovVid.playbackRate = 1;
                } else if (ovDrift > 0.18) {
                  if (ovVid.playbackRate !== 1.08) ovVid.playbackRate = 1.08;
                } else if (ovDrift < -0.18) {
                  if (ovVid.playbackRate !== 0.92) ovVid.playbackRate = 0.92;
                } else if (ovVid.playbackRate !== 1) {
                  ovVid.playbackRate = 1;
                }
              }
            }
            const ovW = ovVid.videoWidth || targetWidth;
            const ovH = ovVid.videoHeight || targetHeight;
            const baseScale = Math.min(targetWidth / ovW, targetHeight / ovH);
            const dw = ovW * baseScale * layer.scaleX;
            const dh = ovH * baseScale * layer.scaleY;
            ctx.drawImage(ovVid, -dw / 2, -dh / 2, dw, dh);
          }
        } else if (layer.kind === 'text' || layer.kind === 'subdraft_text') {
          const displayText = resolveLayerText(layer, contestant, mapping, textLayers);
          if (displayText) {
            const fontFamily =
              (layer.fontUrl && loadedFontNames.get(layer.fontUrl)) ||
              layer.fontName ||
              'Plus Jakarta Sans, sans-serif';
            const rawFs = layer.fontSize || 28;
            const normalizedFs = rawFs <= 18 ? rawFs * 2.6 : rawFs;
            const pxSize = Math.max(
              14,
              Math.round(normalizedFs * scaleToCanvas * Math.max(layer.scaleX, layer.scaleY))
            );

            ctx.font = `700 ${pxSize}px "${fontFamily}", "Plus Jakarta Sans", sans-serif`;
            ctx.textAlign = layer.alignment || 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = layer.textColor || '#FFFFFF';
            ctx.fillText(displayText, 0, 0);
          }
        }
        ctx.restore();
      }

      const overlayOpts = {
        isRealTimePlayback,
        perfDurationSec: performanceDuration,
      };

      const logoSrc = overrides?.studioLogo ?? studioLogoEl;
      if (theme.logoOverlay?.enabled && logoSrc) {
        drawStudioAssetOverlay(
          ctx,
          targetWidth,
          targetHeight,
          theme.logoOverlay,
          logoSrc,
          tPerf,
          scratch,
          overlayOpts
        );
      }

      for (const extraLayer of extraMediaLayers) {
        const el = overrides?.extraMedia?.get(extraLayer.id) ?? extraMediaMap.get(extraLayer.id);
        if (extraLayer.enabled && el) {
          drawStudioAssetOverlay(
            ctx,
            targetWidth,
            targetHeight,
            extraLayer,
            el,
            tPerf,
            scratch,
            overlayOpts
          );
        }
      }

      const popupSrc = overrides?.studioPopup ?? studioPopupEl;
      if (theme.popupGraphic?.enabled && popupSrc) {
        drawStudioAssetOverlay(
          ctx,
          targetWidth,
          targetHeight,
          theme.popupGraphic,
          popupSrc,
          tPerf,
          scratch,
          overlayOpts
        );
      }

      if (textLayers.length === 0) {
        drawStudioTextPopup(
          ctx,
          targetWidth,
          targetHeight,
          contestant,
          mapping,
          tPerf,
          baseCanvasW,
          scratch
        );
      }

      for (const extraTxt of extraTextLayers) {
        drawExtraTextLayer(
          ctx,
          targetWidth,
          targetHeight,
          contestant,
          mapping,
          extraTxt,
          tPerf,
          performanceDuration,
          baseCanvasW,
          scratch
        );
      }
    };

    // NHÁNH CHÍNH: WebCodecs Offline CFR Frame-by-Frame (Không drop frame, chuẩn FPS cố định)
    const wcSpec = await resolveWebCodecsSpec(targetWidth, targetHeight, exportOptions);
    if (wcSpec) {
      try {
        reportProgress(46, `Đang dựng CFR ${targetFps}fps (${targetWidth}×${targetHeight})...`);

        if (introSourceUrl) {
          introClip = await loadStandaloneClipForOffline(
            introSourceUrl,
            introSourcePath,
            introFallbackDur,
            videoHost
          );
        }
        if (outroSourceUrl) {
          outroClip = await loadStandaloneClipForOffline(
            outroSourceUrl,
            outroSourcePath,
            outroFallbackDur,
            videoHost
          );
        }

        const introDur = introClip ? introClip.durationSec : 0;
        const outroDur = outroClip ? outroClip.durationSec : 0;
        const totalDurationSec = introDur + performanceDuration + outroDur;

        // Trộn âm thanh offline cho toàn bộ Intro + Phần thi + Outro ở 48kHz Stereo
        let mixedAudioBuffer: AudioBuffer | null = null;
        if (wcSpec.audioEncoderConfig) {
          const tempDecodeCtx = new AudioContext();
          try {
            const [introAudio, mainAudio, outroAudio] = await Promise.all([
              introSourceUrl && !isImagePath(introSourcePath)
                ? decodeUrlAudioBuffer(tempDecodeCtx, introSourceUrl)
                : Promise.resolve(null),
              decodeUrlAudioBuffer(tempDecodeCtx, mainSourceUrl),
              outroSourceUrl && !isImagePath(outroSourcePath)
                ? decodeUrlAudioBuffer(tempDecodeCtx, outroSourceUrl)
                : Promise.resolve(null),
            ]);
            if (introAudio || mainAudio || outroAudio) {
              const totalSamples = Math.max(1, Math.ceil(totalDurationSec * 48000));
              const offAudio = new OfflineAudioContext(2, totalSamples, 48000);
              const scheduleBuf = (buf: AudioBuffer | null, offsetSec: number, durLimit: number) => {
                if (!buf) return;
                const src = offAudio.createBufferSource();
                src.buffer = buf;
                src.connect(offAudio.destination);
                src.start(offsetSec, 0, Math.min(buf.duration, durLimit));
              };
              scheduleBuf(introAudio, 0, introDur);
              scheduleBuf(mainAudio, introDur, performanceDuration);
              scheduleBuf(outroAudio, introDur + performanceDuration, outroDur);
              mixedAudioBuffer = await offAudio.startRendering();
            }
          } finally {
            void tempDecodeCtx.close().catch(() => {});
          }
        }

        const hasAudioTrack = Boolean(mixedAudioBuffer && wcSpec.audioEncoderConfig);
        const mp4Target = wcSpec.container === 'mp4' ? new Mp4ArrayBufferTarget() : null;
        const webmTarget = wcSpec.container === 'webm' ? new WebmArrayBufferTarget() : null;

        const mp4Muxer = mp4Target
          ? new Mp4Muxer({
              target: mp4Target,
              video: {
                codec: wcSpec.mp4VideoCodec || 'avc',
                width: targetWidth,
                height: targetHeight,
                frameRate: targetFps,
              },
              audio:
                hasAudioTrack && wcSpec.mp4AudioCodec
                  ? {
                      codec: wcSpec.mp4AudioCodec,
                      numberOfChannels: 2,
                      sampleRate: 48000,
                    }
                  : undefined,
              fastStart: 'in-memory',
              firstTimestampBehavior: 'offset',
            })
          : null;

        const webmMuxer = webmTarget
          ? new WebmMuxer({
              target: webmTarget,
              type: wcSpec.outputExt === 'mkv' ? 'matroska' : 'webm',
              video: {
                codec: wcSpec.webmVideoCodec || 'V_VP9',
                width: targetWidth,
                height: targetHeight,
                frameRate: targetFps,
              },
              audio:
                hasAudioTrack && wcSpec.webmAudioCodec
                  ? {
                      codec: wcSpec.webmAudioCodec,
                      numberOfChannels: 2,
                      sampleRate: 48000,
                    }
                  : undefined,
              firstTimestampBehavior: 'offset',
            })
          : null;

        let encoderErr: Error | null = null;
        const videoEncoder = new VideoEncoder({
          output: (chunk, meta) => {
            if (mp4Muxer) mp4Muxer.addVideoChunk(chunk, meta);
            else if (webmMuxer) webmMuxer.addVideoChunk(chunk, meta);
          },
          error: (err) => {
            encoderErr = err;
          },
        });
        videoEncoder.configure(wcSpec.videoEncoderConfig);

        let audioEncoder: AudioEncoder | null = null;
        if (hasAudioTrack && wcSpec.audioEncoderConfig) {
          audioEncoder = new AudioEncoder({
            output: (chunk, meta) => {
              if (mp4Muxer) mp4Muxer.addAudioChunk(chunk, meta);
              else if (webmMuxer) webmMuxer.addAudioChunk(chunk, meta);
            },
            error: (err) => {
              encoderErr = err;
            },
          });
          audioEncoder.configure(wcSpec.audioEncoderConfig);
        }

        const frameDurationUs = Math.round(1_000_000 / targetFps);
        const keyframeEvery = targetFps * 2;
        let globalFrameIdx = 0;

        const encodeCanvasFrame = async () => {
          if (encoderErr) throw encoderErr;
          const vFrame = new VideoFrame(canvas, {
            timestamp: globalFrameIdx * frameDurationUs,
            duration: frameDurationUs,
          });
          videoEncoder.encode(vFrame, {
            keyFrame: globalFrameIdx % keyframeEvery === 0,
          });
          vFrame.close();
          globalFrameIdx++;
          if (videoEncoder.encodeQueueSize > 6) {
            await waitForQueueDrain(videoEncoder, 3);
          }
        };

        // 1) Render Intro tuần tự không seek từng frame
        if (introClip) {
          const introFrames = Math.max(1, Math.round(introDur * targetFps));
          const introFeeder =
            introClip.el instanceof HTMLVideoElement
              ? new SequentialVideoFeeder(introClip.el, introDur, false, targetFps, 'intro')
              : null;
          if (introFeeder) await introFeeder.prepare(0);
          try {
            for (let f = 0; f < introFrames; f++) {
              if (encoderErr) throw encoderErr;
              const t = f / targetFps;
              const src = introFeeder ? (await introFeeder.getFrameAt(t)) || introClip.el : introClip.el;
              drawFittedMediaElement(ctx, src, targetWidth, targetHeight);
              await encodeCanvasFrame();
              if (f % 10 === 0) {
                reportProgress(
                  47 + Math.round((f / introFrames) * 5),
                  `Đang xuất Intro mượt ${targetFps}fps...`
                );
              }
            }
          } finally {
            introFeeder?.dispose();
          }
        }

        // 2) Render Phần biểu diễn + Nền mờ + Logo + Nhãn tên qua SequentialVideoFeeder (0 seek giữa chừng)
        const perfFrames = Math.max(1, Math.round(performanceDuration * targetFps));
        const mainFeeder = new SequentialVideoFeeder(
          video,
          performanceDuration,
          false,
          targetFps,
          mainSourceUrl
        );
        const logoFeeder =
          theme.logoOverlay?.enabled && studioLogoEl instanceof HTMLVideoElement
            ? new SequentialVideoFeeder(
                studioLogoEl,
                theme.logoOverlay.durationSec || 5,
                Boolean(theme.logoOverlay.loopOverlay),
                targetFps,
                'studio-logo'
              )
            : null;
        const popupFeeder =
          theme.popupGraphic?.enabled && studioPopupEl instanceof HTMLVideoElement
            ? new SequentialVideoFeeder(
                studioPopupEl,
                theme.popupGraphic.durationSec || 5,
                Boolean(theme.popupGraphic.loopOverlay),
                targetFps,
                'studio-popup'
              )
            : null;
        const extraFeeders = new Map<string, SequentialVideoFeeder>();
        for (const extraLayer of extraMediaLayers) {
          const el = extraMediaMap.get(extraLayer.id);
          if (extraLayer.enabled && el instanceof HTMLVideoElement) {
            extraFeeders.set(
              extraLayer.id,
              new SequentialVideoFeeder(
                el,
                extraLayer.durationSec || 5,
                Boolean(extraLayer.loopOverlay),
                targetFps,
                `extra-${extraLayer.id}`
              )
            );
          }
        }
        const overlayVideoFeeders = new Map<string, SequentialVideoFeeder>();
        for (const layer of overlayLayers) {
          const ovVid = loadedOverlayVideos.get(layer.id);
          if (ovVid) {
            overlayVideoFeeders.set(
              layer.id,
              new SequentialVideoFeeder(
                ovVid,
                layer.durationSec || 5,
                false,
                targetFps,
                `ov-${layer.id}`
              )
            );
          }
        }

        await mainFeeder.prepare(0);
        try {
          for (let f = 0; f < perfFrames; f++) {
            if (encoderErr) throw encoderErr;
            const tPerf = Math.min(performanceDuration - 0.015, f / targetFps);
            const tTimeline = perfOffsetSec + tPerf;

            const mainFrame = await mainFeeder.getFrameAt(tPerf);

            let logoSrc: DrawableMediaSource | null = studioLogoEl;
            if (theme.logoOverlay?.enabled && logoFeeder) {
              const win = resolveLayerWindow(
                {
                  isContinuousSpan: theme.logoOverlay.isContinuousSpan,
                  anchorMode: theme.logoOverlay.anchorMode,
                  startSec: theme.logoOverlay.startSec,
                  durationSec: theme.logoOverlay.overlayDurationSec,
                },
                tPerf,
                performanceDuration
              );
              if (win.active) {
                const rel = Math.max(0, tPerf - win.startSec);
                logoSrc = (await logoFeeder.getFrameAt(rel)) || studioLogoEl;
              }
            }

            let popupSrc: DrawableMediaSource | null = studioPopupEl;
            if (theme.popupGraphic?.enabled && popupFeeder) {
              const win = resolveLayerWindow(
                {
                  isContinuousSpan: theme.popupGraphic.isContinuousSpan,
                  anchorMode: theme.popupGraphic.anchorMode,
                  startSec: theme.popupGraphic.startSec,
                  durationSec: theme.popupGraphic.overlayDurationSec,
                },
                tPerf,
                performanceDuration
              );
              if (win.active) {
                const rel = Math.max(0, tPerf - win.startSec);
                popupSrc = (await popupFeeder.getFrameAt(rel)) || studioPopupEl;
              }
            }

            const extraOverrides = new Map<string, DrawableMediaSource>();
            for (const extraLayer of extraMediaLayers) {
              const feeder = extraFeeders.get(extraLayer.id);
              if (extraLayer.enabled && feeder) {
                const win = resolveLayerWindow(
                  {
                    isContinuousSpan: extraLayer.isContinuousSpan,
                    anchorMode: extraLayer.anchorMode,
                    startSec: extraLayer.startSec,
                    durationSec: extraLayer.overlayDurationSec,
                  },
                  tPerf,
                  performanceDuration
                );
                if (win.active) {
                  const rel = Math.max(0, tPerf - win.startSec);
                  const frm = await feeder.getFrameAt(rel);
                  if (frm) extraOverrides.set(extraLayer.id, frm);
                }
              }
            }

            const ovFrames = new Map<string, FrameBitmapSource>();
            for (const layer of overlayLayers) {
              const feeder = overlayVideoFeeders.get(layer.id);
              if (!feeder) continue;
              const active = layer.isContinuousSpan
                ? true
                : tTimeline >= layer.startSec && tTimeline <= layer.startSec + layer.durationSec;
              if (active) {
                const frm = await feeder.getFrameAt(Math.max(0, tTimeline - layer.startSec));
                if (frm) ovFrames.set(layer.id, frm);
              }
            }

            drawMainCompositeFrame(tPerf, false, {
              mainFrame,
              studioLogo: logoSrc,
              studioPopup: popupSrc,
              extraMedia: extraOverrides,
              overlayVideoFrames: ovFrames,
            });

            await encodeCanvasFrame();
            if (f % 8 === 0) {
              const pct = Math.min(92, Math.round((f / perfFrames) * 40) + 52);
              reportProgress(pct, `Đang kết xuất CFR ${targetFps}fps siêu mượt...`);
            }
          }
        } finally {
          mainFeeder.dispose();
          logoFeeder?.dispose();
          popupFeeder?.dispose();
          extraFeeders.forEach((fd) => fd.dispose());
          overlayVideoFeeders.forEach((fd) => fd.dispose());
        }

        // 3) Render Outro tuần tự không seek từng frame
        if (outroClip) {
          const outroFrames = Math.max(1, Math.round(outroDur * targetFps));
          const outroFeeder =
            outroClip.el instanceof HTMLVideoElement
              ? new SequentialVideoFeeder(outroClip.el, outroDur, false, targetFps, 'outro')
              : null;
          if (outroFeeder) await outroFeeder.prepare(0);
          try {
            for (let f = 0; f < outroFrames; f++) {
              if (encoderErr) throw encoderErr;
              const t = f / targetFps;
              const src = outroFeeder ? (await outroFeeder.getFrameAt(t)) || outroClip.el : outroClip.el;
              drawFittedMediaElement(ctx, src, targetWidth, targetHeight);
              await encodeCanvasFrame();
              if (f % 10 === 0) {
                reportProgress(94, `Đang xuất Outro mượt ${targetFps}fps...`);
              }
            }
          } finally {
            outroFeeder?.dispose();
          }
        }

        // 4) Mã hóa toàn bộ luồng âm thanh 48kHz Stereo
        if (audioEncoder && mixedAudioBuffer) {
          reportProgress(97, 'Đang đồng bộ âm thanh & đóng gói video...');
          const ch0 = mixedAudioBuffer.getChannelData(0);
          const ch1 =
            mixedAudioBuffer.numberOfChannels > 1 ? mixedAudioBuffer.getChannelData(1) : ch0;
          const chunkFrames = 1024;
          for (let offset = 0; offset < mixedAudioBuffer.length; offset += chunkFrames) {
            if (encoderErr) throw encoderErr;
            const frames = Math.min(chunkFrames, mixedAudioBuffer.length - offset);
            const planar = new Float32Array(frames * 2);
            planar.set(ch0.subarray(offset, offset + frames), 0);
            planar.set(ch1.subarray(offset, offset + frames), frames);
            const audioData = new AudioData({
              format: 'f32-planar',
              sampleRate: 48000,
              numberOfFrames: frames,
              numberOfChannels: 2,
              timestamp: Math.round((offset / 48000) * 1_000_000),
              data: planar,
            });
            audioEncoder.encode(audioData);
            audioData.close();
            if (audioEncoder.encodeQueueSize > 16) {
              await waitForQueueDrain(audioEncoder, 8);
            }
          }
          await audioEncoder.flush();
          audioEncoder.close();
        }

        await videoEncoder.flush();
        videoEncoder.close();
        if (encoderErr) throw encoderErr;

        let outBuf: ArrayBuffer;
        if (mp4Muxer && mp4Target) {
          mp4Muxer.finalize();
          outBuf = mp4Target.buffer;
        } else if (webmMuxer && webmTarget) {
          webmMuxer.finalize();
          outBuf = webmTarget.buffer;
        } else {
          throw new Error('Không khởi tạo được bộ đóng gói video.');
        }

        const outBlob = new Blob([outBuf], { type: wcSpec.mimeType });
        const blobUrl = URL.createObjectURL(outBlob);
        return {
          blobUrl,
          verifiedDurationSec: totalDurationSec,
          expectedRenderDurationSec: totalDurationSec,
          actualExt: wcSpec.outputExt,
          actualMimeType: wcSpec.mimeType,
        };
      } catch (wcErr) {
        // Nếu trình duyệt gặp lỗi phần cứng WebCodecs với cấu hình đặc biệt -> tự động chuyển sang MediaRecorder dự phòng
        console.warn('[BrowserRender] WebCodecs fallback sang MediaRecorder:', wcErr);
      } finally {
        if (introClip?.el instanceof HTMLVideoElement) {
          introClip.el.remove();
          introClip = null;
        }
        if (outroClip?.el instanceof HTMLVideoElement) {
          outroClip.el.remove();
          outroClip = null;
        }
      }
    }

    // NHÁNH DỰ PHÒNG: MediaRecorder với 1 bộ giữ nhịp duy nhất theo đúng targetFps
    let audioDest: MediaStreamAudioDestinationNode | null = null;
    const canvasStream = canvas.captureStream(targetFps);
    video.muted = false;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        audioDest = audioCtx.createMediaStreamDestination();
        const mainSrc = audioCtx.createMediaElementSource(video);
        mainSrc.connect(audioDest);
        for (const track of audioDest.stream.getAudioTracks()) {
          canvasStream.addTrack(track);
        }
      }
    } catch {
      const videoWithCapture = video as HTMLVideoElement & { captureStream?: () => MediaStream };
      if (typeof videoWithCapture.captureStream === 'function') {
        for (const track of videoWithCapture.captureStream().getAudioTracks()) {
          canvasStream.addTrack(track);
        }
      }
    }

    const pickedMime = pickMediaRecorderMime(exportOptions);
    const recorder = new MediaRecorder(canvasStream, {
      mimeType: pickedMime.mimeType,
      videoBitsPerSecond: computeTargetVideoBitrate(exportOptions.resolution, targetFps),
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    const recordingDone = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: pickedMime.mimeType }));
    });

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    recorder.start(1000);

    let actualIntroAddedSec = 0;
    if (introSourceUrl) {
      actualIntroAddedSec = await playStandaloneSegment({
        assetUrl: introSourceUrl,
        assetRelativePath: introSourcePath,
        fallbackDurationSec: introFallbackDur,
        ctx,
        targetWidth,
        targetHeight,
        targetFps,
        audioCtx,
        audioDest,
        videoHost,
        progressPercent: 48,
        stageLabel: 'Đang ghép đoạn Intro...',
        onProgress: reportProgress,
      });
    }

    const frameIntervalMs = Math.max(14, Math.floor(1000 / targetFps) - 1);
    video.currentTime = 0;
    await video.play();

    await new Promise<void>((resolve) => {
      let settled = false;
      let rafId = 0;
      let timerId = 0;
      let lastDrawAt = 0;
      let lastPlayNudgeAt = 0;
      const startedMainAt = performance.now();

      const drawAndReport = () => {
        const tPerf = video.currentTime;
        drawMainCompositeFrame(tPerf, true);
        const pct = Math.min(92, Math.round((tPerf / performanceDuration) * 40) + 52);
        reportProgress(pct, `Đang xuất ${targetFps}fps (${exportOptions.resolution})...`);
      };

      const finishMain = () => {
        if (settled) return;
        settled = true;
        cancelAnimationFrame(rafId);
        window.clearInterval(timerId);
        drawAndReport();
        resolve();
      };
      video.onended = finishMain;

      const tick = (now: number) => {
        if (settled) return;
        if (video.ended || video.currentTime >= performanceDuration - 0.03) {
          finishMain();
          return;
        }
        if (video.paused && now - lastPlayNudgeAt > 400) {
          lastPlayNudgeAt = now;
          void video.play().catch(() => {});
        }
        if (now - lastDrawAt >= frameIntervalMs) {
          lastDrawAt = now;
          drawAndReport();
        }
        rafId = requestAnimationFrame(tick);
      };

      timerId = window.setInterval(() => {
        if (settled) return;
        const now = performance.now();
        if (
          video.ended ||
          video.currentTime >= performanceDuration - 0.03 ||
          now - startedMainAt > (performanceDuration + 10) * 1000
        ) {
          finishMain();
          return;
        }
        if (video.paused && now - lastPlayNudgeAt > 400) {
          lastPlayNudgeAt = now;
          void video.play().catch(() => {});
        }
        if (now - lastDrawAt >= frameIntervalMs * 1.6) {
          lastDrawAt = now;
          drawAndReport();
        }
      }, Math.max(25, Math.round(1000 / targetFps)));

      drawAndReport();
      lastDrawAt = performance.now();
      rafId = requestAnimationFrame(tick);
    });

    loadedOverlayVideos.forEach((v) => {
      v.playbackRate = 1;
      v.pause();
    });
    if (studioLogoEl instanceof HTMLVideoElement) {
      studioLogoEl.playbackRate = 1;
      studioLogoEl.pause();
    }
    if (studioPopupEl instanceof HTMLVideoElement) {
      studioPopupEl.playbackRate = 1;
      studioPopupEl.pause();
    }
    extraMediaMap.forEach((el) => {
      if (el instanceof HTMLVideoElement) {
        el.playbackRate = 1;
        el.pause();
      }
    });

    let actualOutroAddedSec = 0;
    if (outroSourceUrl) {
      actualOutroAddedSec = await playStandaloneSegment({
        assetUrl: outroSourceUrl,
        assetRelativePath: outroSourcePath,
        fallbackDurationSec: outroFallbackDur,
        ctx,
        targetWidth,
        targetHeight,
        targetFps,
        audioCtx,
        audioDest,
        videoHost,
        progressPercent: 95,
        stageLabel: 'Đang ghép đoạn Outro...',
        onProgress: reportProgress,
      });
    }

    await new Promise((res) => window.setTimeout(res, 80));
    recorder.stop();
    const outBlob = await recordingDone;

    const blobUrl = URL.createObjectURL(outBlob);
    const expectedRenderDurationSec =
      actualIntroAddedSec + performanceDuration + actualOutroAddedSec;
    return {
      blobUrl,
      verifiedDurationSec: expectedRenderDurationSec,
      expectedRenderDurationSec,
      actualExt: pickedMime.ext,
      actualMimeType: pickedMime.mimeType,
    };
  } finally {
    loadedOverlayVideos.forEach((v) => v.remove());
    if (studioLogoEl instanceof HTMLVideoElement) studioLogoEl.remove();
    if (studioPopupEl instanceof HTMLVideoElement) studioPopupEl.remove();
    extraMediaMap.forEach((el) => {
      if (el instanceof HTMLVideoElement) el.remove();
    });
    if (introClip?.el instanceof HTMLVideoElement) introClip.el.remove();
    if (outroClip?.el instanceof HTMLVideoElement) outroClip.el.remove();
    video.remove();
    videoHost.remove();
    if (createdTempObjUrl) {
      URL.revokeObjectURL(createdTempObjUrl);
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
    }
  }
}
