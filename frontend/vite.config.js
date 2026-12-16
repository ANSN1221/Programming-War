import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  // 相对路径 + 单文件内联：构建出的 index.html 可直接双击打开
  base: './',
  plugins: [react(), viteSingleFile()],
  // 开发/预览时把 /ws 转给本机 Go 后端，页面内直接用同源地址即可
  server: {
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:8080', ws: true },
    },
  },
  preview: {
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:8080', ws: true },
    },
  },
});
