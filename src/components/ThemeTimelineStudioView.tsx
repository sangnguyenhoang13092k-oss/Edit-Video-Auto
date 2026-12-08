import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Upload,
  Trash2,
  SlidersHorizontal,
  Layers,
  ChevronDown,
  ChevronUp,
  FolderUp,
  Plus,
  AlertTriangle,
  CheckCircle2,
  Move,
  Sparkles,
  Type,
  Film,
} from 'lucide-react';
import { StudioSubBanner } from './StudioSubBanner';
import { RegionKeyControls } from './RegionKeyControls';
import {
  AlphaKeyMode,
  AlphaRegionConfig,
  AlphaZoneItem,
  BoldWeightMode,
  CapCutTemplateProject,
  ContestantItem,
  CustomFieldMapping,
  PopupEnterAnimation,
  PopupExitAnimation,
  StudioAssetConfig,
  StudioExtraTextLayer,
  TemplateMappingConfig,
  TimelineAnchorMode,
} from '../types/studio';
import { formatClipGhepLine } from '../utils/filenameParser';
import {
  computeOverlayRenderRect,
  createChromaScratchCache,
  drawBlurredVideoBackground,
  drawExtraTextLayer,
  drawForegroundContestantFrame,
  drawStudioAssetOverlay,
  drawStudioTextPopup,
  FONT_WEIGHT_OPTIONS,
  normalizeRegionKey,
  NumericFontWeight,
  resolveLayerWindow,
  resolveNumericFontWeight,
} from '../utils/themeRenderer';

interface ThemeTimelineStudioViewProps {
  template: CapCutTemplateProject | null;
  mapping: TemplateMappingConfig;
  contestants: ContestantItem[];
  onUpdateMapping: (partial: Partial<TemplateMappingConfig>) => void;
  onUploadStudioAsset: (role: 'intro' | 'outro' | 'logo' | 'popup', file: File) => Promise<void>;
  onRemoveStudioAsset: (role: 'intro' | 'outro' | 'logo' | 'popup') => void;
  onAddExtraMediaLayer: (file: File) => Promise<void>;
  onRemoveExtraMediaLayer: (layerId: string) => void;
  onUploadTemplateFiles: (files: FileList) => void;
  onResolveMissingAssetFile: (assetId: string, file: File) => void;
  onResolveMissingAssetPath: (assetId: string, localPath: string) => void;
}

type SelectedTrack = string; // 'text' | 'popup' | 'logo' | 'intro' | 'outro' | `extra_media:${id}` | `extra_text:${id}`
type InspectorTab = 'popup_fx' | 'assets';

const SAMPLE_FALLBACK_CONTESTANT: Pick<
  ContestantItem,
  'hoTen' | 'sbd' | 'nhom' | 'bangThi' | 'extraFields'
> = {
  hoTen: 'ĐÀO NGUYÊN BẢO LONG',
  sbd: 'B068',
  nhom: 'Nhóm Không Chuyên',
  bangThi: 'Bảng B',
  extraFields: {},
};

const ASSET_ROLE_LABELS: Record<
  'intro' | 'logo' | 'popup' | 'outro',
  { title: string; desc: string }
> = {
  intro: {
    title: '1. Video / Ảnh Intro mở đầu',
    desc: 'Phát trước khi vào bài thi (.MOV, .MP4, .WebM, .PNG)',
  },
  logo: {
    title: '2. Logo / Khung viền phủ (.MOV tách nền / .PNG)',
    desc: 'Nằm đè lên video thí sinh (hỗ trợ lặp vòng & tách nền)',
  },
  popup: {
    title: '3. Đồ họa Bảng tên (.MOV tách nền / .PNG)',
    desc: 'Thanh bảng tên động chạy dưới lớp chữ Họ tên & SBD',
  },
  outro: {
    title: '4. Video / Ảnh Outro kết thúc',
    desc: 'Tự động nối ngay khi phần biểu diễn vừa hết',
  },
};

function syncStandaloneVideo(
  el: HTMLImageElement | HTMLVideoElement | null,
  relTime: number,
  isRealTime: boolean
) {
  if (!(el instanceof HTMLVideoElement) || el.readyState < 2) return;
  const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 10;
  const targetT = Math.min(Math.max(0, relTime), Math.max(0, dur - 0.04));
  const drift = targetT - el.currentTime;

  if (isRealTime) {
    el.loop = false;
    if (el.paused && targetT < dur - 0.06) {
      if (Math.abs(drift) > 0.22) {
        try {
          el.currentTime = targetT;
        } catch {
          // ignore
        }
      }
      if (el.playbackRate !== 1) el.playbackRate = 1;
      void el.play().catch(() => {});
    } else if (!el.paused) {
      if (Math.abs(drift) > 1.8) {
        try {
          el.currentTime = targetT;
        } catch {
          // ignore
        }
        if (el.playbackRate !== 1) el.playbackRate = 1;
      } else if (drift > 0.18) {
        if (el.playbackRate !== 1.08) el.playbackRate = 1.08;
      } else if (drift < -0.18) {
        if (el.playbackRate !== 0.92) el.playbackRate = 0.92;
      } else if (el.playbackRate !== 1) {
        el.playbackRate = 1;
      }
    }
  } else {
    if (el.playbackRate !== 1) el.playbackRate = 1;
    if (!el.paused) el.pause();
    if (Math.abs(el.currentTime - targetT) > 0.04) {
      try {
        el.currentTime = targetT;
      } catch {
        // ignore
      }
    }
  }
}

function pauseIfVideo(el: HTMLImageElement | HTMLVideoElement | null) {
  if (el instanceof HTMLVideoElement && !el.paused) {
    el.pause();
  }
}

