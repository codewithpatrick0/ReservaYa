# ReservaYa

Sistema de reservas de canchas para La Rotonda: el cliente elige cancha, fecha y horario, y la reserva queda registrada en un solo lugar, sin dobles reservas.

- `frontend/`: páginas en HTML, CSS y JavaScript
- `backend/`: API en Python con FastAPI y SQLite (ver [backend/README.md](backend/README.md))

## Cómo ejecutarlo

Necesitas [uv](https://docs.astral.sh/uv/).

```bash
cd backend
uv run uvicorn main:app --reload
```

Abre **http://localhost:8000**. El servidor muestra las páginas y guarda las reservas.

> Abre las páginas desde http://localhost:8000, no con doble clic en el archivo HTML: sin el servidor no se pueden cargar los horarios ni guardar reservas.
