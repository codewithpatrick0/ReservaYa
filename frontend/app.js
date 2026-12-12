let savedDate;
// Fecha elegida en formato "AAAA-MM-DD" (el mismo formato que espera el backend)
let savedDateKey;
let savedSlots = [];
//Const en js es una variable constante
// Contiene un objeto, {Clave: "valor"}
const courtNames = {
    futbol5: "Cancha fútbol 5",
    futbol7: "Cancha fútbol 7",
    futbol11: "Cancha fútbol 11",
    padel: "Cancha de pádel"
};

// Texto que se muestra en la tabla según el estado que manda el backend
const statusLabels = {
    disponible: "Disponible",
    ocupado: "Ocupado",
    pasado: "No disponible"
};

// window.location.search devuelve el contenido str de la url que hay después de '?'
// URLSearchParams lo vuelve un objeto iterable con métodos especiales
// guardado en variable const params
const params = new URLSearchParams(window.location.search);

// Obtiene valor de court en la url
const court = params.get("court");

// Obtiene valor del objeto courtNames según la clave extraida de .get
const courtName = courtNames[court] || "Cancha no válida";

// El backend responde los errores como {"detail": "mensaje"}.
// Si detail no es texto (por ejemplo, un error de formato), usamos un mensaje general.
async function getErrorMessage(response) {
    try {
        const data = await response.json();
        if (typeof data.detail === "string") {
            return data.detail;
        }
    } catch (error) {
        // La respuesta no era JSON: usamos el mensaje general de abajo
    }
    return "Algo salió mal. Inténtalo de nuevo.";
}

// Tiempo real: abre un WebSocket con el servidor y llama a onUpdate cada vez
// que alguien reserva o se cancela una reserva.
// Si la conexión se corta (por ejemplo, se reinicia el servidor), reintenta a los 3 segundos.
function listenForUpdates(onUpdate) {
    // ws:// es como http:// pero para WebSockets (wss:// si la página usa https)
    const protocol = window.location.protocol === "https:" ? "wss://" : "ws://";
    const socket = new WebSocket(protocol + window.location.host + "/ws/horarios");

    socket.addEventListener("message", function (event) {
        onUpdate(JSON.parse(event.data));
    });

    socket.addEventListener("close", function () {
        setTimeout(function () {
            listenForUpdates(onUpdate);
        }, 3000);
    });
}

// Busca sección de html 'slots' y caption dentro de él, lo extrae para trabajrlo en js
const caption = document.querySelector(".horarios caption");

if (caption) {
    caption.textContent = "Horarios disponibles — " + courtName;
}

const form = document.querySelector(".horarios form");

