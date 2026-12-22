import argparse
import sqlite3

from app.database import connect, init_database


PRODUCTIONS = [
    ("Производство А", "PROD-A"),
    ("Производство Б", "PROD-B"),
    ("Производство В", "PROD-C"),
]

SERVICES = [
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


def reset_database(connection: sqlite3.Connection) -> None:
    connection.execute("DELETE FROM change_log")
    connection.execute("DELETE FROM business_services")
    connection.execute("DELETE FROM productions")


def seed_database(connection: sqlite3.Connection) -> None:
    connection.executemany(
        "INSERT OR IGNORE INTO productions (name, code) VALUES (?, ?)",
        PRODUCTIONS,
    )

    for name, production_code, status, target_date, owner in SERVICES:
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


def main() -> None:
    parser = argparse.ArgumentParser(description="Наполнение SQLite тестовыми данными")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Удалить существующие данные перед наполнением",
    )
    args = parser.parse_args()

    init_database()
    with connect() as connection:
        if args.reset:
            reset_database(connection)
        seed_database(connection)

    print("Тестовые данные добавлены")


if __name__ == "__main__":
    main()
