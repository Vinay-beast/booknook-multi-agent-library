import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
    plugins: [react()],
    base: loadEnv(mode, process.cwd(), 'VITE_').VITE_BASE_PATH || '/booknook-multi-agent-library/',
    build: {
        rollupOptions: {
            output: {
                // Share icons across lazy pages without one request per icon.
                manualChunks(id) {
                    if (id.includes('/node_modules/lucide-react/')) return 'icons';
                    if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
                },
            },
        },
    },
    server: {
    fs: { allow: ['.', '../backend/pricing.mjs'] },
        port: 3000,
        proxy: {
            '/api': {
                target: 'https://project-backend-zt54.onrender.com',
                changeOrigin: true,
                secure: true,
            }
        }
    }
}))
