import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // Keep Vite's generated config/cache files out of node_modules. This also
  // works when dependencies were installed by a different container user.
  cacheDir: '.vite',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo.png'],
      // Development mode için PWA'yı aktif et
      devOptions: {
        enabled: true
      },
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        // API ve QR menü sayfası için SW'yi bypass et
        navigateFallbackDenylist: [/^\/api\//, /^\/menu/],
        runtimeCaching: [
          {
            // Tüm /api/* isteklerini her zaman network'ten al (SW cache etme)
            urlPattern: /\/api\/.*/,
            handler: 'NetworkOnly'
          }
        ]
      },
      manifest: {
        name: "Adisyon POS",
        short_name: "Adisyon POS",
        description: 'Lokal Restoran Adisyon Sistemi',
        theme_color: '#0f172a', // Deep blue theme for header
        background_color: '#0f172a',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        orientation: 'any',
        icons: [
          {
            src: '/logo.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable'
          },
          {
            src: '/logo.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
  server: {
    host: true,
    port: 5555,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      },
      '/socket.io': {
        target: 'http://127.0.0.1:3000',
        ws: true
      }
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('react') || id.includes('react-dom') || id.includes('react-router-dom')) return 'vendor-react';
          if (id.includes('socket.io-client')) return 'vendor-socket';
          if (id.includes('src/translations')) return 'translations';
        }
      }
    }
  }
})
