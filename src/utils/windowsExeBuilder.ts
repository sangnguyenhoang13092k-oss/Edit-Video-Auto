import JSZip from 'jszip';
import {
  generateWindowsAppLauncherBatch,
  generateWindowsBatchLauncher,
  generateWindowsBridgeScript,
  generateWindowsHiddenBridgeVbs,
  generateWindowsInstallPowerShell,
  generateWindowsOfflineReadme,
  generateWindowsOneClickInstallerBatch,
} from './windowsAgentScript';

const KERNEL32_IMPORTS = [
  'GetModuleFileNameW',
  'SetEnvironmentVariableW',
  'CreateProcessW',
  'WaitForSingleObject',
  'CloseHandle',
  'ExitProcess',
] as const;

type Kernel32ImportName = (typeof KERNEL32_IMPORTS)[number];

const TEXT_RVA = 0x1000;
const IDATA_RVA = 0x2000;
const DATA_RVA = 0x3000;
const IMAGE_BASE = 0x0000000140000000n;
const FILE_ALIGN = 0x200;
const SECT_ALIGN = 0x1000;

function alignUp(value: number, align: number): number {
  return Math.ceil(value / align) * align;
}

function encodeUtf16Le(text: string): Uint8Array {
  const buf = new Uint8Array((text.length + 1) * 2);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < text.length; i++) {
    view.setUint16(i * 2, text.charCodeAt(i), true);
  }
  view.setUint16(text.length * 2, 0, true);
  return buf;
}

function encodeAsciiZ(text: string): Uint8Array {
  const buf = new Uint8Array(text.length + 1);
  for (let i = 0; i < text.length; i++) {
    buf[i] = text.charCodeAt(i) & 0xff;
  }
  buf[text.length] = 0;
  return buf;
}

function buildIdataSection(): {
  bytes: Uint8Array;
  iatOffset: number;
  iatByteLength: number;
  importDirSize: number;
  iatRvas: Record<Kernel32ImportName, number>;
} {
  // 2 IMAGE_IMPORT_DESCRIPTORs (20 bytes each = 40 bytes)
  const importDirSize = 40;
  const ptrTableCount = KERNEL32_IMPORTS.length + 1; // + null terminator
  const iltOffset = importDirSize;
  const ptrTableBytes = ptrTableCount * 8;
  const iatOffset = iltOffset + ptrTableBytes;
  const dllNameOffset = iatOffset + ptrTableBytes;
  const dllNameBytes = encodeAsciiZ('KERNEL32.dll');

  let cursor = alignUp(dllNameOffset + dllNameBytes.length, 2);
  const hintEntries: Array<{ name: Kernel32ImportName; offset: number; bytes: Uint8Array }> = [];
  for (const fn of KERNEL32_IMPORTS) {
    const nameBytes = encodeAsciiZ(fn);
    const total = alignUp(2 + nameBytes.length, 2);
    const entry = new Uint8Array(total);
    entry[0] = 0;
    entry[1] = 0;
    entry.set(nameBytes, 2);
    hintEntries.push({ name: fn, offset: cursor, bytes: entry });
    cursor += total;
  }

  const out = new Uint8Array(cursor);
  const view = new DataView(out.buffer);

  // Import Descriptor [0] for KERNEL32.dll
  view.setUint32(0, IDATA_RVA + iltOffset, true); // OriginalFirstThunk
  view.setUint32(4, 0, true); // TimeDateStamp
  view.setUint32(8, 0, true); // ForwarderChain
  view.setUint32(12, IDATA_RVA + dllNameOffset, true); // Name RVA
  view.setUint32(16, IDATA_RVA + iatOffset, true); // FirstThunk

  out.set(dllNameBytes, dllNameOffset);

  const iatRvas = {} as Record<Kernel32ImportName, number>;
  hintEntries.forEach((item, idx) => {
    out.set(item.bytes, item.offset);
    const hintRva = BigInt(IDATA_RVA + item.offset);
    view.setBigUint64(iltOffset + idx * 8, hintRva, true);
    view.setBigUint64(iatOffset + idx * 8, hintRva, true);
    iatRvas[item.name] = IDATA_RVA + iatOffset + idx * 8;
  });

  return {
    bytes: out,
    iatOffset,
    iatByteLength: ptrTableBytes,
    importDirSize,
    iatRvas,
  };
}

