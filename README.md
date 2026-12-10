# Cloud Bill Analyzer & AI FinOps Assistant

A full-stack cloud cost intelligence dashboard and natural-language Text-to-SQL assistant inspired by modern FinOps workflows (AWS CUR-style billing analytics).

## Live Demo
- **Frontend (Vercel):** <https://cloud-bill-analyzer-eta.vercel.app>
- **Backend API Docs (Render):** <https://cloud-bill-analyzer.onrender.com/>/docs

## Key Features
- **Executive Cost Overview:** Tracks 30-day cloud spend, period-over-period percentage change, and top cost-driving services.
- **Interactive Analytics:** Visualizes daily spend trends, service-level breakdowns, and team/tag attribution using Recharts.
- **CSV Ingestion:** Upload custom AWS CUR-style billing CSVs (`date`, `service`, `region`, `team`, `cost`) to dynamically reload cost analytics.
- **Text-to-SQL AI Assistant:** Converts plain-English cost questions into safe, read-only SQLite `SELECT` queries via Gemini API and explains the results concisely.

## Tech Stack
- **Frontend:** React, TypeScript, Vite, Recharts, Lucide Icons
- **Backend:** Python, FastAPI, SQLite (read-only query execution for AI), HTTPX
- **AI/LLM:** Google Gemini API (Prompt-engineered Text-to-SQL + summarization)

## Architecture & Safety
1. User asks a natural-language question (e.g., *"Which team's EC2 spend spiked recently?"*).
2. FastAPI passes the table schema and latest dataset date to the LLM to generate a `SELECT` query.
3. A strict SQL sanitizer blocks DDL/DML keywords (`DROP`, `DELETE`, `UPDATE`, `INSERT`, etc.) and executes the query on a read-only SQLite connection (`mode=ro`).
4. Query results are summarized back into plain language alongside the inspectable SQL query.

## Local Setup
```bash
# 1. Backend
pip install -r requirements.txt
# Create .env with GEMINI_API_KEY=your_key
uvicorn main:app --reload

# 2. Frontend
cd frontend
npm install
npm run dev
