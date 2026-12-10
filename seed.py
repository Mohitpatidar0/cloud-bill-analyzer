"""Generates synthetic AWS CUR-style daily cost data (90 days) into SQLite."""
import os
import random
import sqlite3
from datetime import date, timedelta

DB_PATH = os.path.abspath(os.getenv("DB_PATH", "costs.db"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS costs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,      -- YYYY-MM-DD
    service TEXT NOT NULL,   -- e.g. Amazon EC2
    region TEXT NOT NULL,    -- e.g. us-east-1
    team TEXT NOT NULL,      -- owner tag, 'untagged' if missing
    cost REAL NOT NULL       -- USD
)
"""

SERVICES = {
    "Amazon EC2": 120,
    "Amazon EKS": 55,
    "Amazon RDS": 70,
    "Amazon S3": 40,
    "Amazon DynamoDB": 25,
    "Amazon CloudFront": 20,
    "AWS Lambda": 15,
}
REGIONS = ["us-east-1", "us-west-2", "eu-west-1", "ap-south-1"]
TEAM_WEIGHT = {"platform": 0.35, "data": 0.25, "ml": 0.2, "web": 0.12, "untagged": 0.08}


def seed(db_path: str = DB_PATH, days: int = 90) -> int:
    random.seed(7)
    conn = sqlite3.connect(db_path)
    conn.execute(SCHEMA)
    conn.execute("DELETE FROM costs")
    end = date.today()
    rows = []
    for i in range(days):
        day = end - timedelta(days=days - 1 - i)
        weekday_factor = 0.8 if day.weekday() >= 5 else 1.0
        growth = 1 + 0.004 * i  # slow upward trend
        for service, base in SERVICES.items():
            for team, weight in TEAM_WEIGHT.items():
                cost = base * weight * weekday_factor * growth * random.uniform(0.85, 1.15)
                # Planted anomaly: ML team's EC2 spend triples in the last 10 days
                if service == "Amazon EC2" and team == "ml" and i >= days - 10:
                    cost *= 3
                rows.append((day.isoformat(), service, random.choice(REGIONS), team, round(cost, 2)))
    conn.executemany(
        "INSERT INTO costs (date, service, region, team, cost) VALUES (?,?,?,?,?)", rows
    )
    conn.commit()
    conn.close()
    return len(rows)


if __name__ == "__main__":
    print(f"Seeded {seed()} rows into {DB_PATH}")
