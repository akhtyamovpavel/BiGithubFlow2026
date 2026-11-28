# Руководство по развертыванию сервиса на сервере (Production Deployment)

Сервис расписаний (`ScheduleService`) упаковывается в Docker-образ и публикуется в **GitHub Container Registry (GHCR)**. Развертывание на боевом сервере выполняется с помощью **Docker Compose**.

---

## 1. Архитектура доставки и запуска

```
GitHub Repository (main / tags)
          │
          ▼ GitHub Actions (.github/workflows/publish-docker.yml)
GitHub Container Registry (ghcr.io/akhtyamovpavel/bigithubflow2026:tag)
          │
          ▼ docker compose -f docker-compose.prod.yml pull
   Target Linux Server (Docker Engine + Docker Compose)
   ┌──────────────────────────────────────────────────────────┐
   │  ┌──────────────────────┐      ┌──────────────────────┐  │
   │  │   schedule_postgres  │      │     schedule_app     │  │
   │  │    (PostgreSQL 16)   │◄────►│ (FastAPI + Alembic)  │  │
   │  │     :5432 (internal) │      │      :8000 (HTTP)    │  │
   │  └──────────────────────┘      └──────────────────────┘  │
   └──────────────────────────────────────────────────────────┘
```

При старте контейнера `schedule_app` скрипт `entrypoint.sh` автоматически накатывает свежие миграции базы данных (`alembic upgrade head`), после чего запускается сервер Uvicorn.

---

## 2. Подготовка сервера

### Требования к серверу:
- ОС: Ubuntu 22.04+ / Debian 12+
- Установленные пакеты: `docker` и `docker compose` (v2+)
- Открытые порты в фаерволе: `80`, `443` (для веба) и `22` (для SSH).

### Шаги на сервере:
1. Создайте рабочую директорию приложения:
   ```bash
   mkdir -p /opt/schedule-service
   cd /opt/schedule-service
   ```

2. Скопируйте на сервер в `/opt/schedule-service/` файлы [`docker-compose.prod.yml`](../docker-compose.prod.yml), [`docker-compose.observability.yml`](../docker-compose.observability.yml) и каталог `observability/`.

3. Создайте боевой конфигурационный файл `.env`:
   ```bash
   cat << 'EOF' > .env
   # Application Configuration
   PORT=8000
   FRONTEND_PORT=8080
   VERSION=0.2.0
   DOCKER_IMAGE=ghcr.io/akhtyamovpavel/bigithubflow2026:v0.2.0
   FRONTEND_DOCKER_IMAGE=ghcr.io/akhtyamovpavel/bigithubflow2026-frontend:v0.2.0

   # PostgreSQL Credentials (замените пароль на безопасный)
   POSTGRES_USER=schedule_user
   POSTGRES_PASSWORD=super_secure_production_password_123!
   POSTGRES_DB=schedule_prod

   # Observability / Grafana
   GRAFANA_ADMIN_USER=admin
   GRAFANA_ADMIN_PASSWORD=super_secure_grafana_password_123!
   EOF
   chmod 600 .env
   ```

4. *(Если образ приватный)* Авторизуйтесь в GitHub Container Registry с помощью GitHub Personal Access Token (PAT) с правами `read:packages`:
   ```bash
   echo "<YOUR_GITHUB_PAT>" | docker login ghcr.io -u "<YOUR_GITHUB_USERNAME>" --password-stdin
   ```

---

## 3. Первый запуск и инициализация администратора

Выполните загрузку образов и старт полного стека (приложение + наблюдаемость):
```bash
docker compose -f docker-compose.prod.yml -f docker-compose.observability.yml pull
docker compose -f docker-compose.prod.yml -f docker-compose.observability.yml up -d
```
*(Подробнее о логах и метриках см. [`docs/LOGGING.md`](LOGGING.md) и [`docs/MONITORING.md`](MONITORING.md).)*

### Проверка работоспособности:
1. Проверьте статус контейнеров и healthcheck:
   ```bash
   docker compose -f docker-compose.prod.yml -f docker-compose.observability.yml ps
   ```
2. Проверьте единственную актуальную ревизию Alembic и создайте первого администратора (если таблица `users` пуста):
   ```bash
   docker compose -f docker-compose.prod.yml exec app alembic current
   docker compose -f docker-compose.prod.yml exec app python -m schedule_service.create_admin
   ```
3. Проверьте эндпоинты здоровья сервиса:
   ```bash
   curl -i http://localhost:8000/health/live
   curl -i http://localhost:8000/health/ready
   ```

---

## 4. Обновление версии и откат с резервной копией

