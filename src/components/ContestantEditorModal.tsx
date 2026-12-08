import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ArrowRight,
  Save,
  FlaskConical,
  AlertTriangle,
  CheckCircle2,
  FolderArchive,
} from 'lucide-react';
import {
  CapCutTemplateProject,
  ContestantItem,
  TemplateMappingConfig,
} from '../types/studio';
import { formatClipGhepLine } from '../utils/filenameParser';
import {
  computePopupAnimState,
  resolveLayerWindow,
  resolveNumericFontWeight,
} from '../utils/themeRenderer';

interface ContestantEditorModalProps {
  contestant: ContestantItem | null;
  template: CapCutTemplateProject | null;
  mapping: TemplateMappingConfig;
  hasNext: boolean;
  isBatchRunning: boolean;
  onClose: () => void;
  onSave: (id: string, updates: Partial<ContestantItem>, moveToNext: boolean) => void;
  onTestExport: (id: string) => void;
}

type PreviewStage = 'main' | 'intro' | 'outro';

export const ContestantEditorModal: React.FC<ContestantEditorModalProps> = ({
  contestant,
  template,
  mapping,
  hasNext,
  isBatchRunning,
  onClose,
  onSave,
  onTestExport,
}) => {
  const [hoTen, setHoTen] = useState('');
  const [sbd, setSbd] = useState('');
  const [nhom, setNhom] = useState('');
  const [bangThi, setBangThi] = useState('');
  const [extraFields, setExtraFields] = useState<Record<string, string>>({});
  const [previewStage, setPreviewStage] = useState<PreviewStage>('main');
  const [currentVideoTime, setCurrentVideoTime] = useState<number | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!contestant) return;
    setHoTen(contestant.hoTen);
    setSbd(contestant.sbd);
    setNhom(contestant.nhom);
    setBangThi(contestant.bangThi);
    setExtraFields({ ...contestant.extraFields });
    setPreviewStage('main');
    setCurrentVideoTime(null);
  }, [contestant]);

  if (!contestant) return null;

  const draftCandidate = {
    hoTen,
    sbd,
    nhom,
    bangThi,
    extraFields,
  };

  const previewTopLine = formatClipGhepLine(mapping.topLineTemplate, draftCandidate, mapping);
  const previewBottomLine = formatClipGhepLine(mapping.bottomLineTemplate, draftCandidate, mapping);

  const theme = mapping.studioTheme;
  const popup = mapping.popupStyle;
  const topWeight = resolveNumericFontWeight(popup.topBold !== false, popup.topBoldWeight);
  const botWeight = resolveNumericFontWeight(Boolean(popup.bottomBold), popup.bottomBoldWeight);
  const isPortrait =
    (theme.canvasHeight || template?.canvasHeight || 720) >
    (theme.canvasWidth || template?.canvasWidth || 1280);

  const hasIntro = Boolean((theme.intro?.enabled && theme.intro.assetUrl) || template?.hasIntro);
  const introUrl = theme.intro?.enabled ? theme.intro.assetUrl : template?.introAssetUrl;
  const introPath = theme.intro?.enabled ? theme.intro.fileName : template?.introAssetRelativePath;
  const introDur = theme.intro?.enabled ? theme.intro.durationSec : template?.introDurationSec || 0;

  const hasOutro = Boolean((theme.outro?.enabled && theme.outro.assetUrl) || template?.hasOutro);
  const outroUrl = theme.outro?.enabled ? theme.outro.assetUrl : template?.outroAssetUrl;
  const outroPath = theme.outro?.enabled ? theme.outro.fileName : template?.outroAssetRelativePath;
  const outroDur = theme.outro?.enabled ? theme.outro.durationSec : template?.outroDurationSec || 0;

  // Khi chưa bấm Play video trong modal, hiển thị mẫu tại thời điểm giữa popup để dễ đối chiếu chữ
  const perfDur = Math.max(1, contestant.durationSec || 10);
  const evalTimeSec =
    currentVideoTime !== null ? currentVideoTime : popup.startSec + Math.min(1, popup.durationSec * 0.4);
  const animState = computePopupAnimState(evalTimeSec, popup);

  const showPopupGraphic =
    theme.popupGraphic?.enabled &&
    theme.popupGraphic.assetUrl &&
    (theme.popupGraphic.isContinuousSpan ||
      (evalTimeSec >= theme.popupGraphic.startSec &&
        evalTimeSec <= theme.popupGraphic.startSec + theme.popupGraphic.overlayDurationSec));

  const buildUpdates = (): Partial<ContestantItem> => {
    const missing: string[] = [];
    if (!hoTen.trim()) missing.push('Thiếu Họ tên');
    if (!sbd.trim()) missing.push('Thiếu SBD');
    if (!nhom.trim()) missing.push('Thiếu Nhóm');
    if (!bangThi.trim()) missing.push('Thiếu Bảng thi');

    const nextStatus =
      missing.length > 0
        ? 'needs_review'
        : contestant.status === 'needs_review'
        ? 'ready'
        : contestant.status;

    return {
      hoTen: hoTen.trim().normalize('NFC'),
      sbd: sbd.trim(),
      nhom: nhom.trim().normalize('NFC'),
      bangThi: bangThi.trim().normalize('NFC'),
      extraFields,
      parseNotes: missing,
      status: nextStatus,
    };
  };

  const renderIntroOrOutroPreview = (assetUrl?: string, relPath?: string, label?: string) => {
    if (!assetUrl) {
      return (
        <div className="text-center px-6 text-xs text-slate-400">
          Chưa có tệp {label} trong bộ nhớ trình duyệt ({relPath || 'chưa gán'}).
        </div>
      );
    }
    const isImg = Boolean(relPath && /\.(png|jpg|jpeg|webp|gif|bmp)$/i.test(relPath));
    if (isImg) {
      return (
        <img
          src={assetUrl}
          alt={label}
          referrerPolicy="no-referrer"
          className="max-h-full max-w-full object-contain"
        />
      );
    }
    return (
      <video
        key={assetUrl}
        src={assetUrl}
        controls
        playsInline
        className="max-h-full max-w-full object-contain"
      />
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="editor-modal-title" className="text-base font-bold text-slate-900">
              Kiểm tra & Chỉnh sửa thông tin thí sinh
            </h2>
            <p className="text-xs font-mono text-slate-500 truncate mt-0.5" title={contestant.fileName}>
              Tên file gốc: {contestant.fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Cột trái */}
          <div className="space-y-4">
            {contestant.parseNotes.length > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Cần kiểm tra lại dữ liệu tách từ tên file:</div>
                  <div>{contestant.parseNotes.join(' · ')}</div>
                </div>
              </div>
            )}

            {contestant.errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 space-y-1">
                <div className="font-semibold">Lỗi ở lần xuất trước:</div>
                <div>{contestant.errorMessage}</div>
                {contestant.keptProjectCopyPath && (
                  <div className="font-mono text-[11px] text-red-700 break-all pt-1">
                    Đã giữ nguyên bản sao project để kiểm tra tại: {contestant.keptProjectCopyPath}
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="edit-hoten">
                Họ tên thí sinh (giữ nguyên dấu tiếng Việt)
              </label>
              <input
                id="edit-hoten"
                type="text"
                value={hoTen}
                onChange={(e) => setHoTen(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="edit-sbd">
                  SBD (giữ số 0 đầu)
                </label>
                <input
                  id="edit-sbd"
                  type="text"
                  value={sbd}
                  onChange={(e) => setSbd(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="edit-nhom">
                  Nhóm
                </label>
                <input
                  id="edit-nhom"
                  type="text"
                  value={nhom}
                  onChange={(e) => setNhom(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="edit-bangthi">
                  Bảng thi
                </label>
                <input
                  id="edit-bangthi"
                  type="text"
                  value={bangThi}
                  onChange={(e) => setBangThi(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
                />
              </div>
            </div>

            {mapping.customFields.length > 0 && (
              <div className="pt-2 border-t border-slate-200 space-y-3">
                <div className="text-xs font-semibold text-slate-600">Trường bổ sung theo mẫu</div>
                {mapping.customFields.map((field) => (
                  <div key={field.id}>
                    <label
                      className="block text-xs font-medium text-slate-700 mb-1"
                      htmlFor={`cf-${field.id}`}
                    >
                      {field.label}
                    </label>
                    <input
                      id={`cf-${field.id}`}
                      type="text"
                      value={extraFields[field.key] ?? field.defaultValue}
                      onChange={(e) =>
                        setExtraFields((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 text-xs text-slate-500 space-y-1 font-mono">
              <div className="truncate" title={contestant.filePath}>
                Nguồn: {contestant.filePath}
              </div>
              {contestant.outputFilePath && (
                <div className="text-emerald-700 truncate" title={contestant.outputFilePath}>
                  Đầu ra: {contestant.outputFilePath}
                </div>
              )}
            </div>
          </div>

          {/* Cột phải */}
          <div className="space-y-3.5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Xem trước giao diện & hiệu ứng bảng tên
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {theme.canvasWidth}×{theme.canvasHeight}
                </span>
              </div>

              {(hasIntro || hasOutro) && (
                <div className="flex items-center gap-1.5 mb-2 text-xs">
                  {hasIntro && (
                    <button
                      type="button"
                      onClick={() => setPreviewStage('intro')}
                      className={`px-2.5 py-1 rounded-md border font-medium tabular-nums ${
                        previewStage === 'intro'
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Intro ({introDur.toFixed(1)}s)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewStage('main')}
                    className={`px-2.5 py-1 rounded-md border font-medium tabular-nums ${
                      previewStage === 'main'
                        ? 'bg-orange-600 text-white border-orange-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Phần thi + Popup ({contestant.durationSec.toFixed(1)}s)
                  </button>
                  {hasOutro && (
                    <button
                      type="button"
                      onClick={() => setPreviewStage('outro')}
                      className={`px-2.5 py-1 rounded-md border font-medium tabular-nums ${
                        previewStage === 'outro'
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Outro ({outroDur.toFixed(1)}s)
                    </button>
                  )}
                </div>
              )}

              <div
                className={`relative bg-slate-950 rounded-lg overflow-hidden border border-slate-200 flex items-center justify-center mx-auto ${
                  isPortrait ? 'aspect-[9/16] max-h-[360px]' : 'aspect-video w-full'
                }`}
              >
                {previewStage === 'intro' ? (
                  renderIntroOrOutroPreview(introUrl, introPath, 'Intro')
                ) : previewStage === 'outro' ? (
                  renderIntroOrOutroPreview(outroUrl, outroPath, 'Outro')
                ) : (
                  <>
                    {contestant.previewUrl ? (
                      <>
                        {mapping.blurredBackgroundEnabled && (
                          <video
                            ref={bgVideoRef}
                            src={contestant.previewUrl}
                            muted
                            playsInline
                            preload="auto"
                            style={{
                              filter: `blur(${Math.round((mapping.blurAmount ?? 24) * 0.65)}px) brightness(${mapping.blurBrightness ?? 0.65})`,
                              transform: `scale(${mapping.blurScale ?? 1.12})`,
                              willChange: 'transform',
                            }}
                            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                          />
                        )}
                        <video
                          src={contestant.previewUrl}
                          controls
                          playsInline
                          onPlay={(e) => {
                            const bg = bgVideoRef.current;
                            if (bg) {
                              if (Math.abs(bg.currentTime - e.currentTarget.currentTime) > 0.25) {
                                bg.currentTime = e.currentTarget.currentTime;
                              }
                              void bg.play().catch(() => {});
                            }
                          }}
                          onPause={() => {
                            bgVideoRef.current?.pause();
                          }}
                          onSeeked={(e) => {
                            if (bgVideoRef.current) {
                              bgVideoRef.current.currentTime = e.currentTarget.currentTime;
                            }
                          }}
                          onTimeUpdate={(e) => setCurrentVideoTime(e.currentTarget.currentTime)}
                          style={{
                            transform: `scale(${(mapping.foregroundScalePct ?? 100) / 100})`,
                            borderRadius: `${Math.round((mapping.foregroundRadiusPx ?? 0) * 0.5)}px`,
                          }}
                          className="relative z-10 max-h-full max-w-full object-contain"
                        />
                      </>
                    ) : (
                      <div className="text-center px-6 text-xs text-slate-400">
                        Video nằm trên ổ Windows ({contestant.filePath}).
                      </div>
                    )}

                    {/* Bộ lọc SVG hỗ trợ xem trước tách nền xanh lá (Chroma Green) trên video/ảnh */}
                    <svg className="absolute w-0 h-0 pointer-events-none" aria-hidden="true">
                      <defs>
                        <filter id="bebros-chroma-green-filter" colorInterpolationFilters="sRGB">
                          <feColorMatrix
                            type="matrix"
                            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  2.0 -2.15 2.0 0 1"
                          />
                        </filter>
                      </defs>
                    </svg>

                    {/* Logo / Khung phủ .MOV hoặc .PNG */}
                    {theme.logoOverlay?.enabled && theme.logoOverlay.assetUrl && (
                      theme.logoOverlay.mediaType === 'image' ? (
                        <img
                          src={theme.logoOverlay.assetUrl}
                          alt="Logo"
                          referrerPolicy="no-referrer"
                          style={{
                            left: `${theme.logoOverlay.xPct}%`,
                            top: `${theme.logoOverlay.yPct}%`,
                            opacity: theme.logoOverlay.opacity,
                            mixBlendMode:
                              theme.logoOverlay.alphaMode === 'luma_black' ? 'screen' : 'normal',
                            filter:
                              theme.logoOverlay.alphaMode === 'chroma_green'
                                ? 'url(#bebros-chroma-green-filter)'
                                : theme.logoOverlay.alphaMode === 'luma_black'
                                ? 'brightness(0.94) contrast(1.08)'
                                : undefined,
                            transform: `translate(-50%, -50%) scale(${theme.logoOverlay.scale})`,
                          }}
                          className="pointer-events-none absolute z-20 max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <video
                          src={theme.logoOverlay.assetUrl}
                          autoPlay
                          muted
                          loop={theme.logoOverlay.loopOverlay}
                          playsInline
                          style={{
                            left: `${theme.logoOverlay.xPct}%`,
                            top: `${theme.logoOverlay.yPct}%`,
                            opacity: theme.logoOverlay.opacity,
                            mixBlendMode:
                              theme.logoOverlay.alphaMode === 'luma_black' ? 'screen' : 'normal',
                            filter:
                              theme.logoOverlay.alphaMode === 'chroma_green'
                                ? 'url(#bebros-chroma-green-filter)'
                                : theme.logoOverlay.alphaMode === 'luma_black'
                                ? 'brightness(0.94) contrast(1.08)'
                                : undefined,
                            transform: `translate(-50%, -50%) scale(${theme.logoOverlay.scale})`,
                          }}
                          className="pointer-events-none absolute z-20 max-w-full max-h-full object-contain"
                        />
                      )
                    )}

                    {/* Các lớp Media tự động bổ sung */}
                    {(theme.extraLayers || []).map((layer) => {
                      if (!layer.enabled || !layer.assetUrl) return null;
                      const win = resolveLayerWindow(
                        {
                          isContinuousSpan: layer.isContinuousSpan,
                          anchorMode: layer.anchorMode,
                          startSec: layer.startSec,
                          durationSec: layer.overlayDurationSec,
                        },
                        evalTimeSec,
                        perfDur
                      );
                      if (!win.active) return null;
                      return layer.mediaType === 'image' ? (
                        <img
                          key={layer.id}
                          src={layer.assetUrl}
                          alt={layer.fileName}
                          referrerPolicy="no-referrer"
                          style={{
                            left: `${layer.xPct}%`,
                            top: `${layer.yPct}%`,
                            opacity: layer.opacity,
                            mixBlendMode: layer.alphaMode === 'luma_black' ? 'screen' : 'normal',
                            filter:
                              layer.alphaMode === 'chroma_green'
                                ? 'url(#bebros-chroma-green-filter)'
                                : layer.alphaMode === 'luma_black'
                                ? 'brightness(0.94) contrast(1.08)'
                                : undefined,
                            transform: `translate(-50%, -50%) scale(${layer.scale})`,
                          }}
                          className="pointer-events-none absolute z-20 max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <video
                          key={layer.id}
                          src={layer.assetUrl}
                          autoPlay
                          muted
                          loop={layer.loopOverlay}
                          playsInline
                          style={{
                            left: `${layer.xPct}%`,
                            top: `${layer.yPct}%`,
                            opacity: layer.opacity,
                            mixBlendMode: layer.alphaMode === 'luma_black' ? 'screen' : 'normal',
                            filter:
                              layer.alphaMode === 'chroma_green'
                                ? 'url(#bebros-chroma-green-filter)'
                                : layer.alphaMode === 'luma_black'
                                ? 'brightness(0.94) contrast(1.08)'
                                : undefined,
                            transform: `translate(-50%, -50%) scale(${layer.scale})`,
                          }}
                          className="pointer-events-none absolute z-20 max-w-full max-h-full object-contain"
                        />
                      );
                    })}

                    {/* Đồ họa Popup .MOV / .PNG */}
                    {showPopupGraphic && theme.popupGraphic?.assetUrl && (
                      theme.popupGraphic.mediaType === 'image' ? (
                        <img
                          src={theme.popupGraphic.assetUrl}
                          alt="Popup graphic"
                          referrerPolicy="no-referrer"
                          style={{
                            left: `${theme.popupGraphic.xPct}%`,
                            top: `${theme.popupGraphic.yPct}%`,
                            opacity: theme.popupGraphic.opacity,
                            mixBlendMode:
                              theme.popupGraphic.alphaMode === 'luma_black' ? 'screen' : 'normal',
                            filter:
                              theme.popupGraphic.alphaMode === 'chroma_green'
                                ? 'url(#bebros-chroma-green-filter)'
                                : theme.popupGraphic.alphaMode === 'luma_black'
                                ? 'brightness(0.94) contrast(1.08)'
                                : undefined,
                            transform: `translate(-50%, -50%) scale(${theme.popupGraphic.scale})`,
                          }}
                          className="pointer-events-none absolute z-20 max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <video
                          src={theme.popupGraphic.assetUrl}
                          autoPlay
                          muted
                          playsInline
                          style={{
                            left: `${theme.popupGraphic.xPct}%`,
                            top: `${theme.popupGraphic.yPct}%`,
                            opacity: theme.popupGraphic.opacity,
                            mixBlendMode:
                              theme.popupGraphic.alphaMode === 'luma_black' ? 'screen' : 'normal',
                            filter:
                              theme.popupGraphic.alphaMode === 'chroma_green'
                                ? 'url(#bebros-chroma-green-filter)'
                                : theme.popupGraphic.alphaMode === 'luma_black'
                                ? 'brightness(0.94) contrast(1.08)'
                                : undefined,
                            transform: `translate(-50%, -50%) scale(${theme.popupGraphic.scale})`,
                          }}
                          className="pointer-events-none absolute z-20 max-w-full max-h-full object-contain"
                        />
                      )
                    )}

                    {/* Chữ bảng tên động theo hiệu ứng & tọa độ từ Timeline */}
                    {animState.visible && (previewTopLine || previewBottomLine) && (
                      <div
                        style={{
                          left: `${popup.xPct}%`,
                          top: `${popup.yPct}%`,
                          opacity: animState.alpha,
                          textAlign: popup.textAlign,
                          backgroundColor: popup.showBackgroundBox
                            ? popup.backgroundColor || 'rgba(15, 23, 42, 0.78)'
                            : 'transparent',
                          fontFamily: popup.fontFamily || 'inherit',
                          textShadow:
                            popup.textShadowEnabled !== false
                              ? '0 2px 6px rgba(0, 0, 0, 0.6)'
                              : 'none',
                          transform: `translate(${
                            popup.textAlign === 'center'
                              ? '-50%'
                              : popup.textAlign === 'right'
                              ? '-100%'
                              : '0%'
                          }, -50%) translate(${animState.offsetX * 0.45}px, ${animState.offsetY * 0.45}px) scale(${animState.scale})`,
                        }}
                        className="pointer-events-none absolute z-30 px-3 py-2 rounded-lg max-w-[88%]"
                      >
                        <div
                          style={{
                            color: popup.textColor || '#FFFFFF',
                            fontSize: `${Math.max(11, Math.round((popup.fontSize || 34) * 0.42))}px`,
                            fontWeight: topWeight,
                            fontStyle: popup.topItalic ? 'italic' : 'normal',
                          }}
                          className="leading-tight truncate"
                        >
                          {previewTopLine}
                        </div>
                        <div
                          style={{
                            color: popup.subTextColor || '#E2E8F0',
                            fontSize: `${Math.max(9, Math.round((popup.subFontSize || 21) * 0.42))}px`,
                            fontWeight: botWeight,
                            fontStyle: popup.bottomItalic ? 'italic' : 'normal',
                          }}
                          className="mt-0.5 truncate"
                        >
                          {previewBottomLine}
                        </div>
                      </div>
                    )}

                    {/* Các lớp chữ tự động bổ sung */}
                    {(theme.extraTextLayers || []).map((txtLayer) => {
                      if (!txtLayer.enabled) return null;
                      const win = resolveLayerWindow(
                        {
                          isContinuousSpan: txtLayer.isContinuousSpan,
                          anchorMode: txtLayer.anchorMode,
                          startSec: txtLayer.startSec,
                          durationSec: txtLayer.durationSec,
                        },
                        evalTimeSec,
                        perfDur
                      );
                      if (!win.active) return null;
                      const txt = formatClipGhepLine(txtLayer.template, draftCandidate, mapping);
                      if (!txt) return null;
                      return (
                        <div
                          key={txtLayer.id}
                          style={{
                            left: `${txtLayer.xPct}%`,
                            top: `${txtLayer.yPct}%`,
                            color: txtLayer.textColor,
                            fontFamily: txtLayer.fontFamily || 'Montserrat',
                            fontSize: `${Math.max(10, Math.round((txtLayer.fontSize || 24) * 0.42))}px`,
                            fontWeight: resolveNumericFontWeight(true, txtLayer.boldWeight),
                            fontStyle: txtLayer.italic ? 'italic' : 'normal',
                            backgroundColor: txtLayer.showBackgroundBox
                              ? txtLayer.backgroundColor
                              : 'transparent',
                            transform: 'translate(-50%, -50%)',
                          }}
                          className="pointer-events-none absolute z-30 px-2 py-1 rounded max-w-[85%] truncate"
                        >
                          {txt}
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span>Đối chiếu bảng tên</span>
                <span className="font-mono text-[11px] font-normal text-slate-500 tabular-nums">
                  {popup.startSec.toFixed(1)}s → {(popup.startSec + popup.durationSec).toFixed(1)}s
                </span>
              </div>
              <div className="text-sm font-bold text-slate-900">{previewTopLine}</div>
              <div className="text-xs font-medium text-slate-600">{previewBottomLine}</div>
            </div>

            {contestant.verifiedPlayable && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-3 text-xs text-emerald-800">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Đã kiểm tra {(contestant.exportedExt || 'MP4').toUpperCase()} hợp lệ ({contestant.verifiedDurationSec?.toFixed(1)}s)
                  </span>
                </div>
                {contestant.exportedProjectZipUrl && (
                  <a
                    href={contestant.exportedProjectZipUrl}
                    download={`${itemBaseSafe(contestant.baseName)}_CapCutProject.zip`}
                    className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:underline"
                  >
                    <FolderArchive className="w-3.5 h-3.5" />
                    Tải bản sao dự án
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={isBatchRunning}
            onClick={() => {
              onSave(contestant.id, buildUpdates(), false);
              onTestExport(contestant.id);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FlaskConical className="w-3.5 h-3.5 text-orange-600" />
            Xuất thử thí sinh này
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSave(contestant.id, buildUpdates(), false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              Lưu
            </button>

            <button
              type="button"
              onClick={() => onSave(contestant.id, buildUpdates(), true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors whitespace-nowrap"
            >
              {hasNext ? 'Lưu và sang thí sinh tiếp theo' : 'Lưu và hoàn tất'}
              {hasNext && <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

function itemBaseSafe(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, '_');
}
