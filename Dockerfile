# Stage 1: Build Frontend
FROM --platform=$BUILDPLATFORM node:20-alpine AS client-builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# Stage 2: Build Server Dependencies (arm64 ve amd64 üzerinde native modüllerin sorunsuz derlenmesi için)
FROM node:20-alpine AS server-deps
WORKDIR /app/server
RUN apk add --no-cache python3 make g++ linux-headers
COPY server/package*.json ./
RUN npm ci --omit=dev

# Stage 3: Production Runtime Image (Hafif, derleyici araçları içermez)
FROM node:20-alpine
WORKDIR /app

# Postgresql-client yükle (Yedekleme ve geri yükleme için psql ve pg_dump gerekir)
RUN apk add --no-cache postgresql-client

# Derlenmiş node_modules ve server dosyalarını kopyala
COPY --from=server-deps /app/server/node_modules ./node_modules
COPY server/ ./

# Frontend build çıktılarını server'ın public klasörüne kopyala
RUN rm -rf public/*
COPY --from=client-builder /app/client/dist ./public

# Kalıcı dizinlerin varlığını garanti et ve izinleri ayarla
RUN mkdir -p uploads yedek && chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=3001

EXPOSE 3001

USER node

CMD ["node", "index.js"]
