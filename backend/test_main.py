"""Tests automáticos del backend. Ejecutar desde backend/ con:  uv run pytest"""

import os
import tempfile
from datetime import date, timedelta

# Usamos una base de datos temporal para no tocar reservas.db
os.environ["RESERVAYA_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")

import pytest
from fastapi.testclient import TestClient

import main

client = TestClient(main.app)
TOMORROW = (date.today() + timedelta(days=1)).isoformat()


@pytest.fixture(autouse=True)
def empty_database(tmp_path, monkeypatch):
    """Cada test empieza con una base de datos vacía."""
    monkeypatch.setattr(main, "DB_PATH", tmp_path / "test.db")
    main.create_tables()


def reserve(slots, court="padel", day=TOMORROW, phone="987654321"):
    return client.post("/api/reservas", json={
        "court": court, "date": day, "slots": slots, "name": "Ana Torres", "phone": phone,
    })


def statuses(court="padel", day=TOMORROW):
    response = client.get(f"/api/horarios?court={court}&date={day}")
    return {slot["time"]: slot["status"] for slot in response.json()["slots"]}


def admin_headers():
    response = client.post("/api/login", json={"email": main.ADMIN_EMAIL, "password": main.ADMIN_PASSWORD})
    return {"Authorization": "Bearer " + response.json()["token"]}


def test_all_slots_free_on_a_new_day():
    result = statuses()
    assert len(result) == 14
    assert set(result.values()) == {"disponible"}


def test_reservation_marks_slots_as_taken():
    assert reserve(["08:00-09:00", "09:00-10:00"]).status_code == 201
    result = statuses()
    assert result["08:00-09:00"] == "ocupado"
    assert result["09:00-10:00"] == "ocupado"
    assert result["10:00-11:00"] == "disponible"


def test_double_booking_is_rejected():
    reserve(["10:00-11:00"])
    response = reserve(["10:00-11:00", "11:00-12:00"])
    assert response.status_code == 409
    assert "10:00-11:00" in response.json()["detail"]
    # Nada de la segunda reserva se guardó, ni siquiera el horario libre
    assert statuses()["11:00-12:00"] == "disponible"


def test_same_slot_on_another_court_is_fine():
    reserve(["10:00-11:00"], court="padel")
    assert reserve(["10:00-11:00"], court="futbol5").status_code == 201


@pytest.mark.parametrize("phone", ["12345", "887654321", "98765432a", "9876543210"])
def test_invalid_phone_is_rejected(phone):
    assert reserve(["08:00-09:00"], phone=phone).status_code == 400


def test_past_date_and_invalid_slot_are_rejected():
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    assert reserve(["08:00-09:00"], day=yesterday).status_code == 400
    assert reserve(["07:00-08:00"]).status_code == 400


def test_unknown_court_is_rejected():
    assert client.get(f"/api/horarios?court=tenis&date={TOMORROW}").status_code == 404
    assert reserve(["08:00-09:00"], court="tenis").status_code == 404


def test_admin_endpoints_need_login():
    assert client.get("/api/admin/reservas").status_code == 401
    bad = client.post("/api/login", json={"email": main.ADMIN_EMAIL, "password": "incorrecta"})
    assert bad.status_code == 401


def test_admin_lists_and_cancels_reservations():
    reserve(["18:00-19:00"])
    headers = admin_headers()

    listed = client.get(f"/api/admin/reservas?date={TOMORROW}", headers=headers).json()["reservations"]
    assert len(listed) == 1
    assert listed[0]["slots"] == ["18:00-19:00"]

    assert client.delete(f"/api/admin/reservas/{listed[0]['id']}", headers=headers).status_code == 204
    assert statuses()["18:00-19:00"] == "disponible"
    assert client.delete(f"/api/admin/reservas/{listed[0]['id']}", headers=headers).status_code == 404


def test_logout_invalidates_the_token():
    headers = admin_headers()
    assert client.post("/api/logout", headers=headers).status_code == 204
    assert client.get("/api/admin/reservas", headers=headers).status_code == 401


def test_websocket_announces_new_reservations():
    with client.websocket_connect("/ws/horarios") as websocket:
        reserve(["12:00-13:00"])
        assert websocket.receive_json() == {"type": "horarios", "court": "padel", "date": TOMORROW}
