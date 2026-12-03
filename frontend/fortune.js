const fortuneColors = ["#d4aff4", "#9de3c5", "#ffc18d", "#a5ceff", "#f5afd1", "#e8f18b"];
let fortuneView = null;

function mountFortune() {
  byId("result").insertAdjacentHTML("beforeend", `
    <section id="fortune-panel" class="fortune" aria-labelledby="fortune-title">
      <h3 id="fortune-title">Фортуна</h3>
      <div class="fortune-layout">
        <div class="fortune-board" aria-hidden="true">
          <div id="fortune-wheel" class="fortune-wheel"></div>
          <span class="fortune-pointer"></span>
        </div>
        <div>
          <div id="fortune-controls" class="fortune-controls">
            <label for="fortune-mode">Варианты для колеса</label>
            <select id="fortune-mode">
              <option value="top3">Топ-3 и равные по голосам</option>
              <option value="all">Все предложенные варианты</option>
            </select>
            <button id="fortune-spin" type="button">Крутить колесо</button>
          </div>
          <p id="fortune-pool" class="muted" hidden></p>
          <p id="fortune-output" class="fortune-output" role="status"></p>
          <ol id="fortune-candidates" class="fortune-candidates" aria-label="Варианты в колесе"></ol>
        </div>
      </div>
    </section>
  `);

  byId("fortune-mode").onchange = () => showFortune(room);
  byId("fortune-spin").onclick = () => run(async () => {
    const button = byId("fortune-spin");
    const mode = byId("fortune-mode").value;
    button.disabled = true;
    try {
      const data = await api(roomPath() + "/fortune", "POST", { mode });
      renderRoom(data.room);
    } finally {
      button.disabled = false;
    }
  });
}

function drawFortune(candidates) {
  const wheel = byId("fortune-wheel");
  const list = byId("fortune-candidates");
  const step = 360 / candidates.length;
  const stops = [];

  for (const animation of wheel.getAnimations?.() || []) animation.cancel();
  wheel.replaceChildren();
  list.replaceChildren();
  wheel.style.transform = "rotate(0deg)";

  candidates.forEach((option, index) => {
    const color = fortuneColors[index % fortuneColors.length];
    stops.push(`${color} ${index * step}deg ${(index + 1) * step}deg`);

    const item = document.createElement("li");
    item.textContent = option.title + " — " + option.support + " за";
    list.append(item);

    if (candidates.length <= 12) {
      const angle = (index + 0.5) * step * Math.PI / 180;
      const badge = document.createElement("span");
      badge.className = "fortune-number";
      badge.textContent = index + 1;
      badge.style.left = `${50 + 31 * Math.sin(angle)}%`;
      badge.style.top = `${50 - 31 * Math.cos(angle)}%`;
      wheel.append(badge);
    }
  });

  wheel.style.setProperty("--fortune-stops", stops.join(", "));
  return wheel;
}

function showFortuneWinner(wheel, candidates, result, animate, key) {
  const output = byId("fortune-output");
  const index = candidates.findIndex(option => option.id === result.option.id);
  const text = "Выпало «" + result.option.title + "».";
  const item = byId("fortune-candidates").children[index];

  function reveal() {
    output.textContent = text;
    if (item) {
      const winner = document.createElement("strong");
      winner.textContent = item.textContent + " ✓";
      item.replaceChildren(winner);
    }
  }

  if (index === -1) {
    reveal();
    return;
  }

  const angle = 360 - (index + 0.5) * 360 / candidates.length;
  wheel.style.transform = `rotate(${angle}deg)`;

  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!animate || reducedMotion || typeof wheel.animate !== "function") {
    reveal();
    return;
  }

  output.textContent = "Колесо крутится…";
  const animation = wheel.animate([
    { transform: "rotate(0deg)" },
    { transform: `rotate(${4 * 360 + angle}deg)` }
  ], { duration: 2600, easing: "cubic-bezier(.18, .75, .16, 1)" });

  animation.onfinish = () => {
    if (fortuneView?.key === key) reveal();
  };
}

function showFortune(data) {
  const info = data.fortune;
  if (!info) {
    const panel = byId("fortune-panel");
    if (panel) panel.hidden = true;
    fortuneView = null;
    return;
  }

  if (!byId("fortune-panel")) mountFortune();
  byId("fortune-panel").hidden = false;

  const sameRoom = fortuneView?.code === data.code;
  const modeField = byId("fortune-mode");
  if (!sameRoom) modeField.value = "top3";

  const result = info.result;
  const mode = result ? result.mode : modeField.value;
  const key = JSON.stringify([data.code, mode, result?.option.id]);
  if (fortuneView?.key === key) return;

  const animate = sameRoom && !fortuneView.picked;
  fortuneView = { code: data.code, key, picked: Boolean(result) };
  byId("fortune-controls").hidden = Boolean(result);

  modeField.value = mode;
  const pool = byId("fortune-pool");
  pool.hidden = !result;
  pool.textContent = result
    ? "Набор розыгрыша — " + modeField.selectedOptions[0].textContent
    : "";

  const candidates = info.pools[mode];
  const wheel = drawFortune(candidates);

  if (result) {
    showFortuneWinner(wheel, candidates, result, animate, key);
  } else {
    byId("fortune-output").textContent = "Крутить может любой участник. Засчитывается первый запуск.";
  }
}