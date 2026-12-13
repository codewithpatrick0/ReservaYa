# Backend de ReservaYa (FastAPI)

API de reservas de La Rotonda. Guarda las reservas en SQLite (`reservas.db`, se crea solo), avisa los cambios por WebSocket y sirve las páginas del frontend.

## Cómo ejecutarlo

Desde la carpeta `backend/`:

```bash
uv run uvicorn main:app --reload   # servidor en http://localhost:8000
uv run pytest                      # tests
```

La documentación interactiva de la API está en http://localhost:8000/docs

## Variables de entorno (opcionales)

| Variable | Para qué | Por defecto |
|---|---|---|
| `RESERVAYA_ADMIN_EMAIL` | Correo del administrador | `admin@reservaya.com` |
| `RESERVAYA_ADMIN_PASSWORD` | Contraseña del administrador | `rotonda2026` |
| `RESERVAYA_DB` | Archivo de la base de datos | `backend/reservas.db` |

## Endpoints

| Método | Ruta | Para qué |
|---|---|---|
| GET | `/api/canchas` | Lista de canchas |
| GET | `/api/horarios?court=padel&date=2026-12-20` | Horarios de una cancha en una fecha: `disponible`, `ocupado` o `pasado` |
| POST | `/api/reservas` | Crea una reserva |
| POST | `/api/login` | Login del administrador; devuelve un token |
| POST | `/api/logout` | Cierra la sesión (requiere token) |
| GET | `/api/admin/reservas?date=2026-12-20` | Reservas de un día; hoy por defecto (requiere token) |
| DELETE | `/api/admin/reservas/{id}` | Cancela una reserva (requiere token) |
| WebSocket | `/ws/horarios` | Avisa cuando se crea o cancela una reserva |

El token va en la cabecera `Authorization: Bearer <token>`.

Ejemplo de JSON para `POST /api/reservas`:

```json
{
  "court": "padel",
  "date": "2026-12-20",
  "slots": ["08:00-09:00", "09:00-10:00"],
  "name": "Ana Torres",
  "phone": "987654321"
}
```

Respuestas: `201` creada, `400` datos inválidos, `401` sin sesión, `404` no existe, `409` horario ya reservado.

Aviso del WebSocket: `{"type": "horarios", "court": "padel", "date": "2026-12-20"}`. Los navegadores que miran esa cancha y fecha vuelven a pedir los horarios.

La tabla `reserved_slots` tiene `UNIQUE (court_key, date, slot)`: la base de datos rechaza dos reservas del mismo horario, aunque lleguen al mismo tiempo.
