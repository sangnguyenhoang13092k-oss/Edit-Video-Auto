import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  FolderOpen,
  FlaskConical,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  XCircle,
  Download,
  FilePlus2,
  SlidersHorizontal,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RotateCw,
  Play,
  X,
} from 'lucide-react';
import { ContestantItem, ContestantStatus } from '../types/studio';
import HERO_BANNER_IMAGE from '../assets/images/studio_editing_hero_banner_1796631052283.jpg';

interface ContestantQueueViewProps {
  contestants: ContestantItem[];
  selectedId: string | null;
  isBatchRunning: boolean;
  isDownloadingAll?: boolean;
  defaultExportFormat?: string;
  exportSummaryLabel?: string;
  hasTemplate: boolean;
  bridgeConnected?: boolean;
  onScanWindowsFolder?: () => void;
  onSelectContestant: (id: string) => void;
  onPickBrowserVideos: (files: FileList) => void;
  onAddIndividualVideos: (files: FileList) => void;
  onTestExportOne: (id: string) => void;
  onDownloadAllVideos: () => void;
  onRetryFailedRows: () => void;
  onRetrySingleRow: (id: string) => void;
  onOpenTemplateTab: () => void;
}

type FilterMode = 'all' | 'needs_review' | 'ready' | 'completed' | 'error';

type SortOption =
  | 'default'
  | 'hoTen_asc'
  | 'hoTen_desc'
  | 'fileName_asc'
  | 'fileName_desc'
  | 'sbd_asc'
  | 'sbd_desc'
  | 'bangThi_asc'
  | 'bangThi_desc'
  | 'nhom_asc'
  | 'nhom_desc'
  | 'duration_desc'
  | 'duration_asc';

const VI_COLLATOR = new Intl.Collator('vi', {
  sensitivity: 'base',
  numeric: true,
});

function compareStringsNatural(a: string, b: string, desc: boolean): number {
  const va = a.trim();
  const vb = b.trim();
  if (!va && !vb) return 0;
  if (!va) return 1;
  if (!vb) return -1;
  const cmp = VI_COLLATOR.compare(va, vb);
  return desc ? -cmp : cmp;
}

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function renderStatusCell(item: ContestantItem) {
  switch (item.status) {
    case 'needs_review':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Cần kiểm tra
        </span>
      );
    case 'ready':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          Chờ xử lý
        </span>
      );
    case 'queued':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-700">
          <Clock className="w-3.5 h-3.5 text-orange-500 shrink-0" />
          Đang xếp hàng
        </span>
      );
    case 'building':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          Đang dựng ({item.progressPercent}%)
        </span>
      );
    case 'exporting':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          Đang xuất ({item.progressPercent}%)
        </span>
      );
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Hoàn tất
        </span>
      );
    case 'error':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          Lỗi
        </span>
      );
  }
}

