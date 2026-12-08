import {
  AlphaKeyMode,
  AlphaRegionConfig,
  AlphaZoneItem,
  BoldWeightMode,
  ContestantItem,
  PopupStyleSnapshot,
  StudioAssetConfig,
  StudioExtraTextLayer,
  StudioThemeConfig,
  TemplateMappingConfig,
  TimelineAnchorMode,
} from '../types/studio';
import { formatClipGhepLine } from './filenameParser';

export const DEFAULT_REGION_KEY: AlphaRegionConfig = {
  mode: 'full',
  featherPct: 4,
  similarity: 0.25,
  smoothness: 0.12,
  keyColorHex: '#00C828',
  zones: [],
};

export function normalizeRegionKey(regionKey?: AlphaRegionConfig | null): AlphaRegionConfig {
  if (!regionKey) return { ...DEFAULT_REGION_KEY, zones: [] };
  return {
    mode: regionKey.mode || 'full',
    featherPct: Math.max(0, Math.min(20, Number(regionKey.featherPct ?? 4))),
    similarity: Math.max(0.04, Math.min(0.65, Number(regionKey.similarity ?? 0.25))),
    smoothness: Math.max(0.01, Math.min(0.4, Number(regionKey.smoothness ?? 0.12))),
    keyColorHex: regionKey.keyColorHex || '#00C828',
    zones: Array.isArray(regionKey.zones) ? regionKey.zones : [],
  };
}

