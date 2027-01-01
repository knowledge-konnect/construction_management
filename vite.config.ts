import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

// https://vitejs.dev/config/
// Social-sharing crawlers need absolute image URLs. Set VITE_SITE_URL (for example https://example.com) at build time
// to make the og:image and twitter:image paths in index.html absolute; without it they stay relative.
function absoluteSocialImages(siteUrl: string) {
  return {
    name: 'absolute-social-images',
    transformIndexHtml(html: string) {
      const base = siteUrl.trim().replace(/\/+$/, '');
      if (!/^https?:\/\//.test(base)) return html;
      return html.replace(/((?:property="og:image"|name="twitter:image") content=")(\/[^"]*)"/g, `$1${base}$2"`);
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), absoluteSocialImages(loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL ?? '')],
  resolve: {
    // The shared PDF code is in server/, which can have its own copy of these
    dedupe: ['jspdf', 'jspdf-autotable', 'uuid'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom)[\\/]/ },
            { name: 'vendor-pdf', test: /[\\/]node_modules[\\/](jspdf|jspdf-autotable)[\\/]/ },
            { name: 'vendor-icons', test: /[\\/]node_modules[\\/]lucide-react[\\/]/ },
            { name: 'vendor-uuid', test: /[\\/]node_modules[\\/]uuid[\\/]/ },
            { name: 'vendor', test: /[\\/]node_modules[\\/]/ },
          ],
        },
      },
    },
  },
}));
