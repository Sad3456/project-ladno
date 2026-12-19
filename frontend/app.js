const API = window.LADNO_API || "/api";
const rules = {
    majority: "Большинство",
    unanimity: "Единогласие",
    no_objections: "Без возражений"
};
const ruleHelp = {
    majority: "Выберите один вариант. При равенстве покажем всех лидеров.",
    unanimity: "Решение принято, если все выбрали один вариант.",
    no_objections: "Отметьте по каждому варианту, подходит он или нет."
};
const states = {
    lobby: "Собираем варианты",
    voting: "Идёт голосование",
    finished: "Завершено"
};
const roomTemplates = {
    restaurant: ["Где поужинаем?", "no_objections", "mint"],
    movie: ["Какой фильм посмотрим?", "majority", "lilac"],
    music: ["Какую песню выберем для выступления?", "unanimity", "peach"]
};

let token = localStorage.getItem("ladno_token") || "";
let user = null;
let room = null;
let busy = false;
let polling = false;
let revision = 0;
let lastResult = "";
let cardKey = "";

function byId(id) {
    return document.getElementById(id);
}

function message(text, id = "message") {
    byId(id).textContent = text;
    byId(id).hidden = !text;
}

async function api(path, method = "GET", body = null) {
    const headers = {};
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== null) headers["Content-Type"] = "application/json";

    const reply = await fetch(API + path, {
        method: method,
        headers: headers,
        cache: "no-store",
        body: body === null ? undefined : JSON.stringify(body)
    });
    const data = await reply.json().catch(() => ({}));

    if (!reply.ok) {
        if (reply.status === 401) {
            token = "";
            user = null;
            room = null;
            lastResult = "";
            localStorage.removeItem("ladno_token");
            byId("account").hidden = true;
            showPage("login-page");
        }
        const detail = typeof data.detail === "string" ? data.detail : "Ошибка " + reply.status;
        throw new Error(detail);
    }
    return data;
}

async function run(action, errorId = "message") {
    if (busy) return;
    busy = true;
    revision += 1;
    message("", errorId);
    try {
        await action();
    } catch (error) {
        const hiddenParent = byId(errorId).parentElement.closest("[hidden], dialog:not([open])");
        message(error.message, hiddenParent ? "message" : errorId);
    } finally {
        busy = false;
    }
}

function showPage(id, navId = "") {
    for (const page of document.querySelectorAll(".page")) {
        page.hidden = page.id !== id;
    }
    document.body.dataset.page = id;
    for (const button of document.querySelectorAll("nav button")) {
        button.setAttribute("aria-current", button.id === navId ? "page" : "false");
    }
    for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
}

function addButton(parent, text, action, secondary = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.onclick = action;
    if (secondary) button.className = "quiet";
    parent.append(button)
    return button
    parent.append(button);
}

function addLine(list, text) {
    const line = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = text;
    line.append(label);
    list.append(line);
    return line;
}

function showInvite(code) {
    const invite = new URL("/", location.origin);
    invite.searchParams.set("room", code);
    const link = invite.href;
    const text = "Приглашение в «Ладно». Код комнаты " + code;

    byId("invite-code").textContent = code;
    byId("qr").src = API + "/qr/" + encodeURIComponent(code);
    byId("invite-open").href = link;
    byId("invite-link").value = link;
    byId("invite-hint").hidden = !["localhost", "127.0.0.1", "[::1]"].includes(invite.hostname);
    byId("copy-status").textContent = "";

    const telegram = "https://t.me/share/url?url=" + encodeURIComponent(link) +
        "&text=" + encodeURIComponent(text);
    const whatsapp = "https://wa.me/?text=" + encodeURIComponent(text + "\n" + link);

    byId("share-telegram").onclick = () => window.open(telegram, "_blank", "noopener,noreferrer");
    byId("share-whatsapp").onclick = () => window.open(whatsapp, "_blank", "noopener,noreferrer");
    byId("invite").showModal();
}

async function showRooms(page = "home") {
    const data = await api("/rooms");
    const titles = { home: "Активные комнаты", history: "История", favorites: "Избранное" };
    room = null;
    showPage("home-page", page);
    byId("list-title").textContent = titles[page];
    byId("new-room").hidden = page !== "home";
    if (page === "home") {
        await highlightRoom(data.rooms);
    } else {
        byId("home-highlight").hidden = true;
        showCards(data.rooms, page);
    }
}

