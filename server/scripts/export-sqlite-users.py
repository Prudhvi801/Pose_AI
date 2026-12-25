"""Emit legacy account rows to stdout for the Node-to-Mongo migration command."""
import json
import sqlite3
import sys
from pathlib import Path


def main():
    database_path = sys.argv[1]
    read_only_uri = f"{Path(database_path).resolve().as_uri()}?mode=ro"
    with sqlite3.connect(read_only_uri, uri=True) as database:
        rows = database.execute("SELECT id, username, password FROM users ORDER BY id").fetchall()
    print(json.dumps([
        {
            "id": row_id,
            "username": username,
            "passwordHash": password.decode("utf-8") if isinstance(password, bytes) else str(password),
        }
        for row_id, username, password in rows
    ]))


if __name__ == "__main__":
    main()