function buildDataSection(): {
  bytes: Uint8Array;
  startupInfoRva: number;
  procInfoHProcessRva: number;
  procInfoHThreadRva: number;
  envVarNameRva: number;
  exePathBufRva: number;
  cmdLineRva: number;
} {
  const startupInfoOffset = 0x0000; // 104 bytes (sizeof STARTUPINFOW)
  const procInfoOffset = 0x0080; // 32 bytes (sizeof PROCESS_INFORMATION)
  const envVarNameOffset = 0x00a0; // L"VIDEO_AUTO_EXE_PATH\0" (40 bytes)
  const exePathBufOffset = 0x00e0; // 512 wchar_t = 1024 bytes
  const cmdLineOffset = 0x04e0;

  const envVarBytes = encodeUtf16Le('VIDEO_AUTO_EXE_PATH');
  const psCommand =
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "` +
    `Add-Type -A System.IO.Compression.FileSystem; ` +
    `$d=Join-Path $env:TEMP ('vad_'+[Guid]::NewGuid().ToString('N')); ` +
    `try { ` +
    `[IO.Compression.ZipFile]::ExtractToDirectory($env:VIDEO_AUTO_EXE_PATH,$d); ` +
    `& (Join-Path $d 'install.ps1') ` +
    `} catch { ` +
    `Write-Host $_ -ForegroundColor Red; ` +
    `Read-Host 'Nhan Enter de dong' ` +
    `} finally { ` +
    `Remove-Item $d -Recurse -Force -ErrorAction SilentlyContinue ` +
    `}"`;
  const cmdLineBytes = encodeUtf16Le(psCommand);

  const totalSize = cmdLineOffset + cmdLineBytes.length;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // STARTUPINFOW.cb = 104
  view.setUint32(startupInfoOffset, 104, true);
  out.set(envVarBytes, envVarNameOffset);
  out.set(cmdLineBytes, cmdLineOffset);

  return {
    bytes: out,
    startupInfoRva: DATA_RVA + startupInfoOffset,
    procInfoHProcessRva: DATA_RVA + procInfoOffset,
    procInfoHThreadRva: DATA_RVA + procInfoOffset + 8,
    envVarNameRva: DATA_RVA + envVarNameOffset,
    exePathBufRva: DATA_RVA + exePathBufOffset,
    cmdLineRva: DATA_RVA + cmdLineOffset,
  };
}

class X64Emitter {
  private buf: number[] = [];
  private ripFixups: Array<{ dispPos: number; nextPos: number; targetRva: number }> = [];
  private jzFixups: Array<{ dispPos: number; nextPos: number; label: string }> = [];
  private labels = new Map<string, number>();

  emit(...bytes: number[]) {
    this.buf.push(...bytes);
  }

  emitU32(val: number) {
    this.buf.push(val & 0xff, (val >> 8) & 0xff, (val >> 16) & 0xff, (val >> 24) & 0xff);
  }

  markLabel(name: string) {
    this.labels.set(name, this.buf.length);
  }

  // lea reg, [rip + disp32]
  leaRip(opcodePrefix: number[], modrm: number, targetRva: number) {
    this.emit(...opcodePrefix, modrm);
    const dispPos = this.buf.length;
    this.emitU32(0);
    this.ripFixups.push({ dispPos, nextPos: this.buf.length, targetRva });
  }

  // mov reg, qword ptr [rip + disp32]
  movRcxRip(targetRva: number) {
    this.emit(0x48, 0x8b, 0x0d);
    const dispPos = this.buf.length;
    this.emitU32(0);
    this.ripFixups.push({ dispPos, nextPos: this.buf.length, targetRva });
  }

