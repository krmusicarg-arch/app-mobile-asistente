import { useEffect, useRef, useState } from "react";
import { usePwaInstall } from "./usePwaInstall.js";
import { InstallModal } from "./InstallModal.jsx";
import { MusicActionHandler } from "./MusicActionHandler.jsx";
import { WeatherCard } from "./WeatherCard.jsx";
import { normalizeSpeechText, splitSpeechText } from "./speechText.js";
import { apiUrl, getJson, postAudio, postJson, taskRequest } from "./api.js";
import { useReadPanel } from "./useReadPanel.js";
import { useFamilyMessages } from "./useFamilyMessages.js";
import { FamilyMessagesView } from "./FamilyMessagesView.jsx";
import { AgendaView, TasksView, RemindersView, HistoryView } from "./InsightsViews.jsx";
import { AutoScanView } from "./AutoScanView.jsx";
import { ExpensesView } from "./ExpensesView.jsx";
import { CalendarView } from "./CalendarView.jsx";
import { HelpView } from "./HelpView.jsx";

const SESSION_STORAGE_KEY = "family-assistant-session";
const MEMBER_STORAGE_KEY = "family-assistant-member";
const CONVERSATION_STORAGE_KEY = "family-assistant-conversation";
const MORNING_OPTIONS_STORAGE_KEY = "family-assistant-morning-options";
const SPEECH_VOICE_STORAGE_KEY = "family-assistant-speech-voice";
const REQUEST_TIMEOUT_MS = 55_000;
const VOICE_REASONS = {
  local_limit: "Se alcanzó el límite diario de Robertito.",
  provider_quota: "Google indicó un límite de cuota o de solicitudes.",
  provider_auth: "Google rechazó la autorización.",
  model_unavailable: "El modelo de voz no está disponible.",
  provider_request: "Google rechazó la solicitud de audio.",
  provider_error: "Google devolvió un error.",
  configuration: "Falta configurar Gemini TTS.",
  timeout: "Gemini tardó demasiado en responder.",
  connection: "Falló la conexión del backend con Gemini.",
  invalid_audio: "Gemini no devolvió audio válido.",
  network: "No se pudo conectar con el backend.",
  playback: "El dispositivo no pudo reproducir el audio.",
  unavailable: "El servicio de voz no está disponible.",
  too_long: "La respuesta supera el límite de voz de Gemini.",
};
const MORNING_SUGGESTIONS = [
  { label: "Clima de hoy en Saldán", question: "¿Cómo está el clima hoy en Saldán?" },
  { label: "Pendientes de pagar", question: "¿Qué tengo pendiente de pagar?" },
  { label: "Tareas pendientes", question: "¿Cuáles son las tareas que tengo pendientes?" },
  { label: "Leer mails del día", question: "Leé los mails del día" },
  { label: "Resumen de las cuatro", question: "Consultá el clima, los pagos, las tareas y los mails del día y dame un resumen.", summary: true },
];
const ARS_FORMAT = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });

const FRIENDLY_ERRORS = {
  "not-allowed": "Necesito permiso para usar el micrófono.",
  "service-not-allowed": "El reconocimiento de voz no está permitido en este navegador.",
  "audio-capture": "No pude acceder al micrófono.",
  network: "No pude conectarme al servicio de voz.",
  "no-speech": "No llegué a escucharte. Tocá para intentar otra vez.",
};

function storedJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function speechVoiceId(voice) {
  return voice.voiceURI || `${voice.name}::${voice.lang}`;
}

function getSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function normalizeQuestion(text) {
  return text.toLocaleLowerCase("es-AR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function buenosAiresDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== "literal").map(({ type, value }) => [type, value]));
}

function isMorningGreeting(text) {
  const normalized = normalizeQuestion(text).trim().replace(/[¿?¡!,.;:]/g, " ").replace(/\s+/g, " ");
  return /^(?:(?:muy )?buen(?:os)? dias|buen dia|buenas(?: tardes)?|hola|que tal|como va)(?: robert(?:ito)?)?(?: (?:buen dia|buenos dias|como estas|como andas|todo bien))?$/.test(normalized);
}

function isBuenosAiresMorning(date = new Date()) {
  const hour = Number(buenosAiresDateParts(date).hour);
  return hour >= 5 && hour < 12;
}

function isWeatherQuestion(text, hasWeatherContext = false) {
  const normalized = normalizeQuestion(text);
  const request = /\b(?:como (?:esta|estara|va a estar) (?:el |la )?(?:clima|tiempo|temperatura|lluvia)|que (?:clima|tiempo|temperatura|pronostico)|va a (?:llover|nevar)|llovera|nevara|(?:dame|decime|mostrame|consulta|consultar|saber|sabes|fijate|revisa)\b.*\b(?:clima|tiempo|pronostico|temperatura|lluvia)|como va a estar|donde hace mas calor)\b/.test(normalized);
  const shorthand = /^[¿?¡!\s]*(?:clima|pronostico|temperatura|tiempo|lluvia)(?:\s+(?:hoy|manana|ahora|en|para|esta|el|de)\b|[?.!]*$)/.test(normalized);
  const followUp = hasWeatherContext && /^[¿?¡!\s]*y\s+en\b/.test(normalized);
  const directQuestion = /[¿?]/.test(text) && /\b(?:llueve|nieva|hay (?:lluvia|tormenta|viento)|como viene (?:el clima|el tiempo))\b/.test(normalized);
  const comparison = /\b(?:comparame|compara|comparar)\b/.test(normalized) && /\b(?:clima|temperatura|pronostico|tiempo)\b/.test(normalized);
  if (!request && !shorthand && !followUp && !comparison && !directQuestion) return false;
  if (directQuestion) return true;
  return /\b(clima|meteorolog|pronostico|temperatura|grados|llover|lluvia|llueve|llovizna|nevar|nieve|humedad|viento)\b/.test(normalized)
    || /\bque tiempo\b/.test(normalized)
    || /\bcomo (?:esta|va a estar|estara)(?: el)? tiempo\b/.test(normalized)
    || /\bhace (?:el )?tiempo\b/.test(normalized)
    || /\bcomo va a estar\b/.test(normalized)
    || /\b(?:comparame|compara|comparar)\b/.test(normalized)
    || /\bdonde hace mas calor\b/.test(normalized)
    || /^\s*[¿¡]?y\s+en\b/.test(normalized);
}

function hasExplicitWeatherLocation(text) {
  const normalized = normalizeQuestion(text);
  if (/\b(?:donde estoy|donde me encuentro|mi ubicacion|mi ciudad|aqui|aca|en casa)\b/.test(normalized)) return false;
  const match = normalized.match(/\b(?:en|para|de)\s+(?:(?:la|el|los|las)\s+)?(.+)$/);
  if (!match) return false;
  const place = match[1]
    .replace(/\b(?:hoy|manana|pasado manana|esta semana|proximos? 7 dias|proximos? siete dias|esta tarde|esta noche|el fin de semana|este fin de semana|a las? \d{1,2}(?::\d{2})?\s*(?:hs?|horas?)?).*$/i, "")
    .trim();
  return place.length >= 2 && !/^(?:ahora|hoy|manana|pasado manana|esta tarde|esta noche|esta semana|el fin de semana|este fin de semana)$/i.test(place);
}

const NAV_ITEMS = [
  { key: "assistant", label: "Hablar" },
  { key: "autoscan", label: "AutoScan AI" },
  { key: "reminders", label: "Avisos" },
  { key: "calendar", label: "Calendario" },
  { key: "home-weather", label: "Clima de casa" },
  { key: "expenses", label: "Gastos" },
  { key: "history", label: "Historial" },
  { key: "messages", label: "Mensajes" },
  { key: "agenda", label: "Mi día" },
  { key: "tasks", label: "Tareas" },
  { key: "help", label: "Ayuda memoria" },
];

function NavIcon({ name }) {
  const props = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  if (name === "autoscan") {
    return <svg {...props}><path d="M3 12h4l2-6 4 12 2-6h6" /><circle cx="12" cy="12" r="10" /></svg>;
  }
  if (name === "help") {
    return <svg {...props}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z" /><path d="M4 5.5v16M8 7h8M8 11h8M8 15h5" /></svg>;
  }
  if (name === "agenda" || name === "calendar") {
    return (
      <svg {...props}>
        <rect x="3" y="4.5" width="18" height="16" rx="3" />
        <path d="M3 9h18M8 2.5v4M16 2.5v4" />
      </svg>
    );
  }
  if (name === "tasks") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12 2.5 2.5 4.5-5" />
      </svg>
    );
  }
  if (name === "reminders") {
    return (
      <svg {...props}>
        <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
        <path d="M10.3 21a2 2 0 0 0 3.4 0" />
      </svg>
    );
  }
  if (name === "history") {
    return (
      <svg {...props}>
        <path d="M3 12a9 9 0 1 0 3-6.7" />
        <polyline points="3 3 3 9 9 9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }
  if (name === "messages") {
    return (
      <svg {...props}>
        <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-5.5A7.5 7.5 0 1 1 20 11.5Z" />
        <path d="M8 11h8M8 14.5h5" />
      </svg>
    );
  }
  if (name === "home-weather") {
    return (
      <svg {...props}>
        <circle cx="8" cy="8" r="3" />
        <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5 13 13M13 3l-1.5 1.5M4.5 11.5 3 13" />
        <path d="M8 19h10a3 3 0 0 0 .4-6A5.5 5.5 0 0 0 8 15.5" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6" />
    </svg>
  );
}

function App() {
  const storedMember = storedJson(MEMBER_STORAGE_KEY);
  const [token, setToken] = useState(() => localStorage.getItem(SESSION_STORAGE_KEY) || "");
  const [member, setMember] = useState(storedMember);
  const [conversationId, setConversationId] = useState(
    () => localStorage.getItem(CONVERSATION_STORAGE_KEY) || "",
  );
  const [phase, setPhase] = useState("idle");
  const [answer, setAnswer] = useState("");
  const [lastAnswer, setLastAnswer] = useState("");
  const [voicePending, setVoicePending] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState(null);
  const [transcript, setTranscript] = useState("");
  const [textCommand, setTextCommand] = useState("");
  const [lastTextCommand, setLastTextCommand] = useState("");
  const [lastVoiceCommand, setLastVoiceCommand] = useState("");
  const [morningOptionsVisible, setMorningOptionsVisible] = useState(false);
  const [notice, setNotice] = useState("");
  const [authStep, setAuthStep] = useState("passcode");
  const [passcode, setPasscode] = useState("");
  const [members, setMembers] = useState([]);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [musicData, setMusicData] = useState(null);
  const [weatherData, setWeatherData] = useState(null);
  const [homeWeather, setHomeWeather] = useState(null);
  const [homeWeatherLoading, setHomeWeatherLoading] = useState(false);
  const [homeWeatherError, setHomeWeatherError] = useState("");
  const [homeWeatherRefresh, setHomeWeatherRefresh] = useState(0);
  const [view, setView] = useState("assistant");
  const [menuOpen, setMenuOpen] = useState(false);
  const [speechVoices, setSpeechVoices] = useState([]);
  const [selectedSpeechVoice, setSelectedSpeechVoice] = useState(
    () => localStorage.getItem(SPEECH_VOICE_STORAGE_KEY) || "auto",
  );
  const [taskScope, setTaskScope] = useState("open");
  const [taskAction, setTaskAction] = useState("");
  const [reminderHours, setReminderHours] = useState(24);
  const [selectedConversationId, setSelectedConversationId] = useState("");
  const musicDataRef = useRef(null);
  const currentLocationRef = useRef(null);
  const geolocationDeniedRef = useRef(false);
  const recognitionRef = useRef(null);
  const recordingRef = useRef(null);
  const recordingSetupRef = useRef(null);
  const recordingTimerRef = useRef(null);
  const transcriptionControllerRef = useRef(null);
  const requestControllerRef = useRef(null);
  const messageRequestRef = useRef(null);
  const speechRunRef = useRef(0);
  const geminiSpeechRef = useRef({ controller: null, audio: null, url: null });
  const lastSpeechAudioRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const touchStartRef = useRef(null);
  const swipeReturnViewRef = useRef("assistant");

  const {
    installed,
    isIos,
    canInstallNative,
    showModal,
    setShowModal,
    triggerInstall,
  } = usePwaInstall();

  const panel = useReadPanel({
    token,
    onUnauthorized: () => clearSession("La sesión venció. Ingresá nuevamente el código familiar."),
  });
  const familyMessages = useFamilyMessages({
    token,
    onUnauthorized: () => clearSession("La sesión venció. Ingresá nuevamente el código familiar."),
  });

  const hasSession = Boolean(token && member?.id);

  useEffect(() => {
    const synthesis = window.speechSynthesis;
    if (!synthesis) return undefined;

    const updateVoices = () => {
      setSpeechVoices(
        synthesis.getVoices()
          .filter((voice) => voice.lang.toLowerCase().startsWith("es"))
          .sort((a, b) => a.name.localeCompare(b.name, "es")),
      );
    };

    updateVoices();
    synthesis.addEventListener("voiceschanged", updateVoices);
    return () => synthesis.removeEventListener("voiceschanged", updateVoices);
  }, []);

  useEffect(() => {
    if (!hasSession) return;
    if (view === "agenda") void panel.loadAgenda();
    else if (view === "tasks") void panel.loadTasks(taskScope);
    else if (view === "reminders") void panel.loadReminders(reminderHours);
    else if (view === "history") void panel.loadConversations();
    else if (view === "messages") void familyMessages.load();
  }, [view, hasSession]);

  useEffect(() => {
    if (!hasSession || view !== "home-weather") return undefined;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    setHomeWeatherLoading(true);
    setHomeWeatherError("");
    postJson("/api/weather", {
      question: "¿Cómo está el clima ahora?",
      home_location: true,
    }, token, controller.signal)
      .then((result) => {
        if (!result.weather) throw new Error(result.answer || "No pude obtener el clima de casa.");
        setHomeWeather(result.weather);
      })
      .catch((error) => {
        if (error.name === "AbortError") {
          if (timedOut) setHomeWeatherError("La consulta tardó demasiado. Tocá actualizar para intentar de nuevo.");
          return;
        }
        if (error.status === 401 || error.status === 403) {
          clearSession("La sesión venció. Ingresá nuevamente el código familiar.");
          return;
        }
        setHomeWeatherError(error.message || "No pude obtener el clima de casa.");
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (!controller.signal.aborted || timedOut) setHomeWeatherLoading(false);
      });
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [view, hasSession, token, homeWeatherRefresh]);

  useEffect(() => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    if (notice) {
      noticeTimerRef.current = setTimeout(() => setNotice(""), 6000);
    }
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, [notice]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);

  useEffect(() => () => {
    recognitionRef.current?.recognition.abort();
    window.clearTimeout(recordingTimerRef.current);
    if (recordingSetupRef.current) recordingSetupRef.current.cancelled = true;
    const recording = recordingRef.current;
    recordingRef.current = null;
    if (recording) {
      recording.cancelled = true;
      recording.stream.getTracks().forEach((track) => track.stop());
      if (recording.recorder.state !== "inactive") recording.recorder.stop();
    }
    transcriptionControllerRef.current?.abort("unmount");
    requestControllerRef.current?.controller.abort("unmount");
    speechRunRef.current += 1;
    stopGeminiSpeech();
    window.speechSynthesis?.cancel();
  }, []);

  function showNotice(message) {
    setNotice(message);
  }

  function requestIdForQuestion(question) {
    const signature = question.trim();
    const pending = messageRequestRef.current;
    if (pending?.signature === signature && Date.now() - pending.createdAt < 120000) return pending.id;
    const id = globalThis.crypto?.randomUUID?.();
    if (!id) return null;
    messageRequestRef.current = { signature, id, createdAt: Date.now() };
    return id;
  }

  async function getCurrentLocation() {
    if (currentLocationRef.current) return currentLocationRef.current;
    if (geolocationDeniedRef.current || !navigator.geolocation) return null;
    try {
      const permission = await navigator.permissions?.query({ name: "geolocation" });
      if (permission?.state === "denied") {
        geolocationDeniedRef.current = true;
        return null;
      }
    } catch {
      // Permissions API no está disponible en todos los navegadores.
    }
    return new Promise((resolve) => {
      try {
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            currentLocationRef.current = { latitude: coords.latitude, longitude: coords.longitude };
            resolve(currentLocationRef.current);
          },
          (error) => {
            if (error.code === 1) geolocationDeniedRef.current = true;
            resolve(null);
          },
          { enableHighAccuracy: false, maximumAge: 15 * 60 * 1000, timeout: 8000 },
        );
      } catch {
        resolve(null);
      }
    });
  }

  function clearSession(message = "", { preservePasscode = false } = {}) {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(MEMBER_STORAGE_KEY);
    localStorage.removeItem(CONVERSATION_STORAGE_KEY);
    setToken("");
    setMember(null);
    setConversationId("");
    if (!preservePasscode) setPasscode("");
    setMembers([]);
    setSelectedMemberId("");
    setAuthStep("passcode");
    setPhase("idle");
    setAnswer("");
    setLastAnswer("");
    setTextCommand("");
    setLastTextCommand("");
    setLastVoiceCommand("");
    setMorningOptionsVisible(false);
    setMusicData(null);
    setWeatherData(null);
    setView("assistant");
    setTaskScope("open");
    setReminderHours(24);
    setSelectedConversationId("");
    musicDataRef.current = null;
    panel.reset();
    if (message) showNotice(message);
  }

  function changeView(nextView) {
    setMenuOpen(false);
    if (nextView === "home-weather" && view !== "home-weather" && view !== "expenses") swipeReturnViewRef.current = view;
    if (nextView === view) {
      if (nextView === "messages") void familyMessages.load();
      return;
    }
    setView(nextView);
    setSelectedConversationId("");
    panel.reset();
  }

  function handleTouchStart(event) {
    const target = event.target;
    if (target.closest("button, a, input, textarea, select, [role='button'], .weather-days, .weather-hours")) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchEnd(event) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 72 || Math.abs(dx) < Math.abs(dy) * 1.35 || menuOpen) return;
    if (dx < 0 && view === "home-weather") {
      changeView("expenses");
    } else if (dx < 0 && view === "expenses") {
      changeView("calendar");
    } else if (dx < 0 && view === "calendar") {
      changeView("help");
    } else if (dx < 0 && view !== "home-weather" && view !== "expenses" && view !== "calendar" && view !== "help") {
      swipeReturnViewRef.current = view;
      changeView("home-weather");
    } else if (dx > 0 && view === "help") {
      changeView("calendar");
    } else if (dx > 0 && view === "calendar") {
      changeView("expenses");
    } else if (dx > 0 && view === "expenses") {
      changeView("home-weather");
    } else if (dx > 0 && view === "home-weather") {
      changeView(swipeReturnViewRef.current || "assistant");
    }
  }

  function changeTaskScope(nextScope) {
    setTaskScope(nextScope);
    void panel.loadTasks(nextScope);
  }

  async function handleTaskAction(action, task) {
    if (action === "delete" && !window.confirm(`¿Eliminar la tarea “${task.description}”?`)) return;
    setTaskAction(task.id);
    try {
      await taskRequest(task.id, token, action);
      await panel.loadTasks(taskScope);
      showNotice(action === "delete" ? "Tarea eliminada." : "Tarea finalizada.");
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        clearSession("La sesión venció. Ingresá nuevamente el código familiar.");
      } else {
        showNotice(error.message || "No pude actualizar la tarea.");
      }
    } finally {
      setTaskAction("");
    }
  }

  function changeReminderHours(nextHours) {
    setReminderHours(nextHours);
    void panel.loadReminders(nextHours);
  }

  function openConversation(conversationId) {
    setSelectedConversationId(conversationId);
    void panel.loadMessages(conversationId);
  }

  function closeConversation() {
    setSelectedConversationId("");
  }

  async function loadAgendaWeather() {
    const location = await getCurrentLocation();
    if (!location) {
      showNotice("No pude obtener tu ubicación. Revisá los permisos del navegador.");
      return;
    }
    void panel.loadAgenda(location);
  }

  async function loadMembers(event) {
    event?.preventDefault();
    setNotice("");
    try {
      const result = await postJson("/api/mobile/session", { passcode });
      if (result.status !== "member_selection_required" || !Array.isArray(result.members)) {
        throw new Error("No pude cargar los integrantes de la familia.");
      }
      if (result.members.length === 0) {
        throw new Error("No hay integrantes disponibles para seleccionar.");
      }
      setMembers(result.members);
      setSelectedMemberId(result.members[0].id);
      setAuthStep("member");
    } catch (error) {
      showNotice(error instanceof TypeError
        ? "No pude conectarme. Revisá tu conexión."
        : error.message || "No pude validar el código familiar.");
    }
  }

  async function startSession(event) {
    event.preventDefault();
    setNotice("");
    try {
      const result = await postJson("/api/mobile/session", {
        passcode,
        speaker_id: selectedMemberId,
      });
      if (!result.token || !result.member?.id) {
        throw new Error("No pude iniciar la sesión.");
      }
      localStorage.setItem(SESSION_STORAGE_KEY, result.token);
      localStorage.setItem(MEMBER_STORAGE_KEY, JSON.stringify(result.member));
      localStorage.removeItem(CONVERSATION_STORAGE_KEY);
      setToken(result.token);
      setMember(result.member);
      setConversationId("");
      setAuthStep("passcode");
    } catch (error) {
      showNotice(error instanceof TypeError
        ? "No pude conectarme. Revisá tu conexión."
        : error.message || "No pude iniciar la sesión.");
      if (error.status === 401) {
        setAuthStep("passcode");
        setMembers([]);
      }
    }
  }

  async function switchMember() {
    setMenuOpen(false);
    clearSession("", { preservePasscode: true });
    await loadMembers();
  }

  function endSpeech() {
    speechRunRef.current += 1;
    stopGeminiSpeech();
    window.speechSynthesis?.cancel();
    setVoicePending(false);
    setPhase("idle");
    if (!musicDataRef.current) {
      setAnswer("");
    }
  }

  function getSpanishVoice() {
    const voices = window.speechSynthesis.getVoices();
    if (selectedSpeechVoice !== "auto") {
      const selectedVoice = voices.find((voice) => speechVoiceId(voice) === selectedSpeechVoice);
      if (selectedVoice) return selectedVoice;
    }
    const priorities = ["es-ar", "es-mx", "es-us", "es-es"];
    for (const language of priorities) {
      const matches = voices.filter((voice) => voice.lang.toLowerCase() === language);
      if (matches.length) {
        const quality = (voice) => (/natural|neural|enhanced|premium|google/i.test(voice.name) ? 2 : 0)
          + (voice.localService ? 1 : 0);
        return [...matches].sort((a, b) => quality(b) - quality(a))[0];
      }
    }
    const spanishVoices = voices.filter((voice) => voice.lang.toLowerCase().startsWith("es"));
    return spanishVoices.find((voice) => voice.localService) || spanishVoices[0] || null;
  }

  function changeSpeechVoice(voiceId) {
    setSelectedSpeechVoice(voiceId);
    try {
      if (voiceId === "auto") localStorage.removeItem(SPEECH_VOICE_STORAGE_KEY);
      else localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, voiceId);
    } catch {
      showNotice("No pude guardar la voz elegida en este dispositivo.");
    }
  }

  function stopGeminiSpeech() {
    const current = geminiSpeechRef.current;
    current.controller?.abort();
    if (current.audio) {
      current.audio.onended = null;
      current.audio.onerror = null;
      current.audio.pause();
    }
    if (current.url) URL.revokeObjectURL(current.url);
    geminiSpeechRef.current = { controller: null, audio: null, url: null };
  }

  function speakLong(text, spokenText, options) {
    const chunks = splitSpeechText(spokenText, 1200);
    const controller = new AbortController();
    const runId = ++speechRunRef.current;
    const audio = new Audio();
    geminiSpeechRef.current = { controller, audio, url: null };
    setAnswer(text);
    setPhase("speaking");
    setVoicePending(false);
    setVoiceStatus({ voice: "preparando" });
    let index = 0;
    const fetchPart = async (part) => {
      try {
        const response = await fetch(apiUrl("/api/tts"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ text: chunks[part] }),
          signal: controller.signal,
        });
        if (!response.ok || !response.headers.get("content-type")?.includes("audio/")) {
          const detail = await response.json().catch(() => null);
          return { reason: Object.hasOwn(VOICE_REASONS, detail?.reason) ? detail.reason : "unavailable" };
        }
        return { blob: await response.blob() };
      } catch {
        return { reason: "network" };
      }
    };
    let nextPart = fetchPart(0);
    const fallback = (reason) => {
      if (speechRunRef.current !== runId) return;
      const remaining = chunks.slice(index).join(" ");
      stopGeminiSpeech();
      setVoiceStatus({ voice: "dispositivo", reason });
      browserSpeak(remaining || text, { ...options, displayText: text });
    };
    const playPart = async () => {
      if (speechRunRef.current !== runId) return;
      if (index >= chunks.length) {
        stopGeminiSpeech();
        setPhase("idle");
        setVoicePending(false);
        if (!musicDataRef.current) setAnswer("");
        return;
      }
      setVoiceStatus({ voice: "preparando" });
      try {
        const { blob, reason } = await nextPart;
        if (speechRunRef.current !== runId) return;
        if (!blob) { fallback(reason); return; }
        if (index + 1 < chunks.length) nextPart = fetchPart(index + 1);
        const current = geminiSpeechRef.current;
        if (current.url) URL.revokeObjectURL(current.url);
        const url = URL.createObjectURL(blob);
        current.url = url;
        audio.src = url;
        audio.onended = () => { index += 1; void playPart(); };
        audio.onerror = () => fallback("playback");
        try {
          await audio.play();
          setVoicePending(false);
          setVoiceStatus({ voice: "Gemini" });
        } catch (error) {
          if (error.name !== "NotAllowedError") { fallback("playback"); return; }
          setVoicePending(true);
          setVoiceStatus({ voice: "Gemini", waiting: true });
        }
      } catch {
        if (!controller.signal.aborted) fallback("network");
      }
    };
    void playPart();
  }

  function speak(text, options = {}) {
    stopGeminiSpeech();
    window.speechSynthesis?.cancel();
    const runId = ++speechRunRef.current;
    const spokenText = normalizeSpeechText(text);
    if (token && spokenText.length > 1800) {
      speakLong(text, spokenText, options);
      return;
    }
    if (!token || !spokenText) {
      setVoiceStatus({ voice: "dispositivo", reason: spokenText.length > 1800 ? "too_long" : "configuration" });
      browserSpeak(text, options);
      return;
    }
    const controller = new AbortController();
    geminiSpeechRef.current.controller = controller;
    setVoicePending(false);
    setVoiceStatus({ voice: "preparando" });
    setAnswer(text);
    setPhase("speaking");
    const fallback = (reason = "unavailable") => {
      if (speechRunRef.current !== runId) return;
      stopGeminiSpeech();
      setVoiceStatus({ voice: "dispositivo", reason });
      browserSpeak(text, options);
    };
    void (async () => {
      try {
        let blob = lastSpeechAudioRef.current?.text === spokenText ? lastSpeechAudioRef.current.blob : null;
        if (!blob) {
          const response = await fetch(apiUrl("/api/tts"), {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ text: spokenText }),
            signal: controller.signal,
          });
          if (!response.ok || !response.headers.get("content-type")?.includes("audio/")) {
            const detail = await response.json().catch(() => null);
            fallback(Object.hasOwn(VOICE_REASONS, detail?.reason) ? detail.reason : "unavailable");
            return;
          }
          blob = await response.blob();
        }
        if (speechRunRef.current !== runId) return;
        lastSpeechAudioRef.current = { text: spokenText, blob };
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        geminiSpeechRef.current = { controller, audio, url };
        audio.onended = () => {
          if (speechRunRef.current !== runId) return;
          stopGeminiSpeech();
          setPhase("idle");
          if (!musicDataRef.current) setAnswer("");
        };
        audio.onerror = () => fallback("playback");
        try {
          await audio.play();
          setVoicePending(false);
          setVoiceStatus({ voice: "Gemini" });
        } catch (error) {
          if (error.name !== "NotAllowedError") { fallback("playback"); return; }
          setVoicePending(true);
          setVoiceStatus({ voice: "Gemini", waiting: true });
        }
      } catch {
        if (!controller.signal.aborted) fallback("network");
      }
    })();
  }

  function browserSpeak(text, { triggeredByTap = false, displayText = text } = {}) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setPhase("idle");
      showNotice("La voz no está disponible en este dispositivo.");
      return;
    }

    const chunks = splitSpeechText(text, 150);
    window.speechSynthesis.cancel();
    const runId = ++speechRunRef.current;
    setVoicePending(false);
    setAnswer(displayText);
    setPhase("speaking");

    const finishSpeech = () => {
      if (speechRunRef.current !== runId) return;
      setVoicePending(false);
      setPhase("idle");
      if (!musicDataRef.current) setAnswer("");
    };
    const speakChunk = (index, voice) => {
      if (speechRunRef.current !== runId) return;
      if (index >= chunks.length) {
        finishSpeech();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      utterance.lang = voice?.lang || "es-AR";
      utterance.rate = 0.94;
      utterance.pitch = 1.04;
      if (voice) utterance.voice = voice;
      utterance.onend = () => {
        if (index + 1 >= chunks.length) finishSpeech();
        else window.setTimeout(() => speakChunk(index + 1, voice), 140);
      };
      utterance.onerror = (event) => {
        if (speechRunRef.current !== runId) return;
        finishSpeech();
        if (event.error !== "canceled" && event.error !== "interrupted") {
          showNotice("No pude reproducir la respuesta en voz alta.");
        }
      };
      window.speechSynthesis.speak(utterance);
    };

    const voices = window.speechSynthesis.getVoices();
    if (triggeredByTap) {
      const voice = getSpanishVoice();
      chunks.forEach((chunk, index) => {
        const utterance = new SpeechSynthesisUtterance(chunk);
        utterance.lang = voice?.lang || "es-AR";
        utterance.rate = 0.94;
        utterance.pitch = 1.04;
        if (voice) utterance.voice = voice;
        if (index === chunks.length - 1) utterance.onend = finishSpeech;
        utterance.onerror = (event) => {
          if (speechRunRef.current !== runId) return;
          finishSpeech();
          if (event.error !== "canceled" && event.error !== "interrupted") {
            showNotice("No pude reproducir la respuesta en voz alta.");
          }
        };
        window.speechSynthesis.speak(utterance);
      });
      return;
    }
    if (voices.length) {
      speakChunk(0, getSpanishVoice());
      return;
    }

    let voiceLookupFinished = false;
    const startWhenReady = () => {
      if (voiceLookupFinished || speechRunRef.current !== runId) return;
      voiceLookupFinished = true;
      window.speechSynthesis.onvoiceschanged = null;
      speakChunk(0, getSpanishVoice());
    };
    window.speechSynthesis.onvoiceschanged = startWhenReady;
    window.setTimeout(startWhenReady, 900);
  }

  async function submitQuestion(question) {
    const dateParts = buenosAiresDateParts();
    const today = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
    const morningOptionsKey = `${MORNING_OPTIONS_STORAGE_KEY}:${member?.id || "family"}`;
    const shouldOfferMorningOptions = isBuenosAiresMorning()
      && isMorningGreeting(question)
      && localStorage.getItem(morningOptionsKey) !== today;
    if (!shouldOfferMorningOptions) setMorningOptionsVisible(false);
    setPhase("processing");
    setAnswer("");
    setVoicePending(false);
    setMusicData(null);
    setWeatherData(null);
    musicDataRef.current = null;
    const controller = new AbortController();
    const request = { controller, cancelled: false };
    requestControllerRef.current = request;
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const weatherQuestion = isWeatherQuestion(question, Boolean(weatherData));
      const requestBody = { question };
      if (weatherQuestion) {
        if (!hasExplicitWeatherLocation(question)) {
          const currentLocation = await getCurrentLocation();
          if (currentLocation) requestBody.current_location = currentLocation;
        }
      } else if (conversationId) {
        requestBody.conversation_id = conversationId;
      }
      if (!weatherQuestion) {
        const requestId = requestIdForQuestion(question);
        if (requestId) requestBody.request_id = requestId;
      }
      const result = await postJson(weatherQuestion ? "/api/weather" : "/api/chat", requestBody, token, controller.signal);
      if (requestBody.request_id && messageRequestRef.current?.id === requestBody.request_id) {
        messageRequestRef.current = null;
      }
      if (request.cancelled) return;
      if (!weatherQuestion && result.conversation_id) {
        setConversationId(result.conversation_id);
        localStorage.setItem(CONVERSATION_STORAGE_KEY, result.conversation_id);
      }
      const text = (result.answer || result.response || "").trim();
      if (!text) throw new Error("El asistente devolvió una respuesta vacía.");
      setLastAnswer(text);

      if (result.music) {
        setMusicData(result.music);
        musicDataRef.current = result.music;
      }
      if (result.weather) setWeatherData(result.weather);

      if (shouldOfferMorningOptions) {
        localStorage.setItem(morningOptionsKey, today);
        setMorningOptionsVisible(true);
      }

      if (isIos) {
        setAnswer(text);
        setVoicePending(true);
        setPhase("idle");
      } else {
        speak(text);
      }
    } catch (error) {
      if (request.cancelled) return;
      setPhase("idle");
      setAnswer("");
      setVoicePending(false);
      if (error.status === 401 || error.status === 403) {
        clearSession("La sesión venció. Ingresá nuevamente el código familiar.");
      } else if (error.name === "AbortError") {
        showNotice("La consulta tardó demasiado. Intentá de nuevo.");
      } else if (error instanceof TypeError) {
        showNotice("No pude conectarme con el asistente. Revisá tu conexión.");
      } else {
        showNotice(error.message || "No pude conectarme con el asistente.");
      }
    } finally {
      clearTimeout(timeout);
      if (requestControllerRef.current === request) requestControllerRef.current = null;
    }
  }

  async function submitMorningSummary() {
    setPhase("processing");
    setAnswer("");
    setVoicePending(false);
    setMusicData(null);
    setWeatherData(null);
    musicDataRef.current = null;
    const controller = new AbortController();
    const request = { controller, cancelled: false };
    requestControllerRef.current = request;
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const requests = [
      postJson("/api/weather", { question: "¿Cómo está el clima hoy en Saldán?" }, token, controller.signal),
      getJson("/api/expenses?status=pending&limit=200", token, controller.signal),
      getJson("/api/tasks?status=open&limit=100", token, controller.signal),
      postJson("/api/chat", {
        question: "Leé los mails del día",
        ...(conversationId ? { conversation_id: conversationId } : {}),
      }, token, controller.signal),
    ];

    try {
      const [weatherResult, expensesResult, tasksResult, mailResult] = await Promise.allSettled(requests);
      if (request.cancelled) return;
      if (controller.signal.aborted) {
        const timeoutError = new Error("Request timed out");
        timeoutError.name = "AbortError";
        throw timeoutError;
      }
      const unauthorized = [weatherResult, expensesResult, tasksResult, mailResult]
        .find((result) => result.status === "rejected" && [401, 403].includes(result.reason?.status));
      if (unauthorized) {
        clearSession("La sesión venció. Ingresá nuevamente el código familiar.");
        return;
      }
      if (weatherResult.status === "fulfilled" && weatherResult.value.weather) {
        setWeatherData(weatherResult.value.weather);
      }
      if (mailResult.status === "fulfilled" && mailResult.value.conversation_id) {
        setConversationId(mailResult.value.conversation_id);
        localStorage.setItem(CONVERSATION_STORAGE_KEY, mailResult.value.conversation_id);
      }

      const sections = ["Resumen de la mañana."];
      const failures = [];
      if (weatherResult.status === "fulfilled") {
        sections.push(`Clima en Saldán: ${weatherResult.value.answer || "Consulta completada."}`);
      } else failures.push("clima");

      if (expensesResult.status === "fulfilled") {
        const expenses = expensesResult.value.expenses || [];
        const total = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
        const details = expenses.slice(0, 5).map((expense) => `${expense.description || "Gasto"}: ${ARS_FORMAT.format(Number(expense.amount) || 0)}${expense.due_date ? ` (vence ${expense.due_date})` : ""}`);
        if (expenses.length > details.length) details.push(`y ${expenses.length - details.length} más`);
        sections.push(expenses.length
          ? `Pagos pendientes: ${expenses.length} por ${ARS_FORMAT.format(total)}. ${details.join("; ")}.`
          : "Pagos pendientes: no hay gastos pendientes registrados.");
      } else failures.push("pagos pendientes");

      if (tasksResult.status === "fulfilled") {
        const tasks = tasksResult.value.tasks || [];
        const details = tasks.slice(0, 5).map((task) => `${task.description || "Tarea sin título"}${task.assignedToName ? ` (${task.assignedToName})` : ""}${task.dueAt ? `, vence ${task.dueAt.slice(0, 10)}` : ""}`);
        if (tasks.length > details.length) details.push(`y ${tasks.length - details.length} más`);
        sections.push(tasks.length ? `Tareas pendientes: ${details.join("; ")}.` : "Tareas pendientes: no hay tareas abiertas.");
      } else failures.push("tareas");

      if (mailResult.status === "fulfilled") {
        const mailAnswer = (mailResult.value.answer || "No hubo una respuesta de correo.").trim();
        sections.push(`Mails del día: ${mailAnswer.slice(0, 1000)}${mailAnswer.length > 1000 ? "…" : ""}`);
      } else failures.push("mails del día");

      if (failures.length) sections.push(`No pude consultar: ${failures.join(", ")}.`);
      const summary = sections.join("\n\n");
      setLastAnswer(summary);
      if (isIos) {
        setAnswer(summary);
        setVoicePending(true);
        setPhase("idle");
      } else {
        speak(summary);
      }
    } catch (error) {
      if (request.cancelled) return;
      setPhase("idle");
      setAnswer("");
      setVoicePending(false);
      if (error.status === 401 || error.status === 403) {
        clearSession("La sesión venció. Ingresá nuevamente el código familiar.");
      } else if (error.name === "AbortError") {
        showNotice("La consulta tardó demasiado. Intentá de nuevo.");
      } else {
        showNotice(error.message || "No pude completar el resumen de la mañana.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (requestControllerRef.current === request) requestControllerRef.current = null;
    }
  }

  function startFallbackRecognition({ standby = false } = {}) {
    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition) return null;

    if (!standby) {
      setNotice("");
      setTranscript("");
      setLastTextCommand("");
      setLastVoiceCommand("");
      setAnswer("");
      setMusicData(null);
      setWeatherData(null);
      musicDataRef.current = null;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "es-AR";
    recognition.continuous = true;
    recognition.interimResults = true;
    const session = {
      recognition,
      stopRequested: false,
      fallbackMode: false,
      standby,
      finalSegments: new Map(),
      interim: "",
      error: "",
    };
    recognitionRef.current = session;
    recognition.onresult = (event) => {
      session.interim = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) session.finalSegments.set(index, result[0].transcript);
        else session.interim += result[0].transcript;
      }
      const finalText = [...session.finalSegments.entries()]
        .sort(([left], [right]) => left - right)
        .map(([, text]) => text)
        .join(" ");
      setTranscript([finalText, session.interim].filter(Boolean).join(" ").trim());
    };
    recognition.onerror = (event) => {
      if (event.error === "no-speech") return;
      session.error = FRIENDLY_ERRORS[event.error]
        || "Se interrumpió el reconocimiento de voz.";
    };
    recognition.onend = () => {
      if (recognitionRef.current !== session) return;
      if (!session.stopRequested) {
        if (session.error) {
          recognitionRef.current = null;
          if (!standby || recordingRef.current?.fallbackMode) {
            if (!recordingRef.current) setPhase("idle");
          }
          return;
        }
        try {
          session.recognition.start();
        } catch {
          recognitionRef.current = null;
          if (!standby || recordingRef.current?.fallbackMode) {
            if (!recordingRef.current) setPhase("idle");
          }
        }
        return;
      }
      recognitionRef.current = null;
      if (standby && !session.fallbackMode) return;
      const question = [...session.finalSegments.entries()]
        .sort(([left], [right]) => left - right)
        .map(([, text]) => text)
        .join(" ")
        .trim();
      setTranscript("");
      if (!question) {
        setPhase("idle");
        showNotice(session.error || "No llegué a escucharte. Tocá para intentar otra vez.");
        return;
      }
      setLastVoiceCommand(question);
      void submitQuestion(question);
    };
    try {
      recognition.start();
      if (!standby) setPhase("listening");
    } catch {
      recognitionRef.current = null;
      if (!standby) {
        setPhase("idle");
        showNotice("No pude iniciar el micrófono. Revisá sus permisos.");
      }
    }
    return session;
  }

  async function startListening() {
    setNotice("");
    setTranscript("");
    setLastTextCommand("");
    setLastVoiceCommand("");
    setAnswer("");
    setMusicData(null);
    setWeatherData(null);
    musicDataRef.current = null;
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder !== "function") {
      if (startFallbackRecognition()) return;
      showNotice("La grabación no está disponible en este navegador.");
      return;
    }
    const setup = { cancelled: false };
    recordingSetupRef.current = setup;
    setPhase("processing");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (setup.cancelled || recordingSetupRef.current !== setup) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recordingSetupRef.current = null;
      const preferredTypes = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = preferredTypes.find((type) => MediaRecorder.isTypeSupported?.(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const recording = {
        recorder, stream, chunks: [], startedAt: Date.now(), cancelled: false,
        fallbackMode: false, fallbackSession: null,
      };
      recordingRef.current = recording;
      recording.fallbackSession = startFallbackRecognition({ standby: true });
      recorder.ondataavailable = (event) => {
        if (event.data?.size) recording.chunks.push(event.data);
      };
      recorder.onerror = () => {
        if (recordingRef.current !== recording) return;
        recording.cancelled = true;
        recordingRef.current = null;
        stream.getTracks().forEach((track) => track.stop());
        if (recording.fallbackSession && recognitionRef.current === recording.fallbackSession) {
          recording.fallbackSession.fallbackMode = true;
          recording.fallbackSession.stopRequested = true;
          try { recording.fallbackSession.recognition.stop(); } catch { /* Ya terminó. */ }
        } else {
          setPhase("idle");
          showNotice("No pude grabar el audio. Revisá los permisos del micrófono.");
        }
      };
      recorder.onstop = () => { void finishRecording(recording); };
      recorder.start(250);
      setPhase("listening");
      recordingTimerRef.current = window.setTimeout(() => stopListening(), 120_000);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (recordingSetupRef.current === setup) recordingSetupRef.current = null;
      if (setup.cancelled) return;
      if (error.name === "NotAllowedError" || error.name === "SecurityError") {
        showNotice("Necesito permiso para usar el micrófono en esta página segura.");
        setPhase("idle");
        return;
      }
      if (startFallbackRecognition()) return;
      setPhase("idle");
      showNotice("No pude iniciar el micrófono. Revisá sus permisos.");
    }
  }

  async function finishRecording(recording) {
    window.clearTimeout(recordingTimerRef.current);
    recording.stream.getTracks().forEach((track) => track.stop());
    if (recordingRef.current === recording) recordingRef.current = null;
    if (recording.cancelled) return;
    const durationMs = Date.now() - recording.startedAt;
    const mimeType = recording.recorder.mimeType || recording.chunks[0]?.type || "audio/webm";
    const extension = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
    const audio = new Blob(recording.chunks, { type: mimeType });
    if (!audio.size) {
      await useRecognitionFallback(recording, "No se grabó audio.");
      return;
    }
    const controller = new AbortController();
    transcriptionControllerRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort("timeout"), REQUEST_TIMEOUT_MS);
    try {
      const result = await postAudio("/api/transcribe", Object.assign(audio, { name: `recording.${extension}` }), token, durationMs, controller.signal);
      if (recording.cancelled) return;
      const question = result.text?.trim();
      if (!result.success || !question) throw new Error("No pude transcribir el audio.");
      stopFallbackRecognition(recording, false);
      setTranscript("");
      setLastVoiceCommand(question);
      void submitQuestion(question);
    } catch (error) {
      if (recording.cancelled) return;
      if (error.status === 401 || error.status === 403) {
        stopFallbackRecognition(recording, false);
        clearSession("La sesión venció. Ingresá nuevamente el código familiar.");
      } else {
        await useRecognitionFallback(recording, error.name === "AbortError"
          ? "La transcripción tardó demasiado." : (error.message || "No pude transcribir el audio."));
      }
    } finally {
      window.clearTimeout(timeout);
      if (transcriptionControllerRef.current === controller) transcriptionControllerRef.current = null;
    }
  }

  function stopFallbackRecognition(recording, useFallback) {
    const session = recording.fallbackSession;
    if (!session || recognitionRef.current !== session) return;
    session.fallbackMode = useFallback;
    session.stopRequested = true;
    if (!useFallback) {
      recognitionRef.current = null;
      try { session.recognition.abort(); } catch { /* Ya terminó. */ }
    } else {
      try { session.recognition.stop(); } catch { /* Ya terminó. */ }
    }
  }

  async function useRecognitionFallback(recording, reason) {
    const session = recording.fallbackSession;
    if (!session || recognitionRef.current !== session || session.error) {
      stopFallbackRecognition(recording, false);
      setPhase("idle");
      showNotice(`${reason} Podés intentarlo otra vez o escribir la consulta.`);
      return;
    }
    recording.fallbackMode = true;
    session.fallbackMode = true;
    session.stopRequested = true;
    setPhase("processing");
    try { session.recognition.stop(); } catch {
      recognitionRef.current = null;
      setPhase("idle");
      showNotice(`${reason} El reconocimiento alternativo no está disponible.`);
    }
  }

  function stopListening() {
    const recording = recordingRef.current;
    if (recording) {
      setPhase("processing");
      try { recording.recorder.stop(); } catch {
        recording.cancelled = true;
        recording.stream.getTracks().forEach((track) => track.stop());
        recordingRef.current = null;
        void useRecognitionFallback(recording, "No pude finalizar la grabación.");
      }
      return;
    }
    const session = recognitionRef.current;
    if (!session) return;
    // Preservar texto interino que aún no fue confirmado como segmento final
    if (session.interim.trim()) {
      const nextIndex = Math.max(-1, ...session.finalSegments.keys()) + 1;
      session.finalSegments.set(nextIndex, session.interim.trim());
      session.interim = "";
    }
    session.stopRequested = true;
    setPhase("processing");
    try {
      session.recognition.stop();
    } catch {
      session.recognition.abort();
      recognitionRef.current = null;
      setPhase("idle");
      showNotice("No pude finalizar la grabación. Intentá de nuevo.");
    }
  }

  function cancelCurrentAction() {
    window.clearTimeout(recordingTimerRef.current);
    if (recordingSetupRef.current) {
      recordingSetupRef.current.cancelled = true;
      recordingSetupRef.current = null;
    }
    const recording = recordingRef.current;
    if (recording) {
      recording.cancelled = true;
      recordingRef.current = null;
      recording.stream.getTracks().forEach((track) => track.stop());
      if (recording.recorder.state !== "inactive") {
        try { recording.recorder.stop(); } catch { /* Ya se detuvo. */ }
      }
      stopFallbackRecognition(recording, false);
    }
    transcriptionControllerRef.current?.abort("cancelled-by-user");
    transcriptionControllerRef.current = null;
    const session = recognitionRef.current;
    if (session) {
      recognitionRef.current = null;
      session.stopRequested = true;
      try {
        session.recognition.abort();
      } catch {
        // El navegador pudo haber terminado el reconocimiento.
      }
    }

    const request = requestControllerRef.current;
    if (request) {
      request.cancelled = true;
      request.controller.abort("cancelled-by-user");
      if (requestControllerRef.current === request) requestControllerRef.current = null;
    }

    speechRunRef.current += 1;
    stopGeminiSpeech();
    window.speechSynthesis?.cancel();
    setTranscript("");
    setAnswer("");
    setVoicePending(false);
    setMusicData(null);
    setWeatherData(null);
    musicDataRef.current = null;
    setPhase("idle");
    showNotice("Consulta cancelada.");
  }

  function handleMainButton() {
    if (phase === "idle") startListening();
    else if (phase === "listening") {
      if (recognitionRef.current?.stopRequested || requestControllerRef.current) cancelCurrentAction();
      else stopListening();
    }
    else if (phase === "processing") cancelCurrentAction();
    else if (phase === "speaking") endSpeech();
  }

  function playAnswer() {
    if (!answer || !voicePending) return;
    const audio = geminiSpeechRef.current.audio;
    if (audio) {
      void audio.play().then(() => {
        setVoicePending(false);
        setVoiceStatus({ voice: "Gemini" });
      }).catch(() => {
        stopGeminiSpeech();
        setVoiceStatus({ voice: "dispositivo", reason: "playback" });
        browserSpeak(answer, { triggeredByTap: true });
      });
      return;
    }
    speak(answer, { triggeredByTap: true });
  }

  function repeatLastAnswer() {
    if (!lastAnswer) return;
    speak(lastAnswer, { triggeredByTap: true });
  }

  function sendTextCommand(event) {
    event.preventDefault();
    const question = textCommand.trim();
    if (!question || phase !== "idle") return;
    setNotice("");
    setTranscript("");
    setLastTextCommand(question);
    setLastVoiceCommand("");
    setTextCommand("");
    void submitQuestion(question);
  }

  function chooseMorningSuggestion(question) {
    if (phase !== "idle") return;
    setNotice("");
    setTranscript("");
    setLastTextCommand(question);
    setLastVoiceCommand("");
    setTextCommand("");
    setMorningOptionsVisible(false);
    const suggestion = MORNING_SUGGESTIONS.find((item) => item.question === question);
    if (suggestion?.summary) void submitMorningSummary();
    else void submitQuestion(question);
  }

  function buttonLabel() {
    if (phase === "listening") return "Terminar de hablar";
    if (phase === "processing") return "Cancelar consulta";
    if (phase === "speaking") return "Interrumpir respuesta";
    return "Hablar con Robertito";
  }

  if (!hasSession) {
    return (
      <main className="app-shell auth-shell">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">R</span>
            <span>Robertito</span>
          </div>
          {!installed && (
            <button
              type="button"
              className="install-pill-btn"
              onClick={triggerInstall}
              title="Instalar Robert en tu celular"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>Instalar Robert</span>
            </button>
          )}
        </header>
        <section className="auth-card" aria-labelledby="auth-title">
          <p className="eyebrow">ASISTENTE FAMILIAR</p>
          <h1 id="auth-title">
            {authStep === "passcode" ? "Entrá a tu espacio familiar" : "¿Quién está hablando?"}
          </h1>
          <p className="auth-copy">
            {authStep === "passcode"
              ? "Ingresá el código familiar para continuar."
              : "Elegí tu nombre para que Robertito use tu contexto."}
          </p>
          {authStep === "passcode" ? (
            <form className="auth-form" onSubmit={loadMembers}>
              <label htmlFor="family-passcode">Código familiar</label>
              <input
                autoComplete="current-password"
                autoCapitalize="none"
                id="family-passcode"
                onChange={(event) => setPasscode(event.target.value)}
                required
                type="password"
                value={passcode}
              />
              <button className="primary-action" type="submit">Continuar</button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={startSession}>
              <label htmlFor="family-member">Integrante</label>
              <select
                id="family-member"
                onChange={(event) => setSelectedMemberId(event.target.value)}
                value={selectedMemberId}
              >
                {members.map((familyMember) => (
                  <option key={familyMember.id} value={familyMember.id}>
                    {familyMember.name}
                  </option>
                ))}
              </select>
              <button className="primary-action" type="submit">Listo</button>
              <button
                className="text-action"
                onClick={() => setAuthStep("passcode")}
                type="button"
              >
                Volver
              </button>
            </form>
          )}
          {notice && <p className="notice" role="alert">{notice}</p>}
        </section>
        <p className="footer-note">Al backend se envía solo el texto.</p>
        <InstallModal
          isOpen={showModal}
          onClose={() => setShowModal(false)}
          isIos={isIos}
          canInstallNative={canInstallNative}
          onInstallNative={triggerInstall}
        />
      </main>
    );
  }

  const statusText = {
    idle: "Tocá para hablar",
    listening: "Te escucho · tocá al terminar",
    processing: recordingRef.current || transcriptionControllerRef.current
      ? "Transcribiendo… · tocá para cancelar" : "Estoy pensando… · tocá para cancelar",
    speaking: "Te respondo · tocá para interrumpir",
  }[phase];

  return (
    <main
      className={`app-shell home-shell phase-${phase} ${view === "assistant" ? "" : "has-panel-view"}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">R</span>
          <span>Robertito</span>
        </div>
        <div className="topbar-actions">
          <span className="member-name">{member.name}</span>
          <button
            type="button"
            className={`message-bell ${view === "messages" ? "is-active" : ""}`}
            aria-label={familyMessages.unreadCount ? `Mensajes, ${familyMessages.unreadCount} sin leer` : "Mensajes familiares"}
            title="Mensajes familiares"
            onClick={() => changeView("messages")}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
              <path d="M10 20a2 2 0 0 0 4 0" />
            </svg>
            {familyMessages.unreadCount > 0 && <span className="message-bell-count">{familyMessages.unreadCount > 99 ? "99+" : familyMessages.unreadCount}</span>}
          </button>
          <button
            type="button"
            className={`menu-toggle ${menuOpen ? "is-open" : ""}`}
            aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={menuOpen}
            aria-controls="app-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {menuOpen
                ? <path d="m6 6 12 12M18 6 6 18" />
                : <path d="M4 6h16M4 12h16M4 18h16" />}
            </svg>
          </button>
        </div>
      </header>

      {menuOpen && (
        <>
          <button
            type="button"
            className="menu-scrim"
            aria-label="Cerrar menú"
            onClick={() => setMenuOpen(false)}
          />
          <nav id="app-menu" className="app-menu" aria-label="Menú principal">
            <p className="menu-kicker">TU ESPACIO</p>
            <button
              type="button"
              className="menu-item"
              onClick={() => void switchMember()}
            >
              <span className="menu-item-icon" aria-hidden="true">↔</span>
              <span className="menu-item-label">Cambiar integrante</span>
            </button>
            <div className="menu-divider" />
            <label className="voice-setting">
              <span>Voz de respuesta</span>
              <select
                aria-label="Voz de respuesta"
                value={selectedSpeechVoice}
                onChange={(event) => changeSpeechVoice(event.target.value)}
              >
                <option value="auto">Automática (Argentina preferida)</option>
                {speechVoices.map((voice) => (
                  <option key={speechVoiceId(voice)} value={speechVoiceId(voice)}>
                    {voice.name} · {voice.lang}
                  </option>
                ))}
              </select>
            </label>
            <div className="menu-divider" />
            <div className="menu-items">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`menu-item ${view === item.key ? "is-active" : ""}`}
                  aria-current={view === item.key ? "page" : undefined}
                  onClick={() => changeView(item.key)}
                >
                  <span className="menu-item-icon"><NavIcon name={item.key} /></span>
                  <span className="menu-item-label">{item.label}</span>
                  {view === item.key && <span className="menu-current">Actual</span>}
                </button>
              ))}
            </div>
            {!installed && (
              <>
                <div className="menu-divider" />
                <button
                  type="button"
                  className="menu-item menu-install"
                  onClick={() => {
                    setMenuOpen(false);
                    triggerInstall();
                  }}
                >
                  <span className="menu-item-icon" aria-hidden="true">↓</span>
                  <span className="menu-item-label">Instalar app</span>
                </button>
              </>
            )}
          </nav>
        </>
      )}

      {view === "assistant" ? (
        <>
      <section className="assistant-stage" aria-label="Asistente por voz">
        <div className="assistant-copy">
          <p className="eyebrow">ASISTENTE FAMILIAR</p>
          <h1>{phase === "speaking" ? "Acá estoy." : "¿En qué te ayudo?"}</h1>
        </div>
        <div className="voice-orb-wrap">
          {phase === "listening" && (
            <div className="waveform" aria-hidden="true">
              <i /><i /><i /><i /><i />
            </div>
          )}
          <button
            aria-label={buttonLabel()}
            className={`voice-orb ${phase === "listening" ? "is-listening" : ""} ${phase === "processing" ? "is-processing" : ""} ${phase === "speaking" ? "is-speaking" : ""}`}
            onClick={handleMainButton}
            type="button"
          >
            <span className="orb-icon" aria-hidden="true">
              {phase === "listening" ? (
                <span className="stop-icon" />
              ) : phase === "processing" ? (
                <span className="cancel-icon" />
              ) : (
                <svg viewBox="0 0 32 32" focusable="false">
                  <rect x="11" y="4" width="10" height="17" rx="5" />
                  <path d="M7 15v1a9 9 0 0 0 18 0v-1M16 25v4M12 29h8" />
                </svg>
              )}
            </span>
          </button>
        </div>
        <p className="state-label" aria-live="polite">{statusText}</p>
        <form className="text-command-form" onSubmit={sendTextCommand}>
          <label className="sr-only" htmlFor="text-command">Escribir una orden para Robertito</label>
          <input
            id="text-command"
            className="text-command-input"
            type="text"
            value={textCommand}
            onChange={(event) => setTextCommand(event.target.value)}
            placeholder="Escribí una orden…"
            autoComplete="off"
            maxLength={1000}
            disabled={phase !== "idle"}
          />
          <button
            className="text-command-submit"
            type="submit"
            disabled={!textCommand.trim() || phase !== "idle"}
            aria-label="Enviar orden escrita"
            title="Enviar orden"
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 2 11 13" />
              <path d="m22 2-7 20-4-9-9-4Z" />
            </svg>
          </button>
        </form>
        <p className="text-command-hint">También podés hablarle con el micrófono</p>
        {phase === "idle" && !installed && (
          <button
            type="button"
            className="install-hint-btn"
            onClick={triggerInstall}
          >
            <span>📲 ¿Querés usar Robert como app?</span>
            <span className="install-hint-action">Instalar</span>
          </button>
        )}
        {phase === "listening" && transcript && (
          <p className="transcript" aria-live="polite">{transcript}</p>
        )}
        {lastTextCommand && (
          <p className="typed-command" aria-label="Orden enviada">{lastTextCommand}</p>
        )}
        {lastVoiceCommand && (
          <p className="typed-command recognized-command" aria-label="Texto reconocido por voz">
            <span>Escuché:</span> {lastVoiceCommand}
          </p>
        )}
        {(answer || lastAnswer) && (
          <>
            <p className="answer-text" aria-live="polite">{answer || lastAnswer}</p>
            {voicePending ? (
              <button className="answer-speak-btn" type="button" onClick={playAnswer}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                  <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
                </svg>
                Tocar para escuchar
              </button>
            ) : (
              <button className="answer-repeat-btn" type="button" onClick={repeatLastAnswer} aria-label="Repetir la última respuesta de Robert" title="Repetir respuesta">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 11a9 9 0 0 1 15.4-6.4L21 7" />
                  <path d="M21 3v4h-4M21 13a9 9 0 0 1-15.4 6.4L3 17" />
                  <path d="M3 21v-4h4" />
                </svg>
                Repetir respuesta
              </button>
            )}
          </>
        )}
        {voiceStatus && (
          <p className="voice-diagnostic" role="status">
            {voiceStatus.voice === "preparando" ? "Preparando voz Gemini…"
              : voiceStatus.voice === "Gemini" ? `Voz Gemini${voiceStatus.waiting ? " · tocá para escuchar" : ""}`
              : `Voz del dispositivo · ${VOICE_REASONS[voiceStatus.reason] || VOICE_REASONS.unavailable}`}
          </p>
        )}
        {weatherData && <WeatherCard weather={weatherData} />}
        {morningOptionsVisible && phase === "idle" && (
          <section className="morning-options" aria-label="Consultas sugeridas para esta mañana">
            <p className="morning-options-title">¿Qué querés consultar?</p>
            <div className="morning-options-list">
              {MORNING_SUGGESTIONS.map((suggestion) => (
                <button
                  className="morning-option"
                  type="button"
                  key={suggestion.question}
                  onClick={() => chooseMorningSuggestion(suggestion.question)}
                >
                  {suggestion.label}
                </button>
              ))}
            </div>
          </section>
        )}
        {musicData && (
          <MusicActionHandler
            music={musicData}
            onDismiss={() => {
              setMusicData(null);
              musicDataRef.current = null;
            }}
          />
        )}
        {notice && <p className="notice home-notice" role="alert">{notice}</p>}
      </section>
      <footer className="footer-note">
        <span className="privacy-dot" aria-hidden="true" />
        La ubicación solo se envía para consultas del clima
      </footer>
        </>
      ) : (
        <section className="panel-stage">
          {view === "home-weather" && (
            <section className="panel home-weather-panel" aria-label="Clima de casa">
              <div className="panel-head">
                <div className="panel-head-copy">
                  <p className="eyebrow">TU HOGAR</p>
                  <h1 className="panel-title">Clima de casa</h1>
                  <p className="panel-subtitle">Estado actual y pronóstico para Córdoba.</p>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setHomeWeatherRefresh((value) => value + 1)}
                  disabled={homeWeatherLoading}
                  aria-label="Actualizar clima de casa"
                  title="Actualizar"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 7v5h-5M4 17v-5h5" />
                    <path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3" />
                  </svg>
                </button>
              </div>
              {homeWeatherLoading && !homeWeather && <p className="panel-empty">Consultando el clima de casa…</p>}
              {homeWeatherError && <p className="panel-error" role="alert">{homeWeatherError}</p>}
              {homeWeather && <WeatherCard weather={homeWeather} expanded stackedDays />}
              <p className="home-weather-swipe-hint">Deslizá hacia la derecha para volver a Robert.</p>
            </section>
          )}
          {view === "expenses" && <ExpensesView token={token} onUnauthorized={() => clearSession("La sesión venció. Ingresá nuevamente el código familiar.")} />}
          {view === "calendar" && <CalendarView token={token} onUnauthorized={() => clearSession("La sesión venció. Ingresá nuevamente el código familiar.")} />}
          {view === "help" && <HelpView />}
          {view === "autoscan" && <AutoScanView token={token} onUnauthorized={() => clearSession("La sesión venció. Ingresá nuevamente el código familiar.")} />}
          {view === "agenda" && (
            <AgendaView
              agenda={panel.agenda}
              loading={panel.loading}
              error={panel.error}
              onRefresh={() => panel.loadAgenda()}
              onWeather={loadAgendaWeather}
            />
          )}
          {view === "tasks" && (
            <TasksView
              tasks={panel.tasks}
              scope={taskScope}
              onScopeChange={changeTaskScope}
              loading={panel.loading}
              error={panel.error}
              onRefresh={() => panel.loadTasks(taskScope)}
              onTaskAction={handleTaskAction}
              taskAction={taskAction}
            />
          )}
          {view === "reminders" && (
            <RemindersView
              reminders={panel.reminders}
              hours={reminderHours}
              onHoursChange={changeReminderHours}
              loading={panel.loading}
              error={panel.error}
              onRefresh={() => panel.loadReminders(reminderHours)}
            />
          )}
          {view === "history" && (
            <HistoryView
              conversations={panel.conversations}
              messages={panel.messages}
              selectedId={selectedConversationId}
              onSelect={openConversation}
              onBack={closeConversation}
              loading={panel.loading}
              error={panel.error}
              onRefresh={() => panel.loadConversations()}
            />
          )}
          {view === "messages" && (
            <FamilyMessagesView
              messages={familyMessages.messages}
              members={familyMessages.members.length ? familyMessages.members : members}
              member={member}
              unreadCount={familyMessages.unreadCount}
              loading={familyMessages.loading}
              error={familyMessages.error}
              hasMore={familyMessages.hasMore}
              onRefresh={() => familyMessages.load()}
              onLoadMore={() => familyMessages.load({ append: true })}
              onSend={(message) => familyMessages.send(message)}
              onRead={(messageId) => familyMessages.markRead(messageId)}
            />
          )}
        </section>
      )}
      <InstallModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        isIos={isIos}
        canInstallNative={canInstallNative}
        onInstallNative={triggerInstall}
      />
    </main>
  );
}

export default App;
