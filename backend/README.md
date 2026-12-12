# Backend de ReservaYa (FastAPI)

API de reservas de La Rotonda. Guarda las reservas en SQLite (`reservas.db`, se crea solo) y sirve las páginas del frontend.

## Cómo ejecutarlo

Necesitas [uv](https://docs.astral.sh/uv/). Desde la carpeta `backend/`:

```bash
uv run uvicorn main:app --reload
```

Luego abre http://localhost:8000. La documentación interactiva de la API está en http://localhost:8000/docs

## Endpoints

| Método | Ruta | Para qué |
|---|---|---|
| GET | `/api/canchas` | Lista de canchas |
| GET | `/api/horarios?court=padel&date=2026-12-20` | Horarios de una cancha en una fecha, con su estado (`disponible`, `ocupado`, `pasado`) |
| POST | `/api/reservas` | Crea una reserva |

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

Respuestas: `201` creada, `400` datos inválidos, `404` cancha inexistente, `409` horario ya reservado.

La tabla `reserved_slots` tiene `UNIQUE (court_key, date, slot)`: la base de datos rechaza dos reservas del mismo horario, aunque lleguen al mismo tiempo.
