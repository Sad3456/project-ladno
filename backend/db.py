import psycopg
from fastapi import HTTPException

from backend.config import DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD


def connect():
    try:
        return psycopg.connect(
            host=DB_HOST,
            port=DB_PORT,
            dbname=DB_NAME,
            user=DB_USER,
            password=DB_PASSWORD,
            options="-c search_path=ladno_student",
            connect_timeout=3,
        )
    except psycopg.OperationalError as error:
        raise HTTPException(503, "Проверьте подключение к PostgreSQL.") from error