export function createAlphaZone(
  kind: 'key' | 'protect',
  index = 1
): AlphaZoneItem {
  return {
    id: `zone-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    shape: 'rect',
    label: kind === 'protect' ? `Vùng bảo vệ ${index}` : `Vùng tách nền ${index}`,
    xPct: 50,
    yPct: 50,
    widthPct: kind === 'protect' ? 38 : 65,
    heightPct: kind === 'protect' ? 68 : 65,
  };
}

export function computeOverlayRenderRect(
  targetWidth: number,
  targetHeight: number,
  naturalW: number,
  naturalH: number,
  asset: Pick<StudioAssetConfig, 'xPct' | 'yPct' | 'scale'>
): { dx: number; dy: number; dw: number; dh: number } {
  const safeW = Math.max(1, naturalW);
  const safeH = Math.max(1, naturalH);
  const fitScale = Math.min(targetWidth / safeW, targetHeight / safeH);
  const dw = safeW * fitScale * Math.max(0.05, asset.scale || 1);
  const dh = safeH * fitScale * Math.max(0.05, asset.scale || 1);
  const cx = (Math.max(0, Math.min(100, asset.xPct)) / 100) * targetWidth;
  const cy = (Math.max(0, Math.min(100, asset.yPct)) / 100) * targetHeight;
  return {
    dx: cx - dw / 2,
    dy: cy - dh / 2,
    dw,
    dh,
  };
}

export type NumericFontWeight = 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;

export const FONT_WEIGHT_OPTIONS: Array<{ value: NumericFontWeight; label: string }> = [
  { value: 100, label: '100 — Thin (Mảnh nhất)' },
  { value: 200, label: '200 — ExtraLight' },
  { value: 300, label: '300 — Light (Mảnh)' },
  { value: 400, label: '400 — Regular (Thường)' },
  { value: 500, label: '500 — Medium (Vừa)' },
  { value: 600, label: '600 — SemiBold (Hơi đậm)' },
  { value: 700, label: '700 — Bold (Đậm chuẩn)' },
  { value: 800, label: '800 — ExtraBold (Rất đậm)' },
  { value: 900, label: '900 — Black (Siêu đậm)' },
];

export const DEFAULT_POPUP_STYLE: PopupStyleSnapshot = {
  fontFamily: 'Montserrat',
  fontSize: 34,
  subFontSize: 21,
  topBold: true,
  topBoldWeight: 700,
  topItalic: false,
  bottomBold: false,
  bottomBoldWeight: 400,
  bottomItalic: false,
  textShadowEnabled: true,
  textColor: '#FFFFFF',
  subTextColor: '#E2E8F0',
  backgroundColor: 'rgba(15, 23, 42, 0.78)',
  showBackgroundBox: true,
  startSec: 2,
  durationSec: 6,
  positionLabel: 'Góc dưới trái',
  xPct: 8,
  yPct: 82,
  textAlign: 'left',
  enterAnimation: 'slide_up',
  exitAnimation: 'fade',
  enterDurationSec: 0.45,
  exitDurationSec: 0.35,
};

export const DEFAULT_STUDIO_THEME: StudioThemeConfig = {
  canvasWidth: 1280,
  canvasHeight: 720,
  intro: null,
  outro: null,
  logoOverlay: null,
  popupGraphic: null,
  extraLayers: [],
  extraTextLayers: [],
};

export function resolveNumericFontWeight(
  legacyBold: boolean | undefined,
  explicitWeight?: BoldWeightMode
): NumericFontWeight {
  if (typeof explicitWeight === 'number') {
    const valid: NumericFontWeight[] = [100, 200, 300, 400, 500, 600, 700, 800, 900];
    if (valid.includes(explicitWeight as NumericFontWeight)) {
      return explicitWeight as NumericFontWeight;
    }
  }
  if (explicitWeight === 'double_bold') return 900;
  if (explicitWeight === 'bold') return 700;
  if (explicitWeight === 'normal') return 400;
  return legacyBold ? 700 : 400;
}

export function resolveBoldWeight(
  legacyBold: boolean | undefined,
  explicitWeight?: BoldWeightMode
): NumericFontWeight {
  return resolveNumericFontWeight(legacyBold, explicitWeight);
}

export function normalizeMappingConfig(
  baseDefault: TemplateMappingConfig,
  partial?: Partial<TemplateMappingConfig>
): TemplateMappingConfig {
  const mergedPopup: PopupStyleSnapshot = {
    ...DEFAULT_POPUP_STYLE,
    ...(baseDefault.popupStyle || {}),
    ...(partial?.popupStyle || {}),
  };
  const topW = resolveNumericFontWeight(
    mergedPopup.topBold !== false,
    mergedPopup.topBoldWeight
  );
  mergedPopup.topBoldWeight = topW;
  mergedPopup.topBold = topW >= 600;
  const botW = resolveNumericFontWeight(
    Boolean(mergedPopup.bottomBold),
    mergedPopup.bottomBoldWeight
  );
  mergedPopup.bottomBoldWeight = botW;
  mergedPopup.bottomBold = botW >= 600;

  const mergedTheme: StudioThemeConfig = {
    ...DEFAULT_STUDIO_THEME,
    ...(baseDefault.studioTheme || {}),
    ...(partial?.studioTheme || {}),
    extraLayers: Array.isArray(partial?.studioTheme?.extraLayers)
      ? partial.studioTheme.extraLayers
      : Array.isArray(baseDefault.studioTheme?.extraLayers)
      ? baseDefault.studioTheme.extraLayers
      : [],
    extraTextLayers: Array.isArray(partial?.studioTheme?.extraTextLayers)
      ? partial.studioTheme.extraTextLayers
      : Array.isArray(baseDefault.studioTheme?.extraTextLayers)
      ? baseDefault.studioTheme.extraTextLayers
      : [],
  };

  return {
    ...baseDefault,
    ...(partial || {}),
    blurAmount: partial?.blurAmount ?? baseDefault.blurAmount ?? 24,
    blurBrightness: partial?.blurBrightness ?? baseDefault.blurBrightness ?? 0.65,
    blurScale: partial?.blurScale ?? baseDefault.blurScale ?? 1.12,
    foregroundScalePct: partial?.foregroundScalePct ?? baseDefault.foregroundScalePct ?? 100,
    foregroundRadiusPx: partial?.foregroundRadiusPx ?? baseDefault.foregroundRadiusPx ?? 0,
    popupStyle: mergedPopup,
    studioTheme: mergedTheme,
    customFields: Array.isArray(partial?.customFields)
      ? partial.customFields
      : baseDefault.customFields,
  };
}

export interface ResolvedLayerWindow {
  startSec: number;
  endSec: number;
  durationSec: number;
  active: boolean;
}

export function resolveLayerWindow(
  params: {
    isContinuousSpan?: boolean;
    anchorMode?: TimelineAnchorMode;
    startSec: number;
    durationSec: number;
  },
  tPerf: number,
  perfDuration: number
): ResolvedLayerWindow {
  const safePerf = Math.max(0.5, perfDuration);
  if (params.isContinuousSpan || params.anchorMode === 'full') {
    return {
      startSec: 0,
      endSec: safePerf,
      durationSec: safePerf,
      active: tPerf >= 0 && tPerf <= safePerf + 0.05,
    };
  }
  const dur = Math.max(0.2, params.durationSec || 3);
  if (params.anchorMode === 'end') {
    const tailGap = Math.max(0, params.startSec || 0);
    const end = Math.max(dur, safePerf - tailGap);
    const start = Math.max(0, end - dur);
    return {
      startSec: start,
      endSec: end,
      durationSec: end - start,
      active: tPerf >= start && tPerf <= end,
    };
  }
  const start = Math.max(0, params.startSec || 0);
  const end = start + dur;
  return {
    startSec: start,
    endSec: end,
    durationSec: dur,
    active: tPerf >= start && tPerf <= end,
  };
}

export interface PopupAnimationState {
  visible: boolean;
  alpha: number;
  offsetX: number;
  offsetY: number;
  scale: number;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function easeInCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return Math.pow(clamped, 2);
}

export function computePopupAnimState(
  tPerf: number,
  style: Pick<
    PopupStyleSnapshot,
    'startSec' | 'durationSec' | 'enterAnimation' | 'exitAnimation' | 'enterDurationSec' | 'exitDurationSec'
  >
): PopupAnimationState {
  const start = Math.max(0, style.startSec || 0);
  const dur = Math.max(0.5, style.durationSec || 5);
  const end = start + dur;

  if (tPerf < start || tPerf > end) {
    return { visible: false, alpha: 0, offsetX: 0, offsetY: 0, scale: 1 };
  }

  const elapsed = tPerf - start;
  const remaining = end - tPerf;
  const enterDur = Math.min(dur * 0.45, Math.max(0.05, style.enterDurationSec ?? 0.4));
  const exitDur = Math.min(dur * 0.45, Math.max(0.05, style.exitDurationSec ?? 0.3));

  let alpha = 1;
  let offsetX = 0;
  let offsetY = 0;
  let scale = 1;

  if (style.enterAnimation !== 'none' && elapsed < enterDur) {
    const p = elapsed / enterDur;
    const ease = easeOutCubic(p);
    alpha *= ease;
    if (style.enterAnimation === 'slide_up') {
      offsetY += (1 - ease) * 34;
    } else if (style.enterAnimation === 'slide_left') {
      offsetX -= (1 - ease) * 56;
    } else if (style.enterAnimation === 'slide_right') {
      offsetX += (1 - ease) * 56;
    } else if (style.enterAnimation === 'zoom_in') {
      scale *= 0.82 + 0.18 * ease;
    }
  }

  if (style.exitAnimation !== 'none' && remaining < exitDur) {
    const p = remaining / exitDur;
    const inv = easeInCubic(1 - p);
    alpha *= Math.max(0, p);
    if (style.exitAnimation === 'slide_down') {
      offsetY += inv * 30;
    } else if (style.exitAnimation === 'slide_left') {
      offsetX -= inv * 48;
    } else if (style.exitAnimation === 'zoom_out') {
      scale *= 1 - 0.14 * inv;
    }
  }

  return {
    visible: alpha > 0.01,
    alpha: Math.max(0, Math.min(1, alpha)),
    offsetX,
    offsetY,
    scale,
  };
}

export interface WebGLAlphaKeyer {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  uModeLoc: WebGLUniformLocation | null;
  uTexLoc: WebGLUniformLocation | null;
  uRegionModeLoc: WebGLUniformLocation | null;
  uZoneCountLoc: WebGLUniformLocation | null;
  uFeatherLoc: WebGLUniformLocation | null;
  uSimilarityLoc: WebGLUniformLocation | null;
  uSmoothnessLoc: WebGLUniformLocation | null;
  uKeyColorLoc: WebGLUniformLocation | null;
  uZonesLoc: WebGLUniformLocation | null;
  uZoneMetaLoc: WebGLUniformLocation | null;
}

export interface CachedTextCard {
  canvas: HTMLCanvasElement;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  pad: number;
}

export interface ChromaScratchCache {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  blurCanvas: HTMLCanvasElement;
  blurCtx: CanvasRenderingContext2D;
  lastBlurKey: string;
  fgShadowCanvas: HTMLCanvasElement;
  fgShadowCtx: CanvasRenderingContext2D;
  fgShadowKey: string;
  textCardCache: Map<string, CachedTextCard>;
  webgl: WebGLAlphaKeyer | null;
}

function hexToRgbNorm(hex?: string): [number, number, number] {
  const clean = (hex || '#00C828').replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [0, 0.784, 0.157];
}

function computeRegionKeyWeightCPU(
  u: number,
  v: number,
  regionKey: AlphaRegionConfig
): number {
  if (regionKey.mode === 'full' || regionKey.zones.length === 0) {
    if (regionKey.mode === 'key_zone_only') return 0;
    return 1;
  }
  const f = Math.max(0.004, regionKey.featherPct / 100);
  let maxKey = 0;
  let maxProtect = 0;

  for (const z of regionKey.zones) {
    const cx = z.xPct / 100;
    const cy = z.yPct / 100;
    const hw = Math.max(0.01, z.widthPct / 200);
    const hh = Math.max(0.01, z.heightPct / 200);
    const dx = Math.abs(u - cx) / hw;
    const dy = Math.abs(v - cy) / hh;
    const dist = z.shape === 'ellipse' ? Math.hypot(dx, dy) : Math.max(dx, dy);
    const edge0 = 1.0 + f;
    const edge1 = 1.0 - f;
    const t = Math.max(0, Math.min(1, (dist - edge0) / (edge1 - edge0)));
    const inside = t * t * (3 - 2 * t);
    if (z.kind === 'protect') {
      if (inside > maxProtect) maxProtect = inside;
    } else {
      if (inside > maxKey) maxKey = inside;
    }
  }

  if (regionKey.mode === 'key_zone_only') return maxKey;
  if (regionKey.mode === 'protect_motion_zone') return 1 - maxProtect;
  return Math.max(0, Math.min(1, maxKey * (1 - maxProtect)));
}

function createWebGLAlphaKeyer(): WebGLAlphaKeyer | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) return null;

    const vsSrc = `
      attribute vec2 a_pos;
      varying vec2 v_uv;
      void main() {
        v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;
    const fsSrc = `
      precision mediump float;
      uniform sampler2D u_tex;
      uniform int u_mode;
      uniform int u_regionMode;
      uniform int u_zoneCount;
      uniform float u_feather;
      uniform float u_similarity;
      uniform float u_smoothness;
      uniform vec3 u_keyColor;
      uniform vec4 u_zones[8];
      uniform vec4 u_zoneMeta[8];
      varying vec2 v_uv;

      float computeRegionWeight(vec2 uv) {
        if (u_regionMode == 0) return 1.0;
        float f = max(0.004, u_feather);
        float maxKey = 0.0;
        float maxProtect = 0.0;
        for (int i = 0; i < 8; i++) {
          if (i >= u_zoneCount) break;
          vec4 z = u_zones[i];
          vec4 m = u_zoneMeta[i];
          vec2 d = abs(uv - z.xy) / max(vec2(0.01), z.zw);
          float dist = (m.y > 0.5) ? length(d) : max(d.x, d.y);
          float inside = smoothstep(1.0 + f, 1.0 - f, dist);
          if (m.x > 1.5) {
            maxProtect = max(maxProtect, inside);
          } else {
            maxKey = max(maxKey, inside);
          }
        }
        if (u_regionMode == 1) return maxKey;
        if (u_regionMode == 2) return 1.0 - maxProtect;
        return clamp(maxKey * (1.0 - maxProtect), 0.0, 1.0);
      }

      void main() {
        vec4 c = texture2D(u_tex, v_uv);
        float kw = computeRegionWeight(v_uv);

        if (u_mode == 1) {
          float maxRB = max(c.r, c.b);
          float excess = c.g - maxRB;
          float colorDist = distance(c.rgb, u_keyColor);
          float isDefaultGreen = step(0.35, u_keyColor.g - max(u_keyColor.r, u_keyColor.b));

          float keyAlpha = c.a;
          float gOut = c.g;
          if (isDefaultGreen > 0.5) {
            float simLow = max(0.02, u_similarity * 0.25);
            float simHigh = simLow + max(0.04, u_smoothness * 0.85);
            if (c.g > 0.14 && excess > simLow && c.g > maxRB * 1.08) {
              float t = clamp((excess - simLow) / max(0.02, simHigh - simLow), 0.0, 1.0);
              keyAlpha = c.a * (1.0 - t);
              gOut = mix(c.g, min(c.g, maxRB + 0.02), kw);
            }
          } else {
            float t = clamp((colorDist - u_similarity) / max(0.02, u_smoothness), 0.0, 1.0);
            keyAlpha = c.a * t;
          }

          float outAlpha = mix(c.a, keyAlpha, kw);
          vec3 outRgb = mix(c.rgb, vec3(c.r, gOut, c.b), kw);
          gl_FragColor = vec4(outRgb * outAlpha, outAlpha);
        } else if (u_mode == 2) {
          vec3 crushed = clamp((c.rgb - vec3(0.055)) / 0.945, 0.0, 1.0);
          gl_FragColor = vec4(crushed * c.a, c.a);
        } else if (u_mode == 3) {
          float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));
          float low = max(0.02, u_similarity * 0.38);
          float high = low + max(0.05, u_smoothness * 0.95);
          float lumaAlpha = c.a * smoothstep(low, high, luma);
          float outAlpha = mix(c.a, lumaAlpha, kw);
          vec3 unpremul = mix(c.rgb, clamp((c.rgb - vec3(low * 0.6)) / max(0.2, 1.0 - low * 0.6), 0.0, 1.0), kw);
          gl_FragColor = vec4(unpremul * outAlpha, outAlpha);
        } else {
          gl_FragColor = vec4(c.rgb * c.a, c.a);
        }
      }
    `;

    const compileShader = (type: number, src: string): WebGLShader | null => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;

    const program = gl.createProgram();
    if (!program) return null;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPosLoc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(aPosLoc);
    gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    if (!texture) return null;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.useProgram(program);
    const uModeLoc = gl.getUniformLocation(program, 'u_mode');
    const uTexLoc = gl.getUniformLocation(program, 'u_tex');
    const uRegionModeLoc = gl.getUniformLocation(program, 'u_regionMode');
    const uZoneCountLoc = gl.getUniformLocation(program, 'u_zoneCount');
    const uFeatherLoc = gl.getUniformLocation(program, 'u_feather');
    const uSimilarityLoc = gl.getUniformLocation(program, 'u_similarity');
    const uSmoothnessLoc = gl.getUniformLocation(program, 'u_smoothness');
    const uKeyColorLoc = gl.getUniformLocation(program, 'u_keyColor');
    const uZonesLoc = gl.getUniformLocation(program, 'u_zones');
    const uZoneMetaLoc = gl.getUniformLocation(program, 'u_zoneMeta');

    return {
      canvas,
      gl,
      program,
      texture,
      uModeLoc,
      uTexLoc,
      uRegionModeLoc,
      uZoneCountLoc,
      uFeatherLoc,
      uSimilarityLoc,
      uSmoothnessLoc,
      uKeyColorLoc,
      uZonesLoc,
      uZoneMetaLoc,
    };
  } catch {
    return null;
  }
}

export interface FrameBitmapSource {
  kind: 'bitmap';
  bitmap: ImageBitmap;
  width: number;
  height: number;
  currentTime: number;
  srcKey: string;
}

export type DrawableMediaSource = HTMLImageElement | HTMLVideoElement | FrameBitmapSource;

function isBitmapSource(src: unknown): src is FrameBitmapSource {
  return Boolean(src && typeof src === 'object' && (src as FrameBitmapSource).kind === 'bitmap');
}

function renderSourceWithWebGLKeyer(
  keyer: WebGLAlphaKeyer,
  source: TexImageSource,
  sw: number,
  sh: number,
  mode: 1 | 2 | 3,
  regionKey?: AlphaRegionConfig
): { width: number; height: number } | null {
  try {
    const {
      gl,
      canvas,
      program,
      texture,
      uModeLoc,
      uTexLoc,
      uRegionModeLoc,
      uZoneCountLoc,
      uFeatherLoc,
      uSimilarityLoc,
      uSmoothnessLoc,
      uKeyColorLoc,
      uZonesLoc,
      uZoneMetaLoc,
    } = keyer;
    if (gl.isContextLost()) return null;

    if (sw > canvas.width || sh > canvas.height) {
      canvas.width = Math.min(1920, Math.max(canvas.width, Math.ceil(sw)));
      canvas.height = Math.min(1920, Math.max(canvas.height, Math.ceil(sh)));
    }
    const safeW = Math.min(canvas.width, Math.max(2, sw));
    const safeH = Math.min(canvas.height, Math.max(2, sh));
    const vy = canvas.height - safeH;

    const rk = normalizeRegionKey(regionKey);
    const regionModeCode =
      rk.mode === 'key_zone_only'
        ? 1
        : rk.mode === 'protect_motion_zone'
        ? 2
        : rk.mode === 'combined'
        ? 3
        : 0;

    const zonesArr = new Float32Array(8 * 4);
    const metaArr = new Float32Array(8 * 4);
    const activeZones = rk.zones.slice(0, 8);
    activeZones.forEach((z, idx) => {
      zonesArr[idx * 4] = z.xPct / 100;
      zonesArr[idx * 4 + 1] = z.yPct / 100;
      zonesArr[idx * 4 + 2] = Math.max(0.01, z.widthPct / 200);
      zonesArr[idx * 4 + 3] = Math.max(0.01, z.heightPct / 200);
      metaArr[idx * 4] = z.kind === 'protect' ? 2 : 1;
      metaArr[idx * 4 + 1] = z.shape === 'ellipse' ? 1 : 0;
    });
    const [kr, kg, kb] = hexToRgbNorm(rk.keyColorHex);

    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, vy, safeW, safeH);
    gl.viewport(0, vy, safeW, safeH);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (uTexLoc) gl.uniform1i(uTexLoc, 0);
    if (uModeLoc) gl.uniform1i(uModeLoc, mode);
    if (uRegionModeLoc) gl.uniform1i(uRegionModeLoc, regionModeCode);
    if (uZoneCountLoc) gl.uniform1i(uZoneCountLoc, activeZones.length);
    if (uFeatherLoc) gl.uniform1f(uFeatherLoc, rk.featherPct / 100);
    if (uSimilarityLoc) gl.uniform1f(uSimilarityLoc, rk.similarity);
    if (uSmoothnessLoc) gl.uniform1f(uSmoothnessLoc, rk.smoothness);
    if (uKeyColorLoc) gl.uniform3f(uKeyColorLoc, kr, kg, kb);
    if (uZonesLoc) gl.uniform4fv(uZonesLoc, zonesArr);
    if (uZoneMetaLoc) gl.uniform4fv(uZoneMetaLoc, metaArr);

    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
    return { width: safeW, height: safeH };
  } catch {
    return null;
  }
}

