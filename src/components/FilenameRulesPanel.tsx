import React, { useState } from 'react';
import {
  SlidersHorizontal,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  CustomFieldMapping,
  FilenameColumnTarget,
  FilenameParseRules,
} from '../types/studio';
import { parseContestantFilename } from '../utils/filenameParser';

interface FilenameRulesPanelProps {
  rules: FilenameParseRules;
  customFields: CustomFieldMapping[];
  contestantCount: number;
  onUpdateRules: (partial: Partial<FilenameParseRules>) => void;
  onReapplyRulesToQueue: () => void;
}

export const FilenameRulesPanel: React.FC<FilenameRulesPanelProps> = ({
  rules,
  customFields,
  contestantCount,
  onUpdateRules,
  onReapplyRulesToQueue,
}) => {
  const [sampleFilename, setSampleFilename] = useState(
    '0289 ĐÀO NGUYÊN BẢO LONG - SBD B068 - Nhóm Không Chuyên - Bảng B.mp4'
  );

  const previewParsed = parseContestantFilename(sampleFilename, rules);

  const handleColumnChange = (index: number, value: FilenameColumnTarget) => {
    const next = [...rules.columnOrder];
    next[index] = value;
    onUpdateRules({ columnOrder: next });
  };

  const handleAddColumn = () => {
    onUpdateRules({
      columnOrder: [...rules.columnOrder, 'ignore'],
    });
  };

  const handleRemoveColumn = (index: number) => {
    if (rules.columnOrder.length <= 1) return;
    onUpdateRules({
      columnOrder: rules.columnOrder.filter((_, i) => i !== index),
    });
  };

  const handleAddCustomFieldRule = () => {
    const defaultKey = customFields[0]?.key || 'donVi';
    onUpdateRules({
      customFieldRules: [
        ...(rules.customFieldRules || []),
        { fieldKey: defaultKey, keywords: 'Đơn vị, Trường' },
      ],
    });
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal className="w-4 h-4 text-orange-600 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Quy tắc tách dữ liệu từ tên file video
            </h2>
            <p className="text-xs text-slate-500">
              Tự thiết lập cách đọc Họ tên, SBD, Nhóm, Bảng thi theo định dạng tên file thực tế của cuộc thi.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={contestantCount === 0}
          onClick={onReapplyRulesToQueue}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400 rounded-lg transition-colors whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Áp dụng lại cho danh sách ({contestantCount})
        </button>
      </div>

      {/* Chế độ tách & tùy chọn chung */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5" htmlFor="parse-mode-select">
            Phương pháp tách tên file
          </label>
          <select
            id="parse-mode-select"
            value={rules.mode}
            onChange={(e) =>
              onUpdateRules({
                mode: e.target.value as FilenameParseRules['mode'],
              })
            }
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
          >
            <option value="auto_keywords">
              Tự động nhận diện theo từ khóa (SBD, Nhóm, Bảng)
            </option>
            <option value="delimiter_columns">
              Tách cố định theo dấu phân cách & thứ tự cột
            </option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5" htmlFor="delimiter-select">
            Dấu phân cách giữa các phần
          </label>
          <div className="flex items-center gap-2">
            <select
              id="delimiter-select"
              value={rules.delimiter}
              onChange={(e) =>
                onUpdateRules({
                  delimiter: e.target.value as FilenameParseRules['delimiter'],
                })
              }
              className="flex-1 px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
            >
              <option value="auto">Tự động (-, _, |, nhiều khoảng trắng)</option>
              <option value="dash">Dấu gạch ngang (-)</option>
              <option value="underscore">Dấu gạch dưới (_)</option>
              <option value="pipe">Dấu gạch đứng (|)</option>
              <option value="multi_space">Nhiều khoảng trắng (2 dấu cách trở lên)</option>
              <option value="single_space">Khoảng trắng đơn</option>
              <option value="custom">Ký tự tùy chỉnh</option>
            </select>
            {rules.delimiter === 'custom' && (
              <input
                type="text"
                value={rules.customDelimiter}
                onChange={(e) => onUpdateRules({ customDelimiter: e.target.value })}
                placeholder="VD: ;"
                className="w-20 px-2.5 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
              />
            )}
          </div>
        </div>
      </div>

      {/* Thứ tự cột nếu chọn tách theo cột */}
      {rules.mode === 'delimiter_columns' && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-800">
              Thứ tự các cột sau khi tách
            </div>
            <button
              type="button"
              onClick={handleAddColumn}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-orange-700 bg-white border border-orange-200 rounded-md hover:bg-orange-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm cột
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
            {rules.columnOrder.map((col, idx) => (
              <div key={idx} className="bg-white border border-slate-200 rounded-lg p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Cột {idx + 1}</span>
                  {rules.columnOrder.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveColumn(idx)}
                      aria-label={`Xóa cột ${idx + 1}`}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <select
                  value={col}
                  onChange={(e) => handleColumnChange(idx, e.target.value)}
                  className="w-full px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded focus:outline-none focus:border-orange-600"
                >
                  <option value="hoTen">Họ tên</option>
                  <option value="sbd">SBD</option>
                  <option value="nhom">Nhóm</option>
                  <option value="bangThi">Bảng thi</option>
                  <option value="ignore">Bỏ qua</option>
                  {customFields.map((cf) => (
                    <option key={cf.id} value={cf.key}>
                      {cf.label} ({cf.key})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tùy chọn chi tiết từng trường */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
          <label className="block text-xs font-semibold text-slate-800" htmlFor="kw-sbd">
            Từ khóa nhận diện SBD
          </label>
          <input
            id="kw-sbd"
            type="text"
            value={rules.sbdKeywords}
            onChange={(e) => onUpdateRules({ sbdKeywords: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-orange-600"
          />
          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={rules.sbdStripKeyword}
              onChange={(e) => onUpdateRules({ sbdStripKeyword: e.target.checked })}
              className="rounded border-slate-300 text-orange-700"
            />
            Chỉ lấy mã số (vd: B068, 007)
          </label>
        </div>

        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
          <label className="block text-xs font-semibold text-slate-800" htmlFor="kw-nhom">
            Từ khóa nhận diện Nhóm
          </label>
          <input
            id="kw-nhom"
            type="text"
            value={rules.nhomKeywords}
            onChange={(e) => onUpdateRules({ nhomKeywords: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-orange-600"
          />
          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={rules.nhomKeepKeyword}
              onChange={(e) => onUpdateRules({ nhomKeepKeyword: e.target.checked })}
              className="rounded border-slate-300 text-orange-700"
            />
            Giữ chữ “Nhóm” phía trước
          </label>
        </div>

        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
          <label className="block text-xs font-semibold text-slate-800" htmlFor="kw-bang">
            Từ khóa nhận diện Bảng thi
          </label>
          <input
            id="kw-bang"
            type="text"
            value={rules.bangKeywords}
            onChange={(e) => onUpdateRules({ bangKeywords: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-orange-600"
          />
          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={rules.bangKeepKeyword}
              onChange={(e) => onUpdateRules({ bangKeepKeyword: e.target.checked })}
              className="rounded border-slate-300 text-orange-700"
            />
            Giữ chữ “Bảng” phía trước
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={rules.stripLeadingNumber}
            onChange={(e) => onUpdateRules({ stripLeadingNumber: e.target.checked })}
            className="rounded border-slate-300 text-orange-700"
          />
          Tự động bỏ mã số thứ tự ở đầu tên file (ví dụ: “0289 ĐÀO NGUYÊN BẢO LONG” → “ĐÀO NGUYÊN BẢO LONG”)
        </label>

        {customFields.length > 0 && (
          <button
            type="button"
            onClick={handleAddCustomFieldRule}
            className="inline-flex items-center gap-1 text-xs font-medium text-orange-700 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm từ khóa cho trường bổ sung
          </button>
        )}
      </div>

      {(rules.customFieldRules || []).length > 0 && (
        <div className="space-y-2">
          {rules.customFieldRules.map((cfr, idx) => (
            <div key={idx} className="flex items-center gap-2.5">
              <select
                value={cfr.fieldKey}
                onChange={(e) => {
                  const next = [...rules.customFieldRules];
                  next[idx] = { ...cfr, fieldKey: e.target.value };
                  onUpdateRules({ customFieldRules: next });
                }}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                {customFields.map((cf) => (
                  <option key={cf.id} value={cf.key}>
                    {cf.label} ({cf.key})
                  </option>
                ))}
                {!customFields.some((cf) => cf.key === cfr.fieldKey) && (
                  <option value={cfr.fieldKey}>{cfr.fieldKey}</option>
                )}
              </select>
              <input
                type="text"
                value={cfr.keywords}
                onChange={(e) => {
                  const next = [...rules.customFieldRules];
                  next[idx] = { ...cfr, keywords: e.target.value };
                  onUpdateRules({ customFieldRules: next });
                }}
                placeholder="Từ khóa cách nhau bằng dấu phẩy (vd: Đơn vị, Trường)"
                className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateRules({
                    customFieldRules: rules.customFieldRules.filter((_, i) => i !== idx),
                  })
                }
                aria-label="Xóa quy tắc trường"
                className="p-1.5 text-slate-400 hover:text-red-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Hộp thử nghiệm trực tiếp */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
        <label className="block text-xs font-semibold text-slate-700" htmlFor="sample-filename-tester">
          Thử nghiệm tách tên file mẫu
        </label>
        <input
          id="sample-filename-tester"
          type="text"
          value={sampleFilename}
          onChange={(e) => setSampleFilename(e.target.value)}
          className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-orange-600"
        />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-2.5 bg-white border border-slate-200 rounded-md">
            <div className="text-slate-400">Họ tên</div>
            <div className="font-semibold text-slate-900 mt-0.5 truncate">
              {previewParsed.hoTen || '—'}
            </div>
          </div>
          <div className="p-2.5 bg-white border border-slate-200 rounded-md">
            <div className="text-slate-400">SBD</div>
            <div className="font-mono font-semibold text-slate-900 mt-0.5 truncate">
              {previewParsed.sbd || '—'}
            </div>
          </div>
          <div className="p-2.5 bg-white border border-slate-200 rounded-md">
            <div className="text-slate-400">Nhóm</div>
            <div className="font-semibold text-slate-900 mt-0.5 truncate">
              {previewParsed.nhom || '—'}
            </div>
          </div>
          <div className="p-2.5 bg-white border border-slate-200 rounded-md">
            <div className="text-slate-400">Bảng thi</div>
            <div className="font-semibold text-slate-900 mt-0.5 truncate">
              {previewParsed.bangThi || '—'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {previewParsed.needsReview ? (
            <>
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="text-amber-800">
                Cần kiểm tra: {previewParsed.parseNotes.join(' · ')}
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="text-emerald-700 font-medium">
                Tách đầy đủ các trường thông tin.
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
