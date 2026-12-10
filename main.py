import csv
import io
import json
import os
import re
import sqlite3

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import httpx
from seed import DB_PATH, SCHEMA, seed

load_dotenv()
MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
MAX_ROWS = 200

app = FastAPI(title="Cloud Bill Analyzer")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # tighten to your Vercel URL after deploy
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def init_db():
    if not os.path.exists(DB_PATH):
        seed()


# ---------- DB helpers ----------
def query(sql: str, params: tuple = (), read_only: bool = True) -> list[dict]:
    """Run a query. read_only=True opens the DB in SQLite read-only mode."""
    uri = f"file:{DB_PATH}?mode=ro" if read_only else DB_PATH
    conn = sqlite3.connect(uri, uri=read_only)
    conn.row_factory = sqlite3.Row
    try:
        return [dict(r) for r in conn.execute(sql, params).fetchall()]
    finally:
        conn.close()


# ---------- Dashboard endpoints ----------
@app.get("/summary")
def summary():
    last = query("SELECT MAX(date) AS d FROM costs")[0]["d"]
    r = query(
        """
        SELECT
          SUM(CASE WHEN date > date(?, '-30 day') THEN cost END) AS last_30,
          SUM(CASE WHEN date <= date(?, '-30 day') AND date > date(?, '-60 day') THEN cost END) AS prev_30
        FROM costs
        """,
        (last, last, last),
    )[0]
    last_30, prev_30 = r["last_30"] or 0, r["prev_30"] or 0
    change = round((last_30 - prev_30) / prev_30 * 100, 1) if prev_30 else None
    top = query(
        "SELECT service, SUM(cost) AS cost FROM costs WHERE date > date(?, '-30 day') "
        "GROUP BY service ORDER BY cost DESC LIMIT 1",
        (last,),
    )
    return {
        "as_of": last,
        "last_30_days": round(last_30, 2),
        "previous_30_days": round(prev_30, 2),
        "change_pct": change,
        "top_service": top[0] if top else None,
    }


@app.get("/by-service")
def by_service():
    return query("SELECT service, ROUND(SUM(cost),2) AS cost FROM costs GROUP BY service ORDER BY cost DESC")


@app.get("/by-team")
def by_team():
    return query("SELECT team, ROUND(SUM(cost),2) AS cost FROM costs GROUP BY team ORDER BY cost DESC")


@app.get("/trend")
def trend():
    return query("SELECT date, ROUND(SUM(cost),2) AS cost FROM costs GROUP BY date ORDER BY date")


# ---------- CSV upload ----------
REQUIRED = {"date", "service", "region", "team", "cost"}


@app.post("/upload")
async def upload(file: UploadFile = File(...)):
    text = (await file.read()).decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    cols = {c.strip().lower() for c in (reader.fieldnames or [])}
    if not REQUIRED.issubset(cols):
        raise HTTPException(400, f"CSV must have columns: {sorted(REQUIRED)}")
    rows = []
    for r in reader:
        r = {k.strip().lower(): v for k, v in r.items()}
        try:
            rows.append((r["date"], r["service"], r["region"], r["team"] or "untagged", float(r["cost"])))
        except (ValueError, KeyError):
            continue  # skip malformed rows
    if not rows:
        raise HTTPException(400, "No valid rows found")
    conn = sqlite3.connect(DB_PATH)
    conn.execute(SCHEMA)
    conn.execute("DELETE FROM costs")
    conn.executemany("INSERT INTO costs (date, service, region, team, cost) VALUES (?,?,?,?,?)", rows)
    conn.commit()
    conn.close()
    return {"rows_loaded": len(rows)}


# ---------- Text-to-SQL assistant ----------
FORBIDDEN = re.compile(
    r"\b(insert|update|delete|drop|alter|create|attach|detach|pragma|replace|vacuum)\b", re.I
)


def clean_sql(text: str) -> str:
    sql = re.sub(r"```(?:sql)?", "", text).strip().rstrip(";").strip()
    if ";" in sql:
        raise ValueError("Multiple statements are not allowed")
    if not re.match(r"(?is)^(select|with)\b", sql):
        raise ValueError("Only SELECT queries are allowed")
    if FORBIDDEN.search(sql):
        raise ValueError("Query contains a forbidden keyword")
    return sql


def ask_llm(system: str, user: str, max_tokens: int = 600) -> str:
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        raise HTTPException(500, "GEMINI_API_KEY is not set")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {
            "maxOutputTokens": max_tokens,
            "temperature": 0,
        },
    }
    r = httpx.post(url, json=body, headers={"x-goog-api-key": key}, timeout=60)
    if r.status_code != 200:
        raise HTTPException(502, f"Gemini API error {r.status_code}: {r.text[:300]}")
    parts = r.json()["candidates"][0]["content"]["parts"]
    return "".join(p.get("text", "") for p in parts).strip()


class Question(BaseModel):
    question: str


@app.post("/ask")
def ask(q: Question):
    latest = query("SELECT MAX(date) AS d FROM costs")[0]["d"]
    sql_system = f"""You convert questions about cloud costs into one SQLite SELECT query.
Table: costs(date TEXT 'YYYY-MM-DD', service TEXT, region TEXT, team TEXT, cost REAL USD).
Services look like 'Amazon EC2', 'Amazon S3'. Teams: platform, data, ml, web, untagged.
The latest date in the data is {latest}; treat that as "today" for phrases like "last week" or "this month".
Use SQLite date functions. Return ONLY the SQL, no explanation, no markdown."""
    try:
        sql = clean_sql(ask_llm(sql_system, q.question))
        rows = query(f"SELECT * FROM ({sql}) LIMIT {MAX_ROWS}")
    except (ValueError, sqlite3.Error) as e:
        raise HTTPException(400, f"Could not answer that: {e}")

    answer = ask_llm(
        "You are a cloud cost analyst. Answer the question in 2-4 plain sentences using only the "
        "query result. Use $ and round sensibly. If the result is empty, say no data matched.",
        f"Question: {q.question}\nSQL: {sql}\nResult (JSON): {json.dumps(rows)[:6000]}",
        max_tokens=400,
    )
    return {"answer": answer, "sql": sql, "rows": rows}
