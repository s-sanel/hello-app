# hello-app

Minimal Nuxt (Vue) frontend + Node.js (Express) backend.

## Structure

- `frontend/` – Nuxt 3 app, one page showing "Hello World"
- `backend/` – Express server with `GET /api/health`

## Run locally

```bash
# backend (port 3001)
cd backend && npm install && npm start

# frontend (port 3000)
cd frontend && npm install && npm run dev
```
