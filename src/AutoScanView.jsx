import { useEffect, useState } from "react";
import { getJson } from "./api.js";

export function AutoScanView({ token, onUnauthorized }) {
  const [scans, setScans] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load(scanId = "") {
    setLoading(true);
    setError("");
    try {
      const history = await getJson("/api/autoscan/scans?limit=30", token);
      const rows = history.scans || [];
      setScans(rows);
      const id = scanId || selected?.id || rows[0]?.id;
      if (!id) { setSelected(null); return; }
      const detail = await getJson(`/api/autoscan/scans/${encodeURIComponent(id)}`, token);
      setSelected(detail.scan || null);
    } catch (requestError) {
      if (requestError?.status === 401 || requestError?.status === 403) onUnauthorized?.();
      else setError(requestError?.message || "No pude cargar los diagnósticos.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [token]);

  return (
    <section className="panel autoscan-panel" aria-label="AutoScan AI">
      <div className="panel-head">
        <div className="panel-head-copy">
          <p className="eyebrow">DIAGNÓSTICO DEL VEHÍCULO</p>
          <h1 className="panel-title">AutoScan AI</h1>
          <p className="panel-subtitle">Informes guardados de los análisis manuales.</p>
        </div>
        <button type="button" className="icon-btn" onClick={() => void load()} disabled={loading} aria-label="Actualizar diagnósticos">↻</button>
      </div>
      {loading && <p className="panel-empty">Cargando diagnósticos…</p>}
      {error && <p className="panel-error" role="alert">{error}</p>}
      {!loading && !error && scans.length === 0 && <p className="panel-empty">Todavía no hay diagnósticos guardados. Ejecutá AutoScanAI manualmente en la PC.</p>}
      {scans.length > 0 && (
        <>
          <label className="autoscan-select-label" htmlFor="autoscan-scan">Historial de escaneos</label>
          <select id="autoscan-scan" className="autoscan-select" value={selected?.id || ""} onChange={(event) => void load(event.target.value)}>
            {scans.map((scan) => <option key={scan.id} value={scan.id}>{new Date(scan.started_at || scan.created_at).toLocaleString("es-AR")} · {scan.vehicle?.model || "Vehículo"} · {scan.processing_status}</option>)}
          </select>
        </>
      )}
      {selected && (
        <div className="autoscan-detail">
          <p><strong>Vehículo:</strong> {[selected.vehicle?.make, selected.vehicle?.model, selected.vehicle?.model_year, selected.vehicle?.engine].filter(Boolean).join(" ") || "N/D"}</p>
          <p><strong>Estado:</strong> {selected.processing_status || "N/D"} · <strong>MIL:</strong> {selected.mil || "N/D"} · <strong>Duración:</strong> {Number(selected.duration_s || 0).toFixed(1)} s</p>
          <p><strong>DTC:</strong> {selected.dtcs?.length ? selected.dtcs.map((item) => item.code).join(", ") : "No se registraron DTC OBD en este escaneo."}</p>
          <h2>Informe completo</h2>
          {selected.report?.report_markdown
            ? <pre className="autoscan-report">{selected.report.report_markdown}</pre>
            : <p className="panel-empty">No hay informe disponible para este escaneo.</p>}
          <h2>Agentes</h2>
          <ul className="autoscan-agent-list">
            {(selected.agentRuns || []).map((run) => <li key={run.run_id}><strong>{run.agent_name}</strong>: {run.status}{run.error_text ? ` — ${run.error_text}` : ""}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