export function createChromaScratchCache(): ChromaScratchCache {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = 128;
  blurCanvas.height = 72;
  const blurCtx = blurCanvas.getContext('2d')!;

  const fgShadowCanvas = document.createElement('canvas');
  fgShadowCanvas.width = 1280;
  fgShadowCanvas.height = 720;
  const fgShadowCtx = fgShadowCanvas.getContext('2d')!;

  const webgl = createWebGLAlphaKeyer();

  return {
    canvas,
    ctx,
    blurCanvas,
    blurCtx,
    lastBlurKey: '',
    fgShadowCanvas,
    fgShadowCtx,
    fgShadowKey: '',
    textCardCache: new Map(),
    webgl,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius <= 0.5) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Vẽ nền mờ siêu mượt từ video thí sinh qua offscreen canvas thu nhỏ (~0.2ms/frame)
 * thay vì chạy Gaussian blur trực tiếp lên canvas 720p gây tụt FPS và giật video.
 */
export function drawBlurredVideoBackground(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | FrameBitmapSource,
  targetWidth: number,
  targetHeight: number,
  mapping: Pick<TemplateMappingConfig, 'blurredBackgroundEnabled' | 'blurAmount' | 'blurBrightness' | 'blurScale'>,
  scratch?: ChromaScratchCache
) {
  if (!mapping.blurredBackgroundEnabled) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    return;
  }

  const isBmp = isBitmapSource(video);
  const drawSrc: CanvasImageSource = isBmp ? video.bitmap : video;
  const vw = (isBmp ? video.width : video.videoWidth) || targetWidth;
  const vh = (isBmp ? video.height : video.videoHeight) || targetHeight;
  const curTime = video.currentTime || 0;
  const srcKey = isBmp ? video.srcKey : video.currentSrc;
  const blurAmount = Math.max(2, Math.min(60, mapping.blurAmount ?? 24));
  const brightness = Math.max(0.2, Math.min(1.1, mapping.blurBrightness ?? 0.65));
  const blurScaleMult = Math.max(1.0, Math.min(1.6, mapping.blurScale ?? 1.12));

  if (scratch) {
    const bw = 128;
    const bh = Math.max(72, Math.round((128 * targetHeight) / Math.max(1, targetWidth)));
    if (scratch.blurCanvas.width !== bw || scratch.blurCanvas.height !== bh) {
      scratch.blurCanvas.width = bw;
      scratch.blurCanvas.height = bh;
      scratch.lastBlurKey = '';
    }

    const timeBucket = Math.floor(curTime * 30);
    const blurKey = `${srcKey}|${bw}x${bh}|${blurAmount}|${brightness.toFixed(2)}|${blurScaleMult.toFixed(2)}|${timeBucket}`;

    if (scratch.lastBlurKey !== blurKey) {
      scratch.lastBlurKey = blurKey;
      const bCtx = scratch.blurCtx;
      const bgScale = Math.max(bw / vw, bh / vh) * blurScaleMult;
      const drawW = vw * bgScale;
      const drawH = vh * bgScale;

      bCtx.save();
      bCtx.clearRect(0, 0, bw, bh);
      const smallBlur = Math.max(1.1, blurAmount * 0.16);
      bCtx.filter = `blur(${smallBlur.toFixed(1)}px) brightness(${brightness.toFixed(2)})`;
      bCtx.drawImage(drawSrc, (bw - drawW) / 2, (bh - drawH) / 2, drawW, drawH);
      bCtx.restore();
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(scratch.blurCanvas, 0, 0, targetWidth, targetHeight);
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.filter = `blur(${blurAmount}px) brightness(${brightness})`;
  const bgScale = Math.max(targetWidth / vw, targetHeight / vh) * blurScaleMult;
  const bgW = vw * bgScale;
  const bgH = vh * bgScale;
  ctx.drawImage(drawSrc, (targetWidth - bgW) / 2, (targetHeight - bgH) / 2, bgW, bgH);
  ctx.restore();
}

export function drawForegroundContestantFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | FrameBitmapSource,
  targetWidth: number,
  targetHeight: number,
  mapping: Pick<TemplateMappingConfig, 'foregroundScalePct' | 'foregroundRadiusPx'>,
  mainSlotTransform?: { transformX: number; transformY: number; scaleX: number; scaleY: number },
  scratch?: ChromaScratchCache
) {
  const isBmp = isBitmapSource(video);
  const drawSrc: CanvasImageSource = isBmp ? video.bitmap : video;
  const vw = (isBmp ? video.width : video.videoWidth) || targetWidth;
  const vh = (isBmp ? video.height : video.videoHeight) || targetHeight;
  const frameScalePct = Math.max(55, Math.min(100, mapping.foregroundScalePct ?? 100)) / 100;
  const radiusPx = Math.max(0, Math.min(40, mapping.foregroundRadiusPx ?? 0)) * (targetWidth / 1280);

  const fgScale = Math.min(targetWidth / vw, targetHeight / vh) * frameScalePct;
  const fgW = vw * fgScale * (mainSlotTransform?.scaleX ?? 1);
  const fgH = vh * fgScale * (mainSlotTransform?.scaleY ?? 1);
  const mainCx = targetWidth / 2 + ((mainSlotTransform?.transformX ?? 0) * targetWidth) / 2;
  const mainCy = targetHeight / 2 - ((mainSlotTransform?.transformY ?? 0) * targetHeight) / 2;
  const fx = mainCx - fgW / 2;
  const fy = mainCy - fgH / 2;

  ctx.save();
  if (frameScalePct < 0.995) {
    if (scratch) {
      const shKey = `${targetWidth}x${targetHeight}|${fx.toFixed(1)},${fy.toFixed(1)},${fgW.toFixed(1)},${fgH.toFixed(1)},${radiusPx.toFixed(1)}`;
      if (scratch.fgShadowKey !== shKey) {
        scratch.fgShadowKey = shKey;
        if (scratch.fgShadowCanvas.width !== targetWidth || scratch.fgShadowCanvas.height !== targetHeight) {
          scratch.fgShadowCanvas.width = targetWidth;
          scratch.fgShadowCanvas.height = targetHeight;
        }
        const sCtx = scratch.fgShadowCtx;
        sCtx.clearRect(0, 0, targetWidth, targetHeight);
        sCtx.save();
        sCtx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        sCtx.shadowBlur = Math.round(24 * (targetWidth / 1280));
        sCtx.shadowOffsetY = Math.round(6 * (targetWidth / 1280));
        sCtx.fillStyle = '#000000';
        drawRoundedRectPath(sCtx, fx, fy, fgW, fgH, radiusPx);
        sCtx.fill();
        sCtx.restore();
      }
      ctx.drawImage(scratch.fgShadowCanvas, 0, 0);
    } else {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = Math.round(24 * (targetWidth / 1280));
      ctx.shadowOffsetY = Math.round(6 * (targetWidth / 1280));
      ctx.fillStyle = '#000000';
      drawRoundedRectPath(ctx, fx, fy, fgW, fgH, radiusPx);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
  }

  if (radiusPx > 0.5) {
    drawRoundedRectPath(ctx, fx, fy, fgW, fgH, radiusPx);
    ctx.clip();
  }
  ctx.drawImage(drawSrc, fx, fy, fgW, fgH);
  ctx.restore();
}

function drawWithAlphaMode(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement | ImageBitmap,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  alphaMode: AlphaKeyMode,
  scratch?: ChromaScratchCache,
  regionKey?: AlphaRegionConfig
) {
  const rk = normalizeRegionKey(regionKey);
  const hasRegionMask = rk.mode !== 'full';

  if (alphaMode === 'luma_black') {
    const sw = Math.min(1920, Math.max(64, Math.round(dw)));
    const sh = Math.min(1920, Math.max(64, Math.round(dh)));
    if (hasRegionMask && scratch) {
      const glRect = scratch.webgl
        ? renderSourceWithWebGLKeyer(scratch.webgl, source, sw, sh, 3, rk)
        : null;
      if (glRect && scratch.webgl) {
        ctx.drawImage(scratch.webgl.canvas, 0, 0, glRect.width, glRect.height, dx, dy, dw, dh);
        return;
      }
      if (scratch.canvas.width !== sw || scratch.canvas.height !== sh) {
        scratch.canvas.width = sw;
        scratch.canvas.height = sh;
      }
      scratch.ctx.clearRect(0, 0, sw, sh);
      scratch.ctx.drawImage(source, 0, 0, sw, sh);
      const frame = scratch.ctx.getImageData(0, 0, sw, sh);
      const data = frame.data;
      const low = Math.max(5, Math.round(rk.similarity * 96));
      const high = Math.min(240, low + Math.max(12, Math.round(rk.smoothness * 230)));
      for (let py = 0; py < sh; py++) {
        const v = (py + 0.5) / sh;
        for (let px = 0; px < sw; px++) {
          const i = (py * sw + px) * 4;
          const kw = computeRegionKeyWeightCPU((px + 0.5) / sw, v, rk);
          if (kw <= 0.005) continue;
          const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          const t = Math.max(0, Math.min(1, (luma - low) / Math.max(1, high - low)));
          const smooth = t * t * (3 - 2 * t);
          data[i + 3] = Math.round(data[i + 3] * (1 - kw + kw * smooth));
        }
      }
      scratch.ctx.putImageData(frame, 0, 0);
      ctx.drawImage(scratch.canvas, dx, dy, dw, dh);
      return;
    }

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const glRect = scratch?.webgl
      ? renderSourceWithWebGLKeyer(scratch.webgl, source, sw, sh, 2, rk)
      : null;
    if (glRect && scratch?.webgl) {
      ctx.drawImage(scratch.webgl.canvas, 0, 0, glRect.width, glRect.height, dx, dy, dw, dh);
    } else {
      ctx.filter = 'brightness(0.94) contrast(1.08)';
      ctx.drawImage(source, dx, dy, dw, dh);
    }
    ctx.restore();
    return;
  }

  if (alphaMode === 'chroma_green' && scratch) {
    const sw = Math.min(1920, Math.max(64, Math.round(dw)));
    const sh = Math.min(1920, Math.max(64, Math.round(dh)));
    const glRect = scratch.webgl
      ? renderSourceWithWebGLKeyer(scratch.webgl, source, sw, sh, 1, rk)
      : null;
    if (glRect && scratch.webgl) {
      ctx.drawImage(scratch.webgl.canvas, 0, 0, glRect.width, glRect.height, dx, dy, dw, dh);
      return;
    }

    if (scratch.canvas.width !== sw || scratch.canvas.height !== sh) {
      scratch.canvas.width = sw;
      scratch.canvas.height = sh;
    }
    scratch.ctx.clearRect(0, 0, sw, sh);
    scratch.ctx.drawImage(source, 0, 0, sw, sh);
    const frame = scratch.ctx.getImageData(0, 0, sw, sh);
    const data = frame.data;
    const simLow = Math.max(6, Math.round(rk.similarity * 64));
    const simHigh = simLow + Math.max(12, Math.round(rk.smoothness * 215));
    for (let py = 0; py < sh; py++) {
      const v = (py + 0.5) / sh;
      for (let px = 0; px < sw; px++) {
        const i = (py * sw + px) * 4;
        const kw = hasRegionMask ? computeRegionKeyWeightCPU((px + 0.5) / sw, v, rk) : 1;
        if (kw <= 0.005) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const maxRB = r > b ? r : b;
        const excess = g - maxRB;
        if (g > 36 && excess > simLow && g > maxRB * 1.08) {
          const t = Math.max(0, Math.min(1, (excess - simLow) / Math.max(1, simHigh - simLow)));
          const keyAlpha = data[i + 3] * (1 - t);
          data[i + 3] = Math.round(data[i + 3] * (1 - kw) + keyAlpha * kw);
          data[i + 1] = Math.round(g * (1 - kw) + Math.min(g, maxRB + 6) * kw);
        }
      }
    }
    scratch.ctx.putImageData(frame, 0, 0);
    ctx.drawImage(scratch.canvas, dx, dy, dw, dh);
    return;
  }

  ctx.drawImage(source, dx, dy, dw, dh);
}

/**
 * Đồng bộ & vẽ lớp media (.MOV / .MP4 / .WebM / .PNG).
 * Hỗ trợ FrameBitmapSource (từ WebCodecs SequentialVideoFeeder) để không seek currentTime khi xuất.
 */
export function drawStudioAssetOverlay(
  ctx: CanvasRenderingContext2D,
  targetWidth: number,
  targetHeight: number,
  asset: StudioAssetConfig,
  mediaEl: DrawableMediaSource | null | undefined,
  tPerf: number,
  scratch?: ChromaScratchCache,
  options?: { isRealTimePlayback?: boolean; perfDurationSec?: number }
) {
  if (!asset.enabled || !mediaEl) return;

  const isRealTime = Boolean(options?.isRealTimePlayback);
  const perfDur = options?.perfDurationSec ?? 14;

  const win = resolveLayerWindow(
    {
      isContinuousSpan: asset.isContinuousSpan,
      anchorMode: asset.anchorMode,
      startSec: asset.startSec,
      durationSec: asset.overlayDurationSec,
    },
    tPerf,
    perfDur
  );

  if (!win.active) {
    if (mediaEl instanceof HTMLVideoElement) {
      if (mediaEl.playbackRate !== 1) mediaEl.playbackRate = 1;
      if (!mediaEl.paused) mediaEl.pause();
    }
    return;
  }

  let naturalW = targetWidth;
  let naturalH = targetHeight;
  let drawSource: HTMLImageElement | HTMLVideoElement | ImageBitmap;

  if (isBitmapSource(mediaEl)) {
    naturalW = mediaEl.width || targetWidth;
    naturalH = mediaEl.height || targetHeight;
    drawSource = mediaEl.bitmap;
  } else if (mediaEl instanceof HTMLImageElement) {
    if (!mediaEl.complete || mediaEl.naturalWidth === 0) return;
    naturalW = mediaEl.naturalWidth;
    naturalH = mediaEl.naturalHeight;
    drawSource = mediaEl;
  } else {
    if (mediaEl.readyState < 2 || mediaEl.videoWidth === 0) return;
    naturalW = mediaEl.videoWidth;
    naturalH = mediaEl.videoHeight;
    drawSource = mediaEl;

    const dur =
      Number.isFinite(mediaEl.duration) && mediaEl.duration > 0
        ? mediaEl.duration
        : asset.durationSec || 5;
    const rawRel = Math.max(0, tPerf - win.startSec);
    const relTime =
      asset.loopOverlay && dur > 0 ? rawRel % dur : Math.min(Math.max(0, dur - 0.04), rawRel);

    let drift = relTime - mediaEl.currentTime;
    if (asset.loopOverlay && dur > 1) {
      if (drift > dur / 2) drift -= dur;
      else if (drift < -dur / 2) drift += dur;
    }

    if (isRealTime) {
      if (mediaEl.loop !== Boolean(asset.loopOverlay)) {
        mediaEl.loop = Boolean(asset.loopOverlay);
      }
      if (mediaEl.paused && (asset.loopOverlay || rawRel < dur - 0.06)) {
        if (Math.abs(drift) > 0.22) {
          try {
            mediaEl.currentTime = Math.max(0, relTime);
          } catch {
            // ignore seek guard
          }
        }
        if (mediaEl.playbackRate !== 1) mediaEl.playbackRate = 1;
        void mediaEl.play().catch(() => {});
      } else if (!mediaEl.paused) {
        if (Math.abs(drift) > 1.8) {
          try {
            mediaEl.currentTime = Math.max(0, relTime);
          } catch {
            // ignore seek guard
          }
          if (mediaEl.playbackRate !== 1) mediaEl.playbackRate = 1;
        } else if (drift > 0.18) {
          if (mediaEl.playbackRate !== 1.08) mediaEl.playbackRate = 1.08;
        } else if (drift < -0.18) {
          if (mediaEl.playbackRate !== 0.92) mediaEl.playbackRate = 0.92;
        } else if (mediaEl.playbackRate !== 1) {
          mediaEl.playbackRate = 1;
        }
      }
    } else {
      if (mediaEl.playbackRate !== 1) mediaEl.playbackRate = 1;
      if (!mediaEl.paused) {
        mediaEl.pause();
      }
      if (Math.abs(mediaEl.currentTime - relTime) > 0.012) {
        try {
          mediaEl.currentTime = Math.max(0, relTime);
        } catch {
          // ignore seek guard
        }
      }
    }
  }

  const rect = computeOverlayRenderRect(targetWidth, targetHeight, naturalW, naturalH, asset);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, asset.opacity ?? 1));
  drawWithAlphaMode(
    ctx,
    drawSource,
    rect.dx,
    rect.dy,
    rect.dw,
    rect.dh,
    asset.alphaMode || 'auto_alpha',
    scratch,
    asset.regionKey
  );
  ctx.restore();
}

