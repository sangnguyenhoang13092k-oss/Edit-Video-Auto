import React, { useCallback, useEffect, useState } from 'react';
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
  Globe,
  GitBranch,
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
import { collectOfflineAppFiles } from '../utils/windowsExeBuilder';
import {
  detectGitHubRepoFromLocation,
  fetchLatestGitHubRelease,
  getGitHubActionsUrl,
  getGitHubPagesUrl,
  getGitHubReleasesPageUrl,
  GitHubReleaseInfo,
  normalizeGitHubRepo,
} from '../utils/githubIntegration';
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

function formatFileSizeMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
  const [isPackagingZip, setIsPackagingZip] = useState(false);
  const [zipNote, setZipNote] = useState('');

  const [repoInput, setRepoInput] = useState(
    () => settings.githubRepo || detectGitHubRepoFromLocation() || ''
  );
  const [ghLoading, setGhLoading] = useState(false);
  const [ghRelease, setGhRelease] = useState<GitHubReleaseInfo | null>(null);
  const [ghError, setGhError] = useState('');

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

  const handleFetchGitHubRelease = useCallback(
    async (rawRepo: string) => {
      const normalized = normalizeGitHubRepo(rawRepo);
      if (normalized !== settings.githubRepo) {
        onUpdateSettings({ githubRepo: normalized });
      }
      if (!normalized || !normalized.includes('/')) {
        setGhRelease(null);
        setGhError('Nhập tên kho GitHub (dạng owner/repo hoặc dán URL GitHub) để lấy file .exe.');
        return;
      }

      setGhLoading(true);
      setGhError('');
      try {
        const res = await fetchLatestGitHubRelease(normalized);
        if (res.ok && res.release) {
          setGhRelease(res.release);
          setGhError('');
        } else {
          setGhRelease(null);
          setGhError(res.error || 'Chưa tìm thấy bản phát hành trên GitHub.');
        }
      } finally {
        setGhLoading(false);
      }
    },
    [onUpdateSettings, settings.githubRepo]
  );

  useEffect(() => {
    const initialRepo = settings.githubRepo || detectGitHubRepoFromLocation();
    if (initialRepo && initialRepo.includes('/')) {
      setRepoInput(initialRepo);
      void handleFetchGitHubRelease(initialRepo);
    }
    // Chỉ tự kiểm tra khi mở tab nếu đã có repo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDownloadWindowsInstallerZip = async () => {
    if (isPackagingZip) return;
    setIsPackagingZip(true);
    setZipNote('Đang đóng gói bộ cài Windows & ứng dụng Offline...');
    try {
      const zip = new JSZip();
      zip.file('install.ps1', toWindowsCRLF(generateWindowsInstallPowerShell(appUrl)));
      zip.file('Cai_Dat_App_Windows.bat', toWindowsCRLF(generateWindowsOneClickInstallerBatch(appUrl)));
      zip.file('Mo_Video_Auto_Design_App.bat', toWindowsCRLF(generateWindowsAppLauncherBatch(appUrl)));
      zip.file('bebros-windows-bridge.mjs', generateWindowsBridgeScript());
      zip.file('Chay_Trinh_Dieu_Khien.bat', toWindowsCRLF(generateWindowsBatchLauncher()));
      zip.file('Chay_Bridge_An.vbs', toWindowsCRLF(generateWindowsHiddenBridgeVbs()));
      zip.file('Huong_Dan_Cai_Dat_Offline.txt', toWindowsCRLF(generateWindowsOfflineReadme(appUrl)));

      const embeddedCount = await collectOfflineAppFiles(zip, (msg) => setZipNote(msg));
      const blob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload('Video-Auto-Design-Windows-App.zip', blob);
      setZipNote(
        embeddedCount > 0
          ? `Đã tải gói cài đặt kèm ${embeddedCount} tệp Offline. Giải nén và bấm đúp Cai_Dat_App_Windows.bat.`
          : 'Đã tải gói cài đặt. Giải nén và bấm đúp Cai_Dat_App_Windows.bat để cài tự động.'
      );
    } finally {
      setIsPackagingZip(false);
    }
  };

  const normalizedRepo = normalizeGitHubRepo(repoInput);
  const hasValidRepo = normalizedRepo.includes('/');
  const gpuSummary =
    bridgeHealth?.gpuEncoders && bridgeHealth.gpuEncoders.length > 0
      ? bridgeHealth.gpuEncoders.join(', ')
      : bridgeState === 'connected'
      ? 'CPU (libx264/x265)'
      : 'Chờ kết nối Bridge';

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <StudioSubBanner
        kicker="GitHub Releases · Windows Offline & Auto-Bridge"
        title="Cài đặt từ GitHub Releases (.exe) & Triển khai Web"
        description="Kết nối trực tiếp với kho GitHub để tải file cài đặt chuẩn NSIS VideoAutoDesign-Setup.exe (kèm Node.js, FFmpeg và bản Offline), hoặc tải gói cài đặt .zip sử dụng ngay trên Windows 10/11."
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
            Kiểm tra Bridge
          </button>
        }
      />

      {/* Phần 1: Tích hợp tải file .exe trực tiếp trên GitHub Releases */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <GitBranch className="w-5 h-5 text-orange-600 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tải bộ cài Windows (.exe) từ GitHub Releases
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Khi đẩy dự án lên GitHub, GitHub Actions tự động biên dịch file <span className="font-mono font-semibold text-slate-700">VideoAutoDesign-Setup.exe</span> chuẩn Windows và xuất Web lên GitHub Pages không lỗi đường dẫn.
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

        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex-1 min-w-[260px]">
            <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="github-repo-input">
              Kho lưu trữ GitHub của bạn (<span className="font-mono">owner/repo</span> hoặc dán URL)
            </label>
            <input
              id="github-repo-input"
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="Ví dụ: sangnguyen/video-auto-design hoặc https://github.com/..."
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              void handleFetchGitHubRelease(repoInput);
            }}
            disabled={ghLoading}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 h-[38px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${ghLoading ? 'animate-spin' : ''}`} />
            {ghLoading ? 'Đang lấy từ GitHub...' : 'Lấy file tải trên GitHub'}
          </button>

          {hasValidRepo && (
            <a
              href={getGitHubPagesUrl(normalizedRepo)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 h-[38px]"
              title="Mở trang web đã xuất trên GitHub Pages"
            >
              <Globe className="w-3.5 h-3.5 text-orange-600" />
              Mở Web GitHub Pages
            </a>
          )}
        </div>

        {ghRelease ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-semibold text-slate-900">
                Bản phát hành: <span className="font-mono text-orange-700">{ghRelease.tagName}</span>
                {ghRelease.releaseName && ghRelease.releaseName !== ghRelease.tagName
                  ? ` · ${ghRelease.releaseName}`
                  : ''}
              </div>
              <a
                href={ghRelease.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
              >
                Xem trên GitHub Releases
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {ghRelease.exeAsset ? (
                <a
                  href={ghRelease.exeAsset.browserDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors whitespace-nowrap tabular-nums"
                >
                  <HardDriveDownload className="w-4 h-4 shrink-0" />
                  Tải {ghRelease.exeAsset.name} ({formatFileSizeMb(ghRelease.exeAsset.sizeBytes)})
                </a>
              ) : (
                <a
                  href={getGitHubActionsUrl(normalizedRepo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  Chưa có file .exe trong Release · Mở GitHub Actions để tạo
                </a>
              )}

              {ghRelease.zipAsset && (
                <a
                  href={ghRelease.zipAsset.browserDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap tabular-nums"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  Tải {ghRelease.zipAsset.name} ({formatFileSizeMb(ghRelease.zipAsset.sizeBytes)})
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs text-slate-600">
            {ghError ? (
              <p className="text-amber-800 font-medium">{ghError}</p>
            ) : (
              <p>
                Sau khi xuất mã nguồn lên GitHub, vào mục <span className="font-semibold text-slate-800">Settings &rarr; Pages</span> chọn nguồn <span className="font-semibold text-slate-800">GitHub Actions</span>. Hệ thống tự đẩy bản Web lên GitHub Pages và xuất bản file <span className="font-mono font-semibold text-slate-800">VideoAutoDesign-Setup.exe</span> trong mục <span className="font-semibold text-slate-800">Releases</span>.
              </p>
            )}
            {hasValidRepo && (
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <a
                  href={getGitHubReleasesPageUrl(normalizedRepo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-orange-700 hover:underline"
                >
                  Mở trang GitHub Releases
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={getGitHubActionsUrl(normalizedRepo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:underline"
                >
                  Kiểm tra GitHub Actions Build
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Phần 2: Gói cài đặt trực tiếp .zip (hoạt động ngay trên Windows, không bị SmartScreen chặn) + PWA */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200">
          <Package className="w-5 h-5 text-orange-600 shrink-0" />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Cài đặt trực tiếp trên máy Windows (không cần chờ GitHub Release)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Dùng gói cài chuẩn <span className="font-mono">Cai_Dat_App_Windows.bat</span> sạch sẽ, không bị Windows Defender chặn nhầm như file <span className="font-mono">.exe</span> tạo từ trình duyệt.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-3 p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between space-y-3">
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-slate-900">
                Gói cài tự động Windows Offline (.zip)
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Tải về giải nén và bấm đúp <span className="font-mono font-semibold text-slate-900">Cai_Dat_App_Windows.bat</span>. Bộ cài tự sao chép ứng dụng Offline, tự cài Node.js &amp; FFmpeg nếu máy chưa có, bật Bridge chạy ngầm khi khởi động Windows, tạo shortcut Desktop và tự kết nối hoàn toàn.
              </p>
              {zipNote && (
                <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 font-medium">
                  {zipNote}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  void handleDownloadWindowsInstallerZip();
                }}
                disabled={isPackagingZip}
                className="inline-flex items-center justify-center gap-2 flex-1 min-w-[220px] px-4 py-2.5 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:bg-orange-400 rounded-lg transition-colors whitespace-nowrap"
              >
                <HardDriveDownload className="w-4 h-4 shrink-0" />
                {isPackagingZip
                  ? 'Đang đóng gói (.zip)...'
                  : 'Tải gói cài đặt Windows (.zip)'}
              </button>

              {bridgeState !== 'connected' && (
                <a
                  href="bebros://start"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  title="Nếu bạn đã cài trên máy, bấm để bật nhanh Bridge chạy ngầm"
                >
                  <Play className="w-3.5 h-3.5 text-orange-600" />
                  Bật Bridge đã cài
                </a>
              )}
            </div>
          </div>

          <div className="lg:col-span-2 p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between space-y-3">
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-slate-900">
                Ghim cửa sổ App qua Edge / Chrome
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Cài thẳng giao diện web hiện tại thành ứng dụng độc lập ngoài Taskbar Windows và lưu bộ nhớ đệm Offline.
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
                Bấm biểu tượng <span className="font-semibold text-slate-900">Cài đặt App</span> ở góc phải thanh địa chỉ Chrome/Edge.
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

      {/* Tùy chọn tải lẻ file cầu nối cho kỹ thuật viên */}
      <details className="bg-white border border-slate-200 rounded-xl p-5 group">
        <summary className="flex items-center justify-between gap-2 cursor-pointer list-none text-sm font-semibold text-slate-800">
          <span className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-orange-600 shrink-0" />
            Tải lẻ file cầu nối thủ công (.mjs / .bat)
          </span>
          <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="pt-4 mt-4 border-t border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() =>
                downloadTextFile('bebros-windows-bridge.mjs', generateWindowsBridgeScript())
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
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