export const ThemeTimelineStudioView: React.FC<ThemeTimelineStudioViewProps> = ({
  template,
  mapping,
  contestants,
  onUpdateMapping,
  onUploadStudioAsset,
  onRemoveStudioAsset,
  onAddExtraMediaLayer,
  onRemoveExtraMediaLayer,
  onUploadTemplateFiles,
  onResolveMissingAssetFile,
  onResolveMissingAssetPath,
}) => {
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(() => {
    try {
      const saved = localStorage.getItem('bebros_studio_inspector_tab_v1');
      if (saved === 'assets' || saved === 'popup_fx') return saved;
    } catch {
      // ignore
    }
    return 'popup_fx';
  });
  useEffect(() => {
    try {
      localStorage.setItem('bebros_studio_inspector_tab_v1', inspectorTab);
    } catch {
      // ignore
    }
  }, [inspectorTab]);
  const [selectedTrack, setSelectedTrack] = useState<SelectedTrack>('text');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(2.8);
  const [previewContestantId, setPreviewContestantId] = useState<string>('');
  const [showCapCutSection, setShowCapCutSection] = useState(false);
  const [decodeWarnings, setDecodeWarnings] = useState<Record<string, boolean>>({});
  const [showRegionGuides, setShowRegionGuides] = useState(true);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timelineTrackAreaRef = useRef<HTMLDivElement>(null);
  const capcutFolderRef = useRef<HTMLInputElement>(null);
  const extraMediaInputRef = useRef<HTMLInputElement>(null);

  const playheadRef = useRef(playheadSec);
  const playheadHandleRef = useRef<HTMLDivElement>(null);
  const playheadLineRef = useRef<HTMLDivElement>(null);
  const playheadReadoutRef = useRef<HTMLSpanElement>(null);

  const introMediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const outroMediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const logoMediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const popupMediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const extraMediaRefs = useRef<Map<string, HTMLVideoElement | HTMLImageElement>>(new Map());
  const sampleVideoRef = useRef<HTMLVideoElement | null>(null);
  const scratchRef = useRef<ReturnType<typeof createChromaScratchCache> | null>(null);
  const videoHostRef = useRef<HTMLDivElement>(null);

  const activeContestant = useMemo(() => {
    const found = contestants.find((c) => c.id === previewContestantId) || contestants[0];
    return found || null;
  }, [contestants, previewContestantId]);

  const sampleData = activeContestant || SAMPLE_FALLBACK_CONTESTANT;
  const theme = mapping.studioTheme;
  const popup = mapping.popupStyle;
  const extraMediaLayers = theme.extraLayers || [];
  const extraTextLayers = theme.extraTextLayers || [];

  const introDur = theme.intro?.enabled ? Math.max(0.5, theme.intro.durationSec || 3) : 0;
  const outroDur =
    theme.outro?.enabled && mapping.snapOutroAfterPerformance
      ? Math.max(0.5, theme.outro.durationSec || 4)
      : 0;
  const perfPreviewDur = useMemo(() => {
    const baseFromVideo = activeContestant?.durationSec
      ? Math.min(24, Math.max(8, activeContestant.durationSec))
      : 14;
    const neededForPopup = Math.max(
      popup.startSec + popup.durationSec + 2,
      theme.popupGraphic?.enabled
        ? theme.popupGraphic.startSec + theme.popupGraphic.overlayDurationSec + 2
        : 0
    );
    return Math.max(baseFromVideo, neededForPopup);
  }, [
    activeContestant?.durationSec,
    popup.durationSec,
    popup.startSec,
    theme.popupGraphic,
  ]);

  const totalTimelineSec = introDur + perfPreviewDur + outroDur;

  const loadMediaElement = useCallback(
    (
      asset: StudioAssetConfig | null,
      key: string,
      onAssign: (el: HTMLVideoElement | HTMLImageElement | null) => void
    ) => {
      if (!asset || !asset.enabled || !asset.assetUrl) {
        onAssign(null);
        return;
      }
      if (asset.mediaType === 'image') {
        const img = new Image();
        img.src = asset.assetUrl;
        img.onload = () => setDecodeWarnings((prev) => ({ ...prev, [key]: false }));
        img.onerror = () => setDecodeWarnings((prev) => ({ ...prev, [key]: true }));
        onAssign(img);
      } else {
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.loop = Boolean(asset.loopOverlay);
        v.style.cssText = 'width:16px;height:16px;display:block;';
        if (videoHostRef.current) videoHostRef.current.appendChild(v);
        v.src = asset.assetUrl;
        v.onloadeddata = () => setDecodeWarnings((prev) => ({ ...prev, [key]: false }));
        v.onerror = () => setDecodeWarnings((prev) => ({ ...prev, [key]: true }));
        onAssign(v);
      }
    },
    []
  );

  useEffect(() => {
    loadMediaElement(theme.intro, 'intro', (el) => {
      introMediaRef.current = el;
    });
  }, [theme.intro?.assetUrl, theme.intro?.enabled, theme.intro?.mediaType, loadMediaElement]);

  useEffect(() => {
    loadMediaElement(theme.outro, 'outro', (el) => {
      outroMediaRef.current = el;
    });
  }, [theme.outro?.assetUrl, theme.outro?.enabled, theme.outro?.mediaType, loadMediaElement]);

  useEffect(() => {
    loadMediaElement(theme.logoOverlay, 'logo', (el) => {
      logoMediaRef.current = el;
    });
  }, [
    theme.logoOverlay?.assetUrl,
    theme.logoOverlay?.enabled,
    theme.logoOverlay?.mediaType,
    loadMediaElement,
  ]);

  useEffect(() => {
    loadMediaElement(theme.popupGraphic, 'popup', (el) => {
      popupMediaRef.current = el;
    });
  }, [
    theme.popupGraphic?.assetUrl,
    theme.popupGraphic?.enabled,
    theme.popupGraphic?.mediaType,
    loadMediaElement,
  ]);

  // Nạp media cho các lớp tự động bổ sung trên timeline
  const extraLayersSig = extraMediaLayers
    .map((l) => `${l.id}:${l.enabled}:${l.assetUrl || ''}:${l.mediaType}:${l.loopOverlay}`)
    .join('|');

  useEffect(() => {
    const activeIds = new Set(extraMediaLayers.map((l) => l.id));
    for (const [id, el] of extraMediaRefs.current.entries()) {
      if (!activeIds.has(id)) {
        if (el instanceof HTMLVideoElement) el.remove();
        extraMediaRefs.current.delete(id);
      }
    }
    for (const layer of extraMediaLayers) {
      if (!layer.enabled || !layer.assetUrl) {
        const old = extraMediaRefs.current.get(layer.id);
        if (old instanceof HTMLVideoElement) old.remove();
        extraMediaRefs.current.delete(layer.id);
        continue;
      }
      const existing = extraMediaRefs.current.get(layer.id);
      const existingSrc = existing instanceof HTMLVideoElement ? existing.src : existing instanceof HTMLImageElement ? existing.src : '';
      if (existing && existingSrc === layer.assetUrl) {
        if (existing instanceof HTMLVideoElement) {
          existing.loop = Boolean(layer.loopOverlay);
        }
        continue;
      }
      loadMediaElement(layer, layer.id, (el) => {
        if (el) extraMediaRefs.current.set(layer.id, el);
        else extraMediaRefs.current.delete(layer.id);
      });
    }
  }, [extraLayersSig, extraMediaLayers, loadMediaElement]);

  useEffect(() => {
    if (!activeContestant?.previewUrl) {
      sampleVideoRef.current = null;
      return;
    }
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.style.cssText = 'width:16px;height:16px;display:block;';
    if (videoHostRef.current) videoHostRef.current.appendChild(v);
    v.src = activeContestant.previewUrl;
    sampleVideoRef.current = v;
    return () => {
      v.remove();
    };
  }, [activeContestant?.previewUrl]);

  // Hàm vẽ 1 khung hình trực tiếp lên canvas (không gây React re-render)
  const renderCanvasAtTime = useCallback(
    (sec: number, realTimeMode: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (!scratchRef.current) {
        scratchRef.current = createChromaScratchCache();
      }

      const cw = canvas.width;
      const ch = canvas.height;
      ctx.clearRect(0, 0, cw, ch);

      const drawMediaFitted = (
        el: HTMLImageElement | HTMLVideoElement | null,
        relTime: number,
        fallbackTitle: string
      ) => {
        ctx.fillStyle = '#0B1220';
        ctx.fillRect(0, 0, cw, ch);
        if (el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0) {
          const s = Math.min(cw / el.naturalWidth, ch / el.naturalHeight);
          const dw = el.naturalWidth * s;
          const dh = el.naturalHeight * s;
          ctx.drawImage(el, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
        } else if (el instanceof HTMLVideoElement && el.readyState >= 2) {
          syncStandaloneVideo(el, relTime, realTimeMode);
          const vw = el.videoWidth || cw;
          const vh = el.videoHeight || ch;
          const s = Math.min(cw / vw, ch / vh);
          const dw = vw * s;
          const dh = vh * s;
          ctx.drawImage(el, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
        } else {
          ctx.fillStyle = '#94A3B8';
          ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(fallbackTitle, cw / 2, ch / 2);
        }
      };

      const pauseOverlayVideos = () => {
        pauseIfVideo(sampleVideoRef.current);
        pauseIfVideo(logoMediaRef.current);
        pauseIfVideo(popupMediaRef.current);
        extraMediaRefs.current.forEach((el) => pauseIfVideo(el));
      };

      if (introDur > 0 && sec < introDur) {
        pauseIfVideo(outroMediaRef.current);
        pauseOverlayVideos();
        drawMediaFitted(
          introMediaRef.current,
          sec,
          `Intro: ${theme.intro?.fileName || 'Chưa giải mã trên trình duyệt'}`
        );
        return;
      }

      if (outroDur > 0 && sec >= introDur + perfPreviewDur) {
        pauseIfVideo(introMediaRef.current);
        pauseOverlayVideos();
        drawMediaFitted(
          outroMediaRef.current,
          sec - (introDur + perfPreviewDur),
          `Outro: ${theme.outro?.fileName || 'Chưa giải mã trên trình duyệt'}`
        );
        return;
      }

      pauseIfVideo(introMediaRef.current);
      pauseIfVideo(outroMediaRef.current);

      const tPerf = Math.max(0, sec - introDur);
      const sv = sampleVideoRef.current;

      if (sv && sv.readyState >= 2) {
        const svDur = Math.max(1, sv.duration || 10);
        const targetT = tPerf % svDur;
        let svDrift = targetT - sv.currentTime;
        if (svDur > 1) {
          if (svDrift > svDur / 2) svDrift -= svDur;
          else if (svDrift < -svDur / 2) svDrift += svDur;
        }
        if (realTimeMode) {
          sv.loop = true;
          if (sv.paused) {
            if (Math.abs(svDrift) > 0.25) {
              try {
                sv.currentTime = targetT;
              } catch {
                // ignore
              }
            }
            if (sv.playbackRate !== 1) sv.playbackRate = 1;
            void sv.play().catch(() => {});
          } else if (Math.abs(svDrift) > 1.8) {
            try {
              sv.currentTime = targetT;
            } catch {
              // ignore
            }
            if (sv.playbackRate !== 1) sv.playbackRate = 1;
          } else if (svDrift > 0.18) {
            if (sv.playbackRate !== 1.08) sv.playbackRate = 1.08;
          } else if (svDrift < -0.18) {
            if (sv.playbackRate !== 0.92) sv.playbackRate = 0.92;
          } else if (sv.playbackRate !== 1) {
            sv.playbackRate = 1;
          }
        } else {
          if (sv.playbackRate !== 1) sv.playbackRate = 1;
          if (!sv.paused) sv.pause();
          if (Math.abs(sv.currentTime - targetT) > 0.04) {
            try {
              sv.currentTime = targetT;
            } catch {
              // ignore
            }
          }
        }

        drawBlurredVideoBackground(ctx, sv, cw, ch, mapping, scratchRef.current);
        drawForegroundContestantFrame(ctx, sv, cw, ch, mapping, undefined, scratchRef.current);
      } else {
        const grad = ctx.createLinearGradient(0, 0, cw, ch);
        grad.addColorStop(0, '#0F172A');
        grad.addColorStop(1, '#1E293B');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, cw, ch);

        if (mapping.blurredBackgroundEnabled && (mapping.foregroundScalePct ?? 100) < 100) {
          const pct = (mapping.foregroundScalePct ?? 100) / 100;
          const fw = cw * pct;
          const fh = ch * pct;
          ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
          ctx.fillRect((cw - fw) / 2, (ch - fh) / 2, fw, fh);
        }

        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.font = '600 16px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          'Khung hình biểu diễn thí sinh (nạp video ở tab Hàng đợi để xem trực tiếp)',
          cw / 2,
          ch * 0.44
        );
      }

      const overlayOpts = {
        isRealTimePlayback: realTimeMode,
        perfDurationSec: perfPreviewDur,
      };

      if (theme.logoOverlay?.enabled) {
        drawStudioAssetOverlay(
          ctx,
          cw,
          ch,
          theme.logoOverlay,
          logoMediaRef.current,
          tPerf,
          scratchRef.current,
          overlayOpts
        );
      }

      for (const extraLayer of extraMediaLayers) {
        if (extraLayer.enabled) {
          drawStudioAssetOverlay(
            ctx,
            cw,
            ch,
            extraLayer,
            extraMediaRefs.current.get(extraLayer.id),
            tPerf,
            scratchRef.current,
            overlayOpts
          );
        }
      }

      if (theme.popupGraphic?.enabled) {
        drawStudioAssetOverlay(
          ctx,
          cw,
          ch,
          theme.popupGraphic,
          popupMediaRef.current,
          tPerf,
          scratchRef.current,
          overlayOpts
        );
      }

      drawStudioTextPopup(ctx, cw, ch, sampleData, mapping, tPerf, theme.canvasWidth, scratchRef.current);

      for (const extraTxt of extraTextLayers) {
        drawExtraTextLayer(
          ctx,
          cw,
          ch,
          sampleData,
          mapping,
          extraTxt,
          tPerf,
          perfPreviewDur,
          theme.canvasWidth,
          scratchRef.current
        );
      }

      // Vẽ khung hướng dẫn Vùng tách nền & Vùng bảo vệ chuyển động lên Canvas xem trước
      if (showRegionGuides) {
        let guideAsset: StudioAssetConfig | null = null;
        let guideEl: HTMLImageElement | HTMLVideoElement | null | undefined = null;
        if (selectedTrack === 'logo' && theme.logoOverlay?.enabled) {
          guideAsset = theme.logoOverlay;
          guideEl = logoMediaRef.current;
        } else if (selectedTrack === 'popup' && theme.popupGraphic?.enabled) {
          guideAsset = theme.popupGraphic;
          guideEl = popupMediaRef.current;
        } else if (selectedTrack.startsWith('extra_media:')) {
          const found = extraMediaLayers.find((l) => `extra_media:${l.id}` === selectedTrack);
          if (found?.enabled) {
            guideAsset = found;
            guideEl = extraMediaRefs.current.get(found.id);
          }
        }

        if (
          guideAsset &&
          (guideAsset.alphaMode === 'chroma_green' || guideAsset.alphaMode === 'luma_black')
        ) {
          const rk = normalizeRegionKey(guideAsset.regionKey);
          if (rk.mode !== 'full' || rk.zones.length > 0) {
            const natW =
              guideEl instanceof HTMLImageElement
                ? guideEl.naturalWidth || cw
                : guideEl instanceof HTMLVideoElement
                ? guideEl.videoWidth || cw
                : cw;
            const natH =
              guideEl instanceof HTMLImageElement
                ? guideEl.naturalHeight || ch
                : guideEl instanceof HTMLVideoElement
                ? guideEl.videoHeight || ch
                : ch;
            const box = computeOverlayRenderRect(cw, ch, natW, natH, guideAsset);

            ctx.save();
            ctx.strokeStyle = 'rgba(255,255,255,0.45)';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(box.dx, box.dy, box.dw, box.dh);
            ctx.setLineDash([]);

            for (const z of rk.zones) {
              const zx = box.dx + (z.xPct / 100) * box.dw;
              const zy = box.dy + (z.yPct / 100) * box.dh;
              const zw = (z.widthPct / 100) * box.dw;
              const zh = (z.heightPct / 100) * box.dh;
              const left = zx - zw / 2;
              const top = zy - zh / 2;
              const isProtect = z.kind === 'protect';
              const isSelectedZone = z.id === selectedZoneId;
              const strokeCol = isProtect ? '#EA580C' : '#0D9488';
              const fillCol = isProtect ? 'rgba(234, 88, 12, 0.14)' : 'rgba(13, 148, 136, 0.14)';

              ctx.fillStyle = fillCol;
              ctx.strokeStyle = strokeCol;
              ctx.lineWidth = isSelectedZone ? 2.5 : 1.5;
              ctx.setLineDash(isProtect ? [] : [6, 4]);

              ctx.beginPath();
              if (z.shape === 'ellipse') {
                ctx.ellipse(zx, zy, zw / 2, zh / 2, 0, 0, Math.PI * 2);
              } else {
                ctx.rect(left, top, zw, zh);
              }
              ctx.fill();
              ctx.stroke();
              ctx.setLineDash([]);

              // Tag nhãn vùng
              const tagText = isProtect ? 'Bảo vệ chuyển động' : 'Vùng tách nền';
              ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
              const tw = ctx.measureText(tagText).width + 10;
              const tagY = Math.max(4, top - 18);
              ctx.fillStyle = strokeCol;
              ctx.fillRect(left, tagY, tw, 16);
              ctx.fillStyle = '#FFFFFF';
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.fillText(tagText, left + 5, tagY + 8);

              // 4 tay nắm góc để kéo chỉnh kích thước
              const hs = isSelectedZone ? 9 : 6;
              const corners = [
                [left, top],
                [left + zw, top],
                [left, top + zh],
                [left + zw, top + zh],
              ];
              for (const [cxp, cyp] of corners) {
                ctx.fillStyle = '#FFFFFF';
                ctx.strokeStyle = strokeCol;
                ctx.lineWidth = 2;
                ctx.fillRect(cxp - hs / 2, cyp - hs / 2, hs, hs);
                ctx.strokeRect(cxp - hs / 2, cyp - hs / 2, hs, hs);
              }
            }
            ctx.restore();
          }
        }
      }
    },
    [
      introDur,
      outroDur,
      perfPreviewDur,
      theme,
      mapping,
      sampleData,
      extraMediaLayers,
      extraTextLayers,
      showRegionGuides,
      selectedTrack,
      selectedZoneId,
    ]
  );

  // Nạp sẵn trọn bộ các độ đậm font (100–900) để Canvas preview hiển thị chuẩn nét chữ ngay
  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    const targetFont = popup.fontFamily || 'Montserrat';
    const weights = [100, 200, 300, 400, 500, 600, 700, 800, 900];
    let cancelled = false;
    void Promise.allSettled(
      weights.flatMap((w) => [
        document.fonts.load(`${w} 32px "${targetFont}"`),
        document.fonts.load(`italic ${w} 32px "${targetFont}"`),
      ])
    ).then(() => {
      if (!cancelled) {
        renderCanvasAtTime(playheadRef.current, false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [popup.fontFamily, renderCanvasAtTime]);

  // Cập nhật DOM kim timeline trực tiếp để không kích hoạt React re-render 60fps
  const updatePlayheadDom = useCallback(
    (sec: number) => {
      const ratio = Math.max(0, Math.min(1, sec / Math.max(0.1, totalTimelineSec)));
      if (playheadHandleRef.current) {
        playheadHandleRef.current.style.left = `${ratio * 100}%`;
      }
      if (playheadLineRef.current) {
        playheadLineRef.current.style.left = `calc(12rem + (100% - 12rem) * ${ratio})`;
      }
      if (playheadReadoutRef.current) {
        playheadReadoutRef.current.textContent = `${sec.toFixed(1)}s / ${totalTimelineSec.toFixed(1)}s`;
      }
    },
    [totalTimelineSec]
  );

  // Vòng lặp phát mượt 60fps không làm lag UI React
  useEffect(() => {
    if (!isPlaying) {
      pauseIfVideo(introMediaRef.current);
      pauseIfVideo(outroMediaRef.current);
      pauseIfVideo(sampleVideoRef.current);
      pauseIfVideo(logoMediaRef.current);
      pauseIfVideo(popupMediaRef.current);
      extraMediaRefs.current.forEach((el) => pauseIfVideo(el));
      playheadRef.current = playheadSec;
      renderCanvasAtTime(playheadSec, false);
      updatePlayheadDom(playheadSec);
      return;
    }

    let last = performance.now();
    let lastRenderAt = 0;
    let raf = 0;

    const step = (now: number) => {
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;

      let next = playheadRef.current + dt;
      if (next >= totalTimelineSec) {
        next = 0;
      }
      playheadRef.current = next;

      if (now - lastRenderAt >= 30) {
        lastRenderAt = now;
        renderCanvasAtTime(next, true);
        updatePlayheadDom(next);
      }
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      setPlayheadSec(Math.round(playheadRef.current * 10) / 10);
    };
  }, [isPlaying, totalTimelineSec, renderCanvasAtTime, updatePlayheadDom]);

  // Khi tạm dừng mà người dùng chỉnh slider / thông số -> vẽ lại ngay
  useEffect(() => {
    if (!isPlaying) {
      playheadRef.current = playheadSec;
      renderCanvasAtTime(playheadSec, false);
      updatePlayheadDom(playheadSec);
    }
  }, [isPlaying, playheadSec, renderCanvasAtTime, updatePlayheadDom, decodeWarnings]);

  const updateStudioAsset = (
    role: 'intro' | 'outro' | 'logo' | 'popup',
    partial: Partial<StudioAssetConfig>
  ) => {
    const key =
      role === 'intro'
        ? 'intro'
        : role === 'outro'
        ? 'outro'
        : role === 'logo'
        ? 'logoOverlay'
        : 'popupGraphic';
    const current = mapping.studioTheme[key];
    if (!current) return;
    onUpdateMapping({
      studioTheme: {
        ...mapping.studioTheme,
        [key]: { ...current, ...partial },
      },
    });
  };

  const updateExtraMediaLayer = (layerId: string, partial: Partial<StudioAssetConfig>) => {
    onUpdateMapping({
      studioTheme: {
        ...mapping.studioTheme,
        extraLayers: extraMediaLayers.map((l) => (l.id === layerId ? { ...l, ...partial } : l)),
      },
    });
  };

  const updateExtraTextLayer = (layerId: string, partial: Partial<StudioExtraTextLayer>) => {
    onUpdateMapping({
      studioTheme: {
        ...mapping.studioTheme,
        extraTextLayers: extraTextLayers.map((l) => (l.id === layerId ? { ...l, ...partial } : l)),
      },
    });
  };

  const handleAddAutoTextLayer = () => {
    const idx = extraTextLayers.length + 1;
    const newLayer: StudioExtraTextLayer = {
      id: `extra-txt-${Date.now()}`,
      kind: 'text',
      label: `Lớp chữ tự động ${idx}`,
      enabled: true,
      template: '{hoTen} · SBD {sbd}',
      anchorMode: 'start',
      isContinuousSpan: false,
      startSec: 1,
      durationSec: 5,
      xPct: 50,
      yPct: 12,
      fontFamily: popup.fontFamily || 'Montserrat',
      fontSize: 24,
      boldWeight: 700,
      italic: false,
      textColor: '#FFFFFF',
      backgroundColor: 'rgba(15, 23, 42, 0.72)',
      showBackgroundBox: true,
      textShadowEnabled: true,
      textAlign: 'center',
      enterAnimation: 'fade',
      exitAnimation: 'fade',
      enterDurationSec: 0.35,
      exitDurationSec: 0.35,
    };
    onUpdateMapping({
      studioTheme: {
        ...mapping.studioTheme,
        extraTextLayers: [...extraTextLayers, newLayer],
      },
    });
    setSelectedTrack(`extra_text:${newLayer.id}`);
    setInspectorTab('popup_fx');
  };

  const handleRemoveExtraTextLayer = (layerId: string) => {
    onUpdateMapping({
      studioTheme: {
        ...mapping.studioTheme,
        extraTextLayers: extraTextLayers.filter((l) => l.id !== layerId),
      },
    });
    if (selectedTrack === `extra_text:${layerId}`) {
      setSelectedTrack('text');
    }
  };

  const updatePopupStyle = (partial: Partial<TemplateMappingConfig['popupStyle']>) => {
    const nextPopup = { ...mapping.popupStyle, ...partial };
    if (partial.topBoldWeight !== undefined) {
      const w = resolveNumericFontWeight(true, partial.topBoldWeight);
      nextPopup.topBoldWeight = w;
      nextPopup.topBold = w >= 600;
    } else if (partial.topBold !== undefined) {
      nextPopup.topBoldWeight = partial.topBold ? 700 : 400;
    }
    if (partial.bottomBoldWeight !== undefined) {
      const w = resolveNumericFontWeight(false, partial.bottomBoldWeight);
      nextPopup.bottomBoldWeight = w;
      nextPopup.bottomBold = w >= 600;
    } else if (partial.bottomBold !== undefined) {
      nextPopup.bottomBoldWeight = partial.bottomBold ? 700 : 400;
    }
    onUpdateMapping({ popupStyle: nextPopup });
  };

  const selectedExtraMedia = selectedTrack.startsWith('extra_media:')
    ? extraMediaLayers.find((l) => `extra_media:${l.id}` === selectedTrack) || null
    : null;
  const selectedExtraText = selectedTrack.startsWith('extra_text:')
    ? extraTextLayers.find((l) => `extra_text:${l.id}` === selectedTrack) || null
    : null;

  // Kéo vị trí đối tượng hoặc kéo/đổi kích thước vùng tách nền trực tiếp trên Canvas xem trước
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    const toCanvasCoords = (clientX: number, clientY: number) => ({
      px: ((clientX - rect.left) / rect.width) * canvas.width,
      py: ((clientY - rect.top) / rect.height) * canvas.height,
    });

    // Kiểm tra xem người dùng có đang bấm vào Vùng tách nền / Vùng bảo vệ của lớp đang chọn hay không
    let activeAsset: StudioAssetConfig | null = null;
    let activeEl: HTMLImageElement | HTMLVideoElement | null | undefined = null;
    let applyRegionUpdate: ((rk: AlphaRegionConfig) => void) | null = null;

    if (selectedExtraMedia && selectedExtraMedia.enabled) {
      activeAsset = selectedExtraMedia;
      activeEl = extraMediaRefs.current.get(selectedExtraMedia.id);
      applyRegionUpdate = (nextRk) =>
        updateExtraMediaLayer(selectedExtraMedia.id, { regionKey: nextRk });
    } else if (selectedTrack === 'logo' && theme.logoOverlay?.enabled) {
      activeAsset = theme.logoOverlay;
      activeEl = logoMediaRef.current;
      applyRegionUpdate = (nextRk) => updateStudioAsset('logo', { regionKey: nextRk });
    } else if (selectedTrack === 'popup' && theme.popupGraphic?.enabled) {
      activeAsset = theme.popupGraphic;
      activeEl = popupMediaRef.current;
      applyRegionUpdate = (nextRk) => updateStudioAsset('popup', { regionKey: nextRk });
    }

    if (
      showRegionGuides &&
      activeAsset &&
      applyRegionUpdate &&
      (activeAsset.alphaMode === 'chroma_green' || activeAsset.alphaMode === 'luma_black')
    ) {
      const rk = normalizeRegionKey(activeAsset.regionKey);
      if ((rk.mode !== 'full' || rk.zones.length > 0) && rk.zones.length > 0) {
        const cw = canvas.width;
        const ch = canvas.height;
        const natW =
          activeEl instanceof HTMLImageElement
            ? activeEl.naturalWidth || cw
            : activeEl instanceof HTMLVideoElement
            ? activeEl.videoWidth || cw
            : cw;
        const natH =
          activeEl instanceof HTMLImageElement
            ? activeEl.naturalHeight || ch
            : activeEl instanceof HTMLVideoElement
            ? activeEl.videoHeight || ch
            : ch;
        const box = computeOverlayRenderRect(cw, ch, natW, natH, activeAsset);
        const { px, py } = toCanvasCoords(e.clientX, e.clientY);

        // Ưu tiên kiểm tra tay nắm góc trước
        type HandleType = 'nw' | 'ne' | 'sw' | 'se' | 'move';
        let hitZone: AlphaZoneItem | null = null;
        let hitHandle: HandleType = 'move';

        const orderedZones = [
          ...rk.zones.filter((z) => z.id === selectedZoneId),
          ...rk.zones.filter((z) => z.id !== selectedZoneId).reverse(),
        ];

        for (const z of orderedZones) {
          const zx = box.dx + (z.xPct / 100) * box.dw;
          const zy = box.dy + (z.yPct / 100) * box.dh;
          const zw = (z.widthPct / 100) * box.dw;
          const zh = (z.heightPct / 100) * box.dh;
          const left = zx - zw / 2;
          const right = zx + zw / 2;
          const top = zy - zh / 2;
          const bottom = zy + zh / 2;

          const cornerPairs: Array<[HandleType, number, number]> = [
            ['nw', left, top],
            ['ne', right, top],
            ['sw', left, bottom],
            ['se', right, bottom],
          ];
          for (const [hType, cxp, cyp] of cornerPairs) {
            if (Math.hypot(px - cxp, py - cyp) <= 14) {
              hitZone = z;
              hitHandle = hType;
              break;
            }
          }
          if (hitZone) break;
        }

        if (!hitZone) {
          for (const z of orderedZones) {
            const zx = box.dx + (z.xPct / 100) * box.dw;
            const zy = box.dy + (z.yPct / 100) * box.dh;
            const zw = (z.widthPct / 100) * box.dw;
            const zh = (z.heightPct / 100) * box.dh;
            if (
              px >= zx - zw / 2 &&
              px <= zx + zw / 2 &&
              py >= zy - zh / 2 &&
              py <= zy + zh / 2
            ) {
              hitZone = z;
              hitHandle = 'move';
              break;
            }
          }
        }

        if (hitZone) {
          const zoneSnapshot = { ...hitZone };
          const startPx = px;
          const startPy = py;
          setSelectedZoneId(hitZone.id);

          const onMoveZone = (ev: PointerEvent) => {
            const cur = toCanvasCoords(ev.clientX, ev.clientY);
            const dxPct = ((cur.px - startPx) / Math.max(10, box.dw)) * 100;
            const dyPct = ((cur.py - startPy) / Math.max(10, box.dh)) * 100;

            let nextX = zoneSnapshot.xPct;
            let nextY = zoneSnapshot.yPct;
            let nextW = zoneSnapshot.widthPct;
            let nextH = zoneSnapshot.heightPct;

            if (hitHandle === 'move') {
              nextX = Math.max(0, Math.min(100, zoneSnapshot.xPct + dxPct));
              nextY = Math.max(0, Math.min(100, zoneSnapshot.yPct + dyPct));
            } else {
              const oldLeft = zoneSnapshot.xPct - zoneSnapshot.widthPct / 2;
              const oldRight = zoneSnapshot.xPct + zoneSnapshot.widthPct / 2;
              const oldTop = zoneSnapshot.yPct - zoneSnapshot.heightPct / 2;
              const oldBottom = zoneSnapshot.yPct + zoneSnapshot.heightPct / 2;

              let newLeft = oldLeft;
              let newRight = oldRight;
              let newTop = oldTop;
              let newBottom = oldBottom;

              if (hitHandle === 'nw' || hitHandle === 'sw') {
                newLeft = Math.max(0, Math.min(oldRight - 6, oldLeft + dxPct));
              } else {
                newRight = Math.min(100, Math.max(oldLeft + 6, oldRight + dxPct));
              }
              if (hitHandle === 'nw' || hitHandle === 'ne') {
                newTop = Math.max(0, Math.min(oldBottom - 6, oldTop + dyPct));
              } else {
                newBottom = Math.min(100, Math.max(oldTop + 6, oldBottom + dyPct));
              }

              nextW = Math.max(6, Math.min(100, newRight - newLeft));
              nextH = Math.max(6, Math.min(100, newBottom - newTop));
              nextX = (newLeft + newRight) / 2;
              nextY = (newTop + newBottom) / 2;
            }

            applyRegionUpdate!({
              ...rk,
              zones: rk.zones.map((z) =>
                z.id === zoneSnapshot.id
                  ? {
                      ...z,
                      xPct: Math.round(nextX * 10) / 10,
                      yPct: Math.round(nextY * 10) / 10,
                      widthPct: Math.round(nextW * 10) / 10,
                      heightPct: Math.round(nextH * 10) / 10,
                    }
                  : z
              ),
            });
          };

          const onUpZone = () => {
            window.removeEventListener('pointermove', onMoveZone);
            window.removeEventListener('pointerup', onUpZone);
          };
          window.addEventListener('pointermove', onMoveZone);
          window.addEventListener('pointerup', onUpZone);
          return;
        }
      }
    }

    const applyPosition = (clientX: number, clientY: number) => {
      const xPct = Math.round(Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100)));
      const yPct = Math.round(Math.max(5, Math.min(95, ((clientY - rect.top) / rect.height) * 100)));
      if (selectedExtraMedia) {
        updateExtraMediaLayer(selectedExtraMedia.id, { xPct, yPct });
      } else if (selectedExtraText) {
        updateExtraTextLayer(selectedExtraText.id, { xPct, yPct });
      } else if (selectedTrack === 'logo' && theme.logoOverlay?.enabled) {
        updateStudioAsset('logo', { xPct, yPct });
      } else if (selectedTrack === 'popup' && theme.popupGraphic?.enabled) {
        updateStudioAsset('popup', { xPct, yPct });
      } else {
        updatePopupStyle({ xPct, yPct, positionLabel: 'Tùy chỉnh trên khung hình' });
      }
    };

    applyPosition(e.clientX, e.clientY);

    const onMove = (ev: PointerEvent) => applyPosition(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Kéo thả hoặc đổi kích thước thanh trên Timeline
  const startTimelineBarDrag = (
    e: React.PointerEvent,
    mode: 'move' | 'resize_left' | 'resize_right',
    initialStart: number,
    initialDuration: number,
    onApply: (nextStart: number, nextDuration: number) => void
  ) => {
    e.stopPropagation();
    const container = timelineTrackAreaRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const startClientX = e.clientX;
    const minDur = 0.5;

    const onMove = (ev: PointerEvent) => {
      const dxSec = ((ev.clientX - startClientX) / rect.width) * totalTimelineSec;
      const snap = (v: number) => Math.round(v * 10) / 10;

      if (mode === 'move') {
        const nextStart = Math.max(0, Math.min(perfPreviewDur - initialDuration, snap(initialStart + dxSec)));
        onApply(nextStart, initialDuration);
      } else if (mode === 'resize_left') {
        const maxShift = initialDuration - minDur;
        const clampedDx = Math.max(-initialStart, Math.min(maxShift, dxSec));
        const nextStart = snap(initialStart + clampedDx);
        const nextDur = Math.max(minDur, snap(initialDuration - clampedDx));
        onApply(nextStart, nextDur);
      } else {
        const nextDur = Math.max(minDur, Math.min(perfPreviewDur - initialStart, snap(initialDuration + dxSec)));
        onApply(initialStart, nextDur);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = timelineTrackAreaRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const updateScrub = (clientX: number) => {
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const next = Math.round(ratio * totalTimelineSec * 10) / 10;
      playheadRef.current = next;
      setPlayheadSec(next);
    };
    setIsPlaying(false);
    updateScrub(e.clientX);
    const onMove = (ev: PointerEvent) => updateScrub(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const pctLeft = (sec: number) => `${Math.max(0, Math.min(100, (sec / totalTimelineSec) * 100))}%`;
  const pctWidth = (dur: number) => `${Math.max(2, Math.min(100, (dur / totalTimelineSec) * 100))}%`;

  const applyPositionPreset = (label: string) => {
    if (label === 'Góc dưới trái') updatePopupStyle({ positionLabel: label, xPct: 6, yPct: 84, textAlign: 'left' });
    else if (label === 'Giữa dưới') updatePopupStyle({ positionLabel: label, xPct: 50, yPct: 84, textAlign: 'center' });
    else if (label === 'Góc dưới phải') updatePopupStyle({ positionLabel: label, xPct: 94, yPct: 84, textAlign: 'right' });
    else if (label === 'Góc trên trái') updatePopupStyle({ positionLabel: label, xPct: 6, yPct: 14, textAlign: 'left' });
    else if (label === 'Giữa trên') updatePopupStyle({ positionLabel: label, xPct: 50, yPct: 14, textAlign: 'center' });
  };

  const previewTop = formatClipGhepLine(mapping.topLineTemplate, sampleData, mapping);
  const previewBottom = formatClipGhepLine(mapping.bottomLineTemplate, sampleData, mapping);

  const topWeight = resolveNumericFontWeight(popup.topBold !== false, popup.topBoldWeight);
  const botWeight = resolveNumericFontWeight(Boolean(popup.bottomBold), popup.bottomBoldWeight);

  const rulerTicks = useMemo(() => {
    const step = totalTimelineSec > 24 ? 4 : totalTimelineSec > 12 ? 2 : 1;
    const ticks: number[] = [];
    for (let s = 0; s <= Math.floor(totalTimelineSec); s += step) {
      ticks.push(s);
    }
    return ticks;
  }, [totalTimelineSec]);

  const isPortrait = theme.canvasHeight > theme.canvasWidth;

  const handleAddCustomField = () => {
    const idx = mapping.customFields.length + 1;
    const newField: CustomFieldMapping = {
      id: `cf-${Date.now()}`,
      key: `truong_${idx}`,
      label: `Trường bổ sung ${idx}`,
      defaultValue: '',
      targetTextNodeId: '',
    };
    onUpdateMapping({ customFields: [...mapping.customFields, newField] });
  };

  const selectedLabel = selectedExtraMedia
    ? selectedExtraMedia.label || selectedExtraMedia.fileName
    : selectedExtraText
    ? selectedExtraText.label
    : selectedTrack === 'logo'
    ? 'Logo / Khung phủ'
    : selectedTrack === 'popup'
    ? 'Đồ họa Popup'
    : 'Chữ bảng tên';

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      <div
        ref={videoHostRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-9999px',
          top: 0,
          width: '16px',
          height: '16px',
          opacity: 0.001,
          pointerEvents: 'none',
          overflow: 'hidden',
          zIndex: -1,
        }}
      />
      {/* Secondary Studio Banner */}
      <StudioSubBanner
        kicker="Studio Bố Cục & Timeline"
        title="Thiết kế giao diện & Timeline trực quan"
        description="Thêm trực tiếp video .MOV tách nền / .PNG cho Intro, Logo, Bảng tên, Outro, chỉnh nền mờ và thêm lớp tự động ngay trên timeline."
        metaText={`Khung hình đang chọn: ${theme.canvasWidth}×${theme.canvasHeight} (${isPortrait ? 'Dọc 9:16' : 'Ngang 16:9'})`}
        tone="orange"
        actions={
          <div className="flex items-center gap-1 p-1 bg-slate-800/90 border border-slate-700 rounded-lg">
            <button
              type="button"
              onClick={() =>
                onUpdateMapping({
                  studioTheme: { ...theme, canvasWidth: 1280, canvasHeight: 720 },
                })
              }
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                !isPortrait ? 'bg-orange-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              Ngang 16:9 (1280×720)
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateMapping({
                  studioTheme: { ...theme, canvasWidth: 720, canvasHeight: 1280 },
                })
              }
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                isPortrait ? 'bg-orange-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              Dọc 9:16 (720×1280)
            </button>
          </div>
        }
      />

      {/* Main Stage: Preview Canvas + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Interactive Canvas Preview */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Move className="w-3.5 h-3.5 text-orange-700 shrink-0" />
              <span>
                Bấm hoặc kéo trên khung hình để đặt vị trí:{' '}
                <strong className="text-slate-900">{selectedLabel}</strong>
              </span>
            </div>

            {contestants.length > 0 && (
              <select
                aria-label="Chọn thí sinh xem thử"
                value={activeContestant?.id || ''}
                onChange={(e) => setPreviewContestantId(e.target.value)}
                className="px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md max-w-[210px] truncate"
              >
                {contestants.slice(0, 30).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.hoTen} ({c.sbd})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="bg-slate-950 rounded-lg overflow-hidden border border-slate-200 flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={isPortrait ? 540 : 960}
              height={isPortrait ? 960 : 540}
              onPointerDown={handleCanvasPointerDown}
              className={`cursor-crosshair block ${
                isPortrait ? 'h-[390px] w-auto' : 'w-full h-auto max-h-[390px]'
              }`}
            />
          </div>

          {/* Transport controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors whitespace-nowrap"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Tạm dừng' : 'Phát xem thử'}
              </button>
              <span
                ref={playheadReadoutRef}
                className="text-xs font-mono text-slate-700 tabular-nums"
              >
                {playheadSec.toFixed(1)}s / {totalTimelineSec.toFixed(1)}s
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              {introDur > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setPlayheadSec(0.2);
                  }}
                  className="px-2.5 py-1 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                >
                  Đầu Intro
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setPlayheadSec(introDur + popup.startSec + Math.min(1, popup.durationSec * 0.4));
                }}
                className="px-2.5 py-1 text-orange-700 bg-orange-50 hover:bg-orange-100 font-medium rounded-md whitespace-nowrap"
              >
                Lúc hiện Bảng tên
              </button>
              {outroDur > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setPlayheadSec(introDur + perfPreviewDur + 0.2);
                  }}
                  className="px-2.5 py-1 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                >
                  Đầu Outro
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Right: Tabbed Inspector */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => setInspectorTab('popup_fx')}
              className={`py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                inspectorTab === 'popup_fx'
                  ? 'border-orange-600 text-orange-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Bảng tên, Nền mờ & Chữ
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('assets')}
              className={`py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                inspectorTab === 'assets'
                  ? 'border-orange-600 text-orange-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Kho .MOV / Lớp thêm ({4 + extraMediaLayers.length})
            </button>
          </div>

          <div className="p-4 max-h-[470px] overflow-y-auto space-y-4">
            {inspectorTab === 'popup_fx' ? (
              selectedExtraText ? (
                /* Trình chỉnh sửa Lớp Chữ Tự Động đang chọn */
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Đang chỉnh: {selectedExtraText.label}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Lớp chữ tự động bổ sung trên timeline
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedTrack('text')}
                        className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded"
                      >
                        Về bảng tên chính
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveExtraTextLayer(selectedExtraText.id)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                        title="Xóa lớp chữ này"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Tên lớp
                      </label>
                      <input
                        type="text"
                        value={selectedExtraText.label}
                        onChange={(e) =>
                          updateExtraTextLayer(selectedExtraText.id, { label: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Chế độ tự động timeline
                      </label>
                      <select
                        value={selectedExtraText.isContinuousSpan ? 'full' : selectedExtraText.anchorMode}
                        onChange={(e) => {
                          const mode = e.target.value as TimelineAnchorMode;
                          updateExtraTextLayer(selectedExtraText.id, {
                            anchorMode: mode,
                            isContinuousSpan: mode === 'full',
                          });
                        }}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value="start">Từ đầu phần thi</option>
                        <option value="end">Tự động neo cuối bài (trước Outro)</option>
                        <option value="full">Chạy suốt phần thi</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Nội dung chữ (hỗ trợ {'{hoTen}'}, {'{sbd}'}, {'{nhom}'}, {'{bangThi}'})
                    </label>
                    <input
                      type="text"
                      value={selectedExtraText.template}
                      onChange={(e) =>
                        updateExtraTextLayer(selectedExtraText.id, { template: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md"
                    />
                  </div>

                  {!selectedExtraText.isContinuousSpan && selectedExtraText.anchorMode !== 'full' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {selectedExtraText.anchorMode === 'end'
                            ? 'Cách cuối bài (giây)'
                            : 'Bắt đầu (giây)'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={selectedExtraText.startSec}
                          onChange={(e) =>
                            updateExtraTextLayer(selectedExtraText.id, {
                              startSec: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Thời lượng (giây)
                        </label>
                        <input
                          type="number"
                          min={0.5}
                          step={0.1}
                          value={selectedExtraText.durationSec}
                          onChange={(e) =>
                            updateExtraTextLayer(selectedExtraText.id, {
                              durationSec: Math.max(0.5, Number(e.target.value) || 3),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Phông</label>
                      <select
                        value={selectedExtraText.fontFamily}
                        onChange={(e) =>
                          updateExtraTextLayer(selectedExtraText.id, { fontFamily: e.target.value })
                        }
                        className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                      >
                        <option value="Montserrat">Montserrat (Trọn bộ 100–900)</option>
                        <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                        <option value="Oswald">Oswald</option>
                        <option value="Arial">Arial</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Cỡ chữ</label>
                      <input
                        type="number"
                        min={12}
                        max={84}
                        value={selectedExtraText.fontSize}
                        onChange={(e) =>
                          updateExtraTextLayer(selectedExtraText.id, {
                            fontSize: Number(e.target.value) || 24,
                          })
                        }
                        className="w-full px-2 py-1 text-xs font-mono border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Màu chữ</label>
                      <input
                        type="color"
                        value={selectedExtraText.textColor}
                        onChange={(e) =>
                          updateExtraTextLayer(selectedExtraText.id, { textColor: e.target.value })
                        }
                        className="w-full h-7 p-0.5 border border-slate-200 rounded cursor-pointer"
                      />
                    </div>
                  </div>

                  {(() => {
                    const extraW = resolveNumericFontWeight(true, selectedExtraText.boldWeight);
                    return (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md">
                        <span className="text-[11px] font-medium text-slate-700 whitespace-nowrap">
                          Độ đậm font
                        </span>
                        <div className="flex items-center gap-1.5 flex-1 justify-end">
                          <select
                            value={extraW}
                            onChange={(e) =>
                              updateExtraTextLayer(selectedExtraText.id, {
                                boldWeight: Number(e.target.value) as NumericFontWeight,
                              })
                            }
                            className="px-2 py-1 text-[11px] bg-white border border-slate-300 rounded max-w-[165px]"
                          >
                            {FONT_WEIGHT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              updateExtraTextLayer(selectedExtraText.id, {
                                boldWeight: extraW >= 700 ? 400 : 700,
                              })
                            }
                            title="Bật/tắt Bold (700)"
                            className={`w-7 h-6 text-xs font-bold rounded border shrink-0 ${
                              extraW >= 700
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateExtraTextLayer(selectedExtraText.id, {
                                italic: !selectedExtraText.italic,
                              })
                            }
                            title="In nghiêng"
                            className={`w-7 h-6 text-xs font-serif italic rounded border shrink-0 ${
                              selectedExtraText.italic
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            I
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedExtraText.enabled}
                        onChange={(e) =>
                          updateExtraTextLayer(selectedExtraText.id, { enabled: e.target.checked })
                        }
                        className="h-3.5 w-3.5 rounded text-orange-700"
                      />
                      Hiển thị lớp này
                    </label>
                    <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedExtraText.showBackgroundBox}
                        onChange={(e) =>
                          updateExtraTextLayer(selectedExtraText.id, {
                            showBackgroundBox: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded text-orange-700"
                      />
                      Hộp nền sau chữ
                    </label>
                  </div>
                </div>
              ) : (
                <>
                  {/* Thời gian & Hiệu ứng bảng tên chính */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Bắt đầu hiện tên (giây)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={0.1}
                        value={popup.startSec}
                        onChange={(e) =>
                          updatePopupStyle({ startSec: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:border-orange-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Thời lượng hiện (giây)
                      </label>
                      <input
                        type="number"
                        min={0.5}
                        step={0.1}
                        value={popup.durationSec}
                        onChange={(e) =>
                          updatePopupStyle({ durationSec: Math.max(0.5, Number(e.target.value) || 5) })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:border-orange-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Hiệu ứng xuất hiện (Vào)
                      </label>
                      <select
                        value={popup.enterAnimation}
                        onChange={(e) =>
                          updatePopupStyle({ enterAnimation: e.target.value as PopupEnterAnimation })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value="fade">Mờ dần (Fade In)</option>
                        <option value="slide_up">Trượt từ dưới lên</option>
                        <option value="slide_left">Trượt từ trái sang</option>
                        <option value="slide_right">Trượt từ phải sang</option>
                        <option value="zoom_in">Phóng nhẹ vào</option>
                        <option value="none">Hiện ngay</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Tốc độ vào (giây)
                      </label>
                      <input
                        type="number"
                        min={0.1}
                        max={2}
                        step={0.05}
                        value={popup.enterDurationSec}
                        onChange={(e) =>
                          updatePopupStyle({
                            enterDurationSec: Math.max(0.1, Number(e.target.value) || 0.4),
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Hiệu ứng biến mất (Ra)
                      </label>
                      <select
                        value={popup.exitAnimation}
                        onChange={(e) =>
                          updatePopupStyle({ exitAnimation: e.target.value as PopupExitAnimation })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value="fade">Mờ dần (Fade Out)</option>
                        <option value="slide_down">Trượt xuống</option>
                        <option value="slide_left">Trượt về trái</option>
                        <option value="zoom_out">Thu nhẹ lại</option>
                        <option value="none">Ẩn ngay</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Tốc độ ra (giây)
                      </label>
                      <input
                        type="number"
                        min={0.1}
                        max={2}
                        step={0.05}
                        value={popup.exitDurationSec}
                        onChange={(e) =>
                          updatePopupStyle({
                            exitDurationSec: Math.max(0.1, Number(e.target.value) || 0.3),
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                      />
                    </div>
                  </div>

                  {/* Nội dung 2 dòng chữ */}
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Dòng trên (Họ tên)
                      </label>
                      <input
                        type="text"
                        value={mapping.topLineTemplate}
                        onChange={(e) => onUpdateMapping({ topLineTemplate: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Dòng dưới (SBD · Nhóm · Bảng thi)
                      </label>
                      <input
                        type="text"
                        value={mapping.bottomLineTemplate}
                        onChange={(e) => onUpdateMapping({ bottomLineTemplate: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="p-2 bg-slate-50 border border-slate-200 rounded-md text-[11px]">
                      <div
                        style={{
                          fontFamily: popup.fontFamily || 'Montserrat',
                          fontWeight: topWeight,
                        }}
                        className={`text-slate-900 ${popup.topItalic ? 'italic' : ''}`}
                      >
                        {previewTop}
                      </div>
                      <div
                        style={{
                          fontFamily: popup.fontFamily || 'Montserrat',
                          fontWeight: botWeight,
                        }}
                        className={`text-slate-600 ${popup.bottomItalic ? 'italic' : ''}`}
                      >
                        {previewBottom}
                      </div>
                    </div>
                  </div>

                  {/* Kiểu chữ, màu, độ đậm font & vị trí */}
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Vị trí nhanh
                        </label>
                        <select
                          value={popup.positionLabel}
                          onChange={(e) => applyPositionPreset(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                        >
                          <option value="Góc dưới trái">Góc dưới trái</option>
                          <option value="Giữa dưới">Giữa dưới</option>
                          <option value="Góc dưới phải">Góc dưới phải</option>
                          <option value="Góc trên trái">Góc trên trái</option>
                          <option value="Giữa trên">Giữa trên</option>
                          <option value="Tùy chỉnh trên khung hình">Tùy chỉnh</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Căn lề chữ
                        </label>
                        <select
                          value={popup.textAlign}
                          onChange={(e) =>
                            updatePopupStyle({ textAlign: e.target.value as 'left' | 'center' | 'right' })
                          }
                          className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                        >
                          <option value="left">Trái</option>
                          <option value="center">Giữa</option>
                          <option value="right">Phải</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Phông chữ
                        </label>
                        <select
                          value={popup.fontFamily}
                          onChange={(e) => updatePopupStyle({ fontFamily: e.target.value })}
                          className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                        >
                          <option value="Montserrat">Montserrat (Trọn bộ 100–900)</option>
                          <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                          <option value="Oswald">Oswald</option>
                          <option value="Arial">Arial</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Cỡ trên</label>
                        <input
                          type="number"
                          min={14}
                          max={84}
                          value={popup.fontSize}
                          onChange={(e) => updatePopupStyle({ fontSize: Number(e.target.value) || 34 })}
                          className="w-full px-2 py-1 text-xs font-mono tabular-nums border border-slate-200 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Cỡ dưới</label>
                        <input
                          type="number"
                          min={10}
                          max={64}
                          value={popup.subFontSize}
                          onChange={(e) =>
                            updatePopupStyle({ subFontSize: Number(e.target.value) || 21 })
                          }
                          className="w-full px-2 py-1 text-xs font-mono tabular-nums border border-slate-200 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Màu trên</label>
                        <input
                          type="color"
                          value={popup.textColor}
                          onChange={(e) => updatePopupStyle({ textColor: e.target.value })}
                          className="w-full h-7 p-0.5 border border-slate-200 rounded cursor-pointer"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Màu dưới</label>
                        <input
                          type="color"
                          value={popup.subTextColor}
                          onChange={(e) => updatePopupStyle({ subTextColor: e.target.value })}
                          className="w-full h-7 p-0.5 border border-slate-200 rounded cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Trọn bộ độ đậm font chuẩn (100 Thin → 900 Black), In đậm (B) & In nghiêng (I) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md">
                        <span className="text-[11px] font-medium text-slate-700 whitespace-nowrap">
                          Dòng trên
                        </span>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={topWeight}
                            onChange={(e) =>
                              updatePopupStyle({
                                topBoldWeight: Number(e.target.value) as NumericFontWeight,
                              })
                            }
                            aria-label="Độ đậm font dòng trên"
                            className="px-2 py-1 text-[11px] bg-white border border-slate-300 rounded max-w-[165px]"
                          >
                            {FONT_WEIGHT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              updatePopupStyle({
                                topBoldWeight: topWeight >= 700 ? 400 : 700,
                              })
                            }
                            title="In đậm chuẩn Bold (700)"
                            aria-pressed={topWeight >= 700}
                            className={`w-6 h-6 text-xs font-bold rounded border transition-colors ${
                              topWeight >= 700
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={() => updatePopupStyle({ topItalic: !popup.topItalic })}
                            title="In nghiêng dòng trên"
                            aria-pressed={Boolean(popup.topItalic)}
                            className={`w-6 h-6 text-xs font-serif italic rounded border transition-colors ${
                              popup.topItalic
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            I
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md">
                        <span className="text-[11px] font-medium text-slate-700 whitespace-nowrap">
                          Dòng dưới
                        </span>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={botWeight}
                            onChange={(e) =>
                              updatePopupStyle({
                                bottomBoldWeight: Number(e.target.value) as NumericFontWeight,
                              })
                            }
                            aria-label="Độ đậm font dòng dưới"
                            className="px-2 py-1 text-[11px] bg-white border border-slate-300 rounded max-w-[165px]"
                          >
                            {FONT_WEIGHT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              updatePopupStyle({
                                bottomBoldWeight: botWeight >= 700 ? 400 : 700,
                              })
                            }
                            title="In đậm chuẩn Bold (700)"
                            aria-pressed={botWeight >= 700}
                            className={`w-6 h-6 text-xs font-bold rounded border transition-colors ${
                              botWeight >= 700
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={() => updatePopupStyle({ bottomItalic: !popup.bottomItalic })}
                            title="In nghiêng dòng dưới"
                            aria-pressed={Boolean(popup.bottomItalic)}
                            className={`w-6 h-6 text-xs font-serif italic rounded border transition-colors ${
                              popup.bottomItalic
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            I
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={popup.textShadowEnabled !== false}
                          onChange={(e) => updatePopupStyle({ textShadowEnabled: e.target.checked })}
                          className="h-4 w-4 rounded border-slate-300 text-orange-700"
                        />
                        Bóng đổ chữ (Drop shadow)
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={popup.showBackgroundBox}
                          onChange={(e) => updatePopupStyle({ showBackgroundBox: e.target.checked })}
                          className="h-4 w-4 rounded border-slate-300 text-orange-700"
                        />
                        Hộp nền sau chữ
                      </label>
                    </div>
                  </div>

                  {/* Phần Nền mờ & Khung video thí sinh thi */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mapping.blurredBackgroundEnabled}
                          onChange={(e) =>
                            onUpdateMapping({ blurredBackgroundEnabled: e.target.checked })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-orange-700"
                        />
                        Phần nền mờ cho video thí sinh thi
                      </label>
                      <span className="text-[10px] font-mono text-slate-500">
                        {mapping.foregroundScalePct ?? 100}% khung
                      </span>
                    </div>

                    {mapping.blurredBackgroundEnabled && (
                      <div className="grid grid-cols-2 gap-2.5 pt-1 text-[11px]">
                        <div>
                          <label className="flex justify-between text-slate-600 mb-0.5">
                            <span>Độ mờ nền</span>
                            <span className="font-mono tabular-nums">{mapping.blurAmount ?? 24}px</span>
                          </label>
                          <input
                            type="range"
                            min={4}
                            max={48}
                            step={2}
                            value={mapping.blurAmount ?? 24}
                            onChange={(e) =>
                              onUpdateMapping({ blurAmount: Number(e.target.value) })
                            }
                            className="w-full accent-orange-600"
                          />
                        </div>
                        <div>
                          <label className="flex justify-between text-slate-600 mb-0.5">
                            <span>Độ sáng nền</span>
                            <span className="font-mono tabular-nums">
                              {Math.round((mapping.blurBrightness ?? 0.65) * 100)}%
                            </span>
                          </label>
                          <input
                            type="range"
                            min={25}
                            max={100}
                            step={5}
                            value={Math.round((mapping.blurBrightness ?? 0.65) * 100)}
                            onChange={(e) =>
                              onUpdateMapping({ blurBrightness: Number(e.target.value) / 100 })
                            }
                            className="w-full accent-orange-600"
                          />
                        </div>
                        <div>
                          <label className="flex justify-between text-slate-600 mb-0.5">
                            <span>Cỡ video thí sinh</span>
                            <span className="font-mono tabular-nums">
                              {mapping.foregroundScalePct ?? 100}%
                            </span>
                          </label>
                          <input
                            type="range"
                            min={65}
                            max={100}
                            step={1}
                            value={mapping.foregroundScalePct ?? 100}
                            onChange={(e) =>
                              onUpdateMapping({ foregroundScalePct: Number(e.target.value) })
                            }
                            className="w-full accent-orange-600"
                          />
                        </div>
                        <div>
                          <label className="flex justify-between text-slate-600 mb-0.5">
                            <span>Bo góc video</span>
                            <span className="font-mono tabular-nums">
                              {mapping.foregroundRadiusPx ?? 0}px
                            </span>
                          </label>
                          <input
                            type="range"
                            min={0}
                            max={32}
                            step={2}
                            value={mapping.foregroundRadiusPx ?? 0}
                            onChange={(e) =>
                              onUpdateMapping({ foregroundRadiusPx: Number(e.target.value) })
                            }
                            className="w-full accent-orange-600"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )
            ) : (
              /* Tab Kho .MOV / .PNG + Các lớp tự động bổ sung */
              <div className="space-y-3">
                {(['intro', 'logo', 'popup', 'outro'] as const).map((role) => {
                  const asset =
                    role === 'intro'
                      ? theme.intro
                      : role === 'outro'
                      ? theme.outro
                      : role === 'logo'
                      ? theme.logoOverlay
                      : theme.popupGraphic;
                  const meta = ASSET_ROLE_LABELS[role];
                  const hasDecodeWarn = Boolean(decodeWarnings[role]);

                  return (
                    <div
                      key={role}
                      className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">{meta.title}</div>
                          <div className="text-[11px] text-slate-500">{meta.desc}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {asset && (
                            <button
                              type="button"
                              onClick={() => onRemoveStudioAsset(role)}
                              aria-label={`Xóa ${meta.title}`}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded cursor-pointer whitespace-nowrap">
                            <Upload className="w-3 h-3" />
                            {asset ? 'Đổi tệp' : 'Thêm .MOV / .PNG'}
                            <input
                              type="file"
                              accept=".mov,.webm,.mp4,.mkv,.png,.jpg,.jpeg,.webp,video/*,image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) {
                                  void onUploadStudioAsset(role, f);
                                  setSelectedTrack(role);
                                }
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      {asset && (
                        <div className="space-y-2 pt-2 border-t border-slate-200/80 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-1.5 font-medium text-slate-800 cursor-pointer truncate">
                              <input
                                type="checkbox"
                                checked={asset.enabled}
                                onChange={(e) =>
                                  updateStudioAsset(role, { enabled: e.target.checked })
                                }
                                className="h-3.5 w-3.5 rounded text-orange-700"
                              />
                              <span className="truncate font-mono">{asset.fileName}</span>
                            </label>
                            <span className="font-mono text-slate-500 tabular-nums shrink-0">
                              {asset.durationSec.toFixed(1)}s
                            </span>
                          </div>

                          {hasDecodeWarn && (
                            <div className="p-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-800">
                              Trình duyệt không giải mã trực tiếp codec .MOV này để xem trước, nhưng Trình điều khiển Windows (FFmpeg) vẫn xuất tách nền alpha chuẩn 100%.
                            </div>
                          )}

                          {(role === 'logo' || role === 'popup') && (
                            <>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                                    Kiểu tách nền
                                  </label>
                                  <select
                                    value={asset.alphaMode}
                                    onChange={(e) => {
                                      setSelectedTrack(role);
                                      updateStudioAsset(role, {
                                        alphaMode: e.target.value as AlphaKeyMode,
                                      });
                                    }}
                                    className="w-full px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                                  >
                                    <option value="auto_alpha">Alpha trong suốt (.MOV/.WebM/.PNG)</option>
                                    <option value="luma_black">Tách nền đen (Screen)</option>
                                    <option value="chroma_green">Tách nền xanh lá (Chroma)</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                                    Tỷ lệ khung ({Math.round(asset.scale * 100)}%)
                                  </label>
                                  <input
                                    type="range"
                                    min={0.1}
                                    max={1.8}
                                    step={0.05}
                                    value={asset.scale}
                                    onChange={(e) =>
                                      updateStudioAsset(role, { scale: Number(e.target.value) })
                                    }
                                    className="w-full accent-orange-600"
                                  />
                                </div>
                              </div>
                              {(asset.alphaMode === 'chroma_green' || asset.alphaMode === 'luma_black') && (
                                <RegionKeyControls
                                  asset={asset}
                                  selectedZoneId={selectedTrack === role ? selectedZoneId : null}
                                  showRegionGuides={showRegionGuides}
                                  onToggleGuides={(v) => {
                                    setSelectedTrack(role);
                                    setShowRegionGuides(v);
                                  }}
                                  onSelectZone={(zId) => {
                                    setSelectedTrack(role);
                                    setSelectedZoneId(zId);
                                  }}
                                  onChangeRegionKey={(nextRk) => {
                                    setSelectedTrack(role);
                                    updateStudioAsset(role, { regionKey: nextRk });
                                  }}
                                />
                              )}
                            </>
                          )}

                          {role === 'logo' && (
                            <div className="flex flex-wrap items-center gap-3">
                              <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={asset.isContinuousSpan}
                                  onChange={(e) =>
                                    updateStudioAsset('logo', { isContinuousSpan: e.target.checked })
                                  }
                                  className="h-3.5 w-3.5 rounded text-orange-700"
                                />
                                Hiện suốt bài thi
                              </label>
                              {asset.mediaType === 'video' && (
                                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={asset.loopOverlay}
                                    onChange={(e) =>
                                      updateStudioAsset('logo', { loopOverlay: e.target.checked })
                                    }
                                    className="h-3.5 w-3.5 rounded text-orange-700"
                                  />
                                  Lặp lại .MOV
                                </label>
                              )}
                            </div>
                          )}

                          {asset.localWindowsPath && (
                            <div className="text-[10px] font-mono text-emerald-700 truncate">
                              Windows: {asset.localWindowsPath}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Các lớp Media tự động bổ sung */}
                {extraMediaLayers.map((layer, i) => (
                  <div
                    key={layer.id}
                    className={`p-3 border rounded-lg space-y-2 text-[11px] ${
                      selectedTrack === `extra_media:${layer.id}`
                        ? 'bg-emerald-50/70 border-emerald-400'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 font-semibold text-slate-900 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={layer.enabled}
                          onChange={(e) =>
                            updateExtraMediaLayer(layer.id, { enabled: e.target.checked })
                          }
                          className="h-3.5 w-3.5 rounded text-emerald-700"
                        />
                        <span className="truncate">
                          Lớp tự động #{i + 1}: {layer.fileName}
                        </span>
                      </label>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedTrack(`extra_media:${layer.id}`)}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-white border border-slate-200 rounded hover:bg-slate-100"
                        >
                          Chọn vị trí
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveExtraMediaLayer(layer.id);
                            if (selectedTrack === `extra_media:${layer.id}`) {
                              setSelectedTrack('text');
                            }
                          }}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                          Chế độ tự động timeline
                        </label>
                        <select
                          value={layer.isContinuousSpan ? 'full' : layer.anchorMode || 'start'}
                          onChange={(e) => {
                            const mode = e.target.value as TimelineAnchorMode;
                            updateExtraMediaLayer(layer.id, {
                              anchorMode: mode,
                              isContinuousSpan: mode === 'full',
                            });
                          }}
                          className="w-full px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                        >
                          <option value="start">Từ đầu phần thi</option>
                          <option value="end">Tự động neo cuối bài</option>
                          <option value="full">Chạy suốt bài thi</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                          Kiểu tách nền
                        </label>
                        <select
                          value={layer.alphaMode}
                          onChange={(e) =>
                            updateExtraMediaLayer(layer.id, {
                              alphaMode: e.target.value as AlphaKeyMode,
                            })
                          }
                          className="w-full px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                        >
                          <option value="auto_alpha">Alpha trong suốt</option>
                          <option value="luma_black">Tách nền đen</option>
                          <option value="chroma_green">Tách nền xanh lá</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                          Tỷ lệ ({Math.round(layer.scale * 100)}%)
                        </label>
                        <input
                          type="range"
                          min={0.1}
                          max={1.8}
                          step={0.05}
                          value={layer.scale}
                          onChange={(e) =>
                            updateExtraMediaLayer(layer.id, { scale: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                          Độ mờ ({Math.round((layer.opacity ?? 1) * 100)}%)
                        </label>
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={layer.opacity ?? 1}
                          onChange={(e) =>
                            updateExtraMediaLayer(layer.id, { opacity: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-700"
                        />
                      </div>
                    </div>

                    {layer.mediaType === 'video' && (
                      <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={layer.loopOverlay}
                          onChange={(e) =>
                            updateExtraMediaLayer(layer.id, { loopOverlay: e.target.checked })
                          }
                          className="h-3.5 w-3.5 rounded text-emerald-700"
                        />
                        Lặp lại video tự động
                      </label>
                    )}

                    {(layer.alphaMode === 'chroma_green' || layer.alphaMode === 'luma_black') && (
                      <RegionKeyControls
                        asset={layer}
                        selectedZoneId={
                          selectedTrack === `extra_media:${layer.id}` ? selectedZoneId : null
                        }
                        showRegionGuides={showRegionGuides}
                        onToggleGuides={(v) => {
                          setSelectedTrack(`extra_media:${layer.id}`);
                          setShowRegionGuides(v);
                        }}
                        onSelectZone={(zId) => {
                          setSelectedTrack(`extra_media:${layer.id}`);
                          setSelectedZoneId(zId);
                        }}
                        onChangeRegionKey={(nextRk) => {
                          setSelectedTrack(`extra_media:${layer.id}`);
                          updateExtraMediaLayer(layer.id, { regionKey: nextRk });
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Multi-track Interactive Drag-and-Drop Timeline */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-orange-700" />
            <h2 className="text-sm font-bold text-slate-900">
              Timeline trực quan (Kéo thả thanh để đổi thời điểm & kéo 2 đầu để chỉnh độ dài)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={extraMediaInputRef}
              type="file"
              accept=".mov,.webm,.mp4,.mkv,.png,.jpg,.jpeg,.webp,video/*,image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  void onAddExtraMediaLayer(f);
                  setInspectorTab('assets');
                }
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => extraMediaInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Film className="w-3.5 h-3.5" />
              + Thêm lớp .MOV/.PNG tự động
            </button>
            <button
              type="button"
              onClick={handleAddAutoTextLayer}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-orange-800 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Type className="w-3.5 h-3.5" />
              + Thêm lớp Chữ tự động
            </button>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/60">
          {/* Header Row with Time Ruler */}
          <div className="flex border-b border-slate-200 bg-slate-100/80">
            <div className="w-48 shrink-0 px-3 py-2 text-[11px] font-semibold text-slate-600 border-r border-slate-200">
              Rãnh dòng thời gian
            </div>
            <div
              ref={timelineTrackAreaRef}
              onPointerDown={handleRulerPointerDown}
              className="relative flex-1 h-8 cursor-ew-resize select-none"
            >
              {rulerTicks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: pctLeft(sec) }}
                  className="absolute top-0 bottom-0 border-l border-slate-300/80 pl-1 text-[10px] font-mono text-slate-500 tabular-nums leading-8"
                >
                  {sec}s
                </div>
              ))}
              {/* Playhead handle on ruler */}
              <div
                ref={playheadHandleRef}
                style={{ left: pctLeft(playheadSec) }}
                className="absolute top-0 bottom-0 -translate-x-1/2 w-2.5 bg-red-600 rounded-b-sm z-30 pointer-events-none"
              />
            </div>
          </div>

          {/* Tracks body with vertical playhead line */}
          <div className="relative divide-y divide-slate-200">
            {/* Vertical playhead line across tracks */}
            <div
              ref={playheadLineRef}
              style={{
                left: `calc(12rem + (100% - 12rem) * ${Math.min(1, playheadSec / totalTimelineSec)})`,
              }}
              className="absolute top-0 bottom-0 w-0.5 bg-red-500/80 z-20 pointer-events-none"
            />

            {/* Track 1: Main video sequence */}
            <div className="flex items-center h-11">
              <div className="w-48 shrink-0 px-3 text-xs font-medium text-slate-700 border-r border-slate-200 h-full flex items-center justify-between bg-white">
                <span className="truncate">1. Intro · Thi · Outro</span>
              </div>
              <div className="relative flex-1 h-full bg-slate-50">
                {introDur > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTrack('intro');
                      setInspectorTab('assets');
                    }}
                    style={{ left: '0%', width: pctWidth(introDur) }}
                    className={`absolute top-1.5 bottom-1.5 px-2 text-[11px] font-semibold rounded border text-left truncate ${
                      selectedTrack === 'intro'
                        ? 'bg-indigo-600 text-white border-indigo-700'
                        : 'bg-indigo-100 text-indigo-900 border-indigo-300'
                    }`}
                  >
                    Intro ({introDur.toFixed(1)}s)
                  </button>
                )}

                <div
                  style={{ left: pctLeft(introDur), width: pctWidth(perfPreviewDur) }}
                  className="absolute top-1.5 bottom-1.5 px-2.5 bg-slate-200/90 border border-slate-300 text-slate-800 rounded flex items-center text-[11px] font-medium truncate"
                >
                  Video thí sinh {mapping.blurredBackgroundEnabled ? '+ Nền mờ' : ''} (co giãn theo file)
                </div>

                {outroDur > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTrack('outro');
                      setInspectorTab('assets');
                    }}
                    style={{ left: pctLeft(introDur + perfPreviewDur), width: pctWidth(outroDur) }}
                    className={`absolute top-1.5 bottom-1.5 px-2 text-[11px] font-semibold rounded border text-left truncate ${
                      selectedTrack === 'outro'
                        ? 'bg-indigo-600 text-white border-indigo-700'
                        : 'bg-indigo-100 text-indigo-900 border-indigo-300'
                    }`}
                  >
                    Outro ({outroDur.toFixed(1)}s)
                  </button>
                )}
              </div>
            </div>

            {/* Track 2: Logo / Khung phủ (.MOV / .PNG) */}
            <div className="flex items-center h-11">
              <div className="w-48 shrink-0 px-3 text-xs font-medium text-slate-700 border-r border-slate-200 h-full flex items-center justify-between bg-white">
                <span className="truncate">2. Logo / Khung .MOV</span>
              </div>
              <div className="relative flex-1 h-full bg-slate-50">
                {theme.logoOverlay?.enabled ? (
                  theme.logoOverlay.isContinuousSpan ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTrack('logo');
                        setInspectorTab('assets');
                      }}
                      style={{ left: pctLeft(introDur), width: pctWidth(perfPreviewDur) }}
                      className={`absolute top-1.5 bottom-1.5 px-2.5 rounded border text-[11px] font-semibold text-left truncate ${
                        selectedTrack === 'logo'
                          ? 'bg-teal-700 text-white border-teal-800'
                          : 'bg-teal-100 text-teal-900 border-teal-300'
                      }`}
                    >
                      {theme.logoOverlay.fileName} (Suốt phần thi)
                    </button>
                  ) : (
                    <div
                      onPointerDown={(e) => {
                        setSelectedTrack('logo');
                        setInspectorTab('assets');
                        startTimelineBarDrag(
                          e,
                          'move',
                          theme.logoOverlay!.startSec,
                          theme.logoOverlay!.overlayDurationSec,
                          (ns, nd) => updateStudioAsset('logo', { startSec: ns, overlayDurationSec: nd })
                        );
                      }}
                      style={{
                        left: pctLeft(introDur + theme.logoOverlay.startSec),
                        width: pctWidth(theme.logoOverlay.overlayDurationSec),
                      }}
                      className={`absolute top-1.5 bottom-1.5 rounded border flex items-center px-2.5 cursor-grab active:cursor-grabbing select-none text-[11px] font-semibold ${
                        selectedTrack === 'logo'
                          ? 'bg-teal-700 text-white border-teal-800'
                          : 'bg-teal-100 text-teal-900 border-teal-300'
                      }`}
                    >
                      <div
                        onPointerDown={(e) =>
                          startTimelineBarDrag(
                            e,
                            'resize_left',
                            theme.logoOverlay!.startSec,
                            theme.logoOverlay!.overlayDurationSec,
                            (ns, nd) =>
                              updateStudioAsset('logo', { startSec: ns, overlayDurationSec: nd })
                          )
                        }
                        className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-l"
                      />
                      <span className="truncate">{theme.logoOverlay.fileName}</span>
                      <div
                        onPointerDown={(e) =>
                          startTimelineBarDrag(
                            e,
                            'resize_right',
                            theme.logoOverlay!.startSec,
                            theme.logoOverlay!.overlayDurationSec,
                            (ns, nd) =>
                              updateStudioAsset('logo', { startSec: ns, overlayDurationSec: nd })
                          )
                        }
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-r"
                      />
                    </div>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => setInspectorTab('assets')}
                    className="h-full px-3 text-[11px] text-slate-400 hover:text-orange-700"
                  >
                    + Thêm Logo / Khung phủ .MOV hoặc .PNG ở tab Kho lớp
                  </button>
                )}
              </div>
            </div>

            {/* Track 3: Đồ họa Popup (.MOV / .PNG) */}
            <div className="flex items-center h-11">
              <div className="w-48 shrink-0 px-3 text-xs font-medium text-slate-700 border-r border-slate-200 h-full flex items-center justify-between bg-white">
                <span className="truncate">3. Thanh Popup .MOV</span>
              </div>
              <div className="relative flex-1 h-full bg-slate-50">
                {theme.popupGraphic?.enabled ? (
                  <div
                    onPointerDown={(e) => {
                      setSelectedTrack('popup');
                      setInspectorTab('assets');
                      startTimelineBarDrag(
                        e,
                        'move',
                        theme.popupGraphic!.startSec,
                        theme.popupGraphic!.overlayDurationSec,
                        (ns, nd) =>
                          updateStudioAsset('popup', { startSec: ns, overlayDurationSec: nd })
                      );
                    }}
                    style={{
                      left: pctLeft(introDur + theme.popupGraphic.startSec),
                      width: pctWidth(theme.popupGraphic.overlayDurationSec),
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded border flex items-center px-2.5 cursor-grab active:cursor-grabbing select-none text-[11px] font-semibold tabular-nums ${
                      selectedTrack === 'popup'
                        ? 'bg-amber-600 text-white border-amber-700'
                        : 'bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                  >
                    <div
                      onPointerDown={(e) =>
                        startTimelineBarDrag(
                          e,
                          'resize_left',
                          theme.popupGraphic!.startSec,
                          theme.popupGraphic!.overlayDurationSec,
                          (ns, nd) =>
                            updateStudioAsset('popup', { startSec: ns, overlayDurationSec: nd })
                        )
                      }
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-l"
                    />
                    <span className="truncate">
                      {theme.popupGraphic.fileName} ({theme.popupGraphic.startSec.toFixed(1)}s–
                      {(theme.popupGraphic.startSec + theme.popupGraphic.overlayDurationSec).toFixed(1)}s)
                    </span>
                    <div
                      onPointerDown={(e) =>
                        startTimelineBarDrag(
                          e,
                          'resize_right',
                          theme.popupGraphic!.startSec,
                          theme.popupGraphic!.overlayDurationSec,
                          (ns, nd) =>
                            updateStudioAsset('popup', { startSec: ns, overlayDurationSec: nd })
                        )
                      }
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-r"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setInspectorTab('assets')}
                    className="h-full px-3 text-[11px] text-slate-400 hover:text-orange-700"
                  >
                    + Thêm video .MOV bảng tên tách nền ở tab Kho lớp
                  </button>
                )}
              </div>
            </div>

            {/* Track 4: Chữ Popup Bảng tên (Họ tên + SBD) */}
            <div className="flex items-center h-12">
              <div className="w-48 shrink-0 px-3 text-xs font-medium text-slate-700 border-r border-slate-200 h-full flex items-center justify-between bg-white">
                <span className="truncate">4. Chữ Bảng tên</span>
              </div>
              <div className="relative flex-1 h-full bg-slate-50">
                <div
                  onPointerDown={(e) => {
                    setSelectedTrack('text');
                    setInspectorTab('popup_fx');
                    startTimelineBarDrag(
                      e,
                      'move',
                      popup.startSec,
                      popup.durationSec,
                      (ns, nd) => updatePopupStyle({ startSec: ns, durationSec: nd })
                    );
                  }}
                  style={{
                    left: pctLeft(introDur + popup.startSec),
                    width: pctWidth(popup.durationSec),
                  }}
                  className={`absolute top-1.5 bottom-1.5 rounded border flex items-center px-3 cursor-grab active:cursor-grabbing select-none text-[11px] font-semibold tabular-nums overflow-hidden ${
                    selectedTrack === 'text'
                      ? 'bg-orange-600 text-white border-orange-700'
                      : 'bg-orange-100 text-orange-950 border-orange-300'
                  }`}
                >
                  {popup.enterAnimation !== 'none' && (
                    <div
                      style={{
                        width: `${Math.min(35, (popup.enterDurationSec / Math.max(0.5, popup.durationSec)) * 100)}%`,
                      }}
                      className="absolute left-0 top-0 bottom-0 bg-white/20 pointer-events-none"
                    />
                  )}
                  {popup.exitAnimation !== 'none' && (
                    <div
                      style={{
                        width: `${Math.min(35, (popup.exitDurationSec / Math.max(0.5, popup.durationSec)) * 100)}%`,
                      }}
                      className="absolute right-0 top-0 bottom-0 bg-black/20 pointer-events-none"
                    />
                  )}

                  <div
                    onPointerDown={(e) =>
                      startTimelineBarDrag(
                        e,
                        'resize_left',
                        popup.startSec,
                        popup.durationSec,
                        (ns, nd) => updatePopupStyle({ startSec: ns, durationSec: nd })
                      )
                    }
                    className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize hover:bg-black/25 z-10"
                  />
                  <span className="truncate relative z-10">
                    {sampleData.hoTen} ({popup.startSec.toFixed(1)}s →{' '}
                    {(popup.startSec + popup.durationSec).toFixed(1)}s)
                  </span>
                  <div
                    onPointerDown={(e) =>
                      startTimelineBarDrag(
                        e,
                        'resize_right',
                        popup.startSec,
                        popup.durationSec,
                        (ns, nd) => updatePopupStyle({ startSec: ns, durationSec: nd })
                      )
                    }
                    className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize hover:bg-black/25 z-10"
                  />
                </div>
              </div>
            </div>

            {/* Extra Auto Media Tracks */}
            {extraMediaLayers.map((layer, idx) => {
              const win = resolveLayerWindow(
                {
                  isContinuousSpan: layer.isContinuousSpan,
                  anchorMode: layer.anchorMode,
                  startSec: layer.startSec,
                  durationSec: layer.overlayDurationSec,
                },
                0,
                perfPreviewDur
              );
              const isSelected = selectedTrack === `extra_media:${layer.id}`;
              const isFull = layer.isContinuousSpan || layer.anchorMode === 'full';
              const isEndPinned = layer.anchorMode === 'end';

              return (
                <div key={layer.id} className="flex items-center h-11">
                  <div className="w-48 shrink-0 px-3 text-xs font-medium text-slate-700 border-r border-slate-200 h-full flex items-center justify-between gap-1 bg-white">
                    <span className="truncate" title={layer.fileName}>
                      {5 + idx}. {layer.fileName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveExtraMediaLayer(layer.id)}
                      className="text-slate-400 hover:text-red-600 p-0.5 shrink-0"
                      title="Xóa lớp này"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="relative flex-1 h-full bg-slate-50">
                    {isFull ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTrack(`extra_media:${layer.id}`);
                          setInspectorTab('assets');
                        }}
                        style={{ left: pctLeft(introDur), width: pctWidth(perfPreviewDur) }}
                        className={`absolute top-1.5 bottom-1.5 px-2.5 rounded border text-[11px] font-semibold text-left truncate ${
                          isSelected
                            ? 'bg-emerald-700 text-white border-emerald-800'
                            : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        }`}
                      >
                        {layer.fileName} (Tự động suốt bài)
                      </button>
                    ) : (
                      <div
                        onPointerDown={(e) => {
                          setSelectedTrack(`extra_media:${layer.id}`);
                          setInspectorTab('assets');
                          if (!isEndPinned) {
                            startTimelineBarDrag(
                              e,
                              'move',
                              layer.startSec,
                              layer.overlayDurationSec,
                              (ns, nd) =>
                                updateExtraMediaLayer(layer.id, {
                                  startSec: ns,
                                  overlayDurationSec: nd,
                                })
                            );
                          }
                        }}
                        style={{
                          left: pctLeft(introDur + win.startSec),
                          width: pctWidth(win.durationSec),
                        }}
                        className={`absolute top-1.5 bottom-1.5 rounded border flex items-center px-2.5 ${
                          isEndPinned ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                        } select-none text-[11px] font-semibold tabular-nums ${
                          isSelected
                            ? 'bg-emerald-700 text-white border-emerald-800'
                            : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        }`}
                      >
                        {!isEndPinned && (
                          <div
                            onPointerDown={(e) =>
                              startTimelineBarDrag(
                                e,
                                'resize_left',
                                layer.startSec,
                                layer.overlayDurationSec,
                                (ns, nd) =>
                                  updateExtraMediaLayer(layer.id, {
                                    startSec: ns,
                                    overlayDurationSec: nd,
                                  })
                              )
                            }
                            className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-l"
                          />
                        )}
                        <span className="truncate">
                          {layer.fileName} {isEndPinned ? '(Neo cuối bài)' : `(${win.startSec.toFixed(1)}s–${win.endSec.toFixed(1)}s)`}
                        </span>
                        {!isEndPinned && (
                          <div
                            onPointerDown={(e) =>
                              startTimelineBarDrag(
                                e,
                                'resize_right',
                                layer.startSec,
                                layer.overlayDurationSec,
                                (ns, nd) =>
                                  updateExtraMediaLayer(layer.id, {
                                    startSec: ns,
                                    overlayDurationSec: nd,
                                  })
                              )
                            }
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-r"
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Extra Auto Text Tracks */}
            {extraTextLayers.map((txtLayer, idx) => {
              const win = resolveLayerWindow(
                {
                  isContinuousSpan: txtLayer.isContinuousSpan,
                  anchorMode: txtLayer.anchorMode,
                  startSec: txtLayer.startSec,
                  durationSec: txtLayer.durationSec,
                },
                0,
                perfPreviewDur
              );
              const isSelected = selectedTrack === `extra_text:${txtLayer.id}`;
              const isFull = txtLayer.isContinuousSpan || txtLayer.anchorMode === 'full';
              const isEndPinned = txtLayer.anchorMode === 'end';

              return (
                <div key={txtLayer.id} className="flex items-center h-11">
                  <div className="w-48 shrink-0 px-3 text-xs font-medium text-slate-700 border-r border-slate-200 h-full flex items-center justify-between gap-1 bg-white">
                    <span className="truncate" title={txtLayer.label}>
                      {5 + extraMediaLayers.length + idx}. {txtLayer.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveExtraTextLayer(txtLayer.id)}
                      className="text-slate-400 hover:text-red-600 p-0.5 shrink-0"
                      title="Xóa lớp chữ này"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="relative flex-1 h-full bg-slate-50">
                    {isFull ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTrack(`extra_text:${txtLayer.id}`);
                          setInspectorTab('popup_fx');
                        }}
                        style={{ left: pctLeft(introDur), width: pctWidth(perfPreviewDur) }}
                        className={`absolute top-1.5 bottom-1.5 px-2.5 rounded border text-[11px] font-semibold text-left truncate ${
                          isSelected
                            ? 'bg-violet-700 text-white border-violet-800'
                            : 'bg-violet-100 text-violet-900 border-violet-300'
                        }`}
                      >
                        {txtLayer.template} (Tự động suốt bài)
                      </button>
                    ) : (
                      <div
                        onPointerDown={(e) => {
                          setSelectedTrack(`extra_text:${txtLayer.id}`);
                          setInspectorTab('popup_fx');
                          if (!isEndPinned) {
                            startTimelineBarDrag(
                              e,
                              'move',
                              txtLayer.startSec,
                              txtLayer.durationSec,
                              (ns, nd) =>
                                updateExtraTextLayer(txtLayer.id, {
                                  startSec: ns,
                                  durationSec: nd,
                                })
                            );
                          }
                        }}
                        style={{
                          left: pctLeft(introDur + win.startSec),
                          width: pctWidth(win.durationSec),
                        }}
                        className={`absolute top-1.5 bottom-1.5 rounded border flex items-center px-2.5 ${
                          isEndPinned ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                        } select-none text-[11px] font-semibold tabular-nums ${
                          isSelected
                            ? 'bg-violet-700 text-white border-violet-800'
                            : 'bg-violet-100 text-violet-900 border-violet-300'
                        }`}
                      >
                        {!isEndPinned && (
                          <div
                            onPointerDown={(e) =>
                              startTimelineBarDrag(
                                e,
                                'resize_left',
                                txtLayer.startSec,
                                txtLayer.durationSec,
                                (ns, nd) =>
                                  updateExtraTextLayer(txtLayer.id, {
                                    startSec: ns,
                                    durationSec: nd,
                                  })
                              )
                            }
                            className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-l"
                          />
                        )}
                        <span className="truncate">
                          {txtLayer.template} {isEndPinned ? '(Neo cuối bài)' : `(${win.startSec.toFixed(1)}s–${win.endSec.toFixed(1)}s)`}
                        </span>
                        {!isEndPinned && (
                          <div
                            onPointerDown={(e) =>
                              startTimelineBarDrag(
                                e,
                                'resize_right',
                                txtLayer.startSec,
                                txtLayer.durationSec,
                                (ns, nd) =>
                                  updateExtraTextLayer(txtLayer.id, {
                                    startSec: ns,
                                    durationSec: nd,
                                  })
                              )
                            }
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-r"
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Trường bổ sung & Tùy chọn nhập mẫu CapCut có sẵn (không bắt buộc) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCapCutSection((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
        >
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Tùy chọn bổ sung: Trường dữ liệu thêm & Nhập thư mục CapCut có sẵn
            </div>
            <div className="text-xs text-slate-500">
              {template
                ? `Đang liên kết thêm mẫu CapCut: ${template.folderName} (${template.relativePaths.length} tệp)`
                : 'Không bắt buộc — chỉ dùng nếu bạn muốn lấy thêm tài nguyên từ project CapCut PC cũ.'}
            </div>
          </div>
          {showCapCutSection ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          )}
        </button>

        {showCapCutSection && (
          <div className="p-5 border-t border-slate-200 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Nhập thư mục project CapCut (tùy chọn)
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Tự động trích xuất Intro, Outro, lớp phủ và kiểm tra tư liệu bị thiếu nếu có.
                </div>
              </div>
              <div>
                <input
                  ref={capcutFolderRef}
                  type="file"
                  className="hidden"
                  webkitdirectory=""
                  multiple
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      onUploadTemplateFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => capcutFolderRef.current?.click()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  <FolderUp className="w-3.5 h-3.5 text-orange-700" />
                  Tải lên thư mục CapCut
                </button>
              </div>
            </div>

            {template && template.missingAssets.length > 0 && (
              <div className="space-y-2 pb-4 border-b border-slate-200">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Tư liệu nằm ngoài thư mục CapCut ({template.missingAssets.length})
                </div>
                {template.missingAssets.map((asset) => {
                  const resolved = Boolean(asset.resolvedFile || asset.resolvedLocalPath);
                  return (
                    <div
                      key={asset.id}
                      className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {resolved ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span className="font-medium truncate">{asset.fileName}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="G:\..."
                          value={asset.resolvedLocalPath || ''}
                          onChange={(e) => onResolveMissingAssetPath(asset.id, e.target.value)}
                          className="w-48 px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded"
                        />
                        <label className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded cursor-pointer hover:bg-slate-100">
                          Chọn tệp
                          <input
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) onResolveMissingAssetFile(asset.id, f);
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Trường thông tin bổ sung trong bảng tên
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Biến hỗ trợ sẵn: {'{hoTen}'}, {'{sbd}'}, {'{nhom}'}, {'{bangThi}'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleAddCustomField}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Gán thêm trường
                </button>
              </div>

              {mapping.customFields.map((field) => (
                <div
                  key={field.id}
                  className="grid grid-cols-1 md:grid-cols-4 gap-2 items-center p-2.5 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <input
                    type="text"
                    value={field.label}
                    onChange={(e) =>
                      onUpdateMapping({
                        customFields: mapping.customFields.map((f) =>
                          f.id === field.id ? { ...f, label: e.target.value } : f
                        ),
                      })
                    }
                    placeholder="Tên trường"
                    className="px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                  />
                  <input
                    type="text"
                    value={field.key}
                    onChange={(e) =>
                      onUpdateMapping({
                        customFields: mapping.customFields.map((f) =>
                          f.id === field.id
                            ? { ...f, key: e.target.value.replace(/[^a-zA-Z0-9_]/g, '') }
                            : f
                        ),
                      })
                    }
                    placeholder="Mã biến"
                    className="px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded"
                  />
                  <input
                    type="text"
                    value={field.defaultValue}
                    onChange={(e) =>
                      onUpdateMapping({
                        customFields: mapping.customFields.map((f) =>
                          f.id === field.id ? { ...f, defaultValue: e.target.value } : f
                        ),
                      })
                    }
                    placeholder="Giá trị mặc định"
                    className="px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMapping({
                        customFields: mapping.customFields.filter((f) => f.id !== field.id),
                      })
                    }
                    className="justify-self-end p-1 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