function moveStage(id) {
    const host = byId(id);
    const result = byId("result");
    const voteForm = byId("vote-form");
    if (!host || !result || !voteForm) {
        throw new Error("В index.html отсутствует блок результата или форма голосования.");
    }
    if (result.parentElement !== host || voteForm.parentElement !== host) {
        host.append(result, voteForm);
    }
}

async function highlightRoom(rooms, stillHere = () => true) {
    const item = rooms.find(item => item.code === lastResult && item.state === "finished")
        || rooms.find(item => item.state === "voting")
        || rooms.find(item => item.state === "finished");

    if (!item) {
        room = null;
        byId("home-highlight").hidden = true;
    } else {
        let snapshot = room;
        const savedDraw = snapshot?.code === item.code && snapshot.fortune?.result;

        if (!savedDraw) {
            const data = await api("/rooms/" + encodeURIComponent(item.code));
            if (!stillHere()) return;
            snapshot = data.room;
        }
        if (!room || room.code !== snapshot.code) room = null;
        moveStage("home-stage");
        byId("home-highlight").hidden = false;
        renderRoom(snapshot);
    }
    showCards(rooms, "home", item?.code);
}

function paintFavorite(button, saved, showLabel = false) {
    const star = saved ? "★" : "☆";
    const action = saved ? "Убрать из избранного" : "В избранное";

    button.textContent = showLabel ? star + (saved ? " В избранном" : " В избранное") : star;
    button.setAttribute("aria-label", action);
    button.setAttribute("aria-pressed", String(saved));
    button.title = action;
}

async function toggleFavorite(item) {
    const path = "/rooms/" + encodeURIComponent(item.code) + "/favorite";
    const data = await api(path, "PUT", { favorite: !item.favorite });
    item.favorite = data.favorite;
}

function showCards(rooms, page, pinnedCode = "") {
    const items = rooms.filter(item => {
        if (page === "favorites") return item.favorite;
        if (page === "history") return item.state === "finished";
        return item.state !== "finished" && item.code !== pinnedCode;
    });
    const key = JSON.stringify([page, pinnedCode, items.map(item => [item.code, item.title, item.method, item.state, item.favorite])]);
    if (cardKey === key) return;
    cardKey = key;
    const list = byId("rooms");
    list.replaceChildren();
    for (const item of items) {
        const card = document.createElement("li");
        card.className = "room-card";
        card.dataset.state = item.state;
        const status = document.createElement("span");
        status.className = "status";
        status.textContent = states[item.state];
        const title = document.createElement("h2");
        title.textContent = (item.favorite ? "★ " : "") + item.title;
        const details = document.createElement("p");
        details.className = "muted";
        details.textContent = rules[item.method] + " · #" + item.code;
        const actions = document.createElement("div");
        actions.className = "actions";
        addButton(actions, "Открыть", () => run(async () => {
            const data = await api("/rooms/" + encodeURIComponent(item.code));
            openRoom(data.room);
        }));
        addButton(actions, "QR и ссылка", () => showInvite(item.code), true);
        card.append(status, title, details, actions);
        list.append(card);
    }
    let note = "";
    if (list.children.length === 0) {
        if (page === "favorites") note = "Откройте комнату и нажмите «В избранное».";
        else if (page === "history") note = "Здесь будут результаты голосований.";
        else note = pinnedCode ? "Других активных комнат пока нет." : "Создайте комнату или войдите по коду.";
    }
    byId("list-note").textContent = note;
}

function openRoom(data) {
    room = null;
    if (data.state === "finished") lastResult = data.code;
    byId("option-form").reset();
    byId("chat-form").reset();
    message("", "chat-error");
    message("", "debate-error");
    delete byId("chat-messages").dataset.lastId;
    showPage("room-page", "home");
    moveStage("room-stage");
    renderRoom(data);
}

function readRoomCode(text) {
    let code = text.trim();

    if (/^https?:\/\//i.test(code)) {
        try {
            code = new URL(code).searchParams.get("room") || "";
        } catch {
            return "";
        }
    }

    code = code.trim().toUpperCase();
    return /^[A-Z0-9]{8}$/.test(code) ? code : "";
}

async function joinRoom(text) {
    const code = readRoomCode(text);
    if (!code) {
        throw new Error("Вставьте код из 8 символов или полную ссылку-приглашение.");
    }

    const data = await api("/rooms/join", "POST", { code });
    openRoom(data.room);
}

function roomPath() {
    return "/rooms/" + encodeURIComponent(room.code);
}

