#!/bin/bash
set -e

# Dizin kontrolü: Scriptin bulunduğu dizine geç
cd "$(dirname "$0")"

# Docker Compose v2 (docker compose) veya v1 (docker-compose) algıla
if docker compose version >/dev/null 2>&1; then
    COMPOSE_CMD="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
    COMPOSE_CMD="docker-compose"
else
    echo "HATA: 'docker compose' veya 'docker-compose' bulunamadı!"
    exit 1
fi

ARCH=$(uname -m)
echo "======================================"
echo " Adisyon Sistemi Başlatılıyor ($ARCH)..."
echo "======================================"

# Gerekli klasörlerin olup olmadığını kontrol et
mkdir -p yedek uploads data
if [ ! -f "data/machine-id" ]; then
    cat /proc/sys/kernel/random/uuid | tr -d '-' > data/machine-id
fi

# Eğer imaj yoksa veya kodlar güncellendiyse yeniden inşa et
echo "Docker imajı kontrol ediliyor/inşa ediliyor..."
docker build -t adisyon-pos-acik:musteri .

echo "Konteynerler başlatılıyor..."
$COMPOSE_CMD up -d

echo "======================================"
echo " Sistem Başarıyla Başlatıldı!"
echo " Arayüze tarayıcınızdan şu adresten ulaşabilirsiniz: http://localhost:5624"
echo "======================================"
