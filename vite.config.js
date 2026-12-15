import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// Users may place private exports in public. Serve and ship only the fictional demo.
export default defineConfig({
  publicDir: false,
  optimizeDeps: { include: ['pdfjs-dist/build/pdf.mjs'] },
  server: { watch: { usePolling: true, interval: 300 }, fs: { deny: ['**/*.pdf', '**/*.zip', '**/*.csv', '**/*.xls', '**/*.xlsx', '**/*.db', '**/*.sqlite', '**/.git/**', '**/.env*', '**/*.{crt,pem}'] } },
  plugins: [{
    name: 'fictional-demo-only',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== '/demo-wechat.xlsx') return next();
        response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        response.end(readFileSync(new URL('./public/demo-wechat.xlsx', import.meta.url)));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'demo-wechat.xlsx', source: readFileSync(new URL('./public/demo-wechat.xlsx', import.meta.url)) });
    }
  }]
});