export const ContestantQueueView: React.FC<ContestantQueueViewProps> = ({
  contestants,
  selectedId,
  isBatchRunning,
  isDownloadingAll = false,
  defaultExportFormat = 'mp4',
  exportSummaryLabel,
  hasTemplate,
  bridgeConnected = false,
  onScanWindowsFolder,
  onSelectContestant,
  onPickBrowserVideos,
  onAddIndividualVideos,
  onTestExportOne,
  onDownloadAllVideos,
  onRetryFailedRows,
  onRetrySingleRow,
  onOpenTemplateTab,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [selectedNhom, setSelectedNhom] = useState<string>('all');
  const [selectedBang, setSelectedBang] = useState<string>('all');
  const [sortOption, setSortOption] = useState<SortOption>('default');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [previewVideoItem, setPreviewVideoItem] = useState<ContestantItem | null>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);

  const uniqueGroups = useMemo(() => {
    const set = new Set<string>();
    for (const c of contestants) {
      const v = c.nhom.trim();
      if (v) set.add(v);
    }
    return Array.from(set).sort((a, b) => VI_COLLATOR.compare(a, b));
  }, [contestants]);

  const uniqueBoards = useMemo(() => {
    const set = new Set<string>();
    for (const c of contestants) {
      const v = c.bangThi.trim();
      if (v) set.add(v);
    }
    return Array.from(set).sort((a, b) => VI_COLLATOR.compare(a, b));
  }, [contestants]);

  const counts = useMemo(() => {
    let needsReview = 0;
    let ready = 0;
    let completed = 0;
    let error = 0;
    let downloadable = 0;
    for (const c of contestants) {
      if (c.status === 'needs_review') needsReview++;
      else if (c.status === 'completed') {
        completed++;
        if (c.exportedBlobUrl || c.outputFilePath) downloadable++;
      } else if (c.status === 'error') error++;
      else ready++;
    }
    return { total: contestants.length, needsReview, ready, completed, error, downloadable };
  }, [contestants]);

  const filteredContestants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = contestants.filter((c) => {
      if (filterMode === 'needs_review' && c.status !== 'needs_review') return false;
      if (
        filterMode === 'ready' &&
        !(['ready', 'queued', 'building', 'exporting'] as ContestantStatus[]).includes(c.status)
      ) {
        return false;
      }
      if (filterMode === 'completed' && c.status !== 'completed') return false;
      if (filterMode === 'error' && c.status !== 'error') return false;

      if (selectedNhom !== 'all' && c.nhom.trim() !== selectedNhom) return false;
      if (selectedBang !== 'all' && c.bangThi.trim() !== selectedBang) return false;

      if (!q) return true;
      return (
        c.fileName.toLowerCase().includes(q) ||
        c.hoTen.toLowerCase().includes(q) ||
        c.sbd.toLowerCase().includes(q) ||
        c.nhom.toLowerCase().includes(q) ||
        c.bangThi.toLowerCase().includes(q)
      );
    });

    if (sortOption === 'default') return list;

    return [...list].sort((a, b) => {
      switch (sortOption) {
        case 'hoTen_asc':
          return compareStringsNatural(a.hoTen, b.hoTen, false);
        case 'hoTen_desc':
          return compareStringsNatural(a.hoTen, b.hoTen, true);
        case 'fileName_asc':
          return compareStringsNatural(a.fileName, b.fileName, false);
        case 'fileName_desc':
          return compareStringsNatural(a.fileName, b.fileName, true);
        case 'sbd_asc':
          return compareStringsNatural(a.sbd, b.sbd, false);
        case 'sbd_desc':
          return compareStringsNatural(a.sbd, b.sbd, true);
        case 'bangThi_asc':
          return (
            compareStringsNatural(a.bangThi, b.bangThi, false) ||
            compareStringsNatural(a.hoTen, b.hoTen, false)
          );
        case 'bangThi_desc':
          return (
            compareStringsNatural(a.bangThi, b.bangThi, true) ||
            compareStringsNatural(a.hoTen, b.hoTen, false)
          );
        case 'nhom_asc':
          return (
            compareStringsNatural(a.nhom, b.nhom, false) ||
            compareStringsNatural(a.hoTen, b.hoTen, false)
          );
        case 'nhom_desc':
          return (
            compareStringsNatural(a.nhom, b.nhom, true) ||
            compareStringsNatural(a.hoTen, b.hoTen, false)
          );
        case 'duration_desc':
          return (b.durationSec || 0) - (a.durationSec || 0);
        case 'duration_asc':
          return (a.durationSec || 0) - (b.durationSec || 0);
        default:
          return 0;
      }
    });
  }, [contestants, filterMode, searchQuery, selectedNhom, selectedBang, sortOption]);

  const hasActiveFilters =
    filterMode !== 'all' ||
    searchQuery.trim() !== '' ||
    selectedNhom !== 'all' ||
    selectedBang !== 'all' ||
    sortOption !== 'default';

  const toggleColumnSort = (
    ascOpt: SortOption,
    descOpt: SortOption,
    defaultFirst: 'asc' | 'desc' = 'asc'
  ) => {
    setSortOption((prev) => {
      if (prev === ascOpt) return descOpt;
      if (prev === descOpt) return 'default';
      return defaultFirst === 'desc' ? descOpt : ascOpt;
    });
  };

  const renderSortIcon = (ascOpt: SortOption, descOpt: SortOption) => {
    if (sortOption === ascOpt) return <ArrowUp className="w-3.5 h-3.5 text-orange-600 shrink-0" />;
    if (sortOption === descOpt) return <ArrowDown className="w-3.5 h-3.5 text-orange-600 shrink-0" />;
    return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  };

  const firstTestCandidate =
    contestants.find((c) => c.id === selectedId) ||
    contestants.find((c) => c.status !== 'completed') ||
    contestants[0];

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      <input
        ref={folderInputRef}
        type="file"
        className="hidden"
        webkitdirectory=""
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onPickBrowserVideos(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        className="hidden"
        accept="video/*,.mp4,.mov,.mkv,.avi"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onAddIndividualVideos(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Primary Studio Hero Banner (Dark contrast backdrop + editing graphic) */}
      <section className="relative overflow-hidden rounded-2xl bg-slate-900 border border-slate-800 text-white">
        {!heroImgFailed ? (
          <img
            src={HERO_BANNER_IMAGE}
            alt="Phòng dựng video Video Auto Design"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 82% 28%, rgba(234, 88, 12, 0.35), transparent 55%), linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
            }}
          />
        )}

        {/* Measured contrast scrim */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/85 to-slate-950/55"
        />

        <div className="relative p-6 lg:px-7 lg:py-6 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-semibold text-amber-400 tracking-wide">
              Studio Sản Xuất Hàng Loạt · CapCut & WebCodecs CFR
            </div>
            <h1 className="text-2xl lg:text-[26px] font-bold tracking-tight text-white text-balance">
              Danh sách thí sinh & Hàng đợi sản xuất video
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Tự động tách Họ tên, SBD, Nhóm, Bảng thi từ tên file gốc, chèn lớp đồ họa tách nền, bảng tên động và xuất chuẩn khung hình mượt mà.
            </p>
            {exportSummaryLabel && (
              <div className="pt-1 text-xs font-mono text-orange-300 tabular-nums">
                Cấu hình xuất đang dùng: {exportSummaryLabel}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 rounded-lg transition-colors whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4" />
              Nạp thư mục video
            </button>

            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg transition-colors whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4 text-amber-300" />
              Thêm file lẻ
            </button>

            {bridgeConnected && onScanWindowsFolder && (
              <button
                type="button"
                onClick={onScanWindowsFolder}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg transition-colors whitespace-nowrap"
              >
                Quét ổ G:
              </button>
            )}

            <button
              type="button"
              onClick={onOpenTemplateTab}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-100 bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg transition-colors whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4 text-orange-300" />
              {hasTemplate ? 'Mở Timeline' : 'Thiết kế Timeline'}
            </button>
          </div>
        </div>
      </section>

      {/* 4 Ô màu chỉ số trạng thái (Trắng/Xám - Vàng - Trắng/Xanh - Đỏ) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Tổng quan hàng đợi">
        <button
          type="button"
          onClick={() => setFilterMode('all')}
          className={`text-left p-4 rounded-xl border transition-colors ${
            filterMode === 'all'
              ? 'bg-white border-orange-500 ring-1 ring-orange-500/30'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Tổng số thí sinh</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{counts.total}</span>
            <span className="text-xs text-slate-500 tabular-nums">{counts.ready} chờ xử lý</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('needs_review')}
          className={`text-left p-4 rounded-xl border transition-colors ${
            filterMode === 'needs_review'
              ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500/30'
              : counts.needsReview > 0
              ? 'bg-amber-50/70 border-amber-200 hover:border-amber-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-semibold text-amber-800">Cần kiểm tra tên / SBD</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-amber-900 tabular-nums">
              {counts.needsReview}
            </span>
            <span className="text-xs text-amber-700">Ô cảnh báo vàng</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('completed')}
          className={`text-left p-4 rounded-xl border transition-colors ${
            filterMode === 'completed'
              ? 'bg-emerald-50/80 border-emerald-500 ring-1 ring-emerald-500/30'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-semibold text-slate-600">Video đã xuất xong</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-emerald-700 tabular-nums">
              {counts.completed}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {counts.downloadable} sẵn sàng tải
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('error')}
          className={`text-left p-4 rounded-xl border transition-colors ${
            filterMode === 'error'
              ? 'bg-red-50 border-red-500 ring-1 ring-red-500/30'
              : counts.error > 0
              ? 'bg-red-50/75 border-red-200 hover:border-red-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-semibold text-red-800">Video gặp lỗi</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold text-red-700 tabular-nums">{counts.error}</span>
            <span className="text-xs text-red-700">Ô cảnh báo đỏ</span>
          </div>
        </button>
      </section>

      {/* Thanh tác vụ, Lọc & Sắp xếp */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/75 rounded-xl overflow-x-auto">
            {(
              [
                { id: 'all', label: `Tất cả (${counts.total})` },
                { id: 'needs_review', label: `Cần kiểm tra (${counts.needsReview})` },
                { id: 'ready', label: `Chờ xử lý (${counts.ready})` },
                { id: 'completed', label: `Hoàn tất (${counts.completed})` },
                { id: 'error', label: `Lỗi (${counts.error})` },
              ] as Array<{ id: FilterMode; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === tab.id
                    ? 'bg-white text-orange-700 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-end">
            <button
              type="button"
              disabled={!firstTestCandidate || isBatchRunning}
              onClick={() => firstTestCandidate && onTestExportOne(firstTestCandidate.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
            >
              <FlaskConical className="w-3.5 h-3.5 text-orange-600" />
              Xuất thử một thí sinh
            </button>

            <button
              type="button"
              disabled={counts.downloadable === 0 || isDownloadingAll}
              onClick={onDownloadAllVideos}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
            >
              {isDownloadingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-amber-400" />
              )}
              {isDownloadingAll
                ? 'Đang đóng gói ZIP...'
                : `Tải toàn bộ video đã tạo (${counts.downloadable})`}
            </button>

            {counts.error > 0 && (
              <button
                type="button"
                disabled={isBatchRunning}
                onClick={onRetryFailedRows}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Chạy lại dòng lỗi ({counts.error})
              </button>
            )}
          </div>
        </div>

        {/* Dải tìm kiếm, lọc theo Bảng / Nhóm & sắp xếp A-Z / Z-A / Lớn - Nhỏ */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên file, họ tên, SBD..."
              className="w-full pl-9 pr-3 py-1.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo Bảng thi"
              value={selectedBang}
              onChange={(e) => setSelectedBang(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            >
              <option value="all">Tất cả bảng ({uniqueBoards.length})</option>
              {uniqueBoards.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              aria-label="Lọc theo Nhóm"
              value={selectedNhom}
              onChange={(e) => setSelectedNhom(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            >
              <option value="all">Tất cả nhóm ({uniqueGroups.length})</option>
              {uniqueGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              aria-label="Sắp xếp danh sách"
              value={sortOption}
              onChange={(e) => setSortOption(e.target.value as SortOption)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            >
              <option value="default">Sắp xếp: Thứ tự nạp</option>
              <option value="hoTen_asc">Họ tên (A → Z)</option>
              <option value="hoTen_desc">Họ tên (Z → A)</option>
              <option value="fileName_asc">Tên file (A → Z)</option>
              <option value="fileName_desc">Tên file (Z → A)</option>
              <option value="sbd_asc">SBD / Số (Nhỏ → Lớn)</option>
              <option value="sbd_desc">SBD / Số (Lớn → Nhỏ)</option>
              <option value="bangThi_asc">Bảng thi (A → Z)</option>
              <option value="bangThi_desc">Bảng thi (Z → A)</option>
              <option value="nhom_asc">Nhóm (A → Z)</option>
              <option value="nhom_desc">Nhóm (Z → A)</option>
              <option value="duration_desc">Thời lượng (Lớn nhất → Nhỏ nhất)</option>
              <option value="duration_asc">Thời lượng (Nhỏ nhất → Lớn nhất)</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setFilterMode('all');
                  setSearchQuery('');
                  setSelectedNhom('all');
                  setSelectedBang('all');
                  setSortOption('default');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCw className="w-3 h-3" />
                Đặt lại
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bảng danh sách thí sinh */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {contestants.length === 0 ? (
          <div className="py-16 px-6 text-center max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-slate-900">
              Chưa có video thí sinh trong hàng đợi
            </h2>
            <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
              Chọn thư mục chứa video thí sinh trên máy hoặc quét trực tiếp ổ G: trong tab Thiết lập xuất để tự động đọc tên file, tách Họ tên, SBD, Nhóm và Bảng thi. Bạn có thể thêm trực tiếp video .MOV tách nền và kéo thả timeline bảng tên ở tab Giao diện & Timeline.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onOpenTemplateTab}
                className="px-4 py-2 text-sm font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                {hasTemplate ? 'Mở Giao diện & Timeline' : 'Thiết kế Giao diện & Timeline'}
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors"
              >
                <FolderOpen className="w-4 h-4" />
                Nạp thư mục video nguồn
              </button>
            </div>
          </div>
        ) : filteredContestants.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-slate-500">
            Không tìm thấy thí sinh phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 w-10 tabular-nums">#</th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleColumnSort('fileName_asc', 'fileName_desc')}
                      className="inline-flex items-center gap-1 hover:text-slate-950 transition-colors"
                    >
                      Tên file
                      {renderSortIcon('fileName_asc', 'fileName_desc')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleColumnSort('hoTen_asc', 'hoTen_desc')}
                      className="inline-flex items-center gap-1 hover:text-slate-950 transition-colors"
                    >
                      Họ tên
                      {renderSortIcon('hoTen_asc', 'hoTen_desc')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleColumnSort('sbd_asc', 'sbd_desc')}
                      className="inline-flex items-center gap-1 hover:text-slate-950 transition-colors"
                    >
                      SBD
                      {renderSortIcon('sbd_asc', 'sbd_desc')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleColumnSort('nhom_asc', 'nhom_desc')}
                      className="inline-flex items-center gap-1 hover:text-slate-950 transition-colors"
                    >
                      Nhóm
                      {renderSortIcon('nhom_asc', 'nhom_desc')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleColumnSort('bangThi_asc', 'bangThi_desc')}
                      className="inline-flex items-center gap-1 hover:text-slate-950 transition-colors"
                    >
                      Bảng thi
                      {renderSortIcon('bangThi_asc', 'bangThi_desc')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() => toggleColumnSort('duration_asc', 'duration_desc', 'desc')}
                      className="inline-flex items-center gap-1 hover:text-slate-950 transition-colors ml-auto"
                    >
                      Thời lượng
                      {renderSortIcon('duration_asc', 'duration_desc')}
                    </button>
                  </th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredContestants.map((item, idx) => {
                  const isSelected = item.id === selectedId;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => onSelectContestant(item.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-orange-50/75'
                          : item.status === 'error'
                          ? 'bg-red-50/35 hover:bg-red-50/65'
                          : item.status === 'needs_review'
                          ? 'bg-amber-50/35 hover:bg-amber-50/65'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4 text-xs text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 max-w-[230px]">
                        <div className="font-mono text-xs text-slate-700 truncate" title={item.fileName}>
                          {item.fileName}
                        </div>
                        {item.errorMessage && (
                          <div className="text-[11px] text-red-700 truncate mt-0.5" title={item.errorMessage}>
                            {item.errorMessage}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {item.hoTen || <span className="text-amber-700 font-normal">Chưa có họ tên</span>}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-800 tabular-nums whitespace-nowrap">
                        {item.sbd || <span className="text-amber-700">—</span>}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {item.nhom || <span className="text-amber-700">—</span>}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {item.bangThi || <span className="text-amber-700">—</span>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDuration(item.durationSec)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div>{renderStatusCell(item)}</div>
                        {item.stageMessage && (item.status === 'building' || item.status === 'exporting') && (
                          <div className="text-[11px] text-slate-500 truncate max-w-[170px]">
                            {item.stageMessage}
                          </div>
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-2">
                          {item.status === 'error' && (
                            <button
                              type="button"
                              disabled={isBatchRunning}
                              onClick={() => onRetrySingleRow(item.id)}
                              className="px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 rounded-md transition-colors"
                            >
                              Chạy lại
                            </button>
                          )}
                          {item.exportedBlobUrl && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPreviewVideoItem(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap"
                                title="Xem trực tiếp video đã xuất trên web"
                              >
                                <Play className="w-3.5 h-3.5" />
                                Xem
                              </button>
                              <a
                                href={item.exportedBlobUrl}
                                download={`${item.baseName}.${item.exportedExt || defaultExportFormat}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-50 rounded-md transition-colors whitespace-nowrap"
                                title="Tải video đã xuất"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Tải video
                              </a>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectContestant(item.id)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                          >
                            Sửa
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {previewVideoItem && previewVideoItem.exportedBlobUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setPreviewVideoItem(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">
                  {previewVideoItem.hoTen || previewVideoItem.baseName}
                </div>
                <div className="text-xs text-slate-500 font-mono truncate">
                  {previewVideoItem.baseName}.{previewVideoItem.exportedExt || defaultExportFormat}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewVideoItem.exportedBlobUrl}
                  download={`${previewVideoItem.baseName}.${previewVideoItem.exportedExt || defaultExportFormat}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Tải xuống
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewVideoItem(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                  aria-label="Đóng xem trước"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[75vh]">
              <video
                key={previewVideoItem.exportedBlobUrl}
                src={previewVideoItem.exportedBlobUrl}
                controls
                autoPlay
                playsInline
                className="w-full max-h-[75vh] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
