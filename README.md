# Routine Automation

Прототип веб-приложения для управления датами и статусами бизнес-сервисов.

## Стек

- Python 3.13 + FastAPI
- SQLite
- HTML, CSS и JavaScript
- Docker + Docker Compose

## Возможности

- Таблица производств и бизнес-сервисов.
- Поиск и фильтрация по статусу.
- Матрица: бизнес-сервисы по строкам, производства по столбцам.
- Редактирование статуса и целевой даты через popup.
- Журнал изменений с предыдущими и новыми значениями.
- Тестовые данные добавляются только отдельной CLI-командой.
- Репозиторий данных вынесен в отдельный интерфейс для последующего подключения внешних источников.

## Запуск локально

```powershell
python -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Приложение будет доступно по адресу http://127.0.0.1:8000.

Для создания тестовых данных выполните отдельно:

```powershell
& .\.venv\Scripts\python.exe -m app.seed
```

Для полного сброса и повторного наполнения тестовыми данными:

```powershell
& .\.venv\Scripts\python.exe -m app.seed --reset
```

## Запуск в Docker

```powershell
docker compose up --build
```

Для остановки:

```powershell
docker compose down
```

SQLite-файл сохраняется в Docker volume `routine-data`.

## Основные endpoint'ы

- `GET /api/services` — список сервисов с фильтрами.
- `PATCH /api/services/{id}` — изменение одной ячейки.
- `GET /api/changelog` — журнал изменений.
- `GET /api/health` — проверка работоспособности.

## Структура

- `app/main.py` — FastAPI-приложение и REST API.
- `app/database.py` — подключение и схема SQLite.
- `app/seed.py` — CLI-команда для тестовых данных.
- `app/repositories.py` — интерфейс и реализация доступа к данным.
- `app/models.py` — модели входных данных.
- `static/` — интерфейс приложения.
