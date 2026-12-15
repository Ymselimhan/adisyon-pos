FROM node:18-alpine

# Güvenlik: root olmayan kullanıcı oluştur
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

# pg_dump / pg_restore için postgresql-client kur
RUN apk add --no-cache postgresql-client

WORKDIR /app

# Önce sadece package.json kopyala (layer cache için)
COPY package*.json ./
RUN npm ci --omit=dev

# Kaynak kodları kopyala
COPY . .

# uploads ve yedek klasörlerini oluştur (volume mount için)
RUN mkdir -p uploads yedek && \
    chown -R appuser:appgroup /app

USER appuser

EXPOSE 3001

CMD ["node", "index.js"]
