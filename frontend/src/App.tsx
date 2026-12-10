import React, { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { DollarSign, TrendingUp, Server, Upload, Send, Database } from "lucide-react";
import "./App.css";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

interface SummaryData {
  as_of: string;
  last_30_days: number;
  previous_30_days: number;
  change_pct: number | null;
  top_service: { service: string; cost: number } | null;
}

interface ChartItem {
  service?: string;
  team?: string;
  date?: string;
  cost: number;
}

interface AskResponse {
  answer: string;
  sql: string;
  rows: Record<string, unknown>[];
}

const SAMPLE_QUESTIONS = [
  "Which service cost the most in the last 30 days?",
  "Which team's EC2 spend spiked recently?",
  "How much did untagged resources cost this month?",
];

export default function App() {
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [byService, setByService] = useState<ChartItem[]>([]);
  const [byTeam, setByTeam] = useState<ChartItem[]>([]);
  const [trend, setTrend] = useState<ChartItem[]>([]);
  const [error, setError] = useState<string>("");

  // Chat state
  const [question, setQuestion] = useState("");
  const [loadingAsk, setLoadingAsk] = useState(false);
  const [askResult, setAskResult] = useState<AskResponse | null>(null);
  const [askError, setAskError] = useState("");

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState("");

  const fetchDashboard = async () => {
    try {
      setError("");
      const [sRes, srvRes, teamRes, trRes] = await Promise.all([
        fetch(`${API_BASE}/summary`),
        fetch(`${API_BASE}/by-service`),
        fetch(`${API_BASE}/by-team`),
        fetch(`${API_BASE}/trend`),
      ]);
      if (!sRes.ok) throw new Error("Backend not reachable");
      setSummary(await sRes.json());
      setByService(await srvRes.json());
      setByTeam(await teamRes.json());
      setTrend(await trRes.json());
    } catch {
      setError("Could not reach the backend. Make sure uvicorn is running on port 8000.");
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

  const handleAsk = async (qText?: string) => {
    const finalQ = (qText ?? question).trim();
    if (!finalQ) return;
    setQuestion(finalQ);
    setLoadingAsk(true);
    setAskError("");
    setAskResult(null);

    try {
      const res = await fetch(`${API_BASE}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: finalQ }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to get answer");
      }
      setAskResult(data);
    } catch (err: unknown) {
      setAskError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoadingAsk(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadMsg("");
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(`${API_BASE}/upload`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Upload failed");
      setUploadMsg(`Loaded ${data.rows_loaded} rows from ${file.name}`);
      fetchDashboard();
    } catch (err: unknown) {
      setUploadMsg(err instanceof Error ? err.message : "Upload error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1>Cloud Bill Analyzer</h1>
          <p className="subtitle">AWS Cost Intelligence & Text-to-SQL FinOps Assistant</p>
        </div>
        <label className="upload-btn">
          <Upload size={16} />
          <span>{uploading ? "Uploading..." : "Upload CUR CSV"}</span>
          <input type="file" accept=".csv" onChange={handleUpload} hidden />
        </label>
      </header>

      {uploadMsg && <div className="banner info">{uploadMsg}</div>}
      {error && <div className="banner error">{error}</div>}

      {/* KPI Cards */}
      {summary && (
        <div className="kpi-grid">
          <div className="card">
            <div className="card-header">
              <span>Last 30 Days Spend</span>
              <DollarSign size={18} className="icon-blue" />
            </div>
            <div className="kpi-value">${summary.last_30_days.toLocaleString()}</div>
            <div className="kpi-sub">As of {summary.as_of}</div>
          </div>

          <div className="card">
            <div className="card-header">
              <span>30-Day Trend</span>
              <TrendingUp size={18} className="icon-orange" />
            </div>
            <div className="kpi-value">
              {summary.change_pct !== null ? `${summary.change_pct > 0 ? "+" : ""}${summary.change_pct}%` : "N/A"}
            </div>
            <div className="kpi-sub">vs. Previous 30d (${summary.previous_30_days.toLocaleString()})</div>
          </div>

          <div className="card">
            <div className="card-header">
              <span>Top Service (30d)</span>
              <Server size={18} className="icon-purple" />
            </div>
            <div className="kpi-value">{summary.top_service?.service || "—"}</div>
            <div className="kpi-sub">
              ${summary.top_service?.cost.toLocaleString() || 0} spent
            </div>
          </div>
        </div>
      )}

      {/* Daily Trend Line Chart */}
      <div className="card chart-card">
        <h3>Daily Cloud Spend Trend ($)</h3>
        <div className="chart-box">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={trend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(val: any) => `$${Number(val ?? 0).toFixed(2)}`} />
              <Line type="monotone" dataKey="cost" stroke="#2563eb" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Service & Team Bar Charts */}
      <div className="charts-two-col">
        <div className="card chart-card">
          <h3>Spend by Service ($)</h3>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={byService} layout="vertical" margin={{ left: 30 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 12 }} />
                <YAxis dataKey="service" type="category" width={110} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: any) => `$${Number(val ?? 0).toFixed(2)}`} />
                <Bar dataKey="cost" fill="#3b82f6" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card chart-card">
          <h3>Spend by Team ($)</h3>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={byTeam}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="team" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(val: any) => `$${Number(val ?? 0).toFixed(2)}`} />
                <Bar dataKey="cost" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* AI Assistant Section */}
      <div className="card chat-card">
        <div className="chat-title">
          <Database size={20} className="icon-blue" />
          <h3>Ask AI Cost Assistant (Text-to-SQL)</h3>
        </div>
        <p className="chat-desc">
          Ask natural language questions about your AWS spend, spikes, or untagged resources.
        </p>

        <div className="sample-chips">
          {SAMPLE_QUESTIONS.map((sq) => (
            <button key={sq} className="chip" onClick={() => handleAsk(sq)} disabled={loadingAsk}>
              {sq}
            </button>
          ))}
        </div>

        <form
          className="chat-input-row"
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
        >
          <input
            type="text"
            placeholder="e.g., Which team's EC2 spend spiked recently?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={loadingAsk}
          />
          <button type="submit" disabled={loadingAsk || !question.trim()}>
            <Send size={16} />
            <span>{loadingAsk ? "Analyzing..." : "Ask"}</span>
          </button>
        </form>

        {askError && <div className="banner error">{askError}</div>}

        {askResult && (
          <div className="answer-box">
            <div className="answer-text">{askResult.answer}</div>
            <details className="sql-details">
              <summary>View Generated SQL ({askResult.rows.length} rows)</summary>
              <pre>{askResult.sql}</pre>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}