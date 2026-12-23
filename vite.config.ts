import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 使用相對路徑，放在 GitHub Pages 的子目錄或自訂網域都能運作
export default defineConfig({ base: './', plugins: [react()] });
