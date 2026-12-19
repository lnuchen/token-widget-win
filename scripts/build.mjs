// Builds the Windows program into dist/. Works from macOS, Linux or Windows: node scripts/build.mjs [x64|arm64] [--no-zip]
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), dist = path.join(root, 'dist'), stage = path.join(dist, 'stage');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const args = process.argv.slice(2), arch = args.find((a) => !a.startsWith('--')) ?? 'x64', zipped = !args.includes('--no-zip');
// Windows may hold a new folder for a moment (virus scan), so a refused rename falls back to copying.
const move = (from, to) => { try { fs.renameSync(from, to); } catch { fs.cpSync(from, to, { recursive: true }); fs.rmSync(from, { recursive: true, force: true }); } };

// 1. Only what the program needs at run time.
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(stage, 'node_modules', '@koromix'), { recursive: true });
fs.cpSync(path.join(root, 'src'), path.join(stage, 'src'), { recursive: true });
fs.mkdirSync(path.join(stage, 'assets'));
for (const file of ['tray.png', 'tray@2x.png']) fs.copyFileSync(path.join(root, 'assets', file), path.join(stage, 'assets', file));
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, description: pkg.description, main: pkg.main }, null, 2));

// 2. The library that asks Windows about fullscreen programs, with its Windows binary (npm only installs the one for this machine).
const koffi = path.join(root, 'node_modules', 'koffi');
const version = JSON.parse(fs.readFileSync(path.join(koffi, 'package.json'), 'utf8')).version;
fs.cpSync(koffi, path.join(stage, 'node_modules', 'koffi'), { recursive: true, filter: (from) => !/[\\/]koffi[\\/](doc|vendor)([\\/]|$)/.test(from) });
const native = `@koromix/koffi-win32-${arch}`, unpack = path.join(dist, 'native');
fs.mkdirSync(unpack);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
// Run inside the folder instead of naming it: through the shell, a path with a space (C:\Users\John Smith) would be split in two.
const tarball = execFileSync(npm, ['pack', `${native}@${version}`, '--silent'], { cwd: unpack, encoding: 'utf8', shell: process.platform === 'win32' }).trim().split('\n').pop();
execFileSync('tar', ['-xzf', tarball], { cwd: unpack }); // a bare file name: some tar builds read "C:" as a remote host
move(path.join(unpack, 'package'), path.join(stage, 'node_modules', native));
fs.rmSync(unpack, { recursive: true, force: true });

// 3. Wrap it with the Electron runtime for Windows.
const [out] = await packager({
  dir: stage, out: dist, platform: 'win32', arch, name: pkg.productName, executableName: 'TokenWidget',
  icon: path.join(root, 'assets', 'icon.ico'), asar: false, prune: false, overwrite: true, quiet: true,
  appVersion: pkg.version, appCopyright: '', win32metadata: { CompanyName: 'Token Widget', FileDescription: pkg.productName, ProductName: pkg.productName },
});
fs.rmSync(stage, { recursive: true, force: true });
const folder = path.join(dist, 'TokenWidget');
move(out, folder);
console.log(`built ${path.relative(root, folder)}`);

// 4. One file to carry to another PC (skipped with --no-zip, when the program is used on this one).
if (zipped) {
  const zip = path.join(dist, `TokenWidget-windows-${arch}.zip`);
  if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', 'Compress-Archive -Path TokenWidget -DestinationPath $env:TW_ZIP'], { cwd: dist, env: { ...process.env, TW_ZIP: zip } });
  else execFileSync('zip', ['-qr', zip, 'TokenWidget'], { cwd: dist });
  console.log(`built ${path.relative(root, zip)} (${(fs.statSync(zip).size / 1048576).toFixed(0)} MB)`);
}
