import os
import sqlite3
from pathlib import Path


DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "routine.db"
DB_PATH = Path(os.getenv("DATABASE_PATH", DEFAULT_DB_PATH))


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def init_database() -> None:
    with connect() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS productions (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                code TEXT NOT NULL UNIQUE
            );

            CREATE TABLE IF NOT EXISTS business_services (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                production_id INTEGER NOT NULL,
                status TEXT NOT NULL,
                target_date TEXT,
                owner TEXT,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (production_id) REFERENCES productions(id)
            );

            CREATE TABLE IF NOT EXISTS change_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                service_id INTEGER NOT NULL,
                field_name TEXT NOT NULL,
                old_value TEXT,
                new_value TEXT,
                changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (service_id) REFERENCES business_services(id)
            );
            """
        )
        seed_database(connection)


def seed_database(connection: sqlite3.Connection) -> None:
    productions = [
        ("Производство А", "PROD-A"),
        ("Производство Б", "PROD-B"),
        ("Производство В", "PROD-C"),
    ]
    connection.executemany(
        "INSERT OR IGNORE INTO productions (name, code) VALUES (?, ?)",
        productions,
    )

    services = [
        ("Платежи", "PROD-A", "В работе", "2026-12-30", "Иван Петров"),
        ("Платежи", "PROD-B", "Запланировано", "2027-01-18", "Иван Петров"),
        ("Платежи", "PROD-C", "На проверке", "2027-02-12", "Иван Петров"),
        ("Расчеты с партнерами", "PROD-A", "На проверке", "2027-01-15", "Анна Смирнова"),
        ("Расчеты с партнерами", "PROD-B", "В работе", "2027-01-28", "Анна Смирнова"),
        ("Расчеты с партнерами", "PROD-C", "Запланировано", "2027-02-20", "Анна Смирнова"),
        ("Личный кабинет", "PROD-A", "Запланировано", "2027-01-25", "Олег Иванов"),
        ("Личный кабинет", "PROD-B", "Запланировано", "2027-02-01", "Олег Иванов"),
        ("Личный кабинет", "PROD-C", "В работе", "2027-02-15", "Олег Иванов"),
        ("Управление заказами", "PROD-A", "На проверке", "2027-01-10", "Мария Кузнецова"),
        ("Управление заказами", "PROD-B", "В работе", "2027-01-20", "Мария Кузнецова"),
        ("Управление заказами", "PROD-C", "Запланировано", "2027-02-05", "Мария Кузнецова"),
        ("Складская логистика", "PROD-A", "В работе", "2027-01-12", "Сергей Орлов"),
        ("Складская логистика", "PROD-B", "На проверке", "2027-01-22", "Сергей Орлов"),
        ("Складская логистика", "PROD-C", "Завершено", "2026-12-10", "Сергей Орлов"),
        ("Отчетность", "PROD-A", "Запланировано", "2027-01-08", "Елена Соколова"),
        ("Отчетность", "PROD-B", "В работе", "2027-01-18", "Елена Соколова"),
        ("Отчетность", "PROD-C", "На проверке", "2027-01-05", "Елена Соколова"),
    ]
    for name, production_code, status, target_date, owner in services:
        connection.execute(
            """
            INSERT INTO business_services (name, production_id, status, target_date, owner)
            SELECT ?, id, ?, ?, ? FROM productions WHERE code = ?
            AND NOT EXISTS (
                SELECT 1 FROM business_services
                WHERE name = ? AND production_id = productions.id
            )
            """,
            (name, status, target_date, owner, production_code, name),
        )
