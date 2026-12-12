# ReservaYa

Sistema de reservas **en tiempo real** para las canchas de La Rotonda (fútbol 5, fútbol 7, fútbol 11 y pádel).

El cliente elige cancha, fecha y horario, y reserva sin llamar ni escribir por WhatsApp. Todas las reservas quedan en un solo registro, así que nadie puede reservar un horario ya tomado. El administrador ve y cancela las reservas del día.

Proyecto del curso Programación Web, Universidad Tecnológica del Perú.

## Funciones

**Cliente**
- Lista de canchas con precio.
- Calendario (no deja elegir días pasados) y tabla de horarios de 08:00 a 22:00.
- Los horarios ocupados y las horas que ya pasaron no se pueden elegir.
- Formulario con validación de nombre y celular (9 dígitos, empieza con 9).
- **Tiempo real**: si otra persona reserva mientras miras, la tabla se actualiza sola.

**Administrador**
- Login con correo y contraseña.
- Reservas de cualquier día: horario, cancha, cliente y teléfono.
- Cancelar reservas (el horario vuelve a quedar libre para todos al instante).

## Tecnologías

| Parte | Tecnología |
|---|---|
| Frontend | HTML, CSS, JavaScript, [flatpickr](https://flatpickr.js.org/) (calendario) |
| Backend | Python, [FastAPI](https://fastapi.tiangolo.com/), Uvicorn |
| Base de datos | SQLite |
| Tiempo real | WebSockets (FastAPI) |
| Tests | pytest |

## Cómo ejecutarlo

Necesitas [uv](https://docs.astral.sh/uv/) (instala Python y las dependencias solo).

```bash
cd backend
uv run uvicorn main:app --reload
```

Abre **http://localhost:8000**.

> Abre las páginas desde http://localhost:8000, no con doble clic en el archivo HTML: sin el servidor no se pueden cargar los horarios ni guardar reservas.

**Administrador (demo):** `admin@reservaya.com` / `rotonda2026`. Para cambiarlos, define las variables de entorno `RESERVAYA_ADMIN_EMAIL` y `RESERVAYA_ADMIN_PASSWORD` antes de iniciar el servidor.

**Probar el tiempo real:** abre la misma cancha y fecha en dos ventanas y reserva en una de ellas.

## Tests

```bash
cd backend
uv run pytest
```

## Estructura

```
frontend/
  inicio.html            elegir cliente o administrador
  cliente.html           bienvenida del cliente
  reservas_canchas.html  lista de canchas
  reservas_fecha.html    calendario y horarios
  datos_reserva.html     datos del cliente y confirmación
  login.html             acceso del administrador
  panel_admin.html       reservas del día
  app.js                 lógica del cliente y conexión en tiempo real
  admin.js               lógica del administrador
  styles.css
backend/
  main.py                API, base de datos y WebSocket
  test_main.py           tests automáticos
```

Detalle de la API: [backend/README.md](backend/README.md), o http://localhost:8000/docs con el servidor encendido.
