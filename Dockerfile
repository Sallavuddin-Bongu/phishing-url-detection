# One container = website + API.   Build from the project root:
#   docker build -t phishguard .
#   docker run -p 8000:8000 --env-file backend/.env -e ENV=production phishguard
# ---------- stage 1: build the React app ----------
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---------- stage 2: Python server ----------
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MALLOC_ARENA_MAX=2 \
    ENV=production EXPLAINER=path \
    MODEL_PATH=/srv/trained_model/lite/phishing_model.joblib \
    FRONTEND_DIST=/srv/frontend/dist
WORKDIR /srv
COPY backend/requirements-deploy.txt backend/requirements-deploy.txt
RUN pip install --no-cache-dir -r backend/requirements-deploy.txt
COPY backend/app/ backend/app/
# small "lite" Random Forest (2.8 MB) + the message model, so the server fits in 512 MB RAM
COPY trained_model/lite/ trained_model/lite/
COPY trained_model/message_model.joblib trained_model/message_metrics.json trained_model/lite/
COPY --from=web /web/dist/ frontend/dist/
RUN useradd -m app && chown -R app /srv
USER app
WORKDIR /srv/backend
EXPOSE 8000
# Render provides $PORT; Hugging Face Spaces expects 7860 (set PORT=7860 there).
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
