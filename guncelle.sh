#!/bin/bash
set -e

# Dizin kontrolü: Scriptin bulunduğu dizine geç
cd "$(dirname "$0")"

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
echo " Adisyon Sistemi Güncelleniyor ($ARCH)..."
echo "======================================"

echo "Mevcut sistem durduruluyor..."
$COMPOSE_CMD down

echo "Eski kullanılmayan imajlar temizleniyor..."
docker image prune -f

echo "Yeni kodlarla imaj yeniden inşa ediliyor..."
docker build -t adisyon-pos-acik:musteri .

echo "Gerekli dosyalar hazırlanıyor..."
mkdir -p yedek uploads data
if [ ! -f "data/machine-id" ]; then
    cat /proc/sys/kernel/random/uuid | tr -d '-' > data/machine-id
fi

echo "Sistem yeniden başlatılıyor..."
$COMPOSE_CMD up -d

echo "======================================"
echo " Güncelleme İşlemi Başarıyla Tamamlandı!"
echo " Arayüze tarayıcınızdan şu adresten ulaşabilirsiniz: http://localhost:5624"
echo "======================================"
