const state = {
    services: [],
    selected: new Set(),
};

const elements = {
    body: document.querySelector("#services-body"),
    search: document.querySelector("#search"),
    statusFilter: document.querySelector("#status-filter"),
    loading: document.querySelector("#loading"),
    error: document.querySelector("#error"),
    empty: document.querySelector("#empty"),
    selectAll: document.querySelector("#select-all"),
    selectionCount: document.querySelector("#selection-count"),
    bulkStatus: document.querySelector("#bulk-status"),
    bulkDate: document.querySelector("#bulk-date"),
    bulkSubmit: document.querySelector("#bulk-submit"),
    dialog: document.querySelector("#edit-dialog"),
    editForm: document.querySelector("#edit-form"),
    editServiceId: document.querySelector("#edit-service-id"),
    editField: document.querySelector("#edit-field"),
    editStatusField: document.querySelector("#edit-status-field"),
    editDateField: document.querySelector("#edit-date-field"),
    editStatus: document.querySelector("#edit-status"),
    editDate: document.querySelector("#edit-date"),
    dialogTitle: document.querySelector("#dialog-title"),
    drawer: document.querySelector("#changelog-panel"),
    backdrop: document.querySelector("#drawer-backdrop"),
    changelogList: document.querySelector("#changelog-list"),
};

function escapeHtml(value) {
    const node = document.createElement("div");
    node.textContent = value ?? "";
    return node.innerHTML;
}

function formatDate(value) {
    if (!value) return "—";
    return new Intl.DateTimeFormat("ru-RU").format(new Date(`${value}T00:00:00`));
}

function formatTimestamp(value) {
    return new Intl.DateTimeFormat("ru-RU", {
        dateStyle: "short",
        timeStyle: "short",
    }).format(new Date(value));
}

function statusClass(status) {
    return `status-${status.replaceAll(" ", "-")}`;
}

async function request(url, options = {}) {
    const response = await fetch(url, {
        headers: { "Content-Type": "application/json" },
        ...options,
    });
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || `Ошибка запроса: ${response.status}`);
    }
    return response.json();
}

function render() {
    elements.body.innerHTML = state.services.map((service) => `
        <tr>
            <td class="check-column">
                <input class="row-checkbox" type="checkbox" data-id="${service.id}" ${state.selected.has(service.id) ? "checked" : ""} aria-label="Выбрать ${escapeHtml(service.name)}">
            </td>
            <td>${escapeHtml(service.production_name)}</td>
            <td><strong>${escapeHtml(service.name)}</strong></td>
            <td>
                <button class="editable status ${statusClass(service.status)}" data-id="${service.id}" data-field="status" type="button">${escapeHtml(service.status)}</button>
            </td>
            <td><button class="editable" data-id="${service.id}" data-field="target_date" type="button">${formatDate(service.target_date)}</button></td>
            <td>${escapeHtml(service.owner || "—")}</td>
            <td>${formatTimestamp(service.updated_at)}</td>
        </tr>
    `).join("");

    elements.empty.hidden = state.services.length !== 0;
    elements.selectAll.checked = state.services.length > 0 && state.services.every((item) => state.selected.has(item.id));
    elements.selectionCount.textContent = `Выбрано: ${state.selected.size}`;
}

async function loadServices() {
    elements.loading.hidden = false;
    elements.error.hidden = true;
    try {
        const parameters = new URLSearchParams();
        if (elements.statusFilter.value) parameters.set("status", elements.statusFilter.value);
        if (elements.search.value.trim()) parameters.set("search", elements.search.value.trim());
        state.services = await request(`/api/services?${parameters}`);
        state.selected = new Set([...state.selected].filter((id) => state.services.some((item) => item.id === id)));
        render();
    } catch (error) {
        elements.error.textContent = error.message;
        elements.error.hidden = false;
    } finally {
        elements.loading.hidden = true;
    }
}

function openEditDialog(serviceId, field) {
    const service = state.services.find((item) => item.id === serviceId);
    if (!service) return;

    elements.editServiceId.value = String(serviceId);
    elements.editField.value = field;
    elements.dialogTitle.textContent = field === "status" ? "Изменить статус" : "Изменить дату";
    elements.editStatusField.hidden = field !== "status";
    elements.editDateField.hidden = field !== "target_date";
    elements.editStatus.value = service.status;
    elements.editDate.value = service.target_date || "";
    elements.dialog.showModal();
}

async function saveCell(event) {
    event.preventDefault();
    const serviceId = Number(elements.editServiceId.value);
    const field = elements.editField.value;
    const payload = field === "status"
        ? { status: elements.editStatus.value }
        : { target_date: elements.editDate.value || null };

    try {
        await request(`/api/services/${serviceId}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
        });
        elements.dialog.close();
        await loadServices();
    } catch (error) {
        alert(error.message);
    }
}

async function bulkUpdate() {
    if (state.selected.size === 0) {
        alert("Выберите хотя бы одну строку");
        return;
    }
    if (!elements.bulkStatus.value && !elements.bulkDate.value) {
        alert("Выберите статус или дату для изменения");
        return;
    }

    const payload = {
        ids: [...state.selected],
        status: elements.bulkStatus.value || null,
        target_date: elements.bulkDate.value || null,
    };

    elements.bulkSubmit.disabled = true;
    try {
        await request("/api/services/bulk", {
            method: "POST",
            body: JSON.stringify(payload),
        });
        elements.bulkStatus.value = "";
        elements.bulkDate.value = "";
        await loadServices();
    } catch (error) {
        alert(error.message);
    } finally {
        elements.bulkSubmit.disabled = false;
    }
}

async function loadChangelog() {
    elements.changelogList.innerHTML = `<div class="state">Загрузка…</div>`;
    try {
        const changes = await request("/api/changelog");
        elements.changelogList.innerHTML = changes.length ? changes.map((change) => `
            <article class="change-item">
                <strong>${escapeHtml(change.service_name)}</strong>
                <p>${escapeHtml(change.field_name)}: ${escapeHtml(change.old_value || "—")} → ${escapeHtml(change.new_value || "—")}</p>
                <p>${formatTimestamp(change.changed_at)}</p>
            </article>
        `).join("") : `<div class="state">Изменений пока нет</div>`;
    } catch (error) {
        elements.changelogList.innerHTML = `<div class="state state-error">${escapeHtml(error.message)}</div>`;
    }
}

function openChangelog() {
    elements.drawer.classList.add("open");
    elements.drawer.setAttribute("aria-hidden", "false");
    elements.backdrop.hidden = false;
    loadChangelog();
}

function closeChangelog() {
    elements.drawer.classList.remove("open");
    elements.drawer.setAttribute("aria-hidden", "true");
    elements.backdrop.hidden = true;
}

elements.body.addEventListener("change", (event) => {
    if (!event.target.matches(".row-checkbox")) return;
    const id = Number(event.target.dataset.id);
    event.target.checked ? state.selected.add(id) : state.selected.delete(id);
    render();
});

elements.body.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-field]");
    if (button) openEditDialog(Number(button.dataset.id), button.dataset.field);
});

elements.selectAll.addEventListener("change", () => {
    state.services.forEach((item) => {
        elements.selectAll.checked ? state.selected.add(item.id) : state.selected.delete(item.id);
    });
    render();
});

elements.search.addEventListener("input", () => loadServices());
elements.statusFilter.addEventListener("change", loadServices);
document.querySelector("#refresh").addEventListener("click", loadServices);
elements.bulkSubmit.addEventListener("click", bulkUpdate);
elements.editForm.addEventListener("submit", saveCell);
document.querySelector("#close-dialog").addEventListener("click", () => elements.dialog.close());
document.querySelector("#cancel-dialog").addEventListener("click", () => elements.dialog.close());
document.querySelector("#open-changelog").addEventListener("click", openChangelog);
document.querySelector("#close-changelog").addEventListener("click", closeChangelog);
elements.backdrop.addEventListener("click", closeChangelog);

loadServices();