  // call qword ptr [rip + disp32]
  callIat(iatRva: number) {
    this.emit(0xff, 0x15);
    const dispPos = this.buf.length;
    this.emitU32(0);
    this.ripFixups.push({ dispPos, nextPos: this.buf.length, targetRva: iatRva });
  }

  jz(label: string) {
    this.emit(0x0f, 0x84);
    const dispPos = this.buf.length;
    this.emitU32(0);
    this.jzFixups.push({ dispPos, nextPos: this.buf.length, label });
  }

  finalize(): Uint8Array {
    const out = new Uint8Array(this.buf);
    const view = new DataView(out.buffer);
    for (const fix of this.ripFixups) {
      const nextRva = TEXT_RVA + fix.nextPos;
      view.setInt32(fix.dispPos, fix.targetRva - nextRva, true);
    }
    for (const fix of this.jzFixups) {
      const targetPos = this.labels.get(fix.label);
      if (targetPos === undefined) {
        throw new Error(`Missing x64 label: ${fix.label}`);
      }
      view.setInt32(fix.dispPos, targetPos - fix.nextPos, true);
    }
    return out;
  }
}

function buildWindowsPeStub(): Uint8Array {
  const idata = buildIdataSection();
  const data = buildDataSection();
  const { iatRvas } = idata;

  const asm = new X64Emitter();
  // Align stack to 16 bytes + reserve shadow space (0x20) + 6 stack args (0x30) + alignment padding
  asm.emit(0x48, 0x83, 0xec, 0x68); // sub rsp, 0x68

  // 1. GetModuleFileNameW(NULL, exePathBuf, 512)
  asm.emit(0x31, 0xc9); // xor ecx, ecx
  asm.leaRip([0x48, 0x8d], 0x15, data.exePathBufRva); // lea rdx, [rip + exePathBuf]
  asm.emit(0x41, 0xb8, 0x00, 0x02, 0x00, 0x00); // mov r8d, 512
  asm.callIat(iatRvas.GetModuleFileNameW);

  // 2. SetEnvironmentVariableW(L"VIDEO_AUTO_EXE_PATH", exePathBuf)
  asm.leaRip([0x48, 0x8d], 0x0d, data.envVarNameRva); // lea rcx, [rip + envVarName]
  asm.leaRip([0x48, 0x8d], 0x15, data.exePathBufRva); // lea rdx, [rip + exePathBuf]
  asm.callIat(iatRvas.SetEnvironmentVariableW);

  // 3. CreateProcessW(NULL, cmdLine, NULL, NULL, FALSE, 0, NULL, NULL, &startupInfo, &procInfo)
  asm.emit(0x31, 0xc9); // xor ecx, ecx
  asm.leaRip([0x48, 0x8d], 0x15, data.cmdLineRva); // lea rdx, [rip + cmdLine]
  asm.emit(0x45, 0x31, 0xc0); // xor r8d, r8d
  asm.emit(0x45, 0x31, 0xc9); // xor r9d, r9d
  asm.emit(0x48, 0xc7, 0x44, 0x24, 0x20, 0x00, 0x00, 0x00, 0x00); // mov qword [rsp+0x20], 0
  asm.emit(0x48, 0xc7, 0x44, 0x24, 0x28, 0x00, 0x00, 0x00, 0x00); // mov qword [rsp+0x28], 0
  asm.emit(0x48, 0xc7, 0x44, 0x24, 0x30, 0x00, 0x00, 0x00, 0x00); // mov qword [rsp+0x30], 0
  asm.emit(0x48, 0xc7, 0x44, 0x24, 0x38, 0x00, 0x00, 0x00, 0x00); // mov qword [rsp+0x38], 0
  asm.leaRip([0x48, 0x8d], 0x05, data.startupInfoRva); // lea rax, [rip + startupInfo]
  asm.emit(0x48, 0x89, 0x44, 0x24, 0x40); // mov qword [rsp+0x40], rax
  asm.leaRip([0x48, 0x8d], 0x05, data.procInfoHProcessRva); // lea rax, [rip + procInfo]
  asm.emit(0x48, 0x89, 0x44, 0x24, 0x48); // mov qword [rsp+0x48], rax
  asm.callIat(iatRvas.CreateProcessW);

  asm.emit(0x85, 0xc0); // test eax, eax
  asm.jz('fail_exit');

  // 4. WaitForSingleObject(procInfo.hProcess, INFINITE)
  asm.movRcxRip(data.procInfoHProcessRva);
  asm.emit(0xba, 0xff, 0xff, 0xff, 0xff); // mov edx, -1
  asm.callIat(iatRvas.WaitForSingleObject);

  // 5. Close handles & ExitProcess(0)
  asm.movRcxRip(data.procInfoHProcessRva);
  asm.callIat(iatRvas.CloseHandle);
  asm.movRcxRip(data.procInfoHThreadRva);
  asm.callIat(iatRvas.CloseHandle);
  asm.emit(0x31, 0xc9); // xor ecx, ecx
  asm.callIat(iatRvas.ExitProcess);

  asm.markLabel('fail_exit');
  asm.emit(0xb9, 0x01, 0x00, 0x00, 0x00); // mov ecx, 1
  asm.callIat(iatRvas.ExitProcess);
  asm.emit(0x48, 0x83, 0xc4, 0x68); // add rsp, 0x68
  asm.emit(0xc3); // ret

  const textBytes = asm.finalize();

  const headerSize = 0x200; // 128 DOS + 4 PE + 20 COFF + 240 Opt64 + 120 (3 Sections) = 512
  const textRawSize = alignUp(textBytes.length, FILE_ALIGN);
  const idataRawSize = alignUp(idata.bytes.length, FILE_ALIGN);
  const dataRawSize = alignUp(data.bytes.length, FILE_ALIGN);

  const textPtr = headerSize;
  const idataPtr = textPtr + textRawSize;
  const dataPtr = idataPtr + idataRawSize;
  const totalStubSize = dataPtr + dataRawSize;
  const sizeOfImage = alignUp(DATA_RVA + data.bytes.length, SECT_ALIGN);

  const pe = new Uint8Array(totalStubSize);
  const view = new DataView(pe.buffer);

  // DOS Header
  view.setUint16(0x00, 0x5a4d, true); // 'MZ'
  view.setUint16(0x02, 0x0090, true);
  view.setUint16(0x04, 0x0003, true);
  view.setUint16(0x08, 0x0004, true);
  view.setUint16(0x0c, 0xffff, true);
  view.setUint16(0x10, 0x00b8, true);
  view.setUint16(0x18, 0x0040, true);
  view.setUint32(0x3c, 0x0080, true); // e_lfanew

  const dosStub = [
    0x0e, 0x1f, 0xba, 0x0e, 0x00, 0xb4, 0x09, 0xcd, 0x21, 0xb8, 0x01, 0x4c, 0xcd, 0x21,
  ];
  pe.set(dosStub, 0x40);
  pe.set(encodeAsciiZ('This program cannot be run in DOS mode.\r\n$').slice(0, -1), 0x40 + dosStub.length);

  // PE Signature + COFF Header
  pe.set([0x50, 0x45, 0x00, 0x00], 0x80);
  view.setUint16(0x84, 0x8664, true); // x64
  view.setUint16(0x86, 3, true); // NumberOfSections
  view.setUint32(0x88, 0, true);
  view.setUint32(0x8c, 0, true);
  view.setUint32(0x90, 0, true);
  view.setUint16(0x94, 240, true); // SizeOfOptionalHeader
  view.setUint16(0x96, 0x0022, true); // EXECUTABLE_IMAGE | LARGE_ADDRESS_AWARE

  // Optional Header PE32+ (offset 0x98)
  const opt = 0x98;
  view.setUint16(opt + 0, 0x020b, true); // PE32+
  pe[opt + 2] = 14;
  pe[opt + 3] = 0;
  view.setUint32(opt + 4, textRawSize, true);
  view.setUint32(opt + 8, idataRawSize + dataRawSize, true);
  view.setUint32(opt + 12, 0, true);
  view.setUint32(opt + 16, TEXT_RVA, true); // AddressOfEntryPoint
  view.setUint32(opt + 20, TEXT_RVA, true); // BaseOfCode
  view.setBigUint64(opt + 24, IMAGE_BASE, true);
  view.setUint32(opt + 32, SECT_ALIGN, true);
  view.setUint32(opt + 36, FILE_ALIGN, true);
  view.setUint16(opt + 40, 6, true); // OS Major
  view.setUint16(opt + 42, 0, true);
  view.setUint16(opt + 44, 1, true);
  view.setUint16(opt + 46, 0, true);
  view.setUint16(opt + 48, 6, true); // Subsystem Major
  view.setUint16(opt + 50, 0, true);
  view.setUint32(opt + 52, 0, true);
  view.setUint32(opt + 56, sizeOfImage, true);
  view.setUint32(opt + 60, headerSize, true);
  view.setUint32(opt + 64, 0, true);
  view.setUint16(opt + 68, 3, true); // IMAGE_SUBSYSTEM_WINDOWS_CUI
  view.setUint16(opt + 70, 0x0100, true); // NX_COMPAT
  view.setBigUint64(opt + 72, 0x100000n, true);
  view.setBigUint64(opt + 80, 0x1000n, true);
  view.setBigUint64(opt + 88, 0x100000n, true);
  view.setBigUint64(opt + 96, 0x1000n, true);
  view.setUint32(opt + 104, 0, true);
  view.setUint32(opt + 108, 16, true);

  // Data Directory [1] = Import Table, [12] = IAT
  view.setUint32(opt + 112 + 1 * 8, IDATA_RVA, true);
  view.setUint32(opt + 112 + 1 * 8 + 4, idata.importDirSize, true);
  view.setUint32(opt + 112 + 12 * 8, IDATA_RVA + idata.iatOffset, true);
  view.setUint32(opt + 112 + 12 * 8 + 4, idata.iatByteLength, true);

  const writeSectionHeader = (
    offset: number,
    name: string,
    virtualSize: number,
    virtualAddr: number,
    rawSize: number,
    rawPtr: number,
    chars: number
  ) => {
    for (let i = 0; i < Math.min(8, name.length); i++) {
      pe[offset + i] = name.charCodeAt(i);
    }
    view.setUint32(offset + 8, virtualSize, true);
    view.setUint32(offset + 12, virtualAddr, true);
    view.setUint32(offset + 16, rawSize, true);
    view.setUint32(offset + 20, rawPtr, true);
    view.setUint32(offset + 36, chars, true);
  };

  writeSectionHeader(0x188, '.text', textBytes.length, TEXT_RVA, textRawSize, textPtr, 0x60000020);
  writeSectionHeader(0x1b0, '.idata', idata.bytes.length, IDATA_RVA, idataRawSize, idataPtr, 0xc0000040);
  writeSectionHeader(0x1d8, '.data', data.bytes.length, DATA_RVA, dataRawSize, dataPtr, 0xc0000040);

  pe.set(textBytes, textPtr);
  pe.set(idata.bytes, idataPtr);
  pe.set(data.bytes, dataPtr);

  return pe;
}

