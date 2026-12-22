from datetime import date
from typing import Optional, Protocol

from app.database import connect


class ServiceRepository(Protocol):
    def list_productions(self) -> list[dict]: ...

    def list_services(
        self,
        status: Optional[str] = None,
        search: Optional[str] = None,
    ) -> list[dict]: ...

    def update_service(
        self,
        service_id: int,
        status: Optional[str],
        target_date: Optional[date],
    ) -> dict: ...

    def bulk_update(
        self,
        ids: list[int],
        status: Optional[str],
        target_date: Optional[date],
    ) -> int: ...

    def list_changes(self) -> list[dict]: ...


class SQLiteServiceRepository:
    def list_productions(self) -> list[dict]:
        with connect() as connection:
            rows = connection.execute(
                "SELECT id, name, code FROM productions ORDER BY name"
            ).fetchall()
        return [dict(row) for row in rows]

    def list_services(
        self,
        status: Optional[str] = None,
        search: Optional[str] = None,
    ) -> list[dict]:
        query = """
            SELECT s.id, s.name, s.production_id, p.name AS production_name,
                   s.status, s.target_date, s.owner, s.updated_at
            FROM business_services s
            JOIN productions p ON p.id = s.production_id
            WHERE 1 = 1
        """
        parameters: list[object] = []
        if status:
            query += " AND s.status = ?"
            parameters.append(status)
        if search:
            query += " AND (s.name LIKE ? OR p.name LIKE ? OR s.owner LIKE ?)"
            pattern = f"%{search}%"
            parameters.extend([pattern, pattern, pattern])
        query += " ORDER BY p.name, s.name"

        with connect() as connection:
            rows = connection.execute(query, parameters).fetchall()
        return [dict(row) for row in rows]

    def update_service(
        self,
        service_id: int,
        status: Optional[str],
        target_date: Optional[date],
    ) -> dict:
        with connect() as connection:
            current = connection.execute(
                "SELECT status, target_date FROM business_services WHERE id = ?",
                (service_id,),
            ).fetchone()
            if current is None:
                raise LookupError("Сервис не найден")

            changes: list[tuple[str, str, str]] = []
            if status is not None and status != current["status"]:
                changes.append(("status", current["status"], status))
            if target_date is not None and target_date.isoformat() != current["target_date"]:
                changes.append(("target_date", current["target_date"] or "", target_date.isoformat()))

            if changes:
                connection.execute(
                    """
                    UPDATE business_services
                    SET status = COALESCE(?, status),
                        target_date = COALESCE(?, target_date),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (status, target_date.isoformat() if target_date else None, service_id),
                )
                connection.executemany(
                    """
                    INSERT INTO change_log (service_id, field_name, old_value, new_value)
                    VALUES (?, ?, ?, ?)
                    """,
                    [(service_id, field_name, old_value, new_value) for field_name, old_value, new_value in changes],
                )

            row = connection.execute(
                """
                SELECT s.id, s.name, s.production_id, p.name AS production_name,
                       s.status, s.target_date, s.owner, s.updated_at
                FROM business_services s
                JOIN productions p ON p.id = s.production_id
                WHERE s.id = ?
                """,
                (service_id,),
            ).fetchone()
        return dict(row)

    def bulk_update(
        self,
        ids: list[int],
        status: Optional[str],
        target_date: Optional[date],
    ) -> int:
        if status is None and target_date is None:
            return 0

        with connect() as connection:
            placeholders = ",".join("?" for _ in ids)
            rows = connection.execute(
                f"SELECT id, status, target_date FROM business_services WHERE id IN ({placeholders})",
                ids,
            ).fetchall()
            updates = []
            logs = []
            for row in rows:
                if status is not None and status != row["status"]:
                    updates.append((status, target_date.isoformat() if target_date else None, row["id"]))
                    logs.append((row["id"], "status", row["status"], status))
                if target_date is not None and target_date.isoformat() != row["target_date"]:
                    logs.append((row["id"], "target_date", row["target_date"] or "", target_date.isoformat()))

            for service_id, old_status, old_date in [(row["id"], row["status"], row["target_date"]) for row in rows]:
                connection.execute(
                    """
                    UPDATE business_services
                    SET status = COALESCE(?, status),
                        target_date = COALESCE(?, target_date),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (status, target_date.isoformat() if target_date else None, service_id),
                )

            if logs:
                connection.executemany(
                    "INSERT INTO change_log (service_id, field_name, old_value, new_value) VALUES (?, ?, ?, ?)",
                    logs,
                )
        return len(rows)

    def list_changes(self) -> list[dict]:
        with connect() as connection:
            rows = connection.execute(
                """
                SELECT c.id, c.service_id, s.name AS service_name,
                       c.field_name, c.old_value, c.new_value, c.changed_at
                FROM change_log c
                JOIN business_services s ON s.id = c.service_id
                ORDER BY c.changed_at DESC, c.id DESC
                LIMIT 100
                """
            ).fetchall()
        return [dict(row) for row in rows]
