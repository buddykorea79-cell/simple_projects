/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = import.meta.dirname;

/**
 * 빌드 결과(dist)에 폴더를 그대로 복사한다. (<a href> 로 거는 파일이나 런타임에 fetch 하는 파일은 Vite 가 옮겨 주지 않으므로)
 * 문자열은 같은 경로로, [원본, 대상] 쌍은 dist 안의 다른 경로로 복사한다.
 */
function copyDownloads(dirs: (string | [string, string])[]): Plugin {
  let outDir = 'dist';
  return {
    name: 'copy-downloads',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle() {
      for (const d of dirs) {
        const [src, dest] = typeof d === 'string' ? [d, d] : d;
        const from = resolve(root, src);
        if (existsSync(from)) cpSync(from, resolve(outDir, dest), { recursive: true });
      }
    },
  };
}

// 멀티 페이지: 홈 + 각 잡동사니 프로젝트가 하위 폴더에 하나씩
export default defineConfig({
  base: './',
  plugins: [
    react(),
    copyDownloads([
      'cuenote/downloads',
      // 영수증 모아찍기: PDF 영수증을 그릴 때 pdf.js 가 읽는 한글 CMap·표준 글꼴·디코더
      ['node_modules/pdfjs-dist/cmaps', 'receipt/pdfjs/cmaps'],
      ['node_modules/pdfjs-dist/standard_fonts', 'receipt/pdfjs/standard_fonts'],
      ['node_modules/pdfjs-dist/wasm', 'receipt/pdfjs/wasm'],
    ]),
  ],
  build: {
    rollupOptions: {
      input: {
        home: resolve(root, 'index.html'),
        draw: resolve(root, 'draw/index.html'),
        timer: resolve(root, 'timer/index.html'),
        cuenote: resolve(root, 'cuenote/index.html'),
        data: resolve(root, 'data/index.html'),
        receipt: resolve(root, 'receipt/index.html'),
      },
    },
  },
  test: {
    include: ['draw/src/**/*.test.ts', 'data/src/**/*.test.ts'],
  },
});
