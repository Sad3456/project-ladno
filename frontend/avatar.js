const avatarColors = {
  lilac: "#d4aff4",
  mint: "#98e5c5",
  peach: "#ffc08b",
  sky: "#9dccff",
  rose: "#f5abc4",
  lemon: "#f6db72",
  berry: "#aab4f0"
};

const avatarExpressions = { smile: "😊", wink: "😉", wow: "😮", cool: "😎", hearts: "😍", sleepy: "😴" };
const avatarBackgrounds = ["plain", "clouds", "night", "confetti"];
const avatarItems = {
  none: "",
  cap: "🧢",
  crown: "👑",
  flower: "🌼",
  headphones: "🎧",
  sparkle: "🌟",
  bow: "🎀",
  party: "🎉"
};

const defaultAvatar = { color: "lilac", face: "smile", accessory: "none", background: "plain" };
let registrationAvatar = defaultAvatar;
let draftPhoto = "";
let removePhoto = false;

function avatarPicture(avatar, preview = "") {
  const appearance = { ...defaultAvatar, ...avatar };
  const picture = document.createElement("span");
  picture.className = "avatar character";
  picture.setAttribute("aria-hidden", "true");
  picture.dataset.face = appearance.face;
  picture.dataset.background = appearance.background;
  picture.dataset.color = appearance.color;
  picture.style.setProperty("--character-color", avatarColors[appearance.color]);

  const photoId = appearance.photo_id;
  const source = preview || (/^[a-f0-9]{32}$/.test(photoId || "") ? API + "/profile/photo/" + photoId : "");
  if (source) {
    const image = document.createElement("img");
    image.className = "character-photo";
    image.alt = "";
    image.src = source;
    image.onerror = () => {
      const fallback = avatarPicture({ ...appearance, photo_id: "" });
      if (picture.id) fallback.id = picture.id;
      picture.replaceWith(fallback);
    };
    picture.append(image);
  } else {
    picture.innerHTML = `
      <span class="character-head">
        <span class="character-eyes"><span></span><span></span></span>
        <span class="character-mouth"></span>
      </span>
    `;
  }

  if (source || ["cool", "hearts", "sleepy"].includes(appearance.face)) {
    const expression = document.createElement("span");
    expression.className = source ? "character-photo-expression" : "character-expression";
    expression.textContent = avatarExpressions[appearance.face] || "";
    picture.append(expression);
  }

  const item = document.createElement("span");
  item.className = "character-item";
  item.textContent = avatarItems[appearance.accessory] || "";
  picture.append(item);
  return picture;
}

function randomAvatar() {
  function pick(items) {
    return items[Math.floor(Math.random() * items.length)];
  }
  return {
    color: pick(Object.keys(avatarColors)),
    face: pick(Object.keys(avatarExpressions)),
    accessory: pick(Object.keys(avatarItems)),
    background: pick(avatarBackgrounds)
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
    accessory: values.get("accessory"),
    background: values.get("background")
  };
}

function fillAvatarForm(avatar) {
  const fields = byId("avatar-form").elements;
  for (const key of Object.keys(defaultAvatar)) {
    fields.namedItem(key).value = avatar[key] || defaultAvatar[key];
  }
  paintAvatarPreview();
}

function paintAvatarPreview() {
  const avatar = readAvatar(new FormData(byId("avatar-form")));
  if (!removePhoto) avatar.photo_id = user.avatar?.photo_id;
  byId("avatar-preview").replaceChildren(avatarPicture(avatar, draftPhoto));
  byId("avatar-remove-photo").hidden = !draftPhoto && !avatar.photo_id;
}

async function prepareAvatarPhoto(file) {
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error("Выбери фото JPEG или PNG до 8 МБ.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 320;
    const size = Math.min(bitmap.width, bitmap.height);
    canvas.getContext("2d").drawImage(
      bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 320, 320
    );
    return canvas.toDataURL("image/jpeg", .86);
  } finally {
    bitmap.close();
  }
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
  draftPhoto = "";
  removePhoto = false;
  byId("avatar-file").value = "";
  byId("avatar-save").disabled = false;
  byId("avatar-form").elements.namedItem("nickname").value = user.display_name;
  fillAvatarForm(user.avatar || defaultAvatar);
  showAvatarRoomState();
  message("", "avatar-error");
  byId("profile-box").showModal();
}

function setupAvatars() {
  const editor = byId("avatar-form");
  const photoInput = byId("avatar-file");
  const saveButton = byId("avatar-save");
  editor.onchange = paintAvatarPreview;
  photoInput.onchange = async () => {
    const file = photoInput.files[0];
    if (!file) return;
    message("", "avatar-error");
    saveButton.disabled = true;
    try {
      const preview = await prepareAvatarPhoto(file);
      if (photoInput.files[0] !== file) return;
      draftPhoto = preview;
      removePhoto = false;
      paintAvatarPreview();
    } catch (error) {
      if (photoInput.files[0] === file) message(error.message, "avatar-error");
    } finally {
      if (photoInput.files[0] === file) saveButton.disabled = false;
    }
  };
  byId("avatar-remove-photo").onclick = () => {
    draftPhoto = "";
    removePhoto = true;
    photoInput.value = "";
    saveButton.disabled = false;
    paintAvatarPreview();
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
    if (saveButton.disabled) return;
    const data = await api("/profile", "PUT", {
      name: values.get("nickname").trim(),
      avatar: readAvatar(values),
      photo: draftPhoto ? draftPhoto.split(",")[1] : null,
      remove_photo: removePhoto
    });
    user = data.user;
    byId("name").textContent = user.display_name;
    paintMyAvatar(user.avatar);
    byId("profile-box").close();

    if (room && document.body.dataset.page === "room-page") {
      const member = room.members.find(person => person.id === user.id);
      if (member) {
        member.avatar = user.avatar;
        member.display_name = user.display_name;
      }
      renderRoom(room);
    }

    message("Профиль сохранён.");
  }, "avatar-error");
}
