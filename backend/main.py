"""Backend de ReservaYa: API de reservas de La Rotonda hecha con FastAPI.

Guarda las reservas en SQLite (un archivo, sin instalar nada) y además
sirve las páginas de la carpeta frontend, así todo funciona desde
http://localhost:8000
"""

import re
import sqlite3
from datetime import date, datetime
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# Rutas de los archivos
BASE_DIR = Path(__file__).parent
DB_PATH = BASE_DIR / "reservas.db"
FRONTEND_DIR = BASE_DIR.parent / "frontend"

# Las mismas canchas que usa el frontend (clave en la url -> nombre)
COURTS = {
    "futbol5": "Cancha fútbol 5",
    "futbol7": "Cancha fútbol 7",
    "futbol11": "Cancha fútbol 11",
    "padel": "Cancha de pádel",
}

# Horario de atención: turnos de 1 hora, de 08:00 a 22:00 (igual que app.js)
OPENING_HOUR = 8
CLOSING_HOUR = 22
VALID_SLOTS = [
    f"{hour:02d}:00-{hour + 1:02d}:00" for hour in range(OPENING_HOUR, CLOSING_HOUR)
]

# Celular peruano: 9 dígitos y empieza con 9
PHONE_PATTERN = re.compile(r"^9\d{8}$")


# ---------- Base de datos ----------

def get_connection():
    connection = sqlite3.connect(DB_PATH)
    # Permite leer cada fila como diccionario: row["name"]
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def create_tables():
    with get_connection() as connection:
        # Una reserva = una persona que reserva una cancha en una fecha
        connection.execute("""
            CREATE TABLE IF NOT EXISTS reservations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                court_key TEXT NOT NULL,
                date TEXT NOT NULL,
                name TEXT NOT NULL,
                phone TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)
        # Cada horario reservado va en su propia fila.
        # UNIQUE hace que la base de datos RECHACE dos reservas del mismo
        # horario en la misma cancha y fecha: así se evita la doble reserva,
        # el problema principal del caso de estudio.
        connection.execute("""
            CREATE TABLE IF NOT EXISTS reserved_slots (
                reservation_id INTEGER NOT NULL REFERENCES reservations(id),
                court_key TEXT NOT NULL,
                date TEXT NOT NULL,
                slot TEXT NOT NULL,
                UNIQUE (court_key, date, slot)
            )
        """)


def get_taken_slots(connection, court_key, day):
    rows = connection.execute(
        "SELECT slot FROM reserved_slots WHERE court_key = ? AND date = ? ORDER BY slot",
        (court_key, day),
    ).fetchall()
    return [row["slot"] for row in rows]


# ---------- Validaciones ----------

def check_court(court_key):
    if court_key not in COURTS:
        raise HTTPException(status_code=404, detail="La cancha no existe.")


def is_past_slot(day, slot):
    """True si el turno ya empezó (por ejemplo, las 08:00 de hoy a las 10:00)."""
    start_hour = int(slot[:2])
    slot_start = datetime(day.year, day.month, day.day, start_hour)
    return slot_start <= datetime.now()


# ---------- Modelos (forma de los datos que llegan en el JSON) ----------

class NewReservation(BaseModel):
    court: str
    date: date  # Pydantic convierte "2026-12-20" en una fecha y rechaza formatos raros
    slots: list[str]
    name: str
    phone: str


# ---------- Aplicación ----------

app = FastAPI(title="ReservaYa API")
create_tables()


@app.get("/api/canchas")
def list_courts():
    return [{"key": key, "name": name} for key, name in COURTS.items()]


@app.get("/api/horarios")
def list_slots(court: str, date: date):
    """Horarios de una cancha en una fecha, cada uno con su estado.

    Ejemplo: GET /api/horarios?court=padel&date=2026-12-20
    """
    check_court(court)

    with get_connection() as connection:
        taken = get_taken_slots(connection, court, date.isoformat())

    slots = []
    for slot in VALID_SLOTS:
        if slot in taken:
            status = "ocupado"
        elif is_past_slot(date, slot):
            status = "pasado"
        else:
            status = "disponible"
        slots.append({"time": slot, "status": status})

    return {"court": court, "date": date.isoformat(), "slots": slots}


@app.post("/api/reservas", status_code=201)
def create_reservation(reservation: NewReservation):
    check_court(reservation.court)

    name = reservation.name.strip()
    phone = reservation.phone.strip()
    # set() quita horarios repetidos, sorted() los ordena
    slots = sorted(set(reservation.slots))

    if len(name) < 3:
        raise HTTPException(status_code=400, detail="Escribe tu nombre completo.")
    if not PHONE_PATTERN.match(phone):
        raise HTTPException(status_code=400, detail="El teléfono debe tener 9 dígitos y empezar con 9.")
    if not slots:
        raise HTTPException(status_code=400, detail="Selecciona al menos un horario.")

    for slot in slots:
        if slot not in VALID_SLOTS:
            raise HTTPException(status_code=400, detail=f"Horario no válido: {slot}")
        if is_past_slot(reservation.date, slot):
            raise HTTPException(status_code=400, detail=f"El horario {slot} ya pasó.")

    day = reservation.date.isoformat()
    connection = get_connection()
    try:
        # "with connection" es una transacción: si algo falla, no se guarda NADA
        # (ni la reserva ni la mitad de sus horarios)
        with connection:
            cursor = connection.execute(
                "INSERT INTO reservations (court_key, date, name, phone, created_at) VALUES (?, ?, ?, ?, ?)",
                (reservation.court, day, name, phone, datetime.now().isoformat(timespec="seconds")),
            )
            reservation_id = cursor.lastrowid
            for slot in slots:
                connection.execute(
                    "INSERT INTO reserved_slots (reservation_id, court_key, date, slot) VALUES (?, ?, ?, ?)",
                    (reservation_id, reservation.court, day, slot),
                )
    except sqlite3.IntegrityError:
        # Choca con el UNIQUE: alguien ya reservó uno de esos horarios
        taken = get_taken_slots(connection, reservation.court, day)
        conflict = [slot for slot in slots if slot in taken]
        raise HTTPException(
            status_code=409,
            detail="Estos horarios ya fueron reservados: " + ", ".join(conflict) + ". Elige otros.",
        )
    finally:
        connection.close()

    return {
        "id": reservation_id,
        "court": reservation.court,
        "courtName": COURTS[reservation.court],
        "date": day,
        "slots": slots,
        "name": name,
    }


# Abrir http://localhost:8000 lleva a la página de inicio
@app.get("/", include_in_schema=False)
def home():
    return RedirectResponse("/inicio.html")


# Sirve los archivos del frontend (html, css, js, imágenes).
# Va al final para que no tape las rutas /api de arriba.
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