/**
 * Dịch toàn bộ offset trong Central Directory và EOCD của gói ZIP
 * để file .exe có thể được đọc trực tiếp bởi .NET ZipFile / unzip / 7-Zip.
 */
function shiftZipOffsetsForPeOverlay(zipBytes: Uint8Array, stubByteLen: number): Uint8Array {
  const copy = new Uint8Array(zipBytes);
  const view = new DataView(copy.buffer);

  let eocdPos = -1;
  const minScan = Math.max(0, copy.length - 65558);
  for (let i = copy.length - 22; i >= minScan; i--) {
    if (
      copy[i] === 0x50 &&
      copy[i + 1] === 0x4b &&
      copy[i + 2] === 0x05 &&
      copy[i + 3] === 0x06
    ) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === copy.length) {
        eocdPos = i;
        break;
      }
    }
  }

  if (eocdPos < 0) {
    throw new Error('Không tìm thấy cấu trúc ZIP EOCD hợp lệ khi đóng gói .exe.');
  }

  const cdSize = view.getUint32(eocdPos + 12, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);

  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  while (pos < cdEnd) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x02014b50) {
      throw new Error(`Central Directory Header không hợp lệ tại offset ${pos}.`);
    }
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const relHeaderOffset = view.getUint32(pos + 42, true);
    view.setUint32(pos + 42, relHeaderOffset + stubByteLen, true);
    pos += 46 + nameLen + extraLen + commentLen;
  }

  view.setUint32(eocdPos + 16, cdOffset + stubByteLen, true);
  return copy;
}