if (form) {
    const slotsBody = form.querySelector("tbody");
    const reserveButton = form.querySelector("button[type='submit']");
    const slotsNotice = document.querySelector("#aviso-horarios");

    // Muestra una sola fila con un mensaje (por ejemplo, antes de elegir fecha)
    function showTableMessage(text) {
        slotsBody.innerHTML = "";
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 3;
        cell.textContent = text;
        row.appendChild(cell);
        slotsBody.appendChild(row);
    }

    // Pide al backend los horarios de la cancha en la fecha elegida y arma la tabla.
    // async/await: esperamos la respuesta del servidor sin congelar la página.
    // isLiveUpdate = true cuando la llamada viene de un aviso en tiempo real:
    // no mostramos "Cargando..." y mantenemos lo que el usuario ya había marcado.
    async function renderSlots(dateKey, isLiveUpdate = false) {
        // Horarios que el usuario tenía marcados antes de actualizar
        const previouslyChecked = Array.from(
            form.querySelectorAll("input[name='horario']:checked"),
            c => c.value
        );

        if (!isLiveUpdate) {
            slotsNotice.textContent = "";
            showTableMessage("Cargando horarios...");
            updateReserveButton();
        }

        let data;
        try {
            const response = await fetch("/api/horarios?court=" + court + "&date=" + dateKey);
            if (!response.ok) {
                showTableMessage(await getErrorMessage(response));
                return;
            }
            data = await response.json();
        } catch (error) {
            // fetch falla si el servidor está apagado
            showTableMessage("No se pudo conectar con el servidor.");
            return;
        }

        // Si mientras cargaba se eligió otra fecha, ignoramos esta respuesta vieja
        if (dateKey !== savedDateKey) {
            return;
        }

        slotsBody.innerHTML = "";
        const lostSlots = [];

        for (const slot of data.slots) {
            const available = slot.status === "disponible";
            const slotId = "h" + slot.time.slice(0, 2);

            const row = document.createElement("tr");
            const checkboxCell = document.createElement("td");
            const checkbox = document.createElement("input");
            const timeCell = document.createElement("th");
            const label = document.createElement("label");
            const statusCell = document.createElement("td");

            checkbox.type = "checkbox";
            checkbox.id = slotId;
            checkbox.name = "horario";
            checkbox.value = slot.time;
            checkbox.disabled = !available;

            if (previouslyChecked.includes(slot.time)) {
                if (available) {
                    checkbox.checked = true;
                } else {
                    // Lo tenía marcado, pero otra persona lo acaba de reservar
                    lostSlots.push(slot.time);
                }
            }

            timeCell.scope = "row";
            label.htmlFor = slotId;
            label.textContent = slot.time.replace("-", " - ");

            statusCell.className = available ? "disponible" : "ocupado";
            statusCell.textContent = statusLabels[slot.status];

            checkboxCell.appendChild(checkbox);
            timeCell.appendChild(label);
            row.append(checkboxCell, timeCell, statusCell);
            slotsBody.appendChild(row);
        }

        if (lostSlots.length > 0) {
            slotsNotice.textContent = "Otra persona acaba de reservar: " + lostSlots.join(", ") + ". Elige otro horario.";
        }

        updateReserveButton();
    }

    // Cuando alguien reserva o cancela en esta cancha y fecha, la tabla se actualiza sola
    if (courtNames[court]) {
        listenForUpdates(function (update) {
            if (update.court === court && update.date === savedDateKey) {
                renderSlots(savedDateKey, true);
            }
        });
    }

    // El botón solo se activa si hay fecha elegida Y al menos un horario marcado
    function updateReserveButton() {
        const checked = form.querySelectorAll("input[name='horario']:checked");
        reserveButton.disabled = !savedDateKey || checked.length === 0;
    }

    if (courtNames[court]) {
        showTableMessage("Elige una fecha en el calendario para ver los horarios.");
    } else {
        showTableMessage("Elige una cancha desde la lista de canchas.");
    }
    updateReserveButton();
    form.addEventListener("change", updateReserveButton);

    // Cuando se da a submit (en HTML -> Reservar) se ejecuta la logica de abajo
    form.addEventListener("submit", function (event) {

        // Guarda en la variable checked el o los input seleccionados y marcados
        const checked = form.querySelectorAll("input[name='horario']:checked");
        savedSlots = Array.from(checked, c => c.value)

        // Sin fecha no se puede reservar
        if (!savedDateKey) {
            event.preventDefault();
            alert("Selecciona una fecha.");
        //Si no se marcó lanza una alerta de seleccionar horario
        } else if (checked.length === 0) {
            // Evita que se recargue la página en el evento
            event.preventDefault();
            alert("Selecciona al menos un horario.");
        } else {
            sessionStorage.setItem('slots', JSON.stringify(savedSlots))
            sessionStorage.setItem('court', courtName)
            sessionStorage.setItem('courtKey', court)
        }
    });

    // Seleccionar dia (Clickeable)
    const dateInput = document.querySelector("#fecha");

    if (dateInput && courtNames[court]) {
        const scheduleHeading = document.querySelector(".horarios h3");

        flatpickr(dateInput, {
            inline: true,
            locale: "es",
            minDate: "today",
            // dateStr llega en formato "AAAA-MM-DD"
            onChange: function (selectedDates, dateStr) {
                savedDateKey = dateStr;
                savedDate = selectedDates[0].toLocaleDateString("es-PE", {
                    day: "numeric",
                    month: "long",
                    year: "numeric"
                });
                sessionStorage.setItem("date", savedDate);
                sessionStorage.setItem("dateKey", savedDateKey);
                scheduleHeading.textContent = "Horarios — " + savedDate;
                renderSlots(savedDateKey);
            }
        });
    }
}

const summaryContainer  = document.querySelector('.container-datos div');

if (summaryContainer) {
    const courtSubtitle = document.createElement('h3');
    const dateParagraph = document.createElement('p');
    const slotsParagraph = document.createElement('p');

    courtSubtitle.textContent = sessionStorage.getItem('court') || 'Cancha no seleccionada';
    dateParagraph.textContent = 'Fecha: ' + (sessionStorage.getItem('date') || 'Sin fecha');
    const rawSlots = sessionStorage.getItem('slots');

    // Vuelve a convertirlo en lista
    const slots = rawSlots ? JSON.parse(rawSlots) : [];

    // Se agrega el texto formateado a la variable slotsParagraph
    slotsParagraph.textContent = 'Horario: ' + (slots.length > 0 ? slots.join(', ') : 'Sin horarios');    

    summaryContainer.appendChild(courtSubtitle);
    summaryContainer.appendChild(dateParagraph);
    summaryContainer.appendChild(slotsParagraph);

}

// Formulario de datos del cliente (Confirmar reserva)
const dataForm = document.querySelector('.container-datos form');

if (dataForm) {
    const message = document.querySelector('#mensaje-form');
    const confirmButton = dataForm.querySelector("input[type='submit']");

    // "Regresar" vuelve al calendario de la misma cancha (sin ?court= perdía la cancha)
    const savedCourtKey = sessionStorage.getItem('courtKey');
    if (savedCourtKey) {
        document.querySelector('.container-datos footer a').href = 'reservas_fecha.html?court=' + savedCourtKey;
    }

    function showError(text) {
        message.textContent = text;
        message.className = 'mensaje-error';
    }

    dataForm.addEventListener('submit', async function (event) {
        // No dejamos que el formulario recargue la página: lo manejamos con JS
        event.preventDefault();

        const name = dataForm.nombre.value.trim();
        const phone = dataForm.telefono.value.trim();

        const reservationCourtKey = sessionStorage.getItem('courtKey');
        const dateKey = sessionStorage.getItem('dateKey');
        const rawSlots = sessionStorage.getItem('slots');
        const slots = rawSlots ? JSON.parse(rawSlots) : [];

        // Si se entra directo a esta página, no hay cancha, fecha ni horario
        if (!reservationCourtKey || !dateKey || slots.length === 0) {
            showError('Falta elegir cancha, fecha u horario. Vuelve atrás y completa la reserva.');
            return;
        }

        // Revisamos antes de enviar para avisar rápido.
        // El backend vuelve a revisar todo: nunca hay que confiar solo en el navegador.
        if (name.length < 3) {
            showError('Escribe tu nombre completo.');
            return;
        }

        // Celular peruano: 9 dígitos y empieza con 9
        // ^ = inicio, \d{8} = 8 dígitos más, $ = fin
        if (!/^9\d{8}$/.test(phone)) {
            showError('El teléfono debe tener 9 dígitos y empezar con 9.');
            return;
        }

        // Desactivamos el botón para que no se envíe dos veces con doble clic
        confirmButton.disabled = true;
        message.textContent = 'Enviando reserva...';
        message.className = '';

        let response;
        try {
            // POST = enviar datos nuevos. El cuerpo va en JSON.
            response = await fetch('/api/reservas', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    court: reservationCourtKey,
                    date: dateKey,
                    slots: slots,
                    name: name,
                    phone: phone
                })
            });
        } catch (error) {
            confirmButton.disabled = false;
            showError('No se pudo conectar con el servidor. Inténtalo de nuevo.');
            return;
        }

        // 409 = alguien reservó ese horario antes; 400 = datos inválidos
        if (!response.ok) {
            confirmButton.disabled = false;
            showError(await getErrorMessage(response));
            return;
        }

        // La reserva ya se guardó: borramos los horarios para no reservarlos dos veces
        sessionStorage.removeItem('slots');

        // Cambiamos el formulario por un mensaje de confirmación
        const title = document.querySelector('.container-datos > h3');
        title.textContent = '¡Reserva confirmada!';
        dataForm.remove();
        message.textContent = 'Gracias, ' + name + '. Te esperamos en La Rotonda.';
        message.className = 'mensaje-exito';

        const backLink = document.querySelector('.container-datos footer a');
        backLink.textContent = 'Volver al inicio';
        backLink.href = 'inicio.html';
    });
}