async function refreshRoom() {
    const data = await api(roomPath());
    renderRoom(data.room);
}

function renderRoom(data) {
    const newStage = !room || room.state !== data.state;
    const newOptions = newStage || JSON.stringify(room.options) !== JSON.stringify(data.options);
    if (room?.code === data.code && room.state === "voting" && data.state === "finished") {
        lastResult = data.code;
    }
    room = data;
    const waiting = data.state === "lobby";
    const canAnswer = data.state === "voting" && data.can_vote && !data.current_user_voted;

    byId("room-title").textContent = data.title;
    byId("room-page").dataset.theme = data.theme || "lilac";
    const favorite = byId("room-favorite");
    favorite.textContent = data.favorite ? "★ В избранном" : "☆ В избранное";
    favorite.setAttribute("aria-pressed", data.favorite ? "true" : "false");
    byId("room-info").textContent = rules[data.method] + " · " + states[data.state] + " · " + data.code;
    byId("room-description").textContent = data.description;
    byId("room-description").hidden = !data.description;
    byId("rule-help").textContent = ruleHelp[data.method];
    byId("highlight-title").textContent = data.title;
    byId("highlight-state").textContent = data.state === "finished" ? "Завершённое решение" : "Идёт голосование";
    byId("option-form").hidden = !waiting;
    byId("room-profile").hidden = false;
    byId("start").hidden = !waiting || !data.is_owner;
    byId("close-vote").hidden = data.state !== "voting" || !data.is_owner;
    if (canAnswer && (newStage || byId("vote-form").hidden)) makeChoices();
    byId("vote-form").hidden = !canAnswer;
    byId("result").hidden = !data.results;

    const members = byId("members");
    const membersKey = JSON.stringify(data.members);
    if (members.dataset.key !== membersKey) {
        members.dataset.key = membersKey;
        members.replaceChildren();
        for (const person of data.members) {
            let role = person.is_owner ? " · организатор" : "";
            if (!person.can_vote) role += " · наблюдатель";
            const status = person.online ? " · в комнате" : " · не в сети";
            const line = addLine(members, person.display_name + role + status);
            line.prepend(avatarPicture(person.avatar));
        }
    }
    showAvatarRoomState();

    if (newOptions) showOptions();
    if (data.results && newStage) showResult();
    showFortune(data);
    showProgress();
    if (!byId("room-page").hidden) {
        renderDebate(data);
        renderVoterPicker(data);
        showChat(data.messages || []);
        showPrediction(newOptions);
    }
}

function showChat(messages) {
    const list = byId("chat-messages");
    const last = messages[messages.length - 1];
    const lastId = last ? String(last.id) : "";
    if (list.dataset.lastId === lastId) return;

    const scrollTop = list.scrollTop;
    const nearBottom = list.dataset.lastId === undefined ||
        list.scrollHeight - list.clientHeight - scrollTop < 24;
    list.replaceChildren();
    for (const item of messages) {
        const bubble = document.createElement("li");
        bubble.className = "chat-bubble";
        const own = item.user_id === user.id;
        if (own) bubble.classList.add("own");
        const details = document.createElement("div");
        details.className = "chat-details";
        const author = document.createElement("strong");
        author.textContent = own ? "Вы" : item.author;
        const time = document.createElement("time");
        time.dateTime = item.created_at;
        time.textContent = new Date(item.created_at).toLocaleTimeString("ru-RU", {
            hour: "2-digit",
            minute: "2-digit"
        });

        const text = document.createElement("p");
        text.textContent = item.body;
        details.append(author, time);
        bubble.append(details, text);
        list.append(bubble);
    }

    list.dataset.lastId = lastId;
    list.hidden = messages.length === 0;
    byId("chat-empty").hidden = messages.length > 0;
    list.scrollTop = nearBottom ? list.scrollHeight : scrollTop;
}

function showOptions() {
    const list = byId("options");
    list.replaceChildren();
    for (const option of room.options) {
        const line = addLine(list, option.title + " · " + option.creator_name);
        if (room.state !== "lobby" || (option.creator_id !== user.id && !room.is_owner)) continue;
        addButton(line, "Изменить", () => run(async () => {
            const title = prompt("Название варианта", option.title);
            if (!title || !title.trim()) return;
            await api(roomPath() + "/options/" + option.id, "PATCH", {
                title: title.trim(), description: option.description
            });
            await refreshRoom();
        }), true);
        addButton(line, "Удалить", () => run(async () => {
            if (!confirm("Удалить этот вариант?")) return;
            await api(roomPath() + "/options/" + option.id, "DELETE");
            await refreshRoom();
        }), true);
    }
}

