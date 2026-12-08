import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  Wifi,
  WifiOff,
  Download,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Terminal,
  Package,
  MonitorDown,
  ExternalLink,
  HardDriveDownload,
  Cpu,
  Play,
  ChevronDown,
} from 'lucide-react';
import {
  BatchSettings,
  BridgeConnectionState,
  BridgeHealthInfo,
} from '../types/studio';
import {
  generateWindowsAppLauncherBatch,
  generateWindowsBatchLauncher,
  generateWindowsBridgeScript,
  generateWindowsHiddenBridgeVbs,
  generateWindowsInstallPowerShell,
  generateWindowsOfflineReadme,
  generateWindowsOneClickInstallerBatch,
} from '../utils/windowsAgentScript';
import { buildWindowsInstallerExe } from '../utils/windowsExeBuilder';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { StudioSubBanner } from './StudioSubBanner';

interface WindowsBridgeViewProps {
  settings: BatchSettings;
  bridgeState: BridgeConnectionState;
  bridgeHealth: BridgeHealthInfo | null;
  onUpdateSettings: (partial: Partial<BatchSettings>) => void;
  onCheckBridge: () => void;
}

function toWindowsCRLF(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

function triggerBlobDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function downloadTextFile(filename: string, content: string, crlf = false) {
  const payload = crlf ? toWindowsCRLF(content) : content;
  triggerBlobDownload(filename, new Blob([payload], { type: 'text/plain;charset=utf-8' }));
}

export const WindowsBridgeView: React.FC<WindowsBridgeViewProps> = ({
  settings,
  bridgeState,
  bridgeHealth,
  onUpdateSettings,
  onCheckBridge,
}) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [swReady, setSwReady] = useState(false);
  const [isPackagingExe, setIsPackagingExe] = useState(false);
  const [isPackagingZip, setIsPackagingZip] = useState(false);
  const [packagingNote, setPackagingNote] = useState<string>('');
  const [exeError, setExeError] = useState<string>('');

  const appUrl =
    typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:47821';
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;

  useEffect(() => {
    let active = true;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (active && reg) {
            setSwReady(true);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadWindowsExe = async () => {
    if (isPackagingExe) return;
    setIsPackagingExe(true);
    setExeError('');
    setPackagingNote('Đang khởi tạo bộ cài đặt .exe...');
    try {
      const result = await buildWindowsInstallerExe({
        appUrl,
        includeOfflineApp: true,
        onProgress: (msg) => setPackagingNote(msg),
      });
      triggerBlobDownload(result.fileName, result.blob);
      setPackagingNote(
        result.embeddedAppFileCount > 0
          ? `Đã tạo ${result.fileName} kèm ${result.embeddedAppFileCount} tệp ứng dụng Offline.`
          : `Đã tạo ${result.fileName}. Bấm chạy tệp vừa tải để cài tự động lên Windows.`
      );
    } catch (err) {
      setExeError(err instanceof Error ? err.message : 'Không thể đóng gói tệp .exe.');
      setPackagingNote('');
    } finally {
      setIsPackagingExe(false);
    }
  };

  const handleDownloadWindowsInstallerZip = async () => {
    if (isPackagingZip) return;
    setIsPackagingZip(true);
    try {
      const zip = new JSZip();
      zip.file('install.ps1', toWindowsCRLF(generateWindowsInstallPowerShell(appUrl)));
      zip.file('Cai_Dat_App_Windows.bat', toWindowsCRLF(generateWindowsOneClickInstallerBatch(appUrl)));
      zip.file('Mo_Video_Auto_Design_App.bat', toWindowsCRLF(generateWindowsAppLauncherBatch(appUrl)));
      zip.file('bebros-windows-bridge.mjs', generateWindowsBridgeScript());
      zip.file('Chay_Trinh_Dieu_Khien.bat', toWindowsCRLF(generateWindowsBatchLauncher()));
      zip.file('Chay_Bridge_An.vbs', toWindowsCRLF(generateWindowsHiddenBridgeVbs()));
      zip.file('Huong_Dan_Cai_Dat_Offline.txt', toWindowsCRLF(generateWindowsOfflineReadme(appUrl)));

      const blob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload('Video-Auto-Design-Windows-App.zip', blob);
    } finally {
      setIsPackagingZip(false);
    }
  };

  const gpuSummary =
    bridgeHealth?.gpuEncoders && bridgeHealth.gpuEncoders.length > 0
      ? bridgeHealth.gpuEncoders.join(', ')
      : bridgeState === 'connected'
      ? 'CPU (libx264/x265)'
      : 'Chờ kết nối Bridge';

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <StudioSubBanner
        kicker="Windows Desktop & Chế Độ Offline"
        title="Bộ cài đặt Video Auto Design (.exe) & Tự động kết nối"
        description="Tải 1 tệp .exe duy nhất để cài thành ứng dụng Windows chạy Offline hoàn toàn, tự cài FFmpeg/Node.js, tự bật trình điều khiển ngầm và tự động kết nối mỗi khi mở máy."
        metaText={`Cổng cục bộ: ${settings.localAgentUrl} · ${
          bridgeState === 'connected' ? 'Bridge đã tự kết nối' : 'Đang tự dò Bridge ngầm'
        }`}
        tone="slate"
        actions={
          <button
            type="button"
            onClick={onCheckBridge}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${bridgeState === 'checking' ? 'animate-spin' : ''}`} />
            Kiểm tra ngay
          </button>
        }
      />

      {/* Bộ cài 1 file .exe duy nhất + PWA */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <Package className="w-5 h-5 text-orange-600 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Cài đặt hoàn chỉnh lên máy tính Windows 10/11
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Không cần thao tác dòng lệnh thủ công — bấm 1 file cài đặt duy nhất để sử dụng trọn bộ.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-slate-600">
            <span className={swReady ? 'text-emerald-700 font-semibold' : 'text-slate-600'}>
              {swReady ? 'Bộ nhớ Offline: Sẵn sàng' : 'Bộ nhớ Offline: Đang kích hoạt'}
            </span>
            <span aria-hidden="true">·</span>
            <span className={isOnline ? 'text-slate-700' : 'text-amber-700 font-semibold'}>
              {isOnline ? 'Mạng: Đang kết nối' : 'Đang chạy Offline'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Anchor chính: Bộ cài .exe duy nhất */}
          <div className="lg:col-span-3 p-5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Bộ cài tự động 1-Click (.exe) — Chạy Offline & Auto-Bridge
                </h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Tệp <span className="font-mono font-semibold text-slate-900">VideoAutoDesign-Setup.exe</span> tự động giải nén ứng dụng vào máy, cài đặt Node.js &amp; FFmpeg (hỗ trợ GPU NVENC/QSV/AMF nếu có), bật Bridge chạy ngầm khi khởi động Windows, tạo shortcut ngoài Desktop và tự kết nối không cần thao tác tay.
              </p>

              {packagingNote && (
                <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 font-medium tabular-nums">
                  {packagingNote}
                </div>
              )}
              {exeError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 font-medium">
                  {exeError}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void handleDownloadWindowsExe();
                  }}
                  disabled={isPackagingExe}
                  className="inline-flex items-center justify-center gap-2 flex-1 min-w-[230px] px-4 py-2.5 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:bg-orange-400 rounded-lg transition-colors whitespace-nowrap"
                >
                  <HardDriveDownload className="w-4 h-4 shrink-0" />
                  {isPackagingExe
                    ? 'Đang đóng gói VideoAutoDesign-Setup.exe...'
                    : 'Tải VideoAutoDesign-Setup.exe'}
                </button>

                {bridgeState !== 'connected' && (
                  <a
                    href="bebros://start"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    title="Nếu bạn đã cài .exe trước đó, bấm để đánh thức Bridge chạy ngầm"
                  >
                    <Play className="w-3.5 h-3.5 text-orange-600" />
                    Bật Bridge đã cài
                  </a>
                )}
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Lưu ý Windows SmartScreen: nếu thấy thông báo bảo vệ tệp tải từ Internet, chọn <span className="font-semibold text-slate-700">More info</span> &rarr; <span className="font-semibold text-slate-700">Run anyway</span> để tiếp tục cài đặt.
              </p>
            </div>
          </div>

          {/* Cài nhanh qua Edge / Chrome PWA */}
          <div className="lg:col-span-2 p-5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">
                Cài nhanh cửa sổ App (Edge / Chrome)
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Ghim thẳng giao diện Video Auto Design thành cửa sổ độc lập trên thanh Taskbar Windows và lưu bộ nhớ đệm offline trong trình duyệt.
              </p>
            </div>

            {isInstalled ? (
              <div className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Đang chạy dưới dạng App độc lập
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={() => {
                  void install();
                }}
                className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <MonitorDown className="w-4 h-4 shrink-0" />
                Cài đặt thành App Windows
              </button>
            ) : inIframe ? (
              <a
                href={appUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-4 h-4 text-orange-600 shrink-0" />
                Mở cửa sổ riêng để cài PWA
              </a>
            ) : (
              <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2.5">
                Bấm biểu tượng <span className="font-semibold text-slate-900">Cài đặt App</span> ở góc phải thanh địa chỉ Chrome/Edge để ghim ra Desktop.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Trạng thái tự động kết nối */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {bridgeState === 'connected' ? (
              <Wifi className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <WifiOff className="w-5 h-5 text-amber-600 shrink-0" />
            )}
            <div>
              <div className="text-base font-semibold text-slate-900">
                {bridgeState === 'connected'
                  ? 'Đã tự động kết nối trình điều khiển Windows'
                  : bridgeState === 'checking'
                  ? 'Đang tự động tìm trình điều khiển Windows...'
                  : 'Đang chờ trình điều khiển Windows (tự động dò mỗi 2.5s)'}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Cổng cục bộ: <span className="font-mono">{settings.localAgentUrl}</span>
                {bridgeHealth?.lastCheckedAt && ` · Kiểm tra lúc ${bridgeHealth.lastCheckedAt}`}
                {bridgeHealth?.autoStartEnabled && ' · Đã bật khởi động cùng Windows'}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-200 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-2">
            {bridgeHealth?.connected ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span className="truncate">Node.js Local Bridge</span>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-2">
            {bridgeHealth?.capcutDetected ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span className="truncate">Thư mục dự án CapCut PC</span>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-2 tabular-nums">
            {bridgeHealth?.ffmpegDetected && bridgeHealth?.ffprobeDetected ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span className="truncate">
              FFmpeg ({settings.format.toUpperCase()} · {settings.fps}fps)
            </span>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-2">
            <Cpu
              className={`w-4 h-4 shrink-0 ${
                bridgeHealth?.gpuEncoders?.length ? 'text-emerald-600' : 'text-slate-400'
              }`}
            />
            <span className="truncate" title={gpuSummary}>
              GPU: {gpuSummary}
            </span>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="agent-url-input">
            Địa chỉ cổng trình điều khiển
          </label>
          <input
            id="agent-url-input"
            type="text"
            value={settings.localAgentUrl}
            onChange={(e) => onUpdateSettings({ localAgentUrl: e.target.value })}
            className="w-full max-w-sm px-3 py-1.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
          />
        </div>
      </section>

      {/* Tùy chọn thủ công (gọn trong details để giao diện chính 1-click sạch sẽ) */}
      <details className="bg-white border border-slate-200 rounded-xl p-5 group">
        <summary className="flex items-center justify-between gap-2 cursor-pointer list-none text-sm font-semibold text-slate-800">
          <span className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-orange-600 shrink-0" />
            Tùy chọn tải thủ công cho kỹ thuật viên (.zip / .mjs / .bat)
          </span>
          <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="pt-4 mt-4 border-t border-slate-200 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Dùng khi máy không cho chạy trực tiếp tệp <span className="font-mono">.exe</span> hoặc bạn muốn tự cấu hình thư mục Node.js/FFmpeg riêng.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                void handleDownloadWindowsInstallerZip();
              }}
              disabled={isPackagingZip}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-500 rounded-lg transition-colors whitespace-nowrap"
            >
              <HardDriveDownload className="w-4 h-4" />
              {isPackagingZip ? 'Đang đóng gói (.zip)...' : 'Tải gói cài đặt (.zip)'}
            </button>

            <button
              type="button"
              onClick={() =>
                downloadTextFile('bebros-windows-bridge.mjs', generateWindowsBridgeScript())
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Tải bebros-windows-bridge.mjs
            </button>

            <button
              type="button"
              onClick={() =>
                downloadTextFile('Chay_Trinh_Dieu_Khien.bat', generateWindowsBatchLauncher(), true)
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Tải Chay_Trinh_Dieu_Khien.bat
            </button>
          </div>
        </div>
      </details>
    </div>
  );
};
