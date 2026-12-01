import { defineConfig } from 'vite';
export default defineConfig({

  server: {

    host: '127.0.0.1',

    port: Number(process.env.STUDYFLOW_FRONTEND_PORT || 5173),

    strictPort: true,

    proxy: {

      '/api': {

        target: 'http://127.0.0.1:' + Number(process.env.STUDYFLOW_BACKEND_PORT || 8765),

        changeOrigin: true

      }

    }

  }

});
