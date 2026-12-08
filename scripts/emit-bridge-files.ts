import fs from 'node:fs';
import path from 'node:path';
import {
  generateWindowsAppLauncherBatch,
  generateWindowsBatchLauncher,
  generateWindowsBridgeScript,
  generateWindowsHiddenBridgeVbs,
  generateWindowsInstallPowerShell,
  generateWindowsOfflineReadme,
  generateWindowsOneClickInstallerBatch,
} from '../src/utils/windowsAgentScript.ts';

const outDir = path.resolve(process.argv[2] || 'dist-installer-files');
const appUrl = process.argv[3] || 'http://127.0.0.1:47821/';
fs.mkdirSync(outDir, { recursive: true });

const toCrlf = (text: string) => text.replace(/\r?\n/g, '\r\n');

fs.writeFileSync(path.join(outDir, 'bebros-windows-bridge.mjs'), generateWindowsBridgeScript(), 'utf8');
fs.writeFileSync(path.join(outDir, 'Chay_Trinh_Dieu_Khien.bat'), toCrlf(generateWindowsBatchLauncher()), 'utf8');
fs.writeFileSync(path.join(outDir, 'Chay_Bridge_An.vbs'), toCrlf(generateWindowsHiddenBridgeVbs()), 'utf8');
fs.writeFileSync(
  path.join(outDir, 'Mo_Video_Auto_Design_App.bat'),
  toCrlf(generateWindowsAppLauncherBatch(appUrl)),
  'utf8'
);
fs.writeFileSync(
  path.join(outDir, 'Cai_Dat_App_Windows.bat'),
  toCrlf(generateWindowsOneClickInstallerBatch(appUrl)),
  'utf8'
);
fs.writeFileSync(
  path.join(outDir, 'install.ps1'),
  toCrlf(generateWindowsInstallPowerShell(appUrl)),
  'utf8'
);
fs.writeFileSync(
  path.join(outDir, 'Huong_Dan_Cai_Dat_Offline.txt'),
  toCrlf(generateWindowsOfflineReadme(appUrl)),
  'utf8'
);

console.log(`Emitted Windows Bridge & installer scripts into ${outDir}`);
