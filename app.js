const STORE_KEY = "norm_310_data_v1";

const DEFAULT_CATEGORIES = {
  income: [
    { group: "수입", items: ["월급", "일급", "용돈", "금융소득", "기타 수입"] }
  ],
  expense: [
    { group: "고정지출", items: ["생활비(월세, 공과금 등)", "교통비", "각종 구독료"] },
    { group: "일상지출", items: ["식비", "카페", "취미생활, 인간관계", "자기계발", "생활비", "쇼핑", "기타 지출"] }
  ]
};

function makeInitialCategories() {
  const mk = (arr) => arr.map((g) => ({
    id: crypto.randomUUID(),
    group: g.group,
    items: g.items.map((name) => ({ id: crypto.randomUUID(), name, entries: [] }))
  }));
  return { income: mk(DEFAULT_CATEGORIES.income), expense: mk(DEFAULT_CATEGORIES.expense) };
}

let state = JSON.parse(localStorage.getItem(STORE_KEY) || "null") || {
  activeProject: null,
  completedProjects: []
};

let visibleCompletedCount = 10;
let viewingProjectId = null;
let currentCatType = "income";
let calViewDate = new Date();
let pickingField = null;
let draftStart = "";
let draftEnd = "";
let activeEntryCtx = null;
let contextMenuCtx = null;
let activeCreateAmtInput = null;

function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.toggle("toast-top", !document.getElementById("entry-modal").classList.contains("hidden"));
  el.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add("hidden"), 2200);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function fmtWon(n) {
  return `${Number(n || 0).toLocaleString()}원`;
}

function parseNum(str) {
  return Number(String(str || "").replace(/[^\d]/g, "")) || 0;
}

function fmtDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}/${m}/${day}`;
}

function todayStr() {
  return fmtDate(new Date());
}

function diffDays(s, e) {
  const d1 = new Date(s.replaceAll("/", "-"));
  const d2 = new Date(e.replaceAll("/", "-"));
  return Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1;
}

function getViewingProject() {
  if (viewingProjectId === "active") return state.activeProject;
  return state.completedProjects.find((p) => p.id === viewingProjectId) || null;
}

function calcSums(proj) {
  const sumType = (type) =>
    proj.categories[type].reduce(
      (a, g) => a + g.items.reduce((b, it) => b + it.entries.reduce((c, e) => c + e.amount, 0), 0),
      0
    );
  const inc = sumType("income");
  const exp = sumType("expense");
  return { inc, exp, current: proj.startAmount + inc - exp };
}

function goScreen(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  document.getElementById(`screen-${id}`).classList.add("active");
  if (id === "home") renderHome();
  if (id === "record") renderRecord();
  if (id === "category") renderCategory();
}

function renderHome() {
  const activeCard = document.getElementById("active-project-card");
  const titleEl = document.getElementById("active-project-title");
  const metaEl = document.getElementById("active-project-meta");

  if (state.activeProject) {
    titleEl.textContent = state.activeProject.name;
    metaEl.textContent = `${state.activeProject.startDate} ~ ${state.activeProject.endDate}`;
    activeCard.onclick = () => {
      viewingProjectId = "active";
      goScreen("record");
    };
  } else {
    titleEl.textContent = "진행중인 프로젝트가 없습니다.";
    metaEl.textContent = "새 프로젝트를 생성해 주세요.";
    activeCard.onclick = () => showToast("진행중인 프로젝트가 없습니다.");
  }

  const listEl = document.getElementById("completed-list");
  const sorted = [...state.completedProjects].sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1));
  const slice = sorted.slice(0, visibleCompletedCount);

  if (slice.length === 0) {
    listEl.innerHTML = `<div class="sub-text" style="text-align:center;padding:24px 0;">완료한 프로젝트가 없습니다.</div>`;
  } else {
    listEl.innerHTML = slice.map((p) => {
      const ok = p.success ? `<span class="badge-ok">성공</span>` : `<span class="badge-fail">실패</span>`;
      return `
        <div class="completed-item" data-id="${p.id}">
          <div>
            <div class="name">${esc(p.name)}</div>
            <div class="meta">${p.startDate} ~ ${p.endDate}</div>
          </div>
          ${ok}
        </div>
      `;
    }).join("");
    listEl.querySelectorAll(".completed-item").forEach((el) => {
      el.onclick = () => {
        if (Date.now() - (el._lpAt || 0) < 800) return;
        viewingProjectId = el.dataset.id;
        goScreen("record");
      };
      bindLongPress(el, () => {
        const p = state.completedProjects.find((x) => x.id === el.dataset.id);
        if (!p) return;
        pendingDelete = { type: "project", id: p.id };
        document.getElementById("delete-title").textContent = `‘${p.name}’ 프로젝트를 삭제할까요?`;
        document.getElementById("delete-sub").textContent = "프로젝트의 모든 기록이 삭제되며 되돌릴 수 없습니다.";
        document.getElementById("delete-modal").classList.remove("hidden");
      });
    });
  }

  document.getElementById("btn-load-more").classList.toggle("hidden", sorted.length <= visibleCompletedCount);
}

document.getElementById("btn-load-more").onclick = () => {
  visibleCompletedCount += 10;
  renderHome();
};

document.getElementById("btn-go-create").onclick = () => {
  if (state.activeProject) {
    showToast("진행중인 프로젝트를 먼저 종료해 주세요.");
    return;
  }
  draftStart = "";
  draftEnd = "";
  pickingField = null;
  activeCreateAmtInput = null;
  document.getElementById("input-name").value = "";
  document.getElementById("input-start-amt").value = "";
  document.getElementById("input-target-amt").value = "";
  document.getElementById("input-start-amt").classList.remove("active-input");
  document.getElementById("input-target-amt").classList.remove("active-input");
  document.getElementById("numpad-create").classList.add("hidden");
  document.getElementById("text-start-date").textContent = "yyyy/mm/dd";
  document.getElementById("text-end-date").textContent = "yyyy/mm/dd";
  document.getElementById("create-error").textContent = "";
  document.getElementById("calendar-drawer").classList.remove("open");
  updatePlanBadge();
  goScreen("create");
};

function renderCalendar() {
  const y = calViewDate.getFullYear();
  const m = calViewDate.getMonth();
  document.getElementById("cal-month-label").textContent = `${y}년 ${m + 1}월`;
  document.getElementById("cal-guide").textContent =
    pickingField === "start" ? "시작 날짜를 선택해 주세요. (오늘 이후)" : "종료 날짜를 선택해 주세요. (3일~1년)";

  const grid = document.getElementById("cal-grid");
  grid.innerHTML = "";
  const firstDay = new Date(y, m, 1).getDay();
  const lastDate = new Date(y, m + 1, 0).getDate();
  const today = todayStr();

  for (let i = 0; i < firstDay; i++) grid.appendChild(document.createElement("div"));

  for (let day = 1; day <= lastDate; day++) {
    const dStr = fmtDate(new Date(y, m, day));
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cal-day";
    btn.textContent = day;
    if (dStr < today) btn.disabled = true;
    if (draftStart && draftEnd && dStr > draftStart && dStr < draftEnd) btn.classList.add("in-range");
    if (dStr === draftStart || dStr === draftEnd) btn.classList.add("selected");

    btn.onclick = () => {
      if (pickingField === "start") {
        draftStart = dStr;
        if (draftEnd && draftEnd < draftStart) draftEnd = "";
        document.getElementById("text-start-date").textContent = draftStart;
        document.getElementById("text-end-date").textContent = draftEnd || "yyyy/mm/dd";
        pickingField = "end";
      } else {
        if (!draftStart) {
          draftStart = dStr;
          document.getElementById("text-start-date").textContent = draftStart;
          pickingField = "end";
        } else {
          const days = diffDays(draftStart, dStr);
          if (dStr < draftStart || days < 3 || days > 366) {
            showToast("기간은 최소 3일 ~ 최대 1년이어야 합니다.");
            return;
          }
          draftEnd = dStr;
          document.getElementById("text-end-date").textContent = draftEnd;
          pickingField = null;
          document.getElementById("calendar-drawer").classList.remove("open");
        }
      }
      renderCalendar();
    };
    grid.appendChild(btn);
  }
}

function updateDateBtnHighlight() {
  document.getElementById("btn-start-date").classList.toggle("active-date", pickingField === "start");
  document.getElementById("btn-end-date").classList.toggle("active-date", pickingField === "end");
}

function toggleCalendarField(field) {
  const drawer = document.getElementById("calendar-drawer");
  const isOpen = drawer.classList.contains("open");
  if (isOpen && pickingField === field) {
    pickingField = null;
    drawer.classList.remove("open");
    updateDateBtnHighlight();
    return;
  }
  pickingField = field;
  drawer.classList.add("open");
  updateDateBtnHighlight();
  renderCalendar();
}

document.getElementById("btn-start-date").onclick = () => toggleCalendarField("start");
document.getElementById("btn-end-date").onclick = () => toggleCalendarField("end");
document.getElementById("cal-prev").onclick = () => {
  calViewDate.setMonth(calViewDate.getMonth() - 1);
  renderCalendar();
};
document.getElementById("cal-next").onclick = () => {
  calViewDate.setMonth(calViewDate.getMonth() + 1);
  renderCalendar();
};

function updatePlanBadge() {
  const s = parseNum(document.getElementById("input-start-amt").value);
  const t = parseNum(document.getElementById("input-target-amt").value);
  const badge = document.getElementById("plan-badge");
  if (!s && !t) {
    badge.textContent = "시작·목표 금액을 입력하시면 플랜이 자동으로 설정됩니다.";
  } else if (s === t) {
    badge.textContent = "시작 금액과 목표 금액은 최소 1원 이상 달라야 합니다.";
  } else if (s < t) {
    badge.textContent = "자동 설정: 모으기 플랜";
  } else {
    badge.textContent = "자동 설정: 지키기 플랜";
  }
}

function attachCreateAmountPad(inputId) {
  const el = document.getElementById(inputId);
  el.onclick = () => {
    document.getElementById("input-start-amt").classList.remove("active-input");
    document.getElementById("input-target-amt").classList.remove("active-input");
    el.classList.add("active-input");
    activeCreateAmtInput = el;
    document.getElementById("numpad-create").classList.remove("hidden");
  };
}
attachCreateAmountPad("input-start-amt");
attachCreateAmountPad("input-target-amt");

function applyPadKey(inputEl, key) {
  let raw = String(parseNum(inputEl.value) || "");
  if (key === "del") {
    raw = raw.slice(0, -1);
  } else if (key === "000") {
    raw = raw ? `${raw}000` : "";
  } else {
    raw = `${raw}${key}`;
  }
  const num = Number(raw.slice(0, 12)) || 0;
  inputEl.value = num ? num.toLocaleString() : "";
}

document.querySelectorAll("#numpad-create .pad-key").forEach((btn) => {
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (!activeCreateAmtInput) return;
    applyPadKey(activeCreateAmtInput, btn.dataset.key);
    updatePlanBadge();
  });
});
document.getElementById("btn-hide-numpad-create").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  activeCreateAmtInput = null;
  document.getElementById("input-start-amt").classList.remove("active-input");
  document.getElementById("input-target-amt").classList.remove("active-input");
  document.getElementById("numpad-create").classList.add("hidden");
});


function markInvalid(el) {
  el.classList.remove("invalid");
  void el.offsetWidth;
  el.classList.add("invalid");
  setTimeout(() => el.classList.remove("invalid"), 1200);
}

document.getElementById("btn-create-submit").onclick = () => {
  const nameEl = document.getElementById("input-name");
  const sBtn = document.getElementById("btn-start-date");
  const eBtn = document.getElementById("btn-end-date");
  const sAmtEl = document.getElementById("input-start-amt");
  const tAmtEl = document.getElementById("input-target-amt");
  const err = document.getElementById("create-error");

  const name = nameEl.value.trim();
  const sAmtStr = sAmtEl.value.trim();
  const tAmtStr = tAmtEl.value.trim();
  let missing = false;

  if (!name) { markInvalid(nameEl); missing = true; }
  if (!draftStart) { markInvalid(sBtn); missing = true; }
  if (!draftEnd) { markInvalid(eBtn); missing = true; }
  if (!sAmtStr) { markInvalid(sAmtEl); missing = true; }
  if (!tAmtStr) { markInvalid(tAmtEl); missing = true; }

  if (missing) {
    err.textContent = "비어 있는 칸을 모두 입력해 주세요.";
    return;
  }

  const sAmt = parseNum(sAmtStr);
  const tAmt = parseNum(tAmtStr);
  if (sAmt === tAmt) {
    markInvalid(sAmtEl);
    markInvalid(tAmtEl);
    err.textContent = "시작 금액과 목표 금액이 동일하면 생성할 수 없습니다.";
    return;
  }

  state.activeProject = {
    id: crypto.randomUUID(),
    name,
    startDate: draftStart,
    endDate: draftEnd,
    startAmount: sAmt,
    targetAmount: tAmt,
    plan: sAmt < tAmt ? "save" : "keep",
    categories: makeInitialCategories(),
    ended: false
  };
  save();
  viewingProjectId = "active";
  goScreen("record");
};

function renderRecord() {
  const proj = getViewingProject();
  if (!proj) return goScreen("home");
  const { inc, exp, current } = calcSums(proj);

  document.getElementById("rec-title").textContent = proj.name;
  document.getElementById("rec-period").textContent = `${proj.startDate} ~ ${proj.endDate}`;
  document.getElementById("rec-status-badge").textContent =
    `${proj.plan === "save" ? "모으기 플랜" : "지키기 플랜"}${proj.ended ? " (종료됨 · 읽기 전용)" : ""}`;
  document.getElementById("rec-start-amt").textContent = fmtWon(proj.startAmount);
  document.getElementById("rec-current-amt").textContent = fmtWon(current);
  document.getElementById("rec-target-amt").textContent = fmtWon(proj.targetAmount);
  const incEl = document.getElementById("rec-income-sum");
  const expEl = document.getElementById("rec-expense-sum");
  incEl.textContent = `+${fmtWon(inc)}`;
  expEl.textContent = `-${fmtWon(exp)}`;
  incEl.classList.toggle("long", incEl.textContent.length > 13);
  expEl.classList.toggle("long", expEl.textContent.length > 13);

  const today = todayStr();
  const baseStart = today > proj.startDate ? today : proj.startDate;
  const remainDays = Math.max(1, diffDays(baseStart, proj.endDate));
  if (proj.plan === "save") {
    const gap = Math.max(0, proj.targetAmount - current);
    document.getElementById("rec-guideline").textContent =
      `앞으로 매일 ${fmtWon(Math.ceil(gap / remainDays))} 모으기 (${remainDays}일 남음)`;
  } else {
    const left = Math.max(0, current - proj.targetAmount);
    document.getElementById("rec-guideline").textContent =
      `앞으로 매일 ${fmtWon(Math.floor(left / remainDays))} 이하 쓰기 (${remainDays}일 남음)`;
  }

  document.getElementById("btn-end-project").classList.toggle("hidden", proj.ended);
}

document.getElementById("btn-open-income").onclick = () => {
  currentCatType = "income";
  goScreen("category");
};
document.getElementById("btn-open-expense").onclick = () => {
  currentCatType = "expense";
  goScreen("category");
};

document.getElementById("btn-end-project").onclick = () => {
  document.getElementById("end-modal").classList.remove("hidden");
};
document.getElementById("end-no").onclick = () => {
  document.getElementById("end-modal").classList.add("hidden");
};
document.getElementById("end-yes").onclick = () => {
  const proj = state.activeProject;
  if (proj) {
    const { current } = calcSums(proj);
    proj.ended = true;
    proj.endedAt = new Date().toISOString();
    proj.success = current >= proj.targetAmount;
    state.completedProjects.unshift(proj);
    state.activeProject = null;
    save();
  }
  document.getElementById("end-modal").classList.add("hidden");
  goScreen("home");
};

function bindLongPress(el, cb) {
  let timer;
  const start = () => { timer = setTimeout(() => { el._lpAt = Date.now(); cb(); }, 500); };
  const clear = () => clearTimeout(timer);
  el.addEventListener("touchstart", start, { passive: true });
  el.addEventListener("touchend", clear);
  el.addEventListener("touchmove", clear);
  el.addEventListener("mousedown", start);
  el.addEventListener("mouseup", clear);
  el.addEventListener("mouseleave", clear);
}

function renderCategory() {
  const proj = getViewingProject();
  if (!proj) return goScreen("home");
  document.getElementById("cat-page-title").textContent = currentCatType === "income" ? "벌었어요" : "썼어요";

  const wrap = document.getElementById("cat-sections");
  wrap.innerHTML = "";

  proj.categories[currentCatType].forEach((group) => {
    const gEl = document.createElement("div");
    gEl.className = "cat-group";
    const tEl = document.createElement("div");
    tEl.className = "cat-group-title";
    tEl.textContent = group.group;
    gEl.appendChild(tEl);

    group.items.forEach((item) => {
      const sum = item.entries.reduce((a, e) => a + e.amount, 0);
      const row = document.createElement("div");
      row.className = "cat-row";
      row.innerHTML = `
        <div class="cat-half cat-left">${esc(item.name)}</div>
        <div class="cat-half cat-right">${fmtWon(sum)}</div>
      `;

      const left = row.querySelector(".cat-left");
      const right = row.querySelector(".cat-right");

      left.onclick = () => {
        if (proj.ended) return showToast("종료된 프로젝트는 수정할 수 없습니다.");
        askName("항목 이름 변경", item.name, (v) => {
          item.name = v;
          save();
          renderCategory();
        });
      };

      right.onclick = () => openEntryModal(group.id, item.id);

      if (!proj.ended) {
        bindLongPress(row, () => {
          contextMenuCtx = { groupId: group.id, itemId: item.id };
          document.getElementById("context-title").textContent = item.name;
          document.getElementById("context-modal").classList.remove("hidden");
        });
      }
      gEl.appendChild(row);
    });

    if (!proj.ended) {
      const addBtn = document.createElement("button");
      addBtn.className = "cat-add-btn";
      addBtn.textContent = "(+) 추가";
      addBtn.onclick = () => {
        askName("추가할 항목 이름", "", (v) => {
          group.items.push({ id: crypto.randomUUID(), name: v, entries: [] });
          save();
          renderCategory();
        });
      };
      gEl.appendChild(addBtn);
    }

    wrap.appendChild(gEl);
  });
}

document.getElementById("ctx-close").onclick = () => {
  document.getElementById("context-modal").classList.add("hidden");
};
function findCtxItem() {
  const proj = getViewingProject();
  if (!proj || !contextMenuCtx) return null;
  const group = proj.categories[currentCatType].find((g) => g.id === contextMenuCtx.groupId);
  if (!group) return null;
  const item = group.items.find((i) => i.id === contextMenuCtx.itemId);
  return item ? { group, item } : null;
}

document.getElementById("ctx-rename").onclick = () => {
  const found = findCtxItem();
  document.getElementById("context-modal").classList.add("hidden");
  if (!found) return;
  askName("항목 이름 변경", found.item.name, (v) => {
    found.item.name = v;
    save();
    renderCategory();
  });
};

let pendingDelete = null;

document.getElementById("ctx-delete").onclick = () => {
  const found = findCtxItem();
  document.getElementById("context-modal").classList.add("hidden");
  if (!found) return;
  pendingDelete = { type: "item" };
  document.getElementById("delete-title").textContent = `‘${found.item.name}’ 항목을 삭제할까요?`;
  document.getElementById("delete-sub").textContent = "입력한 내역도 함께 삭제되며 되돌릴 수 없습니다.";
  document.getElementById("delete-modal").classList.remove("hidden");
};
document.getElementById("delete-no").onclick = () => {
  pendingDelete = null;
  document.getElementById("delete-modal").classList.add("hidden");
};
document.getElementById("delete-yes").onclick = () => {
  const pd = pendingDelete;
  pendingDelete = null;
  document.getElementById("delete-modal").classList.add("hidden");
  if (!pd) return;
  if (pd.type === "project") {
    state.completedProjects = state.completedProjects.filter((p) => p.id !== pd.id);
    save();
    renderHome();
    return;
  }
  const found = findCtxItem();
  if (!found) return;
  found.group.items = found.group.items.filter((i) => i.id !== found.item.id);
  save();
  renderCategory();
};

// 이름 입력 모달 (기본 prompt 대체)
let nameCb = null;
function askName(title, initial, cb) {
  nameCb = cb;
  document.getElementById("name-modal-title").textContent = title;
  const input = document.getElementById("name-modal-input");
  input.value = initial || "";
  document.getElementById("name-modal").classList.remove("hidden");
  syncViewport();
  setTimeout(() => { input.focus(); input.select(); }, 60);
}
function closeNameModal() {
  document.getElementById("name-modal").classList.add("hidden");
  document.getElementById("name-modal-input").blur();
  nameCb = null;
}
document.getElementById("name-cancel").onclick = closeNameModal;
document.getElementById("name-confirm").onclick = () => {
  const v = document.getElementById("name-modal-input").value.trim();
  if (!v) { showToast("이름을 입력해 주세요."); return; }
  const cb = nameCb;
  closeNameModal();
  if (cb) cb(v);
};
document.getElementById("name-modal-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); document.getElementById("name-confirm").click(); }
});

// 키보드가 올라와도 모달이 가려지지 않게 '보이는 영역'에 맞추기
function syncViewport() {
  const vv = window.visualViewport;
  const root = document.documentElement.style;
  if (!vv) return;
  root.setProperty("--vvh", `${vv.height}px`);
  root.setProperty("--vvt", `${vv.offsetTop}px`);
}
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", syncViewport);
  window.visualViewport.addEventListener("scroll", syncViewport);
}
syncViewport();

// 팝업 가로 길이 = 화면 폭 × DIALOG_RATIO (0.8 = 80%). 이 숫자만 바꾸면 모든 팝업 크기가 바뀝니다.
const DIALOG_RATIO = 0.8;
function syncDialogScale() {
  const w = window.innerWidth * DIALOG_RATIO;
  const z = Math.min(1.6, Math.max(0.8, w / 340));
  const root = document.documentElement.style;
  root.setProperty("--dz", String(z));
  root.setProperty("--dw", `${w}px`);
}
window.addEventListener("resize", syncDialogScale);
syncDialogScale();

function setEntryMode(mode) {
  const isNum = mode === "num";
  document.getElementById("toggle-num").classList.toggle("active", isNum);
  document.getElementById("toggle-text").classList.toggle("active", !isNum);
  document.getElementById("entry-amount").classList.toggle("hidden", !isNum);
  document.getElementById("numpad-entry").classList.toggle("hidden", !isNum);
  document.getElementById("entry-memo").classList.toggle("hidden", isNum);
  // 메모 칸은 자동으로 포커스하지 않음 (눌렀을 때 화면이 확대/이동되는 것 방지)
  if (isNum) document.getElementById("entry-memo").blur();
}

function updateEntryPreview() {
  const amt = parseNum(document.getElementById("entry-amount").value);
  const memo = document.getElementById("entry-memo").value.trim() || "-";
  document.getElementById("entry-preview").textContent = `금액: ${fmtWon(amt)} · 메모: ${memo}`;
}

function getEntryTarget() {
  const proj = getViewingProject();
  if (!proj || !activeEntryCtx) return null;
  const group = proj.categories[currentCatType].find((g) => g.id === activeEntryCtx.groupId);
  const item = group && group.items.find((i) => i.id === activeEntryCtx.itemId);
  return item ? { proj, group, item } : null;
}

// 수정 중인 내역 표시 + '새 내역 추가' 버튼 보이기/숨기기
function setEditingEntry(entryId) {
  activeEntryCtx.entryId = entryId || null;
  document.getElementById("entry-new-btn").classList.toggle("hidden", !entryId);
  document.getElementById("entry-hint").textContent = entryId ? "선택한 내역을 수정하는 중이에요." : "내역을 눌러 수정해 주세요.";
  document.querySelectorAll("#entry-history-list .history-item").forEach((el) => {
    el.classList.toggle("selected", !!entryId && el.dataset.eid === entryId);
  });
}

function resetEntryForm() {
  document.getElementById("entry-amount").value = "";
  document.getElementById("entry-memo").value = "";
  setEditingEntry(null);
  updateEntryPreview();
  setEntryMode("num");
}

function renderEntryHistory() {
  const t = getEntryTarget();
  if (!t) return;
  const { proj, item } = t;
  const hList = document.getElementById("entry-history-list");
  const sorted = [...item.entries].sort((a, b) => (a.date > b.date ? 1 : -1));
  hList.innerHTML = sorted.length
    ? sorted.map((e) => `
        <div class="history-item" data-eid="${e.id}">
          <span>${fmtWon(e.amount)}</span>
          <span class="h-memo">${esc(e.memo || "-")}</span>
        </div>
      `).join("")
    : `<div class="sub-text" style="text-align:center;padding:12px 0;">아직 기록이 없습니다.</div>`;

  hList.querySelectorAll(".history-item").forEach((el) => {
    el.onclick = () => {
      if (proj.ended) return showToast("종료된 프로젝트는 수정할 수 없습니다.");
      const target = item.entries.find((e) => e.id === el.dataset.eid);
      if (!target) return;
      document.getElementById("entry-amount").value = target.amount.toLocaleString();
      document.getElementById("entry-memo").value = target.memo || "";
      setEditingEntry(target.id);
      updateEntryPreview();
      setEntryMode("num");
    };
  });
  setEditingEntry(activeEntryCtx.entryId);
  hList.scrollTop = hList.scrollHeight;
}

function openEntryModal(groupId, itemId) {
  const proj = getViewingProject();
  const group = proj.categories[currentCatType].find((g) => g.id === groupId);
  const item = group.items.find((i) => i.id === itemId);
  activeEntryCtx = { groupId, itemId, entryId: null };

  document.getElementById("entry-cat-name").textContent = item.name;
  document.querySelector(".input-panel").classList.toggle("hidden", proj.ended);
  document.getElementById("entry-modal").classList.remove("hidden");
  syncViewport();
  renderEntryHistory();
  resetEntryForm();
}

function closeEntryModal() {
  document.getElementById("entry-memo").blur();
  document.getElementById("entry-modal").classList.add("hidden");
}

document.getElementById("entry-new-btn").onclick = () => {
  resetEntryForm();
  renderEntryHistory();
};

document.getElementById("toggle-num").onclick = () => setEntryMode("num");
document.getElementById("toggle-text").onclick = () => setEntryMode("text");

document.querySelectorAll("#numpad-entry .pad-key").forEach((btn) => {
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    applyPadKey(document.getElementById("entry-amount"), btn.dataset.key);
    updateEntryPreview();
  });
});

document.getElementById("entry-memo").addEventListener("input", updateEntryPreview);

document.getElementById("entry-cancel").onclick = closeEntryModal;

document.getElementById("entry-confirm").onclick = () => {
  const t = getEntryTarget();
  if (!t || t.proj.ended) return;
  const { item } = t;
  const amt = parseNum(document.getElementById("entry-amount").value);
  const memo = document.getElementById("entry-memo").value.trim().slice(0, 10);
  const editing = !!activeEntryCtx.entryId;

  if (!amt) {
    // 새 내역을 아무것도 안 적고 확인 → 창 닫기
    if (!editing && !memo) { closeEntryModal(); return; }
    showToast("금액을 입력해 주세요.");
    return;
  }

  if (editing) {
    const target = item.entries.find((e) => e.id === activeEntryCtx.entryId);
    if (target) { target.amount = amt; target.memo = memo; }
  } else {
    item.entries.push({ id: crypto.randomUUID(), amount: amt, memo, date: new Date().toISOString() });
  }
  save();
  renderCategory();
  // 저장 후에도 창은 유지 → 다음 내역 입력 (한 번 더 확인을 누르면 닫힘)
  activeEntryCtx.entryId = null;
  resetEntryForm();
  renderEntryHistory();
  showToast(editing ? "수정했어요." : "저장했어요.");
};

document.querySelectorAll(".btn-back").forEach((btn) => {
  btn.onclick = () => goScreen(btn.dataset.go);
});

setTimeout(() => {
  document.getElementById("splash").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  renderHome();
}, 2000);