function addChoice(parent, name, value, text) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = name;
    input.value = value;
    input.required = true;
    label.append(input, " " + text);
    parent.append(label);
}

function makeChoices() {
    const choices = byId("choices");
    choices.replaceChildren();
    for (const option of room.options) {
        if (room.method === "no_objections") {
            const box = document.createElement("fieldset");
            const title = document.createElement("legend");
            title.textContent = option.title;
            box.append(title);
            addChoice(box, String(option.id), "yes", "Подходит");
            addChoice(box, String(option.id), "no", "Против");
            choices.append(box);
        } else {
            addChoice(choices, "choice", option.id, option.title);
        }
    }
}

function turnoutText(data) {
    return `Ответили ${data.vote_count} из ${data.member_count}`;
}

function resultHeadline(data) {
    if (data.vote_count === 0) return "Голосование завершилось без голосов";
    const titles = data.results.options.map(option => option.title);
    return titles.join(" / ") || "Общее решение не найдено";
}

function turnoutText(data) {
    return `Ответили ${data.vote_count} из ${data.member_count}`;
}

function resultHeadline(data) {
    if (data.vote_count === 0) return "Голосование завершилось без голосов";
    const titles = data.results.options.map(option => option.title);
    return titles.join(" / ") || "Общее решение не найдено";
}

function turnoutText(data) {
    return `Ответили ${data.vote_count} из ${data.member_count}`;
}

function resultHeadline(data) {
    if (data.vote_count === 0) return "Голосование завершилось без голосов";
    const titles = data.results.options.map(option => option.title);
    return titles.join(" / ") || "Общее решение не найдено";
}

function showResult() {
    byId("result-copy-text").hidden = true;
    message("", "result-copy-status");

    const result = room.results;
    byId("winner").textContent = resultHeadline(room);
    byId("explanation").textContent = result.explanation;
    byId("explanation").hidden = room.vote_count === 0;

    const list = byId("result-list");
    list.replaceChildren();

    const plural = new Intl.PluralRules("ru");
    const labels = room.method === "no_objections"
        ? { one: "возражение", few: "возражения", many: "возражений" }
        : { one: "голос", few: "голоса", many: "голосов" };

    for (const item of result.counts) {
        const label = labels[plural.select(item.count)];
        const names = item.names.length ? " — " + item.names.join(", ") : "";
        addLine(list, `${item.title}: ${item.count} ${label}${names}`);
    }
}

function showProgress() {
    if (!room) return;
    let text = "";
    if (room.state === "lobby") {
        if (room.debate_round !== null && room.debate_round !== undefined && room.debate_round < 4) {
            text = room.debate_round ? "Дебаты · раунд " + room.debate_round + " из 3" : "Ожидаем начала дебатов.";
        } else if (room.options.length < 2 || room.members.length < 2) {
            text = "Для запуска нужны два варианта и два участника.";
        } else {
            text = "Голосование ещё не началось.";
        }
    } else {
        text = turnoutText(room);
        if (room.state === "voting") {
            const left = Date.parse(room.ends_at) - Date.now();
            const seconds = Math.max(0, Math.ceil(left / 1000));
            text += " · осталось " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
            if (!room.can_vote) text += " · вы наблюдатель";
            else if (room.current_user_voted) text += " · голос принят";
        }
    }
    if (byId("progress").textContent !== text) byId("progress").textContent = text;
    if (byId("highlight-progress").textContent !== text) byId("highlight-progress").textContent = text;
}

function form(id, action, errorId) {
    const element = byId(id);
    element.onsubmit = function (event) {
        event.preventDefault();
        const values = new FormData(element);
        run(() => action(values), errorId);
    };
}

async function afterLogin() {
    byId("name").textContent = user.display_name;
    paintMyAvatar(user.avatar);
    byId("account").hidden = false;
    const code = new URLSearchParams(location.search).get("room");
    await showRooms();
    if (code) {
        await joinRoom(code);
        history.replaceState(null, "", "/");
    }
}

async function acceptLogin(data) {
    user = data.user;
    token = data.access_token;
    localStorage.setItem("ladno_token", token);
    byId("account-form").reset();
    byId("register-form").reset();
    byId("login-form").reset();
    await afterLogin();
}

