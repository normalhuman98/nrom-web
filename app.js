const STORE_KEY = "norm_310_data_v1";

const DEFAULT_CATEGORIES = {
  income: [
    { group: "수입", items: ["월급", "일급", "용돈", "금융소득", "기타 수입"] }
  ],
  expense: [
    { group: "일상지출", items: ["식비", "카페", "취미생활, 인간관계", "자기계발", "생활비", "쇼핑", "기타 지출"] },
    { group: "고정지출", items: ["생활비(월세, 공과금 등)", "교통비", "각종 구독료"] }
  ]
};

function makeInitialCategories() {
  const mk = (arr) => arr.map((g) => ({
    id: crypto.randomUUID(),
    group: g.group,
    items: g.items.map((name) => ({ id: crypto.randomUUID(), name, entries: [], ...(name === "식비" ? { meal: true } : {}) }))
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
let editingProject = false;
let editOrigStart = "";
let recCalDate = new Date();

function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

// 이미 저장된 프로젝트도 '썼어요'에서 일상지출이 먼저 나오도록 순서 정리
(function migrateExpenseOrder() {
  const projs = [state.activeProject, ...(state.completedProjects || [])].filter(Boolean);
  let changed = false;
  projs.forEach((p) => {
    const ex = p.categories && p.categories.expense;
    if (!ex) return;
    // 이름을 바꿔도 '끼니당 평균'이 유지되도록 기존 '식비' 항목에 표시를 달아 둠
    ex.forEach((g) => g.items.forEach((it) => {
      if (it.name === "식비" && it.meal === undefined) { it.meal = true; changed = true; }
    }));
    const iFix = ex.findIndex((g) => g.group === "고정지출");
    const iDay = ex.findIndex((g) => g.group === "일상지출");
    if (iFix >= 0 && iDay >= 0 && iFix < iDay) {
      const [g] = ex.splice(iDay, 1);
      ex.splice(iFix, 0, g);
      changed = true;
    }
  });
  if (changed) save();
})();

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

// 저장된 날짜(ISO 또는 yyyy-mm-dd)를 yymmdd 로 (기기 시간대 기준)
function fmtYYMMDD(v) {
  let d;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ""));
  d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(v);
  if (isNaN(d)) return "";
  return `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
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
  kbClose();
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
  setCreateMode(false);
  draftStart = "";
  draftEnd = "";
  pickingField = null;
  kbClose();
  document.getElementById("input-name").value = "";
  document.getElementById("input-start-amt").value = "";
  document.getElementById("input-target-amt").value = "";
  document.getElementById("input-start-amt").classList.remove("active-input");
  document.getElementById("input-target-amt").classList.remove("active-input");
  document.getElementById("text-start-date").textContent = "yyyy/mm/dd";
  document.getElementById("text-end-date").textContent = "yyyy/mm/dd";
  document.getElementById("create-error").textContent = "";
  document.getElementById("calendar-drawer").classList.remove("open");
  updatePlanBadge();
  goScreen("create");
};

// 생성/수정 모드 전환 (같은 화면을 재사용)
function setCreateMode(edit) {
  editingProject = edit;
  document.getElementById("create-heading").classList.toggle("hidden", !edit);
  document.getElementById("btn-create-submit").textContent = edit ? "수정 완료" : "시작하기";
  const back = document.getElementById("btn-create-back");
  back.dataset.go = edit ? "record" : "home";
  back.textContent = edit ? "← 기록 화면으로 이동" : "← 목록으로 이동";
}

// 달력에서 선택 가능한 가장 이른 날짜 (수정 시에는 기존 시작일도 선택 가능)
function calMinDate() {
  const t = todayStr();
  return editingProject && editOrigStart && editOrigStart < t ? editOrigStart : t;
}

function renderCalendar() {
  const y = calViewDate.getFullYear();
  const m = calViewDate.getMonth();
  document.getElementById("cal-month-label").textContent = `${y}년 ${m + 1}월`;
  document.getElementById("cal-guide").textContent =
    pickingField === "start" ? (editingProject ? "시작 날짜를 선택해 주세요." : "시작 날짜를 선택해 주세요. (오늘 이후)") : "종료 날짜를 선택해 주세요. (3일~1년)";

  const grid = document.getElementById("cal-grid");
  grid.innerHTML = "";
  const firstDay = new Date(y, m, 1).getDay();
  const lastDate = new Date(y, m + 1, 0).getDate();
  const today = calMinDate();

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
  kbClose();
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

// 생성 화면 입력칸 → 공용 자판 연결
["input-start-amt", "input-target-amt"].forEach((id) => {
  const el = document.getElementById(id);
  el.addEventListener("click", () => kbOpen(el, "num"));
  el.addEventListener("input", updatePlanBadge);
});
document.getElementById("input-name").addEventListener("click", (e) => {
  kbOpen(e.currentTarget, "text", { onDone: kbClose });
});

function applyPadKey(inputEl, key) {
  let raw = String(parseNum(inputEl.value) || "");
  if (key === "del") {
    raw = raw.slice(0, -1);
  } else if (key === "00" || key === "000") {
    raw = raw ? `${raw}${key}` : "";
  } else {
    raw = `${raw}${key}`;
  }
  const num = Number(raw.slice(0, 12)) || 0;
  inputEl.value = num ? num.toLocaleString() : "";
}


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

  if (editingProject && state.activeProject) {
    const p = state.activeProject;
    p.name = name;
    p.startDate = draftStart;
    p.endDate = draftEnd;
    p.startAmount = sAmt;
    p.targetAmount = tAmt;
    p.plan = sAmt < tAmt ? "save" : "keep";
    save();
    setCreateMode(false);
    viewingProjectId = "active";
    goScreen("record");
    showToast("프로젝트를 수정했어요.");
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
  document.getElementById("btn-edit-project").classList.toggle("hidden", proj.ended);
  document.getElementById("rec-cal-drawer").classList.remove("open");
  document.getElementById("rec-summary").classList.remove("open");
}

// ---- 기록 화면: 프로젝트명/기간 칸을 누르면 달력 펼침 (보기 전용) ----
function renderRecCalendar() {
  const proj = getViewingProject();
  if (!proj) return;
  const y = recCalDate.getFullYear();
  const m = recCalDate.getMonth();
  document.getElementById("rec-cal-label").textContent = `${y}년 ${m + 1}월`;
  const grid = document.getElementById("rec-cal-grid");
  grid.innerHTML = "";
  const firstDay = new Date(y, m, 1).getDay();
  const lastDate = new Date(y, m + 1, 0).getDate();
  const today = todayStr();
  for (let i = 0; i < firstDay; i++) grid.appendChild(document.createElement("div"));
  for (let day = 1; day <= lastDate; day++) {
    const dStr = fmtDate(new Date(y, m, day));
    const el = document.createElement("div");
    el.className = "cal-day view";
    el.textContent = day;
    if (dStr === proj.startDate || dStr === proj.endDate) el.classList.add("selected");
    else if (dStr > proj.startDate && dStr < proj.endDate) el.classList.add("in-range");
    if (dStr === today) el.classList.add("today");
    grid.appendChild(el);
  }
}

document.getElementById("rec-summary").onclick = () => {
  const proj = getViewingProject();
  if (!proj) return;
  const drawer = document.getElementById("rec-cal-drawer");
  const open = !drawer.classList.contains("open");
  drawer.classList.toggle("open", open);
  document.getElementById("rec-summary").classList.toggle("open", open);
  if (open) {
    const t = todayStr();
    const base = t >= proj.startDate && t <= proj.endDate ? new Date() : new Date(`${proj.startDate.replaceAll("/", "-")}T00:00:00`);
    recCalDate = new Date(base.getFullYear(), base.getMonth(), 1);
    renderRecCalendar();
  }
};
document.getElementById("rec-cal-prev").onclick = () => { recCalDate.setMonth(recCalDate.getMonth() - 1); renderRecCalendar(); };
document.getElementById("rec-cal-next").onclick = () => { recCalDate.setMonth(recCalDate.getMonth() + 1); renderRecCalendar(); };

// ---- 프로젝트 수정: 생성 화면을 현재 값으로 채워서 재사용 ----
document.getElementById("btn-edit-project").onclick = () => {
  const p = state.activeProject;
  if (!p || viewingProjectId !== "active") return;
  setCreateMode(true);
  editOrigStart = p.startDate;
  draftStart = p.startDate;
  draftEnd = p.endDate;
  pickingField = null;
  kbClose();
  document.getElementById("input-name").value = p.name;
  document.getElementById("input-start-amt").value = p.startAmount.toLocaleString();
  document.getElementById("input-target-amt").value = p.targetAmount.toLocaleString();
  document.getElementById("text-start-date").textContent = p.startDate;
  document.getElementById("text-end-date").textContent = p.endDate;
  document.getElementById("create-error").textContent = "";
  document.getElementById("calendar-drawer").classList.remove("open");
  updateDateBtnHighlight();
  calViewDate = new Date();
  updatePlanBadge();
  goScreen("create");
};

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

      // 식비: 끼니당 평균 (내역 1건 = 1끼 기준)
      if (currentCatType === "expense" && (item.meal || item.name === "식비")) {
        const n = item.entries.length;
        const avg = n ? Math.round(sum / n) : 0;
        const sub = document.createElement("div");
        sub.className = "cat-sub-row";
        sub.innerHTML = `<span>끼니당 평균 식비</span><span class="cat-sub-val">${n ? `${fmtWon(avg)} (${n}끼)` : "기록 없음"}</span>`;
        gEl.appendChild(sub);
      }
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
  // 기존 이름이 있으면 처음 누르는 키가 전체를 대체 (예전 '전체 선택' 동작과 동일)
  kbOpen(input, "text", { onDone: nameConfirm, selectAll: !!initial });
}
function closeNameModal() {
  kbClose();
  document.getElementById("name-modal").classList.add("hidden");
  nameCb = null;
}
function nameConfirm() {
  const v = document.getElementById("name-modal-input").value.trim();
  if (!v) { showToast("이름을 입력해 주세요."); return; }
  const cb = nameCb;
  closeNameModal();
  if (cb) cb(v);
}
// 팝업 바깥(어두운 영역)을 누르면 취소
document.getElementById("name-modal").addEventListener("click", (e) => {
  if (e.target.id === "name-modal") closeNameModal();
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
  document.getElementById("entry-memo").classList.toggle("hidden", isNum);
  // 숫자 ↔ 메모 전환 시에도 자판은 내려가지 않고 그대로 유지된 채 종류만 바뀜
  const t = getEntryTarget();
  const modalOpen = !document.getElementById("entry-modal").classList.contains("hidden");
  if (modalOpen && t && !t.proj.ended) {
    if (isNum) kbOpen(document.getElementById("entry-amount"), "num", { onDone: entryConfirm });
    else kbOpen(document.getElementById("entry-memo"), "text", { onDone: entryConfirm });
  }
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
  document.getElementById("entry-hint").textContent = entryId ? "선택한 내역을 수정하는 중이에요." : "내역을 눌러 수정 · 빈 곳을 누르면 닫혀요";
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

// ---- 내역 삭제 팝업: 삭제 / 닫기 ----
let pendingEntryDel = null;

function askDeleteEntry(entryId) {
  const t = getEntryTarget();
  if (!t || t.proj.ended) return;
  const e = t.item.entries.find((x) => x.id === entryId);
  if (!e) return;
  pendingEntryDel = entryId;
  kbClose();   // 팝업이 자판에 가려지지 않게 잠시 내림
  document.getElementById("entry-del-title").textContent =
    `${fmtWon(e.amount)}${e.memo ? ` · ${e.memo}` : ""} (${fmtYYMMDD(e.date)})`;
  document.getElementById("entry-del-modal").classList.remove("hidden");
}

function closeEntryDelPopup() {
  pendingEntryDel = null;
  document.getElementById("entry-del-modal").classList.add("hidden");
  // 닫으면 자판을 다시 올려 입력을 이어가게 함
  const t = getEntryTarget();
  const modalOpen = !document.getElementById("entry-modal").classList.contains("hidden");
  if (modalOpen && t && !t.proj.ended) {
    setEntryMode(document.getElementById("toggle-num").classList.contains("active") ? "num" : "text");
  }
}

document.getElementById("entry-del-no").onclick = closeEntryDelPopup;
document.getElementById("entry-del-modal").addEventListener("click", (e) => {
  if (e.target.id === "entry-del-modal") closeEntryDelPopup();
});
document.getElementById("entry-del-yes").onclick = () => {
  const id = pendingEntryDel;
  const t = getEntryTarget();
  if (id && t && !t.proj.ended) {
    t.item.entries = t.item.entries.filter((e) => e.id !== id);
    save();
    renderCategory();
    // 지우려는 내역을 수정하던 중이었다면 입력칸도 초기화
    if (activeEntryCtx.entryId === id) resetEntryForm();
    renderEntryHistory();
    showToast("삭제했어요.");
  }
  closeEntryDelPopup();
};

function renderEntryHistory() {
  const t = getEntryTarget();
  if (!t) return;
  const { proj, item } = t;
  const hList = document.getElementById("entry-history-list");
  const sorted = [...item.entries].sort((a, b) => (a.date > b.date ? 1 : -1));
  hList.innerHTML = sorted.length
    ? sorted.map((e) => `
        <div class="history-item" data-eid="${e.id}">
          <span class="h-amt">${fmtWon(e.amount)}</span>
          <span class="h-memo">${esc(e.memo || "-")}</span>
          <span class="h-date">${fmtYYMMDD(e.date)}</span>
        </div>
      `).join("")
    : `<div class="sub-text" style="text-align:center;padding:12px 0;">아직 기록이 없습니다.</div>`;

  hList.querySelectorAll(".history-item").forEach((el) => {
    el.onclick = () => {
      if (Date.now() - (el._lpAt || 0) < 800) return;
      if (proj.ended) return showToast("종료된 프로젝트는 수정할 수 없습니다.");
      const target = item.entries.find((e) => e.id === el.dataset.eid);
      if (!target) return;
      document.getElementById("entry-amount").value = target.amount.toLocaleString();
      document.getElementById("entry-memo").value = target.memo || "";
      setEditingEntry(target.id);
      updateEntryPreview();
      setEntryMode("num");
    };
    if (!proj.ended) bindLongPress(el, () => askDeleteEntry(el.dataset.eid));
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
  kbClose();
  document.getElementById("entry-modal").classList.add("hidden");
}

document.getElementById("entry-new-btn").onclick = () => {
  resetEntryForm();
  renderEntryHistory();
};

document.getElementById("toggle-num").onclick = () => setEntryMode("num");
document.getElementById("toggle-text").onclick = () => setEntryMode("text");

document.getElementById("entry-amount").addEventListener("click", () => kbOpen(document.getElementById("entry-amount"), "num", { onDone: entryConfirm }));
document.getElementById("entry-amount").addEventListener("input", updateEntryPreview);
document.getElementById("entry-memo").addEventListener("click", () => kbOpen(document.getElementById("entry-memo"), "text", { onDone: entryConfirm }));
document.getElementById("entry-memo").addEventListener("input", updateEntryPreview);

// 완료 키: 숫자 입력 중이면 메모로 넘어가고, 메모 입력 중이면 저장하고 창을 닫음
//  (아무것도 입력하지 않은 상태에서 완료를 누르면 그냥 닫힘)
function entryConfirm() {
  const t = getEntryTarget();
  if (!t || t.proj.ended) { closeEntryModal(); return; }
  const { item } = t;
  const inNum = document.getElementById("toggle-num").classList.contains("active");
  const amt = parseNum(document.getElementById("entry-amount").value);
  const memo = document.getElementById("entry-memo").value.trim().slice(0, 10);
  const editing = !!activeEntryCtx.entryId;

  if (!amt) {
    if (!editing && !memo) { closeEntryModal(); return; }
    setEntryMode("num");
    showToast("금액을 입력해 주세요.");
    return;
  }

  if (inNum) {            // 금액 입력 끝 → 메모 입력으로 자동 전환
    setEntryMode("text");
    return;
  }

  // 메모 입력 끝 → 저장하고 닫기
  if (editing) {
    const target = item.entries.find((e) => e.id === activeEntryCtx.entryId);
    if (target) { target.amount = amt; target.memo = memo; }
  } else {
    item.entries.push({ id: crypto.randomUUID(), amount: amt, memo, date: new Date().toISOString() });
  }
  save();
  renderCategory();
  closeEntryModal();
  showToast(editing ? "수정했어요." : "저장했어요.");
}

// 위쪽 내역 영역의 빈 곳을 누르면 닫기 (내역/새 내역 버튼 제외)
document.querySelector(".history-panel").addEventListener("click", (e) => {
  if (e.target.closest(".history-item, #entry-new-btn")) return;
  closeEntryModal();
});

document.querySelectorAll(".btn-back").forEach((btn) => {
  btn.onclick = () => goScreen(btn.dataset.go);
});


/* ============================================================
   공용 자판: 숫자 / 한글(두벌식) / 영문
   모든 입력칸이 같은 자판을 쓰고, 아래에서 위로 올라옵니다.
   ============================================================ */
const kbEl = document.getElementById("kb");
const kb = { target: null, mode: "num", lang: "ko", shift: false, composing: false, onDone: null, replaceNext: false };

// ---- 한글 조합 ----
const CHO = [..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"];
const JUNG = [..."ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"];
const JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const VOWEL_COMBO = { "ㅗㅏ": "ㅘ", "ㅗㅐ": "ㅙ", "ㅗㅣ": "ㅚ", "ㅜㅓ": "ㅝ", "ㅜㅔ": "ㅞ", "ㅜㅣ": "ㅟ", "ㅡㅣ": "ㅢ" };
const VOWEL_SPLIT = { "ㅘ": "ㅗ", "ㅙ": "ㅗ", "ㅚ": "ㅗ", "ㅝ": "ㅜ", "ㅞ": "ㅜ", "ㅟ": "ㅜ", "ㅢ": "ㅡ" };
const JONG_COMBO = { "ㄱㅅ": "ㄳ", "ㄴㅈ": "ㄵ", "ㄴㅎ": "ㄶ", "ㄹㄱ": "ㄺ", "ㄹㅁ": "ㄻ", "ㄹㅂ": "ㄼ", "ㄹㅅ": "ㄽ", "ㄹㅌ": "ㄾ", "ㄹㅍ": "ㄿ", "ㄹㅎ": "ㅀ", "ㅂㅅ": "ㅄ" };
const JONG_SPLIT = { "ㄳ": ["ㄱ", "ㅅ"], "ㄵ": ["ㄴ", "ㅈ"], "ㄶ": ["ㄴ", "ㅎ"], "ㄺ": ["ㄹ", "ㄱ"], "ㄻ": ["ㄹ", "ㅁ"], "ㄼ": ["ㄹ", "ㅂ"], "ㄽ": ["ㄹ", "ㅅ"], "ㄾ": ["ㄹ", "ㅌ"], "ㄿ": ["ㄹ", "ㅍ"], "ㅀ": ["ㄹ", "ㅎ"], "ㅄ": ["ㅂ", "ㅅ"] };
const KO_SHIFT = { "ㅂ": "ㅃ", "ㅈ": "ㅉ", "ㄷ": "ㄸ", "ㄱ": "ㄲ", "ㅅ": "ㅆ", "ㅐ": "ㅒ", "ㅔ": "ㅖ" };

const isSyl = (ch) => !!ch && ch >= "가" && ch <= "힣";
const isVowelJamo = (c) => JUNG.includes(c);
const isConsJamo = (c) => c >= "ㄱ" && c <= "ㅎ";
const isJamo = (c) => isVowelJamo(c) || isConsJamo(c);
const mkSyl = (cho, jung, jong) =>
  String.fromCharCode(0xac00 + (CHO.indexOf(cho) * 21 + JUNG.indexOf(jung)) * 28 + JONG.indexOf(jong));
function decompose(ch) {
  const code = ch.charCodeAt(0) - 0xac00;
  return { cho: CHO[Math.floor(code / 588)], jung: JUNG[Math.floor((code % 588) / 28)], jong: JONG[code % 28] };
}

function composeJamo(v, c) {
  const last = v.slice(-1);
  const head = v.slice(0, -1);
  if (isConsJamo(c)) {
    if (isSyl(last)) {
      const d = decompose(last);
      if (d.jong === "") {
        if (JONG.includes(c)) return head + mkSyl(d.cho, d.jung, c);
      } else {
        const combo = JONG_COMBO[d.jong + c];
        if (combo) return head + mkSyl(d.cho, d.jung, combo);
      }
    }
    return v + c;
  }
  // 모음
  if (isSyl(last)) {
    const d = decompose(last);
    if (d.jong === "") {
      const cv = VOWEL_COMBO[d.jung + c];
      return cv ? head + mkSyl(d.cho, cv, "") : v + c;
    }
    let keep = "";
    let move = d.jong;
    const sp = JONG_SPLIT[d.jong];
    if (sp) { keep = sp[0]; move = sp[1]; }
    return head + mkSyl(d.cho, d.jung, keep) + mkSyl(move, c, "");
  }
  if (isConsJamo(last) && CHO.includes(last)) return head + mkSyl(last, c, "");
  if (isVowelJamo(last) && VOWEL_COMBO[last + c]) return head + VOWEL_COMBO[last + c];
  return v + c;
}

function backspaceHangul(v) {
  if (!v) return v;
  const last = v.slice(-1);
  const head = v.slice(0, -1);
  if (isSyl(last)) {
    const d = decompose(last);
    if (d.jong) {
      const sp = JONG_SPLIT[d.jong];
      return head + mkSyl(d.cho, d.jung, sp ? sp[0] : "");
    }
    if (VOWEL_SPLIT[d.jung]) return head + mkSyl(d.cho, VOWEL_SPLIT[d.jung], "");
    return head + d.cho;
  }
  if (VOWEL_SPLIT[last]) return head + VOWEL_SPLIT[last];
  return head;
}

// ---- 자판 그리기 (한글/영문) ----
const KB_ROWS = {
  en: ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
  ko: ["ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ", "ㅁㄴㅇㄹㅎㅗㅓㅏㅣ", "ㅋㅌㅊㅍㅠㅜㅡ"]
};

function renderTextKeys() {
  const rows = KB_ROWS[kb.lang];
  const label = (ch) => {
    if (kb.lang === "en") return kb.shift ? ch.toUpperCase() : ch;
    return kb.shift && KO_SHIFT[ch] ? KO_SHIFT[ch] : ch;
  };
  const key = (ch, extra = "") => `<button type="button" class="kb-key ${extra}" data-k="${ch}">${ch}</button>`;
  const fn = (k, text, flex, extra = "") => `<button type="button" class="kb-key kb-fn ${extra}" style="flex:${flex}" data-k="${k}">${text}</button>`;
  const spacer = `<span class="kb-spacer"></span>`;

  const r1 = [...rows[0]].map((c) => key(label(c))).join("");
  const r2 = spacer + [...rows[1]].map((c) => key(label(c))).join("") + spacer;
  const r3 = fn("SHIFT", "⇧", 1.5, kb.shift ? "on" : "") + [...rows[2]].map((c) => key(label(c))).join("") + fn("BKSP", "←", 1.5);
  const r4 = fn("LANG", kb.lang === "ko" ? "한/영" : "영/한", 1.6) + key(",", "kb-sm") +
    `<button type="button" class="kb-key kb-space" style="flex:4" data-k="SPACE">띄어쓰기</button>` +
    key(".", "kb-sm") + fn("DONE", "완료", 1.8, "kb-done");

  document.getElementById("kb-text").innerHTML =
    [r1, r2, r3, r4].map((r) => `<div class="kb-row">${r}</div>`).join("");
  document.getElementById("kb-label").textContent = kb.lang === "ko" ? "한글" : "영문";
}

// ---- 열기/닫기 ----
function kbSetTarget(el) {
  if (kb.target && kb.target !== el) kb.target.classList.remove("active-input", "kb-selected");
  kb.target = el;
  if (el) el.classList.add("active-input");
}

function kbOpen(el, mode, opts = {}) {
  const changed = kb.target !== el;
  kbSetTarget(el);
  kb.mode = mode;
  kb.onDone = opts.onDone || null;
  kb.composing = false;
  kb.shift = false;
  kb.replaceNext = !!opts.selectAll && !!el.value;
  el.classList.toggle("kb-selected", kb.replaceNext);

  const isNum = mode === "num";
  kbEl.classList.toggle("is-num", isNum);
  document.body.classList.toggle("kb-mode-num", isNum);
  document.body.classList.toggle("kb-mode-text", !isNum);
  if (isNum) document.getElementById("kb-label").textContent = "숫자";
  else renderTextKeys();

  document.body.classList.add("kb-open");
  kbEl.classList.add("open");
  kbEl.setAttribute("aria-hidden", "false");

  // 생성 화면: 선택한 칸이 자판에 가려지지 않게 스크롤
  if (el.closest("#screen-create") && changed) {
    setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 280);
  }
}

function kbClose() {
  if (kb.target) kb.target.classList.remove("active-input", "kb-selected");
  kb.target = null;
  kb.onDone = null;
  kb.composing = false;
  kb.shift = false;
  document.body.classList.remove("kb-open");
  kbEl.classList.remove("open");
  kbEl.setAttribute("aria-hidden", "true");
}

// ---- 키 입력 ----
function kbFire(el) {
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function kbPress(k) {
  const el = kb.target;
  if (!el) return;

  if (k === "HIDE") { kbClose(); return; }
  if (k === "DONE") { const cb = kb.onDone; if (cb) cb(); else kbClose(); return; }
  if (k === "SHIFT") { kb.shift = !kb.shift; renderTextKeys(); return; }
  if (k === "LANG") { kb.lang = kb.lang === "ko" ? "en" : "ko"; kb.composing = false; kb.shift = false; renderTextKeys(); return; }

  // 숫자 칸
  if (kb.mode === "num") {
    applyPadKey(el, k === "BKSP" ? "del" : k);
    kbFire(el);
    return;
  }

  // 글자 칸
  const max = el.maxLength > 0 ? el.maxLength : Infinity;
  let v = el.value;
  if (kb.replaceNext) { v = ""; kb.replaceNext = false; el.classList.remove("kb-selected"); if (k === "BKSP") { el.value = ""; kbFire(el); return; } }

  if (k === "BKSP") {
    v = backspaceHangul(v);
    el.value = v;
    const last = v.slice(-1);
    kb.composing = isSyl(last) || isJamo(last);
    kbFire(el);
    return;
  }

  const c = k === "SPACE" ? " " : k;
  let nv;
  if (kb.composing && isJamo(c)) nv = composeJamo(v, c);
  else nv = v + c;
  if (nv.length > max) return;
  el.value = nv;
  kb.composing = isJamo(c);
  if (kb.shift) { kb.shift = false; renderTextKeys(); }
  kbFire(el);
}

// 손가락이 닿는 순간 입력 (포커스 이동/확대 방지), 지우기는 꾹 누르면 연속 삭제
let kbRepeat = null;
function kbStopRepeat() { clearTimeout(kbRepeat); clearInterval(kbRepeat); kbRepeat = null; }
kbEl.addEventListener("pointerdown", (e) => {
  const btn = e.target.closest("[data-k]");
  if (!btn) return;
  e.preventDefault();
  const k = btn.dataset.k;
  kbPress(k);
  if (k === "BKSP") {
    kbStopRepeat();
    kbRepeat = setTimeout(() => { kbRepeat = setInterval(() => kbPress("BKSP"), 70); }, 420);
  }
});
["pointerup", "pointercancel", "pointerleave"].forEach((ev) => kbEl.addEventListener(ev, kbStopRepeat));
kbEl.addEventListener("contextmenu", (e) => e.preventDefault());

setTimeout(() => {
  document.getElementById("splash").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  renderHome();
}, 2000);