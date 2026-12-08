import React from 'react';
import { FolderOutput, ShieldCheck, RotateCcw, Sliders, Cloud, LogOut, FolderSearch } from 'lucide-react';
import { User } from 'firebase/auth';
import {
  BatchSettings,
  ExportFps,
  ExportResolution,
  ExportVideoCodec,
  ExportVideoFormat,
} from '../types/studio';
import { StudioSubBanner } from './StudioSubBanner';

interface ExportSettingsViewProps {
  settings: BatchSettings;
  bridgeConnected?: boolean;
  onScanWindowsFolder?: () => void;
  firebaseUser?: User | null;
  firebaseSyncState?: 'idle' | 'saving' | 'synced' | 'error';
  onSignInFirebase?: () => void;
  onSignOutFirebase?: () => void;
  onUpdateSettings: (partial: Partial<BatchSettings>) => void;
  onResetDefaults: () => void;
}

const FORMAT_OPTIONS: Array<{ value: ExportVideoFormat; label: string }> = [
  { value: 'mp4', label: '.mp4 — MP4 (Mặc định · Tương thích mọi máy)' },
  { value: 'mov', label: '.mov — MOV (QuickTime / Dựng phim)' },
  { value: 'mkv', label: '.mkv — MKV (Matroska · An toàn khi mất điện)' },
  { value: 'webm', label: '.webm — WebM (Chuẩn Web gọn nhẹ)' },
];

const CODEC_OPTIONS: Array<{ value: ExportVideoCodec; label: string }> = [
  { value: 'h264', label: 'H.264 / AVC (Chuẩn phổ biến · Mượt nhất)' },
  { value: 'h265', label: 'H.265 / HEVC (Dung lượng nhẹ · Nét cao)' },
  { value: 'vp9', label: 'VP9 (Chuẩn Web / MKV / MP4)' },
];

const RESOLUTION_OPTIONS: Array<{ value: ExportResolution; label: string }> = [
  { value: '480p', label: '480p SD (Xuất nhanh, tệp nhẹ)' },
  { value: '720p', label: '720p HD (Mặc định · Cân bằng nét & tốc độ)' },
  { value: '1080p', label: '1080p Full HD (Sắc nét cao)' },
];

const FPS_OPTIONS: Array<{ value: ExportFps; label: string }> = [
  { value: 24, label: '24 fps (Điện ảnh)' },
  { value: 25, label: '25 fps (PAL)' },
  { value: 30, label: '30 fps (Mặc định · Chuẩn CFR mượt mà)' },
  { value: 50, label: '50 fps (Chuyển động cao PAL)' },
  { value: 60, label: '60 fps (Siêu mượt)' },
];

export function formatCodecDisplayName(codec: ExportVideoCodec): string {
  if (codec === 'h265') return 'H.265 (HEVC)';
  if (codec === 'vp9') return 'VP9';
  return 'H.264 (AVC)';
}

export const ExportSettingsView: React.FC<ExportSettingsViewProps> = ({
  settings,
  bridgeConnected = false,
  onScanWindowsFolder,
  firebaseUser = null,
  firebaseSyncState = 'idle',
  onSignInFirebase,
  onSignOutFirebase,
  onUpdateSettings,
  onResetDefaults,
}) => {
  const handleFormatChange = (nextFormat: ExportVideoFormat) => {
    let nextCodec = settings.codec;
    if (nextFormat === 'webm' && nextCodec !== 'vp9') {
      nextCodec = 'vp9';
    } else if (nextFormat === 'mov' && nextCodec === 'vp9') {
      nextCodec = 'h264';
    }
    onUpdateSettings({ format: nextFormat, codec: nextCodec });
  };

  const handleCodecChange = (nextCodec: ExportVideoCodec) => {
    let nextFormat = settings.format;
    if (nextFormat === 'webm' && nextCodec !== 'vp9') {
      nextFormat = 'mp4';
    } else if (nextFormat === 'mov' && nextCodec === 'vp9') {
      nextFormat = 'mkv';
    }
    onUpdateSettings({ codec: nextCodec, format: nextFormat });
  };

  const handleResetExportPreset = () => {
    onUpdateSettings({
      format: 'mp4',
      codec: 'h264',
      resolution: '720p',
      fps: 30,
    });
  };

  const isDefaultPreset =
    settings.format === 'mp4' &&
    settings.codec === 'h264' &&
    settings.resolution === '720p' &&
    settings.fps === 30;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <StudioSubBanner
        kicker="Định Dạng & Tốc Độ Khung Hình"
        title="Thiết lập thư mục & Định dạng video đầu ra"
        description="Tùy chỉnh đuôi video, chuẩn mã hóa (codec), độ phân giải và tốc độ khung hình CFR (mặc định 30fps)."
        metaText={`${settings.format.toUpperCase()} · ${formatCodecDisplayName(settings.codec)} · ${settings.resolution} · ${settings.fps}fps CFR`}
        tone="orange"
        actions={
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
            Khôi phục toàn bộ mặc định
          </button>
        }
      />

      {/* Khối tùy chỉnh Định dạng, Codec, Độ phân giải & FPS */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-orange-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Định dạng, Chuẩn đầu ra & Tốc độ khung hình (FPS)
            </h2>
          </div>

          {!isDefaultPreset && (
            <button
              type="button"
              onClick={handleResetExportPreset}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-orange-800 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-md transition-colors whitespace-nowrap"
            >
              Về chuẩn mặc định (MP4 · H.264 · 720p · 30fps)
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              className="block text-xs font-semibold text-slate-700 mb-1.5"
              htmlFor="export-format-select"
            >
              Đuôi file video xuất ra
            </label>
            <select
              id="export-format-select"
              value={settings.format}
              onChange={(e) => handleFormatChange(e.target.value as ExportVideoFormat)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            >
              {FORMAT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="block text-xs font-semibold text-slate-700 mb-1.5"
              htmlFor="export-codec-select"
            >
              Chuẩn mã hóa đầu ra (Codec)
            </label>
            <select
              id="export-codec-select"
              value={settings.codec}
              onChange={(e) => handleCodecChange(e.target.value as ExportVideoCodec)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            >
              {CODEC_OPTIONS.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  disabled={
                    (settings.format === 'webm' && opt.value !== 'vp9') ||
                    (settings.format === 'mov' && opt.value === 'vp9')
                  }
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="block text-xs font-semibold text-slate-700 mb-1.5"
              htmlFor="export-resolution-select"
            >
              Độ phân giải chuẩn đầu ra
            </label>
            <select
              id="export-resolution-select"
              value={settings.resolution}
              onChange={(e) => onUpdateSettings({ resolution: e.target.value as ExportResolution })}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600 tabular-nums"
            >
              {RESOLUTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                className="block text-xs font-semibold text-slate-700"
                htmlFor="export-fps-select"
              >
                Tốc độ khung hình (FPS)
              </label>
              {settings.fps !== 30 && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ fps: 30 })}
                  className="text-[11px] font-semibold text-orange-700 hover:underline whitespace-nowrap"
                >
                  Đặt về 30fps mặc định
                </button>
              )}
            </div>
            <select
              id="export-fps-select"
              value={settings.fps}
              onChange={(e) => onUpdateSettings({ fps: Number(e.target.value) as ExportFps })}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600 tabular-nums"
            >
              {FPS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="text-xs text-slate-500 leading-relaxed pt-1">
          Hệ thống xuất theo chuẩn tốc độ khung hình cố định (CFR) tại đúng mức FPS đã chọn (mặc định{' '}
          <span className="font-semibold text-slate-700 tabular-nums">30fps</span>) để triệt tiêu tình trạng rơi khung hình và giật cục khi ghép nhiều lớp nhãn tên, nền mờ và logo.
        </p>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-slate-200">
          <FolderOutput className="w-4 h-4 text-orange-600" />
          <h2 className="text-base font-semibold text-slate-900">Đường dẫn mặc định trên Windows 10</h2>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="export-source-dir">
            Thư mục video thí sinh nguồn
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="export-source-dir"
              type="text"
              value={settings.sourceFolder}
              onChange={(e) => onUpdateSettings({ sourceFolder: e.target.value })}
              className="flex-1 min-w-[220px] px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            />
            {onScanWindowsFolder && (
              <button
                type="button"
                onClick={onScanWindowsFolder}
                disabled={!bridgeConnected}
                title={
                  bridgeConnected
                    ? 'Quét trực tiếp thư mục ổ G: qua Trình điều khiển Windows'
                    : 'Cần kết nối Trình điều khiển Windows để quét trực tiếp ổ G:'
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
              >
                <FolderSearch className="w-3.5 h-3.5" />
                Quét ổ G:
              </button>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="export-output-dir">
            Thư mục xuất file đầu ra
          </label>
          <input
            id="export-output-dir"
            type="text"
            value={settings.outputFolder}
            onChange={(e) => onUpdateSettings({ outputFolder: e.target.value })}
            className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
          />
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-slate-200">
          <ShieldCheck className="w-4 h-4 text-emerald-700" />
          <h2 className="text-base font-semibold text-slate-900">
            Thông số xuất & Kiểm tra hậu kiểm sau mỗi lượt
          </h2>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
            <dt className="text-xs text-slate-500">Định dạng & Chuẩn hiện tại</dt>
            <dd className="font-semibold text-slate-900 mt-1 tabular-nums">
              {settings.format.toUpperCase()} · {formatCodecDisplayName(settings.codec)} ·{' '}
              {settings.resolution} · {settings.fps} fps (CFR)
            </dd>
          </div>
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
            <dt className="text-xs text-slate-500">Quy tắc đặt tên file đầu ra</dt>
            <dd className="font-semibold text-slate-900 mt-1 font-mono text-xs">
              [Tên file nguồn].{settings.format}
            </dd>
          </div>
        </dl>

        <ul className="space-y-2 text-xs text-slate-600 leading-relaxed pt-1">
          <li>
            1. Mỗi thí sinh được dựng từ một bản sao mới của project{' '}
            <span className="font-semibold text-slate-800">Video Mẫu Thí Sinh</span>, project mẫu gốc không bị thay đổi.
          </li>
          <li>
            2. Sau khi xuất xong từng file, hệ thống kiểm tra tệp đầu ra đã tồn tại, mở đọc được và khớp thời lượng theo timeline (Intro + biểu diễn + Outro).
          </li>
          <li>
            3. Nếu kiểm tra đạt: tự động đóng và xóa bản sao project vừa dựng để tiết kiệm ổ đĩa.
          </li>
          <li>
            4. Nếu gặp lỗi: giữ nguyên bản sao project để kiểm tra trực tiếp trong CapCut PC, ghi rõ nguyên nhân tại dòng lỗi và tiếp tục xử lý thí sinh kế tiếp.
          </li>
        </ul>
      </section>

      {onSignInFirebase && onSignOutFirebase && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-orange-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Đồng bộ cấu hình lên đám mây Firebase (videocapc)
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-400">videocapc</span>
          </div>

          {firebaseUser ? (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {firebaseUser.email || firebaseUser.displayName}
                </div>
                <div className="text-xs text-slate-500">
                  {firebaseSyncState === 'saving'
                    ? 'Đang lưu lên Firestore...'
                    : firebaseSyncState === 'error'
                    ? 'Lỗi đồng bộ Firestore (vẫn giữ bản lưu cục bộ)'
                    : 'Đã đồng bộ mẫu, timeline, định dạng xuất & quy tắc lên Firebase'}
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOutFirebase}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Đăng xuất Firebase
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-slate-600 max-w-lg leading-relaxed">
                Cấu hình hiện đang tự động lưu trên máy (trình duyệt / app offline). Đăng nhập tài khoản Google nếu bạn muốn đồng bộ mẫu và quy tắc sang máy tính khác qua Firebase.
              </p>
              <button
                type="button"
                onClick={onSignInFirebase}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-orange-800 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Cloud className="w-4 h-4 text-orange-600" />
                Đăng nhập Google để lưu Firebase
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