export async function collectOfflineAppFiles(
  zip: JSZip,
  onProgress?: (msg: string) => void
): Promise<number> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return 0;
  }

  const baseHref = typeof document !== 'undefined' ? document.baseURI : window.location.href;
  const resolveUrl = (rel: string) => {
    const cleaned = rel.replace(/^\/+/, '');
    return new URL(cleaned, baseHref).toString();
  };

  const embedded = new Set<string>();
  const addFile = (relPath: string, data: ArrayBuffer) => {
    const cleanRel = relPath.replace(/^\.?\//, '').replace(/^\/+/, '');
    if (!cleanRel || embedded.has(cleanRel)) return;
    zip.file(`app/${cleanRel}`, data);
    embedded.add(cleanRel);
  };

  // 1. Ưu tiên đọc offline-manifest.json sinh ra khi npm run build
  try {
    const manRes = await fetch(resolveUrl('offline-manifest.json'), { cache: 'no-store' });
    const ct = manRes.headers.get('content-type') || '';
    if (manRes.ok && ct.includes('json')) {
      const files = (await manRes.json()) as string[];
      if (Array.isArray(files) && files.length > 0) {
        onProgress?.(`Đang nhúng ${files.length} tệp ứng dụng Offline...`);
        for (const rel of files) {
          try {
            const assetRes = await fetch(resolveUrl(rel));
            if (assetRes.ok) {
              addFile(rel, await assetRes.arrayBuffer());
            }
          } catch {
            // ignore individual asset fetch error
          }
        }
        if (embedded.has('index.html')) {
          return embedded.size;
        }
      }
    }
  } catch {
    // fallback xuống CacheStorage / DOM parsing
  }

  // 2. Fallback: Kiểm tra index.html xem có phải bản production build hay không
  try {
    const idxRes = await fetch(resolveUrl('index.html'));
    if (idxRes.ok) {
      const html = await idxRes.text();
      const isCompiledProd =
        !html.includes('/src/main.tsx') && !html.includes('@vite/client');
      if (isCompiledProd) {
        addFile('index.html', new TextEncoder().encode(html).buffer);

        const attrMatches = Array.from(
          html.matchAll(/(?:src|href)=["']((?:\.?\/)?[^"']+)["']/gi)
        )
          .map((m) => m[1])
          .filter((p) => !p.startsWith('http://') && !p.startsWith('https://') && !p.startsWith('data:'));

        const staticExtras = [
          'manifest.webmanifest',
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          ...attrMatches,
        ];
        for (const urlPath of staticExtras) {
          try {
            const r = await fetch(resolveUrl(urlPath));
            if (r.ok) {
              addFile(urlPath, await r.arrayBuffer());
            }
          } catch {
            // ignore
          }
        }
      }
    }
  } catch {
    // ignore
  }

  // 3. Bổ sung mọi file static từ Service Worker CacheStorage nếu có
  if ('caches' in window) {
    try {
      const keys = await window.caches.keys();
      const basePathPrefix = new URL(baseHref).pathname.replace(/\/[^/]*$/, '/');
      for (const key of keys) {
        const cache = await window.caches.open(key);
        const reqs = await cache.keys();
        for (const req of reqs) {
          const u = new URL(req.url);
          if (u.origin !== window.location.origin) continue;
          let rel = u.pathname;
          if (basePathPrefix !== '/' && rel.startsWith(basePathPrefix)) {
            rel = rel.slice(basePathPrefix.length);
          }
          rel = rel === '' || rel === '/' ? 'index.html' : rel.replace(/^\/+/, '');
          if (embedded.has(rel)) continue;
          const matched = await cache.match(req);
          if (matched && matched.ok) {
            if (rel === 'index.html') {
              const txt = await matched.clone().text();
              if (txt.includes('/src/main.tsx')) continue;
            }
            addFile(rel, await matched.arrayBuffer());
          }
        }
      }
    } catch {
      // ignore CacheStorage access errors
    }
  }

  return embedded.size;
}