function buildCanvasFontSpec(
  weightMode: BoldWeightMode,
  italic: boolean,
  pxSize: number,
  fontFamily: string
): string {
  const weightNum = resolveNumericFontWeight(true, weightMode);
  return `${italic ? 'italic ' : ''}${weightNum} ${pxSize}px "${fontFamily}", "Montserrat", "Plus Jakarta Sans", sans-serif`;
}

function fillTextWithWeight(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  color: string,
  shadowEnabled: boolean,
  ratio: number
) {
  ctx.fillStyle = color;
  if (shadowEnabled) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = Math.round(6 * ratio);
    ctx.shadowOffsetY = Math.round(2 * ratio);
  }
  ctx.fillText(text, x, y, maxWidth);
}

export function drawStudioTextPopup(
  ctx: CanvasRenderingContext2D,
  targetWidth: number,
  targetHeight: number,
  contestant: Pick<ContestantItem, 'hoTen' | 'sbd' | 'nhom' | 'bangThi' | 'extraFields'>,
  mapping: TemplateMappingConfig,
  tPerf: number,
  templateCanvasWidth = 1280,
  scratch?: ChromaScratchCache
) {
  const anim = computePopupAnimState(tPerf, mapping.popupStyle);
  if (!anim.visible) return;

  const topLine = formatClipGhepLine(mapping.topLineTemplate, contestant, mapping);
  const bottomLine = formatClipGhepLine(mapping.bottomLineTemplate, contestant, mapping);
  if (!topLine && !bottomLine) return;

  const style = mapping.popupStyle;
  const ratio = targetWidth / Math.max(320, templateCanvasWidth);
  const topFs = Math.max(14, Math.round((style.fontSize || 34) * ratio));
  const botFs = Math.max(11, Math.round((style.subFontSize || Math.round(topFs * 0.62)) * ratio));
  const fontFamily = style.fontFamily || 'Montserrat';
  const topWeight = resolveNumericFontWeight(style.topBold !== false, style.topBoldWeight);
  const botWeight = resolveNumericFontWeight(Boolean(style.bottomBold), style.bottomBoldWeight);
  const align = style.textAlign || 'left';
  const shadowOn = style.textShadowEnabled !== false;

  if (scratch) {
    const cacheKey = [
      'popup',
      targetWidth,
      targetHeight,
      templateCanvasWidth,
      topLine,
      bottomLine,
      fontFamily,
      topFs,
      botFs,
      topWeight,
      botWeight,
      style.topItalic ? 1 : 0,
      style.bottomItalic ? 1 : 0,
      style.textColor || '#FFFFFF',
      style.subTextColor || '#E2E8F0',
      style.backgroundColor || '',
      style.showBackgroundBox !== false ? 1 : 0,
      shadowOn ? 1 : 0,
      style.xPct ?? 8,
      style.yPct ?? 82,
      align,
    ].join('|');

    let card = scratch.textCardCache.get(cacheKey);
    if (!card) {
      if (scratch.textCardCache.size >= 16) {
        const oldest = scratch.textCardCache.keys().next().value;
        if (oldest) scratch.textCardCache.delete(oldest);
      }

      const off = document.createElement('canvas');
      const oCtx = off.getContext('2d')!;
      const topFont = buildCanvasFontSpec(topWeight, Boolean(style.topItalic), topFs, fontFamily);
      const botFont = buildCanvasFontSpec(botWeight, Boolean(style.bottomItalic), botFs, fontFamily);

      oCtx.font = topFont;
      const topW = oCtx.measureText(topLine).width;
      oCtx.font = botFont;
      const botW = oCtx.measureText(bottomLine).width;

      const padX = Math.round(22 * ratio);
      const padY = Math.round(14 * ratio);
      const gap = Math.round(7 * ratio);
      const boxW = Math.min(targetWidth * 0.9, Math.max(topW, botW) + padX * 2);
      const boxH = topFs + botFs + gap + padY * 2;
      const shadowPad = Math.ceil(12 * ratio);

      off.width = Math.ceil(boxW + shadowPad * 2);
      off.height = Math.ceil(boxH + shadowPad * 2);

      const anchorX = (Math.max(0, Math.min(100, style.xPct ?? 8)) / 100) * targetWidth;
      const anchorY = (Math.max(0, Math.min(100, style.yPct ?? 82)) / 100) * targetHeight;
      let boxX = anchorX;
      if (align === 'center') boxX = anchorX - boxW / 2;
      else if (align === 'right') boxX = anchorX - boxW;
      boxX = Math.max(12, Math.min(targetWidth - boxW - 12, boxX));
      const boxY = Math.max(12, Math.min(targetHeight - boxH - 12, anchorY - boxH / 2));

      oCtx.save();
      oCtx.translate(shadowPad, shadowPad);
      if (style.showBackgroundBox !== false) {
        oCtx.fillStyle = style.backgroundColor || 'rgba(15, 23, 42, 0.78)';
        drawRoundedRectPath(oCtx, 0, 0, boxW, boxH, Math.round(12 * ratio));
        oCtx.fill();
      }
      let textX = padX;
      if (align === 'center') textX = boxW / 2;
      else if (align === 'right') textX = boxW - padX;
      oCtx.textAlign = align;
      oCtx.textBaseline = 'top';
      oCtx.font = topFont;
      fillTextWithWeight(
        oCtx,
        topLine,
        textX,
        padY,
        boxW - padX * 2,
        style.textColor || '#FFFFFF',
        shadowOn,
        ratio
      );
      oCtx.font = botFont;
      fillTextWithWeight(
        oCtx,
        bottomLine,
        textX,
        padY + topFs + gap,
        boxW - padX * 2,
        style.subTextColor || '#E2E8F0',
        shadowOn,
        ratio
      );
      oCtx.restore();

      card = { canvas: off, boxX, boxY, boxW, boxH, pad: shadowPad };
      scratch.textCardCache.set(cacheKey, card);
    }

    const centerTx = card.boxX + card.boxW / 2 + anim.offsetX * ratio;
    const centerTy = card.boxY + card.boxH / 2 + anim.offsetY * ratio;
    ctx.save();
    ctx.globalAlpha = anim.alpha;
    ctx.translate(centerTx, centerTy);
    ctx.scale(anim.scale, anim.scale);
    ctx.drawImage(card.canvas, -(card.boxW / 2 + card.pad), -(card.boxH / 2 + card.pad));
    ctx.restore();
    return;
  }

  const topFont = buildCanvasFontSpec(topWeight, Boolean(style.topItalic), topFs, fontFamily);
  const botFont = buildCanvasFontSpec(botWeight, Boolean(style.bottomItalic), botFs, fontFamily);

  ctx.save();
  ctx.globalAlpha = anim.alpha;

  ctx.font = topFont;
  const topW = ctx.measureText(topLine).width;
  ctx.font = botFont;
  const botW = ctx.measureText(bottomLine).width;

  const padX = Math.round(22 * ratio);
  const padY = Math.round(14 * ratio);
  const gap = Math.round(7 * ratio);
  const boxW = Math.min(targetWidth * 0.9, Math.max(topW, botW) + padX * 2);
  const boxH = topFs + botFs + gap + padY * 2;

  const anchorX = (Math.max(0, Math.min(100, style.xPct ?? 8)) / 100) * targetWidth;
  const anchorY = (Math.max(0, Math.min(100, style.yPct ?? 82)) / 100) * targetHeight;

  let boxX = anchorX;
  if (align === 'center') boxX = anchorX - boxW / 2;
  else if (align === 'right') boxX = anchorX - boxW;
  boxX = Math.max(12, Math.min(targetWidth - boxW - 12, boxX));

  const boxY = Math.max(12, Math.min(targetHeight - boxH - 12, anchorY - boxH / 2));

  const centerTx = boxX + boxW / 2 + anim.offsetX * ratio;
  const centerTy = boxY + boxH / 2 + anim.offsetY * ratio;
  ctx.translate(centerTx, centerTy);
  ctx.scale(anim.scale, anim.scale);
  ctx.translate(-boxW / 2, -boxH / 2);

  if (style.showBackgroundBox !== false) {
    ctx.fillStyle = style.backgroundColor || 'rgba(15, 23, 42, 0.78)';
    drawRoundedRectPath(ctx, 0, 0, boxW, boxH, Math.round(12 * ratio));
    ctx.fill();
  }

  let textX = padX;
  if (align === 'center') textX = boxW / 2;
  else if (align === 'right') textX = boxW - padX;

  ctx.textAlign = align;
  ctx.textBaseline = 'top';

  ctx.font = topFont;
  fillTextWithWeight(
    ctx,
    topLine,
    textX,
    padY,
    boxW - padX * 2,
    style.textColor || '#FFFFFF',
    shadowOn,
    ratio
  );

  ctx.font = botFont;
  fillTextWithWeight(
    ctx,
    bottomLine,
    textX,
    padY + topFs + gap,
    boxW - padX * 2,
    style.subTextColor || '#E2E8F0',
    shadowOn,
    ratio
  );

  ctx.restore();
}

