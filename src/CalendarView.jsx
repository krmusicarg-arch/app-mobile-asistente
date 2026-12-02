import { useEffect, useState } from "react";
import { getJson } from "./api.js";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function eventDate(event, timezone) {
  const value = event.start;
  if (!value) return "Horario sin especificar";
  if (event.allDay) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("es-AR", {
      weekday: "long", day: "numeric", month: "long",
    });
  }
  return new Intl.DateTimeFormat("es-AR", {
    weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: timezone,
  }).format(new Date(value));
}

export function CalendarView({ token, onUnauthorized }) {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setData(null);
    getJson(`/api/calendar?month=${month}&year=${year}`, token)
      .then((result) => { if (active) setData(result); })
      .catch((requestError) => {
        if (!active) return;
        if (requestError.status === 401 || requestError.status === 403) {
          onUnauthorized();
          return;
        }
        const messages = {
          calendar_not_configured: "El calendario no está configurado.",
          calendar_not_connected: "No hay un calendario conectado para este integrante.",
          calendar_unauthorized: "Se perdió la conexión con Google Calendar.",
        };
        setError(messages[requestError.code] || "No pude cargar los eventos del calendario.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month, year, token]);

  function shift(delta) {
    const next = new Date(year, month - 1 + delta, 1);
    if (next > new Date(now.getFullYear(), now.getMonth(), 1)) return;
    setMonth(next.getMonth() + 1);
    setYear(next.getFullYear());
  }

  const label = `${MONTHS[month - 1]} de ${year}`;
  const events = data?.events || [];
  return (
    <section className="panel calendar-panel">
      <header className="panel-head">
        <div>
          <p className="eyebrow">GOOGLE CALENDAR</p>
          <h1 className="panel-title">Calendario</h1>
          <p className="panel-subtitle">{label}</p>
        </div>
        <div className="expense-month-nav">
          <button className="icon-btn" aria-label="Mes anterior" onClick={() => shift(-1)}>‹</button>
          <button className="icon-btn" aria-label="Mes siguiente" disabled={year === now.getFullYear() && month === now.getMonth() + 1} onClick={() => shift(1)}>›</button>
        </div>
      </header>
      {error && <p className="panel-error">{error}</p>}
      {loading && <p className="panel-empty">Cargando eventos…</p>}
      {!loading && !error && events.length > 0 && (
        <>
          <p className="calendar-count">{events.length} {events.length === 1 ? "evento" : "eventos"} en todo {label}</p>
          <ul className="calendar-event-list">
            {events.map((event, index) => (
              <li key={event.link || `${event.start}-${event.summary}-${index}`}>
                <span className="calendar-event-dot" aria-hidden="true">📅</span>
                <div>
                  <strong>{event.summary}</strong>
                  <small>{eventDate(event, data.timezone)}</small>
                  {event.location && <small>{event.location}</small>}
                  {event.description && <p>{event.description}</p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {!loading && !error && !events.length && <p className="panel-empty">No hay eventos agendados para {label}.</p>}
      <p className="home-weather-swipe-hint">Deslizá hacia abajo para recorrer la lista completa del mes; hacia la derecha volvés a Gastos.</p>
    </section>
  );
}
