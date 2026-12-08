import React, { useState } from 'react';
import { MonitorDown, ExternalLink, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  onOpenWindowsPackageTab?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  onOpenWindowsPackageTab,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const inIframe =
    typeof window !== 'undefined' && window.self !== window.top;
  const appUrl =
    typeof window !== 'undefined' ? window.location.origin : '/';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-orange-800 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
        title="Cài đặt thành ứng dụng Windows chạy offline"
      >
        <MonitorDown className="w-3.5 h-3.5 text-orange-600" />
        Cài App Windows
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuideModal(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
        title="Đóng gói & cài đặt chạy offline trên Windows"
      >
        <MonitorDown className="w-3.5 h-3.5 text-orange-600" />
        {isIOS ? 'Cài trên iOS' : 'Cài App Windows'}
      </button>

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {isIOS
                    ? 'Cài đặt ứng dụng trên iPhone / iPad'
                    : 'Cài đặt thành App Windows (chạy Offline)'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tạo biểu tượng ngoài màn hình Desktop & dùng không cần mạng Internet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Đóng hướng dẫn"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-slate-700 space-y-2 list-decimal list-inside bg-slate-50 border border-slate-200 rounded-xl p-4">
                <li>
                  Nhấn nút <strong>Chia sẻ (Share)</strong> ở thanh công cụ Safari.
                </li>
                <li>
                  Cuộn xuống và chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-slate-700">
                <div className="bg-orange-50/70 border border-orange-200 rounded-xl p-4 space-y-2">
                  <div className="font-semibold text-orange-950">
                    Cách 1: Cài trực tiếp làm App Windows trên Chrome / Edge
                  </div>
                  <ol className="space-y-1.5 list-decimal list-inside text-slate-700">
                    {inIframe && (
                      <li>
                        Mở ứng dụng ở tab riêng (do khung xem trước không cho bật hộp thoại cài App của trình duyệt).
                      </li>
                    )}
                    <li>
                      Trên <strong>Microsoft Edge</strong> hoặc <strong>Google Chrome</strong>, bấm biểu tượng <strong>Cài đặt App</strong> ở góc phải thanh địa chỉ (hoặc Menu → <em>Ứng dụng / Apps → Cài đặt Video Auto Design</em>).
                    </li>
                    <li>
                      Sau khi cài 1 lần, toàn bộ giao diện & bộ xuất video WebCodecs được lưu sẵn trên máy Windows để <strong>chạy 100% Offline</strong>.
                    </li>
                  </ol>
                  {inIframe && (
                    <a
                      href={appUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 mt-1 px-3.5 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Mở cửa sổ riêng để cài App
                    </a>
                  )}
                </div>

                {onOpenWindowsPackageTab && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                    <div className="font-semibold text-slate-900">
                      Cách 2: Tải gói cài đặt Desktop Windows (.zip)
                    </div>
                    <p className="text-slate-600">
                      Tạo Shortcut ngoài Desktop để bật đồng thời cửa sổ App Windows và trình xuất FFmpeg cục bộ trên máy.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setShowGuideModal(false);
                        onOpenWindowsPackageTab();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
                    >
                      Mở trang Tải gói cài App Windows
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Chế độ Offline — Đang chạy từ dữ liệu lưu cục bộ trên máy</span>
    </div>
  );
};
