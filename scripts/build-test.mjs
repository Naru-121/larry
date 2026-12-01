// Builds a test copy of Larry with its own identity (com.larry.reader.test) into
// src-tauri/target-test, so real-app tests never collide with an installed,
// running Larry (single-instance lock, WebView2 profile, keychain).
import { execSync, spawnSync } from 'node:child_process';
execSync('npm run build', { stdio: 'inherit' });
const r = spawnSync('cargo', ['build', '--manifest-path', 'src-tauri/Cargo.toml', '--release', '--features', 'tauri/custom-protocol', '--target-dir', 'src-tauri/target-test'], {
  stdio: 'inherit',
  env: { ...process.env, TAURI_CONFIG: JSON.stringify({ identifier: 'com.larry.reader.test', productName: 'Larry Test' }) },
  shell: process.platform === 'win32',
});
process.exit(r.status ?? 1);
