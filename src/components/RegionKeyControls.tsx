import React from 'react';
import { ShieldCheck, Scissors, Eye, EyeOff, Trash2, Square, Circle } from 'lucide-react';
import {
  AlphaRegionConfig,
  AlphaRegionMode,
  AlphaZoneItem,
  StudioAssetConfig,
} from '../types/studio';
import { createAlphaZone, normalizeRegionKey } from '../utils/themeRenderer';

interface RegionKeyControlsProps {
  asset: StudioAssetConfig;
  selectedZoneId: string | null;
  showRegionGuides: boolean;
  onToggleGuides: (show: boolean) => void;
  onSelectZone: (zoneId: string | null) => void;
  onChangeRegionKey: (next: AlphaRegionConfig) => void;
}

export const RegionKeyControls: React.FC<RegionKeyControlsProps> = ({
  asset,
  selectedZoneId,
  showRegionGuides,
  onToggleGuides,
  onSelectZone,
  onChangeRegionKey,
}) => {
  if (asset.alphaMode !== 'chroma_green' && asset.alphaMode !== 'luma_black') {
    return null;
  }

  const rk = normalizeRegionKey(asset.regionKey);

  const handleAddZone = (kind: 'protect' | 'key') => {
    const existingCount = rk.zones.filter((z) => z.kind === kind).length;
    const newZone = createAlphaZone(kind, existingCount + 1);
    const nextZones = [...rk.zones, newZone].slice(0, 8);
    const hasProtect = nextZones.some((z) => z.kind === 'protect');
    const hasKey = nextZones.some((z) => z.kind === 'key');
    const nextMode: AlphaRegionMode =
      hasProtect && hasKey
        ? 'combined'
        : hasProtect
        ? 'protect_motion_zone'
        : 'key_zone_only';

    onChangeRegionKey({
      ...rk,
      mode: nextMode,
      zones: nextZones,
    });
    onSelectZone(newZone.id);
    onToggleGuides(true);
  };

  const handleUpdateZone = (zoneId: string, partial: Partial<AlphaZoneItem>) => {
    onChangeRegionKey({
      ...rk,
      zones: rk.zones.map((z) => (z.id === zoneId ? { ...z, ...partial } : z)),
    });
  };

  const handleRemoveZone = (zoneId: string) => {
    const nextZones = rk.zones.filter((z) => z.id !== zoneId);
    let nextMode = rk.mode;
    if (nextZones.length === 0) {
      nextMode = 'full';
    } else if (nextMode === 'combined') {
      const hasProtect = nextZones.some((z) => z.kind === 'protect');
      const hasKey = nextZones.some((z) => z.kind === 'key');
      if (!hasProtect && hasKey) nextMode = 'key_zone_only';
      else if (hasProtect && !hasKey) nextMode = 'protect_motion_zone';
    }
    onChangeRegionKey({
      ...rk,
      mode: nextMode,
      zones: nextZones,
    });
    if (selectedZoneId === zoneId) {
      onSelectZone(nextZones[0]?.id || null);
    }
  };

  return (
    <div className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2.5 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-900">
          Tách nền theo vùng &amp; Bảo vệ chuyển động
        </span>
        <button
          type="button"
          onClick={() => onToggleGuides(!showRegionGuides)}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium transition-colors ${
            showRegionGuides
              ? 'bg-orange-50 text-orange-700 border-orange-200'
              : 'bg-slate-50 text-slate-600 border-slate-200'
          }`}
        >
          {showRegionGuides ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
          {showRegionGuides ? 'Đang hiện khung' : 'Đang ẩn khung'}
        </button>
      </div>

      <div>
        <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
          Chế độ vùng tách nền
        </label>
        <select
          value={rk.mode}
          onChange={(e) => {
            const mode = e.target.value as AlphaRegionMode;
            onChangeRegionKey({ ...rk, mode });
            if (mode !== 'full') onToggleGuides(true);
          }}
          className="w-full px-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded"
        >
          <option value="full">Toàn khung hình (Mặc định)</option>
          <option value="protect_motion_zone">
            Bảo vệ vùng chuyển động (Giữ nguyên 100% trong vùng cam)
          </option>
          <option value="key_zone_only">
            Chỉ tách trong vùng chỉ định (Chỉ tách vùng xanh)
          </option>
          <option value="combined">
            Kết hợp cả hai (Tách vùng xanh · Bảo vệ vùng cam)
          </option>
        </select>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => handleAddZone('protect')}
          disabled={rk.zones.length >= 8}
          className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[10px] font-semibold text-orange-800 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded disabled:opacity-50"
        >
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          + Vùng bảo vệ
        </button>
        <button
          type="button"
          onClick={() => handleAddZone('key')}
          disabled={rk.zones.length >= 8}
          className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[10px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded disabled:opacity-50"
        >
          <Scissors className="w-3.5 h-3.5 shrink-0" />
          + Vùng tách nền
        </button>
      </div>

      {rk.zones.length > 0 && (
        <div className="space-y-1.5">
          {rk.zones.map((z) => {
            const isSel = selectedZoneId === z.id;
            const isProtect = z.kind === 'protect';
            return (
              <div
                key={z.id}
                onClick={() => onSelectZone(z.id)}
                className={`p-1.5 rounded border flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                  isSel
                    ? isProtect
                      ? 'bg-orange-50 border-orange-400'
                      : 'bg-teal-50 border-teal-400'
                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isProtect ? 'bg-orange-600' : 'bg-teal-600'
                      }`}
                    />
                    <span className="font-semibold text-slate-900 truncate">{z.label}</span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 tabular-nums pl-3.5">
                    Tâm ({Math.round(z.xPct)}%, {Math.round(z.yPct)}%) · {Math.round(z.widthPct)}×{Math.round(z.heightPct)}%
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title={z.shape === 'rect' ? 'Đổi sang Elip' : 'Đổi sang Chữ nhật'}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleUpdateZone(z.id, {
                        shape: z.shape === 'rect' ? 'ellipse' : 'rect',
                      });
                    }}
                    className="p-1 bg-white border border-slate-200 rounded text-slate-600 hover:text-slate-900"
                  >
                    {z.shape === 'ellipse' ? (
                      <Circle className="w-3 h-3" />
                    ) : (
                      <Square className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Xóa vùng này"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveZone(z.id);
                    }}
                    className="p-1 text-slate-400 hover:text-red-600 rounded"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
        <div>
          <label className="flex justify-between text-[10px] text-slate-600 mb-0.5">
            <span>Mềm viền vùng</span>
            <span className="font-mono tabular-nums">{rk.featherPct}%</span>
          </label>
          <input
            type="range"
            min={0}
            max={15}
            step={1}
            value={rk.featherPct}
            onChange={(e) => onChangeRegionKey({ ...rk, featherPct: Number(e.target.value) })}
            className="w-full accent-orange-600"
          />
        </div>
        <div>
          <label className="flex justify-between text-[10px] text-slate-600 mb-0.5">
            <span>Độ nhạy màu</span>
            <span className="font-mono tabular-nums">{Math.round(rk.similarity * 100)}%</span>
          </label>
          <input
            type="range"
            min={5}
            max={55}
            step={1}
            value={Math.round(rk.similarity * 100)}
            onChange={(e) =>
              onChangeRegionKey({ ...rk, similarity: Number(e.target.value) / 100 })
            }
            className="w-full accent-orange-600"
          />
        </div>
        <div>
          <label className="flex justify-between text-[10px] text-slate-600 mb-0.5">
            <span>Mượt biên tách</span>
            <span className="font-mono tabular-nums">{Math.round(rk.smoothness * 100)}%</span>
          </label>
          <input
            type="range"
            min={2}
            max={35}
            step={1}
            value={Math.round(rk.smoothness * 100)}
            onChange={(e) =>
              onChangeRegionKey({ ...rk, smoothness: Number(e.target.value) / 100 })
            }
            className="w-full accent-orange-600"
          />
        </div>
        {asset.alphaMode === 'chroma_green' && (
          <div>
            <label className="block text-[10px] text-slate-600 mb-0.5">Màu nền tách</label>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={rk.keyColorHex || '#00C828'}
                onChange={(e) => onChangeRegionKey({ ...rk, keyColorHex: e.target.value })}
                className="h-6 w-9 p-0.5 border border-slate-200 rounded cursor-pointer"
              />
              <button
                type="button"
                onClick={() => onChangeRegionKey({ ...rk, keyColorHex: '#00C828' })}
                className="px-1.5 py-0.5 text-[10px] bg-slate-100 hover:bg-slate-200 rounded border border-slate-200"
              >
                Xanh chuẩn
              </button>
            </div>
          </div>
        )}
      </div>

      {rk.mode !== 'full' && (
        <div className="text-[10px] text-slate-500 leading-snug">
          Mẹo: Bấm và kéo trực tiếp khung <span className="text-orange-700 font-semibold">cam</span> (bảo vệ chuyển động) hoặc <span className="text-teal-700 font-semibold">xanh ngọc</span> (vùng tách) ngay trên màn hình xem trước.
        </div>
      )}
    </div>
  );
};