export interface BuildWindowsExeResult {
  blob: Blob;
  bytes: Uint8Array;
  fileName: string;
  embeddedAppFileCount: number;
}

export async function buildWindowsInstallerExe(options: {
  appUrl: string;
  includeOfflineApp?: boolean;
  onProgress?: (msg: string) => void;
}): Promise<BuildWindowsExeResult> {
  const { appUrl, includeOfflineApp = true, onProgress } = options;

  onProgress?.('Đang chuẩn bị trình điều khiển & bộ cài tự động...');
  const zip = new JSZip();
  zip.file('install.ps1', generateWindowsInstallPowerShell(appUrl).replace(/\r?\n/g, '\r\n'));
  zip.file('bebros-windows-bridge.mjs', generateWindowsBridgeScript());
  zip.file('Chay_Trinh_Dieu_Khien.bat', generateWindowsBatchLauncher().replace(/\r?\n/g, '\r\n'));
  zip.file('Chay_Bridge_An.vbs', generateWindowsHiddenBridgeVbs().replace(/\r?\n/g, '\r\n'));
  zip.file(
    'Mo_Video_Auto_Design_App.bat',
    generateWindowsAppLauncherBatch(appUrl).replace(/\r?\n/g, '\r\n')
  );
  zip.file(
    'Cai_Dat_App_Windows.bat',
    generateWindowsOneClickInstallerBatch(appUrl).replace(/\r?\n/g, '\r\n')
  );
  zip.file('Huong_Dan_Cai_Dat_Offline.txt', generateWindowsOfflineReadme(appUrl).replace(/\r?\n/g, '\r\n'));

  let embeddedAppFileCount = 0;
  if (includeOfflineApp) {
    embeddedAppFileCount = await collectOfflineAppFiles(zip, onProgress);
  }

  onProgress?.('Đang nén dữ liệu và tạo tệp chạy Windows .exe...');
  const rawZipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const peStub = buildWindowsPeStub();
  const shiftedZip = shiftZipOffsetsForPeOverlay(rawZipBytes, peStub.length);

  const exeBytes = new Uint8Array(peStub.length + shiftedZip.length);
  exeBytes.set(peStub, 0);
  exeBytes.set(shiftedZip, peStub.length);

  const blob = new Blob([exeBytes], { type: 'application/vnd.microsoft.portable-executable' });
  return {
    blob,
    bytes: exeBytes,
    fileName: 'VideoAutoDesign-Setup.exe',
    embeddedAppFileCount,
  };
}

export function buildWindowsInstallerExeSyncForTest(appUrl = 'http://127.0.0.1:47821/'): Promise<BuildWindowsExeResult> {
  return buildWindowsInstallerExe({ appUrl, includeOfflineApp: false });
}
