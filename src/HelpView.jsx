const DIRECT_REQUESTS = [
  {
    title: "Consultar Google Calendar",
    phrase: "«¿Qué tengo agendado en diciembre?» o «Decime qué eventos tengo mañana»",
    detail: "Consulta el calendario Google del integrante seleccionado. Para ir a lo seguro, preguntá «¿Qué tengo agendado…?». «Dame la agenda de diciembre» no activa actualmente la ruta de calendario.",
  },
  {
    title: "Crear un evento en Google Calendar",
    phrase: "«Agenda una reunión con Ana el 12 de diciembre a las 10»",
    detail: "Crea un evento. El pedido tiene que empezar con «Agenda» e incluir fecha y hora. «Agendá…» puede no activar la creación.",
  },
  {
    title: "Crear un recordatorio familiar",
    phrase: "«Recordame pagar la luz el viernes»",
    detail: "Registra un aviso familiar en la base de datos. También reconoce «Anotá…» y pedidos recurrentes como «Todos los miércoles…».",
  },
  {
    title: "Crear una tarea en Google Tasks",
    phrase: "«Creá una tarea para llamar al electricista» o «Tengo que terminar el informe el viernes»",
    detail: "Registra una tarea en Google Tasks, si la integración de ese integrante está conectada.",
  },
  {
    title: "Registrar un gasto pendiente",
    phrase: "«Registrá $25.000 de luz como pendiente, vence el 10 de diciembre»",
    detail: "Guarda el movimiento en Gastos con estado pendiente. Incluí el importe.",
  },
  {
    title: "Registrar un gasto pagado",
    phrase: "«Registrá que pagué $25.000 de luz hoy»",
    detail: "Guarda el movimiento en Gastos como pagado.",
  },
  {
    title: "Consultar gastos",
    phrase: "«¿Qué gastos tengo pendientes de pago?» o «¿Cuánto gastamos este mes?»",
    detail: "Resume los movimientos de Gastos. También podés filtrar por período, categoría o estado desde el frame.",
  },
  {
    title: "Leer correos",
    phrase: "«Leé los mails del día» o «Revisá mis correos nuevos»",
    detail: "Busca correos en Gmail del integrante conectado.",
  },
  {
    title: "Buscar un correo",
    phrase: "«Buscá los correos de Ana recibidos esta semana»",
    detail: "Busca mensajes; también podés pedir remitente, fecha, no leídos o adjuntos.",
  },
  {
    title: "Enviar un correo",
    phrase: "«Envía un correo a ana@example.com, asunto Reunión, y decile que llego a las 10»",
    detail: "Envía con una instrucción explícita, destinatario y contenido. También podés pedir un borrador.",
  },
  {
    title: "Mandar un mensaje familiar",
    phrase: "«Mandale a Ana que llego tarde» o «Decile a todos que la cena es a las 8»",
    detail: "Envía un mensaje a un integrante o a toda la familia.",
  },
  {
    title: "Ver mensajes familiares",
    phrase: "«¿Tengo mensajes sin leer?» o «¿Quién leyó el mensaje que mandé?»",
    detail: "Consulta la bandeja familiar, los mensajes sin leer o el estado de lectura.",
  },
  {
    title: "Consultar el clima",
    phrase: "«¿Cómo está el clima hoy en Córdoba?» o «¿Va a llover mañana en Saldán?»",
    detail: "Consulta el tiempo para hoy, otros días, horarios o lugares. Para tu ubicación actual, pedí el clima «acá» y aceptá el permiso de ubicación.",
  },
  {
    title: "Consultar AutoScan",
    phrase: "«¿Qué mostró el último AutoScan?» o «¿Qué códigos de falla aparecen en el último escaneo?»",
    detail: "Responde usando los escaneos guardados. También podés preguntar por mediciones, mantenimiento o combustible.",
  },
  {
    title: "Música",
    phrase: "«Poné música de rock» o «Reproducí Fortunate Son»",
    detail: "Prepara una búsqueda o enlace musical. «Abrí Spotify» abre el proveedor. Robert no confirma que la música ya esté reproduciéndose.",
  },
];

export function HelpView() {
  return (
    <section className="panel help-panel">
      <header className="panel-head">
        <div>
          <p className="eyebrow">PEDIDOS DIRECTOS</p>
          <h1 className="panel-title">Ayuda memoria</h1>
          <p className="panel-subtitle">Frases para pedirle cosas a Robert</p>
        </div>
      </header>
      <ol className="help-request-list">
        {DIRECT_REQUESTS.map((request) => (
          <li key={request.title}>
            <h2>{request.title}</h2>
            <p className="help-request-phrase">{request.phrase}</p>
            <p className="help-request-detail">{request.detail}</p>
          </li>
        ))}
      </ol>
      <p className="home-weather-swipe-hint">Deslizá hacia la derecha para volver al Calendario.</p>
    </section>
  );
}
