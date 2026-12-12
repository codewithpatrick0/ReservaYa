let savedDate;
// Fecha elegida en formato "AAAA-MM-DD" (sirve para comparar fechas sin problemas)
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

// Horario de atención: primer turno a las 8:00, último turno empieza a las 21:00
const OPENING_HOUR = 8;
const CLOSING_HOUR = 22;

// window.location.search devuelve el contenido str de la url que hay después de '?'
// URLSearchParams lo vuelve un objeto iterable con métodos especiales
// guardado en variable const params
const params = new URLSearchParams(window.location.search);

// Obtiene valor de court en la url
const court = params.get("court");

// Obtiene valor del objeto courtNames según la clave extraida de .get
const courtName = courtNames[court] || "Cancha de fútbol general";

// Clave de la cancha para guardar reservas ("general" si no vino en la url)
const courtKey = courtNames[court] ? court : "general";

// Lee las reservas guardadas en el navegador (localStorage guarda solo texto, por eso JSON.parse)
// Mientras no haya backend, las reservas viven aquí
function getReservations() {
    const raw = localStorage.getItem("reservas");
    return raw ? JSON.parse(raw) : [];
}

// Devuelve los horarios ya reservados de una cancha en una fecha
function getTakenSlots(key, dateKey) {
    const taken = [];
    const reservations = getReservations();

    for (const reservation of reservations) {
        if (reservation.courtKey === key && reservation.dateKey === dateKey) {
            taken.push(...reservation.slots);
        }
    }
    return taken;
}

// Convierte un número de hora en texto con dos dígitos: 8 -> "08:00"
function formatHour(hour) {
    return String(hour).padStart(2, "0") + ":00";
}

// Fecha de hoy en formato "AAAA-MM-DD" (hora local, no UTC)
function todayKey() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return now.getFullYear() + "-" + month + "-" + day;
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

    // Arma la tabla de horarios para la fecha elegida
    // Un horario está ocupado si ya fue reservado, o si es hoy y la hora ya pasó
    function renderSlots(dateKey) {
        slotsBody.innerHTML = "";

        const takenSlots = getTakenSlots(courtKey, dateKey);
        const isToday = dateKey === todayKey();
        const currentHour = new Date().getHours();

        for (let hour = OPENING_HOUR; hour < CLOSING_HOUR; hour++) {
            const time = formatHour(hour) + "-" + formatHour(hour + 1);
            const isTaken = takenSlots.includes(time);
            const isPast = isToday && hour <= currentHour;
            const available = !isTaken && !isPast;
            const slotId = "h" + hour;

            const row = document.createElement("tr");
            const checkboxCell = document.createElement("td");
            const checkbox = document.createElement("input");
            const timeCell = document.createElement("th");
            const label = document.createElement("label");
            const statusCell = document.createElement("td");

            checkbox.type = "checkbox";
            checkbox.id = slotId;
            checkbox.name = "horario";
            checkbox.value = time;
            checkbox.disabled = !available;

            timeCell.scope = "row";
            label.htmlFor = slotId;
            label.textContent = time.replace("-", " - ");

            statusCell.className = available ? "disponible" : "ocupado";
            if (isTaken) {
                statusCell.textContent = "Ocupado";
            } else if (isPast) {
                statusCell.textContent = "No disponible";
            } else {
                statusCell.textContent = "Disponible";
            }

            checkboxCell.appendChild(checkbox);
            timeCell.appendChild(label);
            row.append(checkboxCell, timeCell, statusCell);
            slotsBody.appendChild(row);
        }

        updateReserveButton();
    }

    // El botón solo se activa si hay fecha elegida Y al menos un horario marcado
    function updateReserveButton() {
        const checked = form.querySelectorAll("input[name='horario']:checked");
        reserveButton.disabled = !savedDateKey || checked.length === 0;
    }

    showTableMessage("Elige una fecha en el calendario para ver los horarios.");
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
            sessionStorage.setItem('courtKey', courtKey)
        }
    });

    // Seleccionar dia (Clickeable)
    const dateInput = document.querySelector("#fecha");

    if (dateInput) {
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

    // "Regresar" vuelve al calendario de la misma cancha (sin ?court= perdía la cancha)
    const savedCourtKey = sessionStorage.getItem('courtKey');
    if (savedCourtKey) {
        document.querySelector('.container-datos footer a').href = 'reservas_fecha.html?court=' + savedCourtKey;
    }

    function showError(text) {
        message.textContent = text;
        message.className = 'mensaje-error';
    }

    dataForm.addEventListener('submit', function (event) {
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

        // Revisamos de nuevo por si alguien reservó el mismo horario mientras tanto
        const takenSlots = getTakenSlots(reservationCourtKey, dateKey);
        const alreadyTaken = slots.filter(slot => takenSlots.includes(slot));

        if (alreadyTaken.length > 0) {
            showError('Estos horarios ya fueron reservados: ' + alreadyTaken.join(', ') + '. Elige otros.');
            return;
        }

        const reservations = getReservations();
        reservations.push({
            courtKey: reservationCourtKey,
            court: sessionStorage.getItem('court'),
            dateKey: dateKey,
            date: sessionStorage.getItem('date'),
            slots: slots,
            name: name,
            phone: phone
        });
        localStorage.setItem('reservas', JSON.stringify(reservations));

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