form("account-form", async values => {
    const data = await api("/auth/login", "POST", {
        login: values.get("login").trim(),
        password: values.get("password")
    });
    await acceptLogin(data);
});

form("register-form", async values => {
    const data = await api("/auth/register", "POST", {
        name: values.get("name").trim(),
        login: values.get("login").trim(),
        password: values.get("password"),
        avatar: registrationAvatar
    });
    await acceptLogin(data);
});

form("login-form", async values => {
    const data = await api("/auth/login", "POST", { name: values.get("name").trim() });
    await acceptLogin(data);
});

byId("room-template").onchange = event => {
    const template = roomTemplates[event.target.value];
    if (!template) return;
    const fields = byId("create-form").elements;
    const [title, method, theme] = template;
    fields.namedItem("title").value = title;
    fields.namedItem("method").value = method;
    fields.namedItem("theme").value = theme;
};

form("create-form", async values => {
    const data = await api("/rooms", "POST", {
        title: values.get("title").trim(),
        description: values.get("description").trim(),
        method: values.get("method"),
        minutes: Number(values.get("minutes")),
        seconds: Number(values.get("seconds")),
        voter_limit: values.get("voter_limit") === "" ? null : Number(values.get("voter_limit")),
        debate: values.get("mode") === "debate",
        theme: values.get("theme")
    });
    byId("create-form").reset();
    byId("create-box").close();
    openRoom(data.room);
}, "create-error");

form("join-form", values => joinRoom(values.get("code")));
byId("join-code").addEventListener("paste", event => {
    const text = event.clipboardData?.getData("text/plain") || "";
    const code = readRoomCode(text);
    if (!code) return;

    event.preventDefault();
    event.currentTarget.value = code;
});

form("option-form", async values => {
    await api(roomPath() + "/options", "POST", { title: values.get("title").trim() });
    byId("option-form").reset();
    await refreshRoom();
});

form("chat-form", async values => {
    const draft = values.get("body");
    const body = draft.trim();
    if (!body) throw new Error("Напишите сообщение.");

    const data = await api(roomPath() + "/messages", "POST", { body });
    const input = byId("chat-input");
    if (input.value === draft) input.value = "";

    renderRoom(data.room);
    const list = byId("chat-messages");
    list.scrollTop = list.scrollHeight;
}, "chat-error");

form("vote-form", async values => {
    let answer;
    if (room.method === "no_objections") {
        const marks = {};
        for (const option of room.options) {
            const mark = values.get(String(option.id));
            if (!mark) throw new Error("Ответьте по каждому варианту.");
            marks[option.id] = mark === "yes";
        }
        answer = { marks: marks };
    } else {
        const choice = values.get("choice");
        if (!choice) throw new Error("Выберите вариант для голосования.");
        answer = { selected_option_id: Number(choice) };
    }
    const data = await api(roomPath() + "/vote", "POST", answer);
    renderRoom(data.room);
});

byId("start").onclick = () => run(async () => {
    const selection = needsVoterPicker(room) ? { user_ids: selectedVoters() } : null;
    const data = await api(roomPath() + "/start", "POST", selection);
    renderRoom(data.room);
});

byId("close-vote").onclick = () => run(async () => {
    if (!confirm("Завершить голосование досрочно?")) return;
    const data = await api(roomPath() + "/close", "POST");
    renderRoom(data.room);
});

byId("new-room").onclick = () => {
    message("", "create-error");
    byId("create-form").reset();
    byId("create-box").showModal();
};

byId("home").onclick = () => run(() => showRooms());
byId("history").onclick = () => run(() => showRooms("history"));
byId("favorites").onclick = () => run(() => showRooms("favorites"));

byId("join").onclick = () => run(() => {
    room = null;
    byId("join-form").reset();
    showPage("join-page", "join");
    byId("join-code").focus();
});

byId("logout").onclick = () => {
    localStorage.removeItem("ladno_token");
    location.assign("/");
};

byId("room-invite").onclick = () => showInvite(room.code);
byId("room-favorite").onclick = () => run(async () => {
    const data = await api(roomPath() + "/favorite", "PUT", { favorite: !room.favorite });
    renderRoom({ ...room, favorite: data.favorite });
});

byId("highlight-open").onclick = () => run(async () => {
    const data = await api(roomPath());
    openRoom(data.room);
});

for (const button of document.querySelectorAll("[data-close]")) {
    button.onclick = () => button.closest("dialog").close();
}

