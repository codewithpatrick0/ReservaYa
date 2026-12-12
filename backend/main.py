"""Backend de ReservaYa: API de reservas de La Rotonda hecha con FastAPI.

Guarda las reservas en SQLite (un archivo, sin instalar nada) y además
sirve las páginas de la carpeta frontend, así todo funciona desde
http://localhost:8000
"""

import os
import re
import secrets
import sqlite3
from datetime import date, datetime
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# Rutas de los archivos
BASE_DIR = Path(__file__).parent
# La base de datos se puede cambiar con la variable RESERVAYA_DB (los tests usan una aparte)
DB_PATH = Path(os.environ.get("RESERVAYA_DB", BASE_DIR / "reservas.db"))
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

# Datos de acceso del administrador. Se leen de variables de entorno;
# si no existen, se usan estos valores de demostración (cámbialos en producción).
ADMIN_EMAIL = os.environ.get("RESERVAYA_ADMIN_EMAIL", "admin@reservaya.com")
ADMIN_PASSWORD = os.environ.get("RESERVAYA_ADMIN_PASSWORD", "rotonda2026")

# Sesiones de administrador activas. Viven en memoria:
# al reiniciar el servidor hay que volver a iniciar sesión.
admin_tokens = set()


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


class LoginData(BaseModel):
    email: str
    password: str


# ---------- Seguridad del administrador ----------

def same_text(a, b):
    """Compara textos en tiempo constante (evita adivinar la contraseña midiendo tiempos)."""
    return secrets.compare_digest(a.encode(), b.encode())


def require_admin(authorization: str | None = Header(default=None)):
    """Dependencia: solo deja pasar si llega un token válido.

    El navegador lo envía en la cabecera:  Authorization: Bearer <token>
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Inicia sesión como administrador.")
    token = authorization.removeprefix("Bearer ")
    if token not in admin_tokens:
        raise HTTPException(status_code=401, detail="Tu sesión expiró. Inicia sesión de nuevo.")
    return token


# ---------- Tiempo real (WebSocket) ----------

class ConnectionManager:
    """Guarda los navegadores conectados y les avisa cuando cambian los horarios.

    Un WebSocket es una conexión que queda abierta: el servidor puede enviar
    mensajes al navegador sin que este los pida (con fetch solo pregunta el navegador).
    """

    def __init__(self):
        self.connections = set()

    async def connect(self, websocket):
        await websocket.accept()
        self.connections.add(websocket)

    def disconnect(self, websocket):
        self.connections.discard(websocket)

    async def broadcast(self, message):
        # list() hace una copia: así podemos quitar conexiones mientras recorremos
        for websocket in list(self.connections):
            try:
                await websocket.send_json(message)
            except Exception:
                # Ese navegador se desconectó sin avisar
                self.disconnect(websocket)


manager = ConnectionManager()


async def notify_slots_changed(court_key, day):
    """Avisa a todos que los horarios de esa cancha y fecha cambiaron."""
    await manager.broadcast({"type": "horarios", "court": court_key, "date": day})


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
async def create_reservation(reservation: NewReservation):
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

    # Los demás navegadores ven el horario como "Ocupado" al instante
    await notify_slots_changed(reservation.court, day)

    return {
        "id": reservation_id,
        "court": reservation.court,
        "courtName": COURTS[reservation.court],
        "date": day,
        "slots": slots,
        "name": name,
    }


# ---------- Administrador ----------

@app.post("/api/login")
def login(data: LoginData):
    email_ok = same_text(data.email.strip().lower(), ADMIN_EMAIL.lower())
    password_ok = same_text(data.password, ADMIN_PASSWORD)
    if not (email_ok and password_ok):
        raise HTTPException(status_code=401, detail="Correo o contraseña incorrectos.")

    # Token aleatorio imposible de adivinar: es la "llave" de la sesión
    token = secrets.token_urlsafe(32)
    admin_tokens.add(token)
    return {"token": token}


@app.post("/api/logout", status_code=204)
def logout(token: str = Depends(require_admin)):
    admin_tokens.discard(token)


@app.get("/api/admin/reservas")
def list_reservations(
    day: date | None = Query(default=None, alias="date"),
    token: str = Depends(require_admin),
):
    """Reservas de un día (hoy si no se indica). Solo para el administrador.

    Ejemplo: GET /api/admin/reservas?date=2026-12-20
    """
    day = (day or date.today()).isoformat()

    with get_connection() as connection:
        rows = connection.execute(
            """
            SELECT r.id, r.court_key, r.name, r.phone, s.slot
            FROM reservations r
            JOIN reserved_slots s ON s.reservation_id = r.id
            WHERE r.date = ?
            ORDER BY s.slot
            """,
            (day,),
        ).fetchall()

    # Juntamos los horarios de cada reserva: {id: {..., "slots": [...]}}
    reservations = {}
    for row in rows:
        if row["id"] not in reservations:
            reservations[row["id"]] = {
                "id": row["id"],
                "court": row["court_key"],
                "courtName": COURTS.get(row["court_key"], row["court_key"]),
                "name": row["name"],
                "phone": row["phone"],
                "slots": [],
            }
        reservations[row["id"]]["slots"].append(row["slot"])

    # Como las filas venían ordenadas por horario, las reservas quedan
    # ordenadas por su primer turno
    return {"date": day, "reservations": list(reservations.values())}


@app.delete("/api/admin/reservas/{reservation_id}", status_code=204)
async def cancel_reservation(reservation_id: int, token: str = Depends(require_admin)):
    """Cancela una reserva: sus horarios vuelven a quedar libres."""
    connection = get_connection()
    try:
        # Primero averiguamos cancha y fecha, para avisar a quien esté mirando esos horarios
        reservation = connection.execute(
            "SELECT court_key, date FROM reservations WHERE id = ?", (reservation_id,)
        ).fetchone()
        if reservation is None:
            raise HTTPException(status_code=404, detail="La reserva no existe.")

        with connection:
            connection.execute("DELETE FROM reserved_slots WHERE reservation_id = ?", (reservation_id,))
            connection.execute("DELETE FROM reservations WHERE id = ?", (reservation_id,))
    finally:
        connection.close()

    await notify_slots_changed(reservation["court_key"], reservation["date"])


@app.websocket("/ws/horarios")
async def slots_updates(websocket: WebSocket):
    """Los navegadores se conectan aquí para recibir avisos de cambios."""
    await manager.connect(websocket)
    try:
        # No esperamos mensajes del navegador; esto solo mantiene la conexión abierta
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)


# Abrir http://localhost:8000 lleva a la página de inicio
@app.get("/", include_in_schema=False)
def home():
    return RedirectResponse("/inicio.html")


# Sirve los archivos del frontend (html, css, js, imágenes).
# Va al final para que no tape las rutas /api de arriba.
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
