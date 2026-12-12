import { defineConfig } from 'vite';
import { cpSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

function copyStaticAssets() {
  return {
    name: 'copy-static-assets',
    closeBundle() {
      const root = process.cwd();
      const dist = resolve(root, 'dist');

      const dataDir = resolve(root, 'data');
      if (existsSync(dataDir)) {
        cpSync(dataDir, resolve(dist, 'data'), { recursive: true });
      }

      const logoFile = resolve(root, 'logo.png');
      if (existsSync(logoFile)) {
        cpSync(logoFile, resolve(dist, 'logo.png'));
      }
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [copyStaticAssets()]
});
