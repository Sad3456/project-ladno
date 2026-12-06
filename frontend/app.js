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

async function showRooms(historyOnly) {
  const data = await api("/rooms");
  room = null;
  showPage("home-page", historyOnly ? "history" : "home");
  byId("list-title").textContent = historyOnly ? "История" : "Активные комнаты";
  byId("new-room").hidden = historyOnly;
  if (historyOnly) {
    byId("home-highlight").hidden = true;
    showCards(data.rooms, true);
  } else {
    await highlightRoom(data.rooms);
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
  showCards(rooms, false, item?.code);
}

function showCards(rooms, historyOnly, pinnedCode = "") {
  const items = rooms.filter(item => (item.state === "finished") === historyOnly && item.code !== pinnedCode);
  const key = JSON.stringify([historyOnly, pinnedCode, items.map(item => [item.code, item.title, item.method, item.state])]);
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
    title.textContent = item.title;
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
    if (historyOnly) note = "Здесь будут результаты голосований.";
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
  byId("room-info").textContent = rules[data.method] + " · " + states[data.state] + " · " + data.code;
  byId("room-description").textContent = data.description;
  byId("room-description").hidden = !data.description;
  byId("rule-help").textContent = ruleHelp[data.method];
  byId("highlight-title").textContent = data.title;
  byId("highlight-state").textContent = data.state === "finished" ? "Завершённое решение" : "Идёт голосование";
  byId("option-form").hidden = !waiting;
  byId("room-profile").hidden = !waiting;
  byId("start").hidden = !waiting || !data.is_owner;
  byId("start").disabled = data.member_count < 2 || data.options.length < 2;
  byId("close-vote").hidden = data.state !== "voting" || !data.is_owner;
  if (canAnswer && (newStage || byId("vote-form").hidden)) makeChoices();
  byId("vote-form").hidden = !canAnswer;
  byId("result").hidden = !data.results;

  const members = byId("members");
  members.replaceChildren();
  for (const person of data.members) {
    let role = "";
    if (person.is_owner) role = " · организатор";
    else if (!person.can_vote) role = " · наблюдатель";
    const status = person.online ? " · в комнате" : " · не в сети";
    const line = addLine(members, person.display_name + role + status);
    line.prepend(avatarPicture(person.avatar));
  }
  showAvatarRoomState();

  if (newOptions) showOptions();
  if (data.results && newStage) showResult();
  showFortune(data);
  showProgress();
  if (!byId("room-page").hidden) showChat(data.messages || []);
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
        time.textContent = new Date(item.created_at).toLocaleTimeString("ru-RU",{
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

function showResult() {
  const result = room.results;
  const titles = result.options.map(option => option.title);
  byId("winner").textContent = titles.join(" / ") || "Общее решение не найдено";
  byId("explanation").textContent = result.explanation;
  const list = byId("result-list");
  list.replaceChildren();
  for (const item of result.counts) {
    const label = room.method === "no_objections" ? "возражений" : "голосов";
    const names = item.names.length ? " — " + item.names.join(", ") : "";
    addLine(list, item.title + ": " + item.count + " " + label + names);
  }
}

function showProgress() {
  if (!room) return;
  let text = "";
  if (room.state === "lobby") {
    text = room.member_count >= 2 && room.options.length >= 2
      ? "Можно начинать голосование."
      : "Для запуска нужны два варианта и два участника.";
  } else {
    text = "Ответили " + room.vote_count + " из " + room.member_count;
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
  await showRooms(false);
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

form("create-form", async values => {
  const data = await api("/rooms", "POST", {
    title: values.get("title").trim(),
    description: values.get("description").trim(),
    method: values.get("method"),
    minutes: Number(values.get("minutes"))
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

    const data = await api(roomPath() + "/messages", "POST", {body});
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
  const data = await api(roomPath() + "/start", "POST");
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

byId("home").onclick = () => run(() => showRooms(false));
byId("history").onclick = () => run(() => showRooms(true));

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

byId("highlight-open").onclick = () => run(async () => {
  const data = await api(roomPath());
  openRoom(data.room);
});

for (const button of document.querySelectorAll("[data-close]")) {
  button.onclick = () => button.closest("dialog").close();
}

async function copyInviteText(element, successMessage) {
  const isInput = element instanceof HTMLInputElement;
  const text = isInput ? element.value : element.textContent;
  const status = byId("copy-status");

  try {
    await navigator.clipboard.writeText(text);
    status.textContent = successMessage;
  } catch {
    if (isInput) {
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
    status.textContent = copied
      ? successMessage
      : "Текст выделен. Нажмите ⌘C / Ctrl+C или скопируйте через меню.";
  }
}

byId("copy").onclick = () => copyInviteText(byId("invite-link"), "Ссылка скопирована.");
byId("copy-code").onclick = () => copyInviteText(byId("invite-code"), "Код скопирован.");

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