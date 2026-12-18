import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// base настраивается переменной сборки VITE_BASE (для GitHub Pages project site: /<repo>/)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: env.VITE_BASE && env.VITE_BASE.trim().length > 0 ? env.VITE_BASE : '/',
    plugins: [react()],
    build: {
      outDir: 'dist',
      sourcemap: false,
    },
  };
});
