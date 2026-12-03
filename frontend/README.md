# PhishGuard AI – Frontend

React 19 + TypeScript + Vite + Tailwind CSS v4 + Recharts.

```bash
npm install
npm run dev      # http://localhost:5173  (proxies /api to http://127.0.0.1:8000)
npm test         # Vitest integration tests
npm run build    # type-check + production build into dist/
```

Production: set `VITE_API_URL` to the backend URL (see `.env.example`). See the root README for full docs.

Structure: `src/api` (Axios client with token refresh, typed services), `src/context` (auth, toasts),
`src/components` (layout, guards, UI kit, charts, scan result), `src/pages` (all 16 pages), `src/test`.
