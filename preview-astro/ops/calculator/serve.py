"""Preview entry point for the same PostgreSQL calculator API as the main site."""
import os
from http import HTTPStatus
from urllib.parse import parse_qs, urlparse

import server as core
from psycopg2 import sql
from psycopg2.extras import execute_values

DB_NAME = "elegso_calc_preview"
core.DB_DSN = (
    f"dbname={DB_NAME} user={os.environ.get('ELEGSO_PREVIEW_PGUSER', 'elegso_calc_preview')} "
    f"host={os.environ.get('ELEGSO_PREVIEW_PGSOCKET', '/var/run/postgresql')} "
    f"port={int(os.environ.get('ELEGSO_PREVIEW_PGPORT', '5432'))}"
)
MONEY_TABLES = {"accruals", "payments"}
RATE_KINDS = {"penalty", "cb_rate", "avg_loan_rate", "yield_rate"}
SESSION_TABLES = MONEY_TABLES | {"indicators", "all_balance"}


def write_selected(payload, append=False):
    """Write a spreadsheet range or replace a file selection in one transaction."""
    session = core.validate_session_id(payload.get("session_id"))
    datasets = payload.get("datasets")
    if not isinstance(datasets, dict) or set(datasets) - (MONEY_TABLES | RATE_KINDS):
        raise ValueError("Некорректный набор таблиц")
    if append and (len(datasets) != 1 or "settings" in payload):
        raise ValueError("Для вставки выберите одну таблицу")
    result = {}
    with core.psycopg2.connect(core.DB_DSN) as conn, conn.cursor() as cur:
        for key, rows in datasets.items():
            if not isinstance(rows, list):
                raise ValueError("Ожидался список строк")
            is_rate = key in RATE_KINDS
            table = sql.Identifier("indicators" if is_rate else key)
            if not append and is_rate:
                cur.execute("DELETE FROM indicators WHERE session_id=%s AND kind=%s", (session, key))
            elif not append:
                cur.execute(sql.SQL("DELETE FROM {} WHERE session_id=%s").format(table), (session,))
            inserts = []
            for row in rows:
                if not isinstance(row, dict):
                    raise ValueError("Строка должна содержать поля операции")
                date = core.parse_iso_date(row.get("dt"), "дата строки")
                raw = row.get("value" if is_rate else "amount")
                try:
                    value = core.decimal.Decimal(str(raw))
                except core.decimal.InvalidOperation as exc:
                    raise ValueError("Некорректное числовое значение") from exc
                if not value.is_finite():
                    raise ValueError("Некорректное числовое значение")
                comment = row.get("comment")
                if comment is not None and not isinstance(comment, str):
                    raise ValueError("Комментарий должен быть текстом")
                if is_rate:
                    unit = row.get("unit_code")
                    core.validate_indicator_unit_for_kind(key, unit)
                    inserts.append((session, key, date, value, unit, comment))
                else:
                    inserts.append((session, date, value, comment))
            inserted = []
            if inserts:
                columns = "session_id,kind,dt,value,unit_code,comment" if is_rate else "session_id,dt,amount,comment"
                insert = sql.SQL("INSERT INTO {} ({}) VALUES %s").format(table, sql.SQL(columns))
                if append:
                    output = ("id", "dt", "value", "unit_code", "comment") if is_rate else ("id", "dt", "amount", "comment")
                    insert += sql.SQL(" RETURNING {}").format(sql.SQL(",").join(map(sql.Identifier, output)))
                    inserted = [dict(zip(output, row)) for row in execute_values(cur, insert, inserts, fetch=True)]
                else:
                    execute_values(cur, insert, inserts)
            result[key] = inserted if append else len(inserts)
        if "settings" in payload:
            settings = payload["settings"]
            if not isinstance(settings, dict):
                raise ValueError("Некорректные настройки документа")
            cutoff = settings.get("indicator_cutoff_date")
            if cutoff:
                cutoff = core.parse_iso_date(cutoff, "окончание начисления")
            title = core.parse_report_document_title(settings.get("report_document_title"))
            cur.execute("""INSERT INTO calculation_settings(session_id,indicator_cutoff_date,report_document_title)
                VALUES (%s,%s,%s) ON CONFLICT(session_id) DO UPDATE SET
                indicator_cutoff_date=EXCLUDED.indicator_cutoff_date,
                report_document_title=EXCLUDED.report_document_title, updated_at=now()""", (session, cutoff or None, title))
    return result


class PreviewHandler(core.ApiHandler):
    def send_json(self, status, payload, headers=None):
        if status == HTTPStatus.NO_CONTENT:
            self.send_response(status)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return
        return super().send_json(status, payload, headers)

    def query_parts(self, table):
        if table in SESSION_TABLES:
            values = parse_qs(urlparse(self.path).query).get("session_id", [])
            if len(values) != 1 or not values[0].startswith("eq."):
                raise ValueError("Не указан сеанс расчёта")
            core.validate_session_id(values[0][3:])
        return super().query_parts(table)

    def do_POST(self):
        path = urlparse(self.path).path
        if path not in ("/workspace/replace", "/workspace/append"):
            return super().do_POST()
        try:
            body = self.read_body()
            if not isinstance(body, dict):
                raise ValueError("Ожидался документ расчёта")
            self.send_json(HTTPStatus.OK, write_selected(body, append=path == "/workspace/append"))
        except (ValueError, core.psycopg2.DataError, core.psycopg2.IntegrityError) as exc:
            message = str(exc) if isinstance(exc, ValueError) else "Строки не соответствуют справочникам или типам полей"
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": message})
        except core.psycopg2.Error:
            self.send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"error": "Не удалось сохранить расчёт"})

    def log_request(self, code="-", size="-"):
        # Access tokens are deliberately absent from preview service logs.
        pass


if __name__ == "__main__":
    port = int(os.environ.get("ELEGSO_PREVIEW_HTTP_PORT", "8784"))
    core.ThreadingHTTPServer(("127.0.0.1", port), PreviewHandler).serve_forever()
