// Lógica del administrador: login y panel de reservas.
// Se carga después de app.js, así que puede usar getErrorMessage().

// Fecha de hoy en formato "AAAA-MM-DD" (hora local)
function todayKey() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return now.getFullYear() + "-" + month + "-" + day;
}

// ---------- Login ----------

const loginForm = document.querySelector(".container-login form");

if (loginForm) {
    const loginMessage = document.querySelector("#mensaje-login");
    const loginButton = loginForm.querySelector("input[type='submit']");

    loginForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        loginButton.disabled = true;
        loginMessage.textContent = "";

        try {
            const response = await fetch("/api/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: loginForm.username.value,
                    password: loginForm.password.value
                })
            });

            if (!response.ok) {
                loginMessage.textContent = await getErrorMessage(response);
                loginMessage.className = "mensaje-error";
                loginButton.disabled = false;
                return;
            }

            // Guardamos el token: es lo que demuestra que iniciamos sesión
            const data = await response.json();
            sessionStorage.setItem("adminToken", data.token);
            window.location.href = "panel_admin.html";
        } catch (error) {
            loginMessage.textContent = "No se pudo conectar con el servidor.";
            loginMessage.className = "mensaje-error";
            loginButton.disabled = false;
        }
    });
}

// ---------- Panel de administrador ----------

const adminPanel = document.querySelector(".panel-admin");

if (adminPanel) {
    const adminToken = sessionStorage.getItem("adminToken");

    // Sin token no se puede ver el panel: de vuelta al login
    if (!adminToken) {
        window.location.replace("login.html");
    }

    const adminDate = document.querySelector("#fecha-admin");
    const adminForm = document.querySelector(".panel-admin form");
    const reservationsContainer = document.querySelector(".container-reservas");
    const adminMessage = document.querySelector("#mensaje-admin");

    // fetch que agrega el token. Si el servidor responde 401 (sesión vencida), vuelve al login.
    async function adminFetch(url, options = {}) {
        options.headers = { Authorization: "Bearer " + adminToken };
        const response = await fetch(url, options);
        if (response.status === 401) {
            sessionStorage.removeItem("adminToken");
            window.location.replace("login.html");
        }
        return response;
    }

    // Crea una celda <td> con texto
    function cell(text) {
        const td = document.createElement("td");
        td.textContent = text;
        return td;
    }

    function showReservations(reservations) {
        reservationsContainer.innerHTML = "";

        if (reservations.length === 0) {
            const empty = document.createElement("p");
            empty.textContent = "No hay reservas para este día.";
            reservationsContainer.appendChild(empty);
            return;
        }

        const table = document.createElement("table");
        table.className = "tabla-reservas";
        table.innerHTML = "<thead><tr><th scope='col'>Horario</th><th scope='col'>Cancha</th>" +
            "<th scope='col'>Cliente</th><th scope='col'>Teléfono</th><th scope='col'>Acción</th></tr></thead>";
        const body = document.createElement("tbody");

        for (const reservation of reservations) {
            const row = document.createElement("tr");
            const actionCell = document.createElement("td");
            const cancelButton = document.createElement("button");

            cancelButton.type = "button";
            cancelButton.className = "boton-cancelar";
            cancelButton.textContent = "Cancelar";
            cancelButton.addEventListener("click", function () {
                cancelReservation(reservation);
            });
            actionCell.appendChild(cancelButton);

            row.append(
                cell(reservation.slots.join(", ")),
                cell(reservation.courtName),
                cell(reservation.name),
                cell(reservation.phone),
                actionCell
            );
            body.appendChild(row);
        }

        table.appendChild(body);
        reservationsContainer.appendChild(table);
    }

    // isLiveUpdate = true cuando la llamada viene de un aviso en tiempo real
    async function loadReservations(isLiveUpdate = false) {
        if (!isLiveUpdate) {
            adminMessage.textContent = "";
            reservationsContainer.textContent = "Cargando reservas...";
        }

        try {
            const response = await adminFetch("/api/admin/reservas?date=" + adminDate.value);
            if (!response.ok) {
                reservationsContainer.textContent = await getErrorMessage(response);
                return;
            }
            const data = await response.json();
            showReservations(data.reservations);
        } catch (error) {
            reservationsContainer.textContent = "No se pudo conectar con el servidor.";
        }
    }

    async function cancelReservation(reservation) {
        // confirm() muestra una ventana con Aceptar / Cancelar
        const sure = confirm("¿Cancelar la reserva de " + reservation.name + " (" + reservation.slots.join(", ") + ")?");
        if (!sure) {
            return;
        }

        try {
            const response = await adminFetch("/api/admin/reservas/" + reservation.id, { method: "DELETE" });
            if (!response.ok) {
                adminMessage.textContent = await getErrorMessage(response);
                adminMessage.className = "mensaje-error";
                return;
            }
        } catch (error) {
            adminMessage.textContent = "No se pudo conectar con el servidor.";
            adminMessage.className = "mensaje-error";
            return;
        }

        await loadReservations();
        adminMessage.textContent = "Reserva cancelada.";
        adminMessage.className = "mensaje-exito";
    }

    // Cerrar sesión: avisamos al servidor y borramos el token
    document.querySelector("#cerrar-sesion").addEventListener("click", async function (event) {
        event.preventDefault();
        try {
            await adminFetch("/api/logout", { method: "POST" });
        } catch (error) {
            // Aunque el servidor no responda, cerramos la sesión en este navegador
        }
        sessionStorage.removeItem("adminToken");
        window.location.href = "login.html";
    });

    adminForm.addEventListener("submit", function (event) {
        event.preventDefault();
        loadReservations();
    });

    // Al abrir el panel se muestran las reservas de hoy
    if (adminToken) {
        adminDate.value = todayKey();
        loadReservations();

        // Si entra o se cancela una reserva del día que estamos viendo, la tabla se actualiza sola
        listenForUpdates(function (update) {
            if (update.date === adminDate.value) {
                loadReservations(true);
            }
        });
    }
}
