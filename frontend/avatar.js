const avatarColors = {
  lilac: "#d4aff4",
  mint: "#98e5c5",
  peach: "#ffc08b",
  sky: "#9dccff"
};

const avatarFaces = ["smile", "wink", "wow"];
const avatarItems = {
  none: "",
  cap: "🧢",
  crown: "👑",
  flower: "🌼",
  headphones: "🎧"
};

const defaultAvatar = { color: "lilac", face: "smile", accessory: "none" };
let registrationAvatar = defaultAvatar;

function avatarPicture(avatar) {
  const appearance = avatar || defaultAvatar;
  const picture = document.createElement("span");
  picture.className = "avatar character";
  picture.setAttribute("aria-hidden", "true");
  picture.dataset.face = appearance.face;
  picture.style.setProperty("--character-color", avatarColors[appearance.color]);

  picture.innerHTML = `
    <span class="character-head">
      <span class="character-eyes"><span></span><span></span></span>
      <span class="character-mouth"></span>
    </span>
    <span class="character-item"></span>
  `;

  picture.querySelector(".character-item").textContent = avatarItems[appearance.accessory] || "";
  return picture;
}

function randomAvatar() {
  function pick(items) {
    return items[Math.floor(Math.random() * items.length)];
  }
  return {
    color: pick(Object.keys(avatarColors)),
    face: pick(avatarFaces),
    accessory: pick(Object.keys(avatarItems))
  };
}

function paintMyAvatar(avatar) {
  const picture = avatarPicture(avatar);
  picture.id = "avatar";
  byId("avatar").replaceWith(picture);
}

function readAvatar(values) {
  return {
    color: values.get("color"),
    face: values.get("face"),
    accessory: values.get("accessory")
  };
}

function fillAvatarForm(avatar) {
  const fields = byId("avatar-form").elements;
  fields.color.value = avatar.color;
  fields.face.value = avatar.face;
  fields.accessory.value = avatar.accessory;
  byId("avatar-preview").replaceChildren(avatarPicture(avatar));
}

function showAvatarRoomState() {
  const status = byId("avatar-room-state");
  const inRoom = room && document.body.dataset.page === "room-page";
  let text = "";

  if (inRoom) {
    text = states[room.state];
    if (room.state === "lobby") text += " · участников " + room.members.length;
  }

  if (status.textContent !== text) status.textContent = text;
  status.hidden = !text;
}

function showAvatarEditor() {
  if (!user || busy) return;
  fillAvatarForm(user.avatar || defaultAvatar);
  showAvatarRoomState();
  message("", "avatar-error");
  byId("profile-box").showModal();
}

function setupAvatars() {
  const editor = byId("avatar-form");
  editor.onchange = () => {
    const avatar = readAvatar(new FormData(editor));
    byId("avatar-preview").replaceChildren(avatarPicture(avatar));
  };

  byId("profile-nav").onclick = showAvatarEditor;
  byId("room-profile").onclick = showAvatarEditor;
  byId("avatar-shuffle").onclick = () => fillAvatarForm(randomAvatar());

  const registration = byId("registration-avatar");
  registration.replaceChildren(avatarPicture(registrationAvatar));
  byId("registration-shuffle").onclick = () => {
    registrationAvatar = randomAvatar();
    registration.replaceChildren(avatarPicture(registrationAvatar));
  };

  form("avatar-form", async values => {
    const data = await api("/profile/avatar", "PUT", readAvatar(values));
    user.avatar = data.avatar;
    paintMyAvatar(user.avatar);
    byId("profile-box").close();

    if (room && document.body.dataset.page === "room-page") {
      const member = room.members.find(person => person.id === user.id);
      if (member) member.avatar = user.avatar;
      renderRoom(room);
    }

    message("Аватар сохранён.");
  }, "avatar-error");
}