const debateRounds = ["Позиция", "Ответ на аргументы", "Компромисс"];
const debatePrompts = [
    "Объясни, какой вариант ты поддерживаешь и почему.",
    "Выбери аргумент из первого раунда и ответь на него.",
    "Предложи решение, которое учтёт интересы обеих сторон."
];

function renderDebate(data) {
    const number = data.debate_round;
    byId("debate-panel").hidden = number == null;
    if (number == null) return;

    const active = data.state === "lobby" && number >= 1 && number <= 3;
    const args = data.arguments || [];
    const sent = args.some(item => item.round === number && item.user_id === user.id);
    const formElement = byId("debate-form");
    const draftKey = data.code + ":" + number;
    if (formElement.dataset.key !== draftKey) {
        formElement.reset();
        formElement.dataset.key = draftKey;
        formElement.elements.namedItem("round").value = number;
    }
    formElement.hidden = !active || sent;
    byId("debate-sent").hidden = !active || !sent;

    const status = byId("debate-status");
    if (active) {
        status.textContent = "Раунд " + number + " из 3 · " + debateRounds[number - 1] +
            ". " + debatePrompts[number - 1];
    } else {
        status.textContent = number === 0
            ? "Организатор откроет первый раунд, когда соберутся два участника."
            : "Три раунда завершены. Аргументы доступны участникам комнаты.";
    }

    const advance = byId("debate-advance");
    advance.hidden = !data.is_owner || data.state !== "lobby" || number === 4;
    advance.textContent = number === 0 ? "Начать дебаты" :
        number === 3 ? "Завершить дебаты" : "Следующий раунд";
    advance.disabled = number === 0 ? data.members.length < 2 :
        !args.some(item => item.round === number);

    const history = byId("debate-arguments");
    const key = JSON.stringify([data.code, args]);
    if (history.dataset.key === key) return;
    history.dataset.key = key;
    history.replaceChildren();
    for (let roundNumber = 1; roundNumber <= 3; roundNumber += 1) {
        const items = args.filter(item => item.round === roundNumber);
        if (!items.length) continue;
        const title = document.createElement("h3");
        title.textContent = roundNumber + ". " + debateRounds[roundNumber - 1];
        const list = document.createElement("ul");
        list.className = "rows";
        for (const item of items) addLine(list, item.author + " — " + item.body);
        history.append(title, list);
    }
}

function needsVoterPicker(data) {
    return data.state === "lobby" && data.is_owner &&
        (data.voter_limit != null || data.members.length > 10);
}

function selectedVoters() {
    return Array.from(byId("voter-list").querySelectorAll("input:checked"), input => Number(input.value));
}

function renderVoterPicker(data) {
    const visible = needsVoterPicker(data);
    const list = byId("voter-list");
    byId("voter-picker").hidden = !visible;
    if (visible) {
        const key = JSON.stringify([data.code, data.members.map(person => [person.id, person.display_name])]);
        if (list.dataset.key !== key) {
            const checked = list.dataset.code === data.code ? selectedVoters() : [];
            list.dataset.key = key;
            list.dataset.code = data.code;
            list.replaceChildren();
            for (const person of data.members) {
                const label = document.createElement("label");
                const input = document.createElement("input");
                input.type = "checkbox";
                input.value = person.id;
                input.checked = checked.includes(person.id);
                label.append(input, person.display_name + (person.is_owner ? " · организатор" : ""));
                list.append(label);
            }
        }
    }
    updateVotingButton(data);
}

function updateVotingButton(data) {
    const needsSelection = needsVoterPicker(data);
    const number = needsSelection ? selectedVoters().length : data.members.length;
    const limit = data.voter_limit;
    const valid = number >= 2 && number <= 10 && (limit == null || number === limit);
    if (needsSelection) {
        const help = limit == null ? "Выбери от 2 до 10." : "Нужно выбрать ровно " + limit + ".";
        byId("voter-hint").textContent = help + " Сейчас выбрано " + number + ".";
    }
    const debateReady = data.debate_round == null || data.debate_round === 4;
    byId("start").disabled = !valid || !debateReady || data.options.length < 2;
}

function setupDebate() {
    byId("voter-list").onchange = () => {
        if (room) updateVotingButton(room);
    };

    byId("debate-advance").onclick = () => run(async () => {
        const data = await api(roomPath() + "/debate/advance", "POST", { round: room.debate_round });
        renderRoom(data.room);
    }, "debate-error");

    form("debate-form", async values => {
        const data = await api(roomPath() + "/debate/arguments", "POST", {
            round: Number(values.get("round")),
            body: values.get("body").trim()
        });
        renderRoom(data.room);
    }, "debate-error");
}
