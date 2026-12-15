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

echo "======================================"
echo " Adisyon Sistemi Durduruluyor..."
echo "======================================"

$COMPOSE_CMD down

echo "======================================"
echo " Sistem Durduruldu."
echo "======================================"