export function drawExtraTextLayer(
  ctx: CanvasRenderingContext2D,
  targetWidth: number,
  targetHeight: number,
  contestant: Pick<ContestantItem, 'hoTen' | 'sbd' | 'nhom' | 'bangThi' | 'extraFields'>,
  mapping: TemplateMappingConfig,
  layer: StudioExtraTextLayer,
  tPerf: number,
  perfDurationSec: number,
  templateCanvasWidth = 1280,
  scratch?: ChromaScratchCache
) {
  if (!layer.enabled) return;
  const win = resolveLayerWindow(
    {
      isContinuousSpan: layer.isContinuousSpan,
      anchorMode: layer.anchorMode,
      startSec: layer.startSec,
      durationSec: layer.durationSec,
    },
    tPerf,
    perfDurationSec
  );
  if (!win.active) return;

  const anim = computePopupAnimState(tPerf, {
    startSec: win.startSec,
    durationSec: win.durationSec,
    enterAnimation: layer.enterAnimation,
    exitAnimation: layer.exitAnimation,
    enterDurationSec: layer.enterDurationSec,
    exitDurationSec: layer.exitDurationSec,
  });
  if (!anim.visible) return;

  const text = formatClipGhepLine(layer.template, contestant, mapping);
  if (!text) return;

  const ratio = targetWidth / Math.max(320, templateCanvasWidth);
  const fs = Math.max(12, Math.round((layer.fontSize || 28) * ratio));
  const extraWeight = resolveNumericFontWeight(true, layer.boldWeight);
  const fontFamily = layer.fontFamily || 'Montserrat';
  const align = layer.textAlign || 'center';
  const shadowOn = layer.textShadowEnabled !== false;

  if (scratch) {
    const cacheKey = [
      'extra',
      layer.id,
      targetWidth,
      targetHeight,
      templateCanvasWidth,
      text,
      fontFamily,
      fs,
      extraWeight,
      layer.italic ? 1 : 0,
      layer.textColor || '#FFFFFF',
      layer.backgroundColor || '',
      layer.showBackgroundBox ? 1 : 0,
      shadowOn ? 1 : 0,
      layer.xPct,
      layer.yPct,
      align,
    ].join('|');

    let card = scratch.textCardCache.get(cacheKey);
    if (!card) {
      if (scratch.textCardCache.size >= 16) {
        const oldest = scratch.textCardCache.keys().next().value;
        if (oldest) scratch.textCardCache.delete(oldest);
      }

      const off = document.createElement('canvas');
      const oCtx = off.getContext('2d')!;
      const fontSpec = buildCanvasFontSpec(extraWeight, Boolean(layer.italic), fs, fontFamily);
      oCtx.font = fontSpec;
      const textW = oCtx.measureText(text).width;
      const padX = Math.round(18 * ratio);
      const padY = Math.round(10 * ratio);
      const boxW = Math.min(targetWidth * 0.9, textW + padX * 2);
      const boxH = fs + padY * 2;
      const shadowPad = Math.ceil(12 * ratio);

      off.width = Math.ceil(boxW + shadowPad * 2);
      off.height = Math.ceil(boxH + shadowPad * 2);

      const anchorX = (Math.max(0, Math.min(100, layer.xPct)) / 100) * targetWidth;
      const anchorY = (Math.max(0, Math.min(100, layer.yPct)) / 100) * targetHeight;
      let boxX = anchorX;
      if (align === 'center') boxX = anchorX - boxW / 2;
      else if (align === 'right') boxX = anchorX - boxW;
      boxX = Math.max(10, Math.min(targetWidth - boxW - 10, boxX));
      const boxY = Math.max(10, Math.min(targetHeight - boxH - 10, anchorY - boxH / 2));

      oCtx.save();
      oCtx.translate(shadowPad, shadowPad);
      if (layer.showBackgroundBox) {
        oCtx.fillStyle = layer.backgroundColor || 'rgba(15, 23, 42, 0.72)';
        drawRoundedRectPath(oCtx, 0, 0, boxW, boxH, Math.round(10 * ratio));
        oCtx.fill();
      }
      let textX = padX;
      if (align === 'center') textX = boxW / 2;
      else if (align === 'right') textX = boxW - padX;
      oCtx.textAlign = align;
      oCtx.textBaseline = 'top';
      oCtx.font = fontSpec;
      fillTextWithWeight(
        oCtx,
        text,
        textX,
        padY,
        boxW - padX * 2,
        layer.textColor || '#FFFFFF',
        shadowOn,
        ratio
      );
      oCtx.restore();

      card = { canvas: off, boxX, boxY, boxW, boxH, pad: shadowPad };
      scratch.textCardCache.set(cacheKey, card);
    }

    ctx.save();
    ctx.globalAlpha = anim.alpha;
    ctx.translate(
      card.boxX + card.boxW / 2 + anim.offsetX * ratio,
      card.boxY + card.boxH / 2 + anim.offsetY * ratio
    );
    ctx.scale(anim.scale, anim.scale);
    ctx.drawImage(card.canvas, -(card.boxW / 2 + card.pad), -(card.boxH / 2 + card.pad));
    ctx.restore();
    return;
  }

  const fontSpec = buildCanvasFontSpec(
    extraWeight,
    Boolean(layer.italic),
    fs,
    fontFamily
  );

  ctx.save();
  ctx.globalAlpha = anim.alpha;
  ctx.font = fontSpec;
  const textW = ctx.measureText(text).width;
  const padX = Math.round(18 * ratio);
  const padY = Math.round(10 * ratio);
  const boxW = Math.min(targetWidth * 0.9, textW + padX * 2);
  const boxH = fs + padY * 2;

  const anchorX = (Math.max(0, Math.min(100, layer.xPct)) / 100) * targetWidth;
  const anchorY = (Math.max(0, Math.min(100, layer.yPct)) / 100) * targetHeight;
  let boxX = anchorX;
  if (align === 'center') boxX = anchorX - boxW / 2;
  else if (align === 'right') boxX = anchorX - boxW;
  boxX = Math.max(10, Math.min(targetWidth - boxW - 10, boxX));
  const boxY = Math.max(10, Math.min(targetHeight - boxH - 10, anchorY - boxH / 2));

  ctx.translate(boxX + boxW / 2 + anim.offsetX * ratio, boxY + boxH / 2 + anim.offsetY * ratio);
  ctx.scale(anim.scale, anim.scale);
  ctx.translate(-boxW / 2, -boxH / 2);

  if (layer.showBackgroundBox) {
    ctx.fillStyle = layer.backgroundColor || 'rgba(15, 23, 42, 0.72)';
    drawRoundedRectPath(ctx, 0, 0, boxW, boxH, Math.round(10 * ratio));
    ctx.fill();
  }

  let textX = padX;
  if (align === 'center') textX = boxW / 2;
  else if (align === 'right') textX = boxW - padX;

  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.font = fontSpec;
  fillTextWithWeight(
    ctx,
    text,
    textX,
    padY,
    boxW - padX * 2,
    layer.textColor || '#FFFFFF',
    shadowOn,
    ratio
  );
  ctx.restore();
}
