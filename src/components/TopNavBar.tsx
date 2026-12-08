import React from 'react';
import { Play, Square } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallControls';

export type WorkspaceTab = 'queue' | 'template' | 'rules' | 'export' | 'bridge';

interface TopNavBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  isBatchRunning: boolean;
  canStartBatch: boolean;
  onStartBatch: () => void;
  onStopBatch: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'queue', label: 'Hàng đợi' },
  { id: 'template', label: 'Giao diện & Timeline' },
  { id: 'rules', label: 'Quy tắc tên file' },
  { id: 'export', label: 'Thiết lập xuất' },
  { id: 'bridge', label: 'App Windows & Bridge' },
];

export const TopNavBar: React.FC<TopNavBarProps> = ({
  activeTab,
  onSelectTab,
  isBatchRunning,
  canStartBatch,
  onStartBatch,
  onStopBatch,
}) => {
  return (
    <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
      {/* Zone 1: Single text element wordmark */}
      <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
        Video Auto Design
      </span>

      {/* Zone 2: Clean single-line text navigation links */}
      <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Điều hướng chính">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-orange-600 ${
                active
                  ? 'text-slate-950 font-semibold'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {item.label}
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-orange-600" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Install App & Primary batch action */}
      <div className="flex items-center gap-2.5 shrink-0">
        <PWAInstallButton onOpenWindowsPackageTab={() => onSelectTab('bridge')} />
        {isBatchRunning ? (
          <button
            type="button"
            onClick={onStopBatch}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Dừng đợt xuất
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartBatch}
            disabled={!canStartBatch}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Sản xuất hàng loạt
          </button>
        )}
      </div>
    </header>
  );
};