function predictionKey() {
    return "ladno_prediction_" + user.id + "_" + room.code;
}

function showPrediction(newOptions = false) {
    const panel = byId("prediction");

    if (room.can_vote !== false) {
        panel.hidden = true;
        return;
    }

    const savedId = localStorage.getItem(predictionKey());
    const guess = room.options.find(option => String(option.id) === savedId);
    const voting = room.state === "voting";

    panel.hidden = !voting && !(room.results && guess);
    if (panel.hidden) return;

    const predictionForm = byId("prediction-form");
    predictionForm.hidden = !voting || Boolean(guess);

    const select = predictionForm.elements.namedItem("option_id");
    if (!predictionForm.hidden && (newOptions || select.options.length === 0)) {
        select.replaceChildren(new Option("Выберите вариант", ""));
        for (const option of room.options) {
            select.add(new Option(option.title, option.id));
        }
    }

    const questions = {
        majority: "Какой вариант наберёт больше голосов?",
        unanimity: "Какой вариант выберут все?",
        no_objections: "Какой вариант пройдёт без возражений?"
    };

    let text = questions[room.method];
    if (guess) {
        text = "Ваш прогноз — «" + guess.title + "».";
        if (!voting) {
            const winners = room.results.options;
            if (winners.length === 0) text += " Общее решение не найдено.";
            else if (winners.some(option => option.id === guess.id)) text += " Вы угадали!";
            else text += " Итог получился другим.";
        }
    }

    const note = byId("prediction-note");
    if (note.textContent !== text) note.textContent = text;
}

form("prediction-form", async values => {
    await refreshRoom();
    if (byId("prediction").hidden || byId("prediction-form").hidden) return;

    const chosenId = values.get("option_id");
    if (!room.options.some(option => String(option.id) === chosenId)) return;

    localStorage.setItem(predictionKey(), chosenId);
    showPrediction();
});

async function copyText(element, successMessage, statusId = "copy-status") {
    const isField = element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement;
    const text = isField ? element.value : element.textContent;
    try {
        await navigator.clipboard.writeText(text);
        message(successMessage, statusId);
    } catch {
        if (isField) {
            element.hidden = false;
            element.focus();
            element.select();
        } else {
            const range = document.createRange();
            range.selectNodeContents(element);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        }

        const copied = typeof document.execCommand === "function" && document.execCommand("copy");

        const status = copied
            ? successMessage
            : "Текст выделен. Нажмите ⌘C / Ctrl+C или скопируйте через меню."

        message(status, statusId);
    }
}

byId("copy").onclick = () => copyText(byId("invite-link"), "Ссылка скопирована.");
byId("copy-code").onclick = () => copyText(byId("invite-code"), "Код скопирован.");

byId("copy-result").onclick = () => {
    if (!room?.results) return;

    const tie = room.method === "majority" && room.results.options.length > 1;
    const label = tie ? "Ничья" : "Итог";
    const headline = resultHeadline(room);
    const summary = room.vote_count === 0 ? headline + "." : label + " — " + headline;
    const lines = [room.title, summary, turnoutText(room) + "."];

    const drawn = room.fortune?.result?.option?.title;
    if (drawn) lines.push("Фортуна — " + drawn);

    const field = byId("result-copy-text");
    field.hidden = true;
    field.value = lines.join("\n");
    return copyText(field, "Итог скопирован.", "result-copy-status");
};

async function pollRoomState() {
    if (!user || busy || polling || document.hidden || byId("create-box").open) return;
    const page = document.body.dataset.page;
    const home = page === "home-page" && byId("home").getAttribute("aria-current") === "page";
    if (!home && (page !== "room-page" || !room)) return;
    const started = revision;
    const stillHere = () => !busy && revision === started && !byId("create-box").open;
    polling = true;
    try {
        if (home) {
            const data = await api("/rooms");
            if (stillHere()) await highlightRoom(data.rooms, stillHere);
        } else {
            const data = await api(roomPath());
            if (stillHere()) renderRoom(data.room);
        }
    } catch (error) {
        if (stillHere()) message(error.message);
    } finally {
        polling = false;
    }
}

setupAvatars();
setupDebate();
setInterval(showProgress, 1000);
setInterval(pollRoomState, 3000);
document.addEventListener("visibilitychange", pollRoomState);

if (token) {
    run(async () => {
        const data = await api("/auth/me");
        user = data.user;
        await afterLogin();
    });
}