### Обновление существующей инсталляции (например, до `v0.2.0`)
1. Создайте резервную копию БД и текущих конфигов перед обновлением:
   ```bash
   mkdir -p backups && chmod 700 backups
   cp .env docker-compose.prod.yml backups/
   set -a && . ./.env && set +a
   docker exec schedule_postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom \
     > "backups/pre-upgrade-$(date +%Y%m%d-%H%M%S).dump"
   ```
2. Обновите в `.env` значения `VERSION`, `DOCKER_IMAGE` и `FRONTEND_DOCKER_IMAGE` на новый тег (например, `0.2.0` / `v0.2.0`).
3. Подтяните образы и перезапустите стек (`entrypoint.sh` автоматически применит миграции `alembic upgrade head`):
   ```bash
   docker compose -f docker-compose.prod.yml -f docker-compose.observability.yml pull
   docker compose -f docker-compose.prod.yml -f docker-compose.observability.yml up -d
   docker compose -f docker-compose.prod.yml exec app alembic current
   curl -i http://localhost:8000/health/ready
   ```

### Откат релиза с восстановлением резервной копии
При сбое миграции или регрессии после обновления до версии `v0.2.0` восстановите предыдущий тег (например, `v0.1.1`) и дамп БД:
```bash
# 1. Остановите сервисы приложения и фронтенда перед восстановлением БД
docker compose -f docker-compose.prod.yml stop app frontend

# 2. Восстановите дамп, снятый перед обновлением
set -a && . ./.env && set +a
docker exec schedule_postgres dropdb -U "$POSTGRES_USER" --if-exists "$POSTGRES_DB"
docker exec schedule_postgres createdb -U "$POSTGRES_USER" "$POSTGRES_DB"
docker exec -i schedule_postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  < backups/pre-upgrade-YYYYMMDD-HHMMSS.dump

# 3. Верните в .env прежние VERSION, DOCKER_IMAGE и FRONTEND_DOCKER_IMAGE (например, v0.1.1) и запустите стек
docker compose -f docker-compose.prod.yml -f docker-compose.observability.yml pull app frontend
docker compose -f docker-compose.prod.yml -f docker-compose.observability.yml up -d app frontend

# 4. Проверьте ревизию БД и готовность сервиса
docker compose -f docker-compose.prod.yml exec app alembic current
curl -i http://localhost:8000/health/ready
```

---

## 5. Экспортеры мониторинга (PostgreSQL и Nginx)

В `docker-compose.yml` и `docker-compose.prod.yml` подключены экспортеры в выделенной внутренней Docker-сети `monitoring` (порты экспортеров и `stub_status` не публикуются наружу):

| Сервис | Адрес для Prometheus (сеть `monitoring`) | Источник / назначение |
|---|---|---|
| `postgres-exporter` | `http://postgres-exporter:9187/metrics` | Метрики PostgreSQL (`pg_up`, соединения, транзакции, размер БД) |
| `nginx-exporter` | `http://nginx-exporter:9113/metrics` | Метрики Nginx (`nginx_up`, `nginx_connections_active`, `nginx_http_requests_total`) |
| `frontend` (внутр.) | `http://frontend:8081/stub_status` | Внутренний `stub_status` Nginx (изолирован от порта `80`) |

### Учётные данные экспортера PostgreSQL
- По умолчанию `postgres-exporter` берёт `POSTGRES_USER` и `POSTGRES_PASSWORD` из `.env` (в production `POSTGRES_PASSWORD` обязателен, пароли не хранятся в репозитории).
- Для принципа наименьших привилегий можно задать в `.env` отдельного пользователя с ролью `pg_monitor`: `POSTGRES_EXPORTER_USER` и `POSTGRES_EXPORTER_PASSWORD`.

### Проверка работы экспортеров и перезапуска стека
```bash
# Метрики PostgreSQL и Nginx внутри сети monitoring
docker compose exec -T frontend wget -qO- http://postgres-exporter:9187/metrics | grep '^pg_up '
docker compose exec -T frontend wget -qO- http://nginx-exporter:9113/metrics | grep '^nginx_up '

# Проверка изоляции stub_status (снаружи на порту 8080 не отдаётся)
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/stub_status

# Проверка сохранения сбора метрик после перезапуска
docker compose restart postgres frontend postgres-exporter nginx-exporter
docker compose exec -T frontend wget -qO- http://postgres-exporter:9187/metrics | grep '^pg_up 1'
docker compose exec -T frontend wget -qO- http://nginx-exporter:9113/metrics | grep '^nginx_up 1'
```
