import {
  ContestantItem,
  FilenameParseRules,
  TemplateMappingConfig,
} from '../types/studio';

export interface ParsedContestantFields {
  hoTen: string;
  sbd: string;
  nhom: string;
  bangThi: string;
  extraFields: Record<string, string>;
  needsReview: boolean;
  parseNotes: string[];
}

export const DEFAULT_FILENAME_RULES: FilenameParseRules = {
  mode: 'auto_keywords',
  stripLeadingNumber: true,
  delimiter: 'auto',
  customDelimiter: '-',
  columnOrder: ['hoTen', 'sbd', 'nhom', 'bangThi'],
  sbdKeywords: 'SBD, Số báo danh',
  sbdStripKeyword: true,
  nhomKeywords: 'Nhóm, Nhom, Team',
  nhomKeepKeyword: true,
  bangKeywords: 'Bảng thi, Bảng, Bang',
  bangKeepKeyword: true,
  customFieldRules: [],
};

const VIDEO_EXT_RE = /\.(mp4|mov|mkv|avi|m4v|webm)$/i;

export function stripVideoExtension(fileName: string): string {
  return fileName.replace(VIDEO_EXT_RE, '').trim();
}

export function isSupportedVideoFile(fileName: string): boolean {
  return VIDEO_EXT_RE.test(fileName);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseKeywordsList(raw: string, fallbacks: string[]): string[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : fallbacks;
}

function splitByConfiguredDelimiter(
  text: string,
  rules: FilenameParseRules
): string[] {
  switch (rules.delimiter) {
    case 'dash':
      return text.split(/\s*-\s*/).map((t) => t.trim()).filter(Boolean);
    case 'underscore':
      return text.split(/_+/).map((t) => t.trim()).filter(Boolean);
    case 'pipe':
      return text.split(/\s*\|\s*/).map((t) => t.trim()).filter(Boolean);
    case 'multi_space':
      return text.split(/\s{2,}/).map((t) => t.trim()).filter(Boolean);
    case 'single_space':
      return text.split(/\s+/).map((t) => t.trim()).filter(Boolean);
    case 'custom': {
      const d = rules.customDelimiter || '-';
      return text.split(new RegExp(`\\s*${escapeRegExp(d)}\\s*`, 'u')).map((t) => t.trim()).filter(Boolean);
    }
    case 'auto':
    default: {
      const normalized = text
        .replace(/[()[\]]/g, ' - ')
        .replace(/\s*\|\s*/g, ' - ')
        .replace(/\s{2,}/g, ' - ')
        .replace(/\s+-\s+/g, ' - ');
      return normalized
        .split(/\s+-\s+|_+/)
        .map((t) => t.trim())
        .filter(Boolean);
    }
  }
}

function cleanFieldValue(
  rawValue: string,
  keywords: string[],
  keepKeyword: boolean,
  canonicalPrefix?: string
): string {
  let v = rawValue.trim();
  if (!v) return '';
  const kwPattern = keywords.map(escapeRegExp).join('|');
  const prefixRe = new RegExp(`^(?:${kwPattern})\\s*[:._-]?\\s*`, 'iu');
  const matchedPrefix = v.match(prefixRe);
  if (!keepKeyword) {
    v = v.replace(prefixRe, '').trim();
  } else if (matchedPrefix && canonicalPrefix) {
    const rest = v.replace(prefixRe, '').trim();
    v = rest ? `${canonicalPrefix} ${rest}` : v;
  } else if (!matchedPrefix && canonicalPrefix) {
    v = `${canonicalPrefix} ${v}`;
  }
  return v.trim();
}

/**
 * Tách thông tin thí sinh từ tên file theo quy tắc người dùng cấu hình:
 * - Giữ nguyên dấu tiếng Việt (chuẩn NFC)
 * - Giữ nguyên số 0 ở đầu SBD và chữ cái đứng trước (vd: "B068", "007")
 */
export function parseContestantFilename(
  fileName: string,
  rules: FilenameParseRules = DEFAULT_FILENAME_RULES
): ParsedContestantFields {
  const base = stripVideoExtension(fileName).normalize('NFC');
  const parseNotes: string[] = [];
  const extraFields: Record<string, string> = {};

  const cleanedBase = rules.stripLeadingNumber
    ? base.replace(/^\d{1,5}(?:[.)_-]|\s+)\s*/u, '').trim()
    : base;

  const sbdKeywords = parseKeywordsList(rules.sbdKeywords, ['SBD', 'Số báo danh']);
  const nhomKeywords = parseKeywordsList(rules.nhomKeywords, ['Nhóm', 'Nhom', 'Team']);
  const bangKeywords = parseKeywordsList(rules.bangKeywords, ['Bảng thi', 'Bảng', 'Bang']);

  let hoTen = '';
  let sbd = '';
  let nhom = '';
  let bangThi = '';

  if (rules.mode === 'delimiter_columns') {
    const tokens = splitByConfiguredDelimiter(cleanedBase, rules);
    rules.columnOrder.forEach((target, idx) => {
      const token = tokens[idx];
      if (!token || target === 'ignore') return;
      if (target === 'hoTen') {
        hoTen = token;
      } else if (target === 'sbd') {
        sbd = rules.sbdStripKeyword
          ? cleanFieldValue(token, sbdKeywords, false)
          : token;
      } else if (target === 'nhom') {
        nhom = cleanFieldValue(token, nhomKeywords, rules.nhomKeepKeyword, 'Nhóm');
      } else if (target === 'bangThi') {
        bangThi = cleanFieldValue(token, bangKeywords, rules.bangKeepKeyword, 'Bảng');
      } else {
        extraFields[target] = token;
      }
    });
  } else {
    // Chế độ tự động nhận diện theo từ khóa + dấu phân cách
    const allStopKeywords = [...sbdKeywords, ...nhomKeywords, ...bangKeywords]
      .map(escapeRegExp)
      .join('|');

    const sbdKwPattern = sbdKeywords.map(escapeRegExp).join('|');
    const nhomKwPattern = nhomKeywords.map(escapeRegExp).join('|');
    const bangKwPattern = bangKeywords.map(escapeRegExp).join('|');

    // Hỗ trợ SBD có chữ cái + số 0 ở đầu như B068, A007, 007
    const sbdRe = new RegExp(
      `(?:^|[\\s\\-_|/(])(?:${sbdKwPattern})\\s*[:._-]?\\s*([a-zA-Z]{0,4}[0-9]+[a-zA-Z0-9]*)\\b`,
      'iu'
    );
    const nhomRe = new RegExp(
      `(?:^|[\\s\\-_|/(])(?:${nhomKwPattern})\\s*[:._-]?\\s*([^|\\-_/)\\[]+?)(?=(?:\\s*[-_|/()]|\\s+(?:${allStopKeywords})\\b|$))`,
      'iu'
    );
    const bangRe = new RegExp(
      `(?:^|[\\s\\-_|/(])(?:${bangKwPattern})\\s*[:._-]?\\s*([^|\\-_/)\\[]+?)(?=(?:\\s*[-_|/()]|\\s+(?:${allStopKeywords})\\b|$))`,
      'iu'
    );

    const sbdMatch = cleanedBase.match(sbdRe);
    if (sbdMatch) {
      sbd = rules.sbdStripKeyword
        ? sbdMatch[1].trim()
        : `SBD ${sbdMatch[1].trim()}`;
    }

    const nhomMatch = cleanedBase.match(nhomRe);
    if (nhomMatch) {
      const rawNhom = nhomMatch[1].trim();
      nhom = rules.nhomKeepKeyword
        ? `Nhóm ${rawNhom}`.replace(/^Nhóm\s+Nhóm\s+/iu, 'Nhóm ').trim()
        : rawNhom;
    }

    const bangMatch = cleanedBase.match(bangRe);
    if (bangMatch) {
      const rawBang = bangMatch[1].trim();
      bangThi = rules.bangKeepKeyword
        ? `Bảng ${rawBang}`.replace(/^Bảng\s+Bảng\s+/iu, 'Bảng ').trim()
        : rawBang;
    }

    // Trích xuất các trường bổ sung theo từ khóa nếu người dùng đã cấu hình
    for (const cfRule of rules.customFieldRules || []) {
      const kws = parseKeywordsList(cfRule.keywords, []);
      if (kws.length === 0) continue;
      const cfPattern = kws.map(escapeRegExp).join('|');
      const cfRe = new RegExp(
        `(?:^|[\\s\\-_|/(])(?:${cfPattern})\\s*[:._-]?\\s*([^|\\-_/)\\[]+?)(?=(?:\\s*[-_|/()]|\\s+(?:${allStopKeywords})\\b|$))`,
        'iu'
      );
      const m = cleanedBase.match(cfRe);
      if (m) {
        extraFields[cfRule.fieldKey] = m[1].trim();
      }
    }

    let tokens = splitByConfiguredDelimiter(cleanedBase, rules);
    if (tokens.length === 1) {
      const kwSplit = cleanedBase.split(new RegExp(`(?=\\b(?:${allStopKeywords})\\b)`, 'iu'));
      if (kwSplit.length > 1) {
        tokens = kwSplit.map((t) => t.replace(/[-_]+$/g, '').trim()).filter(Boolean);
      }
    }

    if (tokens.length > 0) {
      const first = tokens[0];
      const stopStartRe = new RegExp(`^(?:${allStopKeywords})\\b`, 'iu');
      if (!stopStartRe.test(first) && !/^\d+$/.test(first)) {
        hoTen = first
          .replace(sbdRe, '')
          .replace(nhomRe, '')
          .replace(bangRe, '')
          .replace(/[-_]+$/g, '')
          .trim();
      }
    }

    for (let i = 1; i < tokens.length; i++) {
      const tk = tokens[i];
      if (!sbd && /^[a-zA-Z]{0,3}\d{2,6}[a-zA-Z]?$/.test(tk)) {
        sbd = tk;
        continue;
      }
      if (!nhom && new RegExp(`^(?:${nhomKwPattern})\\b`, 'iu').test(tk)) {
        nhom = cleanFieldValue(tk, nhomKeywords, rules.nhomKeepKeyword, 'Nhóm');
        continue;
      }
      if (!bangThi && new RegExp(`^(?:${bangKwPattern})\\b`, 'iu').test(tk)) {
        bangThi = cleanFieldValue(tk, bangKeywords, rules.bangKeepKeyword, 'Bảng');
        continue;
      }
      if (sbd && !nhom && i === 2) {
        nhom = tk;
        continue;
      }
      if (sbd && nhom && !bangThi && i === 3) {
        bangThi = tk;
      }
    }
  }

  if (!hoTen || hoTen.split(/\s+/).length < 2) {
    parseNotes.push('Chưa tách rõ Họ tên');
  }
  if (!sbd) {
    parseNotes.push('Thiếu SBD');
  }
  if (!nhom) {
    parseNotes.push('Thiếu Nhóm');
  }
  if (!bangThi) {
    parseNotes.push('Thiếu Bảng thi');
  }

  return {
    hoTen,
    sbd,
    nhom,
    bangThi,
    extraFields,
    needsReview: parseNotes.length > 0,
    parseNotes,
  };
}

export function formatClipGhepLine(
  pattern: string,
  contestant: Pick<ContestantItem, 'hoTen' | 'sbd' | 'nhom' | 'bangThi' | 'extraFields'>,
  mapping?: TemplateMappingConfig
): string {
  let result = pattern;
  const replacements: Record<string, string> = {
    hoTen: contestant.hoTen || 'Chưa có họ tên',
    sbd: contestant.sbd || '---',
    nhom: contestant.nhom || '---',
    bangThi: contestant.bangThi || '---',
  };

  if (mapping?.customFields) {
    for (const field of mapping.customFields) {
      const val = contestant.extraFields?.[field.key] ?? field.defaultValue ?? '';
      replacements[field.key] = val;
    }
  }

  if (contestant.extraFields) {
    for (const [k, v] of Object.entries(contestant.extraFields)) {
      if (!(k in replacements)) {
        replacements[k] = v;
      }
    }
  }

  for (const [key, value] of Object.entries(replacements)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), value);
  }

  return result
    .replace(/\s*·\s*·\s*/g, ' · ')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .trim();
}
