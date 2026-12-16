import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app-check.js";
import { getAI, getGenerativeModel, GoogleAIBackend } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-ai.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const CATEGORIES = {
  work: { label: "工作", color: "work" }, personal: { label: "個人", color: "personal" },
  study: { label: "學習", color: "study" }, health: { label: "健康", color: "health" }, other: { label: "其他", color: "other" }
};
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const todayKey = dateKey(new Date());
const safeParse = (value) => { try { return JSON.parse(value); } catch { return null; } };
const localKey = "daylight-events-v1";
const config = window.DAYLIGHT_FIREBASE_CONFIG || {};
const firebaseReady = Boolean(config.apiKey && !config.apiKey.startsWith("YOUR_") && config.projectId && !config.projectId.startsWith("YOUR_") && config.appId && !config.appId.startsWith("YOUR_"));

let events = [];
let activeUser = null;
let firestore = null;
let auth = null;
let aiModel = null;
let stopEvents = null;
let visibleDate = new Date();
let selectedDate = todayKey;
let currentView = "calendar";
let activeCategory = "all";
let toastTimer;

function sampleEvents() {
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const dayAfter = new Date(); dayAfter.setDate(dayAfter.getDate() + 2);
  return [
    { id: "sample-1", title: "整理這週的待辦", date: todayKey, start: "09:30", end: "10:00", category: "work", location: "書桌", description: "先挑出今天最重要的三件事", done: false },
    { id: "sample-2", title: "午餐和散步", date: todayKey, start: "12:00", end: "13:00", category: "personal", location: "附近街區", description: "離開螢幕休息一下", done: false },
    { id: "sample-3", title: "讀書時間", date: dateKey(tomorrow), start: "19:00", end: "20:30", category: "study", location: "家裡", description: "把進度切成容易完成的小段", done: false },
    { id: "sample-4", title: "留給自己的早晨", date: dateKey(dayAfter), start: "08:30", end: "09:00", category: "health", location: "", description: "伸展和一杯溫水", done: false }
  ];
}

function saveLocal() { localStorage.setItem(localKey, JSON.stringify(events)); }
function loadLocal() {
  const saved = safeParse(localStorage.getItem(localKey));
  events = Array.isArray(saved) ? saved : sampleEvents();
  if (!Array.isArray(saved)) saveLocal();
}
function eventDateTime(event) { return `${event.date}T${event.start || "00:00"}`; }
function eventsForDay(day) { return events.filter((event) => event.date === day && (activeCategory === "all" || event.category === activeCategory)).sort((a, b) => a.start.localeCompare(b.start)); }
function safeText(value = "") { return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
function niceDate(day, options = { month: "long", day: "numeric", weekday: "long" }) { const [year, month, date] = day.split("-").map(Number); return new Intl.DateTimeFormat("zh-TW", options).format(new Date(year, month - 1, date)); }
function showToast(message) { const el = $("#toast"); el.textContent = message; el.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2300); }

function renderCategories() {
  const items = [["all", "全部行程"], ...Object.entries(CATEGORIES).map(([key, item]) => [key, item.label])];
  $("#categoryNav").innerHTML = items.map(([key, label]) => `<button class="category-link ${activeCategory === key ? "selected" : ""}" data-category="${key}"><i class="category-dot ${key === "all" ? "personal" : key}"></i>${label}</button>`).join("");
  $$(".category-link").forEach((button) => button.addEventListener("click", () => { activeCategory = button.dataset.category; render(); }));
}

function renderStats() {
  const now = new Date();
  const startOfWeek = new Date(now); startOfWeek.setDate(now.getDate() - now.getDay());
  const endOfWeek = new Date(startOfWeek); endOfWeek.setDate(startOfWeek.getDate() + 7);
  const todayEvents = events.filter((event) => event.date === todayKey);
  const thisWeek = events.filter((event) => { const value = new Date(`${event.date}T00:00:00`); return value >= startOfWeek && value < endOfWeek; });
  $("#todayCount").textContent = todayEvents.length;
  $("#weekCount").textContent = thisWeek.length;
  $("#doneCount").textContent = events.filter((event) => event.done).length;
  $("#navCount").textContent = events.length;
  $("#todayLabel").textContent = `個人行程 · ${niceDate(todayKey, { month: "long", day: "numeric", weekday: "long" })}`;
}

function renderCalendar() {
  $("#monthTitle").textContent = `${visibleDate.getFullYear()} 年 ${visibleDate.getMonth() + 1} 月`;
  const firstWeekday = new Date(visibleDate.getFullYear(), visibleDate.getMonth(), 1).getDay();
  const daysInMonth = new Date(visibleDate.getFullYear(), visibleDate.getMonth() + 1, 0).getDate();
  const daysInPrevious = new Date(visibleDate.getFullYear(), visibleDate.getMonth(), 0).getDate();
  const cells = WEEKDAYS.map((day) => `<div class="weekday">${day}</div>`);
  for (let index = 0; index < 42; index++) {
    let day; let muted = false; let monthOffset = 0;
    if (index < firstWeekday) { day = daysInPrevious - firstWeekday + index + 1; muted = true; monthOffset = -1; }
    else if (index >= firstWeekday + daysInMonth) { day = index - firstWeekday - daysInMonth + 1; muted = true; monthOffset = 1; }
    else day = index - firstWeekday + 1;
    const date = new Date(visibleDate.getFullYear(), visibleDate.getMonth() + monthOffset, day);
    const key = dateKey(date);
    const items = eventsForDay(key);
    const visible = items.slice(0, 2).map((event) => `<div class="day-event ${CATEGORIES[event.category]?.color || "personal"}" title="${safeText(event.title)}">${safeText(event.title)}</div>`).join("");
    const extra = items.length > 2 ? `<div class="more-events">+${items.length - 2} 項</div>` : "";
    cells.push(`<div class="calendar-day ${muted ? "muted" : ""} ${key === todayKey ? "today" : ""} ${key === selectedDate ? "selected" : ""}" data-date="${key}"><span class="day-number">${day}</span>${visible}${extra}</div>`);
  }
  $("#calendarGrid").innerHTML = cells.join("");
  $$(".calendar-day").forEach((cell) => cell.addEventListener("click", () => { selectedDate = cell.dataset.date; const date = new Date(`${selectedDate}T00:00:00`); visibleDate = date; render(); }));
}

function renderDayPanel() {
  const list = eventsForDay(selectedDate);
  $("#selectedDateTitle").textContent = selectedDate === todayKey ? "今天" : niceDate(selectedDate, { month: "long", day: "numeric", weekday: "short" });
  const dayLabel = selectedDate === todayKey ? "今天" : "這天";
  $("#dayScheduleCount").textContent = list.length ? `${dayLabel}有 ${list.length} 項安排` : `${dayLabel}還沒有安排`;
  $("#dayScheduleSubtitle").textContent = list.length ? "照著自己的節奏，一件一件來。" : "留一些空白給自己也很好。";
  if (!list.length) {
    $("#dayEvents").innerHTML = `<div class="empty-day"><div class="empty-mark">✳</div><strong>這一天還沒有行程</strong><p>有想記下的安排嗎？<br>現在新增也來得及。</p></div>`;
    return;
  }
  $("#dayEvents").innerHTML = list.map((event) => `<article class="day-event-card ${CATEGORIES[event.category]?.color || "personal"}"><time class="event-time">${safeText(event.start)}</time><i class="event-line"></i><div class="event-summary"><strong>${safeText(event.title)}</strong><small>${safeText(event.location || CATEGORIES[event.category]?.label || "個人行程")}${event.done ? " · 已完成" : ""}</small><button class="event-complete" data-toggle-done="${event.id}">${event.done ? "✓ 已完成 · 撤銷" : "○ 標記完成"}</button></div></article>`).join("");
  $$('[data-toggle-done]').forEach((button) => button.addEventListener("click", (e) => { e.stopPropagation(); toggleDone(button.dataset.toggleDone); }));
}

function getFilteredEvents() {
  const search = $("#searchInput").value.trim().toLowerCase();
  const category = $("#categoryFilter").value;
  const status = $("#statusFilter").value;
  return events.filter((event) => {
    const text = `${event.title} ${event.location || ""} ${event.description || ""}`.toLowerCase();
    return (!search || text.includes(search)) && (category === "all" || event.category === category) && (status === "all" || (status === "done" ? event.done : !event.done));
  }).sort((a, b) => eventDateTime(a).localeCompare(eventDateTime(b)));
}

function renderList() {
  const list = getFilteredEvents();
  $("#listSubtitle").textContent = `${list.length} 項安排，依照日期整理`;
  if (!list.length) { $("#eventList").innerHTML = `<div class="empty-list">✳<strong>沒有符合的行程</strong>試著調整搜尋或篩選條件。</div>`; return; }
  const groups = new Map();
  for (const event of list) { if (!groups.has(event.date)) groups.set(event.date, []); groups.get(event.date).push(event); }
  $("#eventList").innerHTML = [...groups].map(([day, items]) => `<div class="list-date-heading">${day === todayKey ? "今天 · " : ""}${niceDate(day, { month: "long", day: "numeric", weekday: "long" })}</div>${items.map((event) => `<article class="list-event ${CATEGORIES[event.category]?.color || "personal"}" data-edit-event="${event.id}"><time class="list-event-time">${safeText(event.start)} – ${safeText(event.end)}</time><i class="list-event-bar"></i><div class="list-event-main"><strong>${safeText(event.title)}</strong><small>${CATEGORIES[event.category]?.label || "個人"}${event.location ? ` · ${safeText(event.location)}` : ""}</small></div><div class="list-event-actions"><span class="status-pill ${event.done ? "done" : ""}">${event.done ? "已完成" : "未完成"}</span><button data-edit-button="${event.id}" title="編輯">···</button></div></article>`).join("")}`).join("");
  $$('[data-edit-event], [data-edit-button]').forEach((row) => row.addEventListener("click", (e) => { const id = row.dataset.editEvent || row.dataset.editButton; openEventModal(id); }));
}

function render() {
  renderCategories(); renderStats(); renderCalendar(); renderDayPanel(); renderList();
  $("#storageMode").textContent = activeUser ? "已同步至 Firebase Firestore" : "資料儲存在這部裝置";
}

function setView(view) {
  currentView = view;
  $("#calendarCard").hidden = view !== "calendar";
  $("#listCard").hidden = view !== "list";
  $("#sectionTitle").textContent = view === "calendar" ? "你的行事曆" : "所有行程";
  $("#crumbTitle").textContent = view === "calendar" ? "行事曆" : "所有行程";
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  $$(".view-option").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  if (view === "list") $("#listCard").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function openEventModal(id = null, date = selectedDate) {
  const event = id ? events.find((item) => item.id === id) : null;
  $("#eventForm").reset(); $("#eventId").value = event?.id || "";
  $("#eventTitle").value = event?.title || "";
  $("#eventDate").value = event?.date || date;
  $("#eventCategory").value = event?.category || (activeCategory !== "all" ? activeCategory : "personal");
  $("#eventStart").value = event?.start || "09:00"; $("#eventEnd").value = event?.end || "10:00";
  $("#eventLocation").value = event?.location || ""; $("#eventDescription").value = event?.description || "";
  $("#modalTitle").textContent = event ? "編輯行程" : "新增行程";
  $(".modal-kicker").textContent = event ? "調整一下安排" : "新的安排";
  $("#deleteEventBtn").hidden = !event;
  $("#formError").textContent = "";
  $("#eventModal").hidden = false; setTimeout(() => $("#eventTitle").focus(), 20);
}

function closeModal() { $("#eventModal").hidden = true; }
async function persistEvent(event) {
  if (activeUser && firestore) await setDoc(doc(firestore, "users", activeUser.uid, "events", event.id), event);
  else { const index = events.findIndex((item) => item.id === event.id); if (index >= 0) events[index] = event; else events.push(event); saveLocal(); }
}
async function removeEvent(id) {
  try {
    if (activeUser && firestore) await deleteDoc(doc(firestore, "users", activeUser.uid, "events", id));
    events = events.filter((event) => event.id !== id); if (!activeUser) saveLocal();
    closeModal(); render(); showToast("行程已刪除");
  } catch (error) { console.error(error); showToast("刪除失敗，請稍後再試"); }
}
async function toggleDone(id) {
  const event = events.find((item) => item.id === id); if (!event) return;
  const updated = { ...event, done: !event.done };
  try { await persistEvent(updated); render(); showToast(updated.done ? "完成一項安排，做得很好" : "已恢復為未完成"); }
  catch (error) { console.error(error); showToast("更新失敗，請稍後再試"); }
}

function initFirebase() {
  if (!firebaseReady) { loadLocal(); $("#profileName").textContent = "訪客"; $("#profileEmail").textContent = "本機體驗模式"; return; }
  try {
    const app = initializeApp(config); auth = getAuth(app); firestore = getFirestore(app);
    if (config.appCheckSiteKey) {
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(config.appCheckSiteKey),
        isTokenAutoRefreshEnabled: true
      });
      const ai = getAI(app, { backend: new GoogleAIBackend() });
      aiModel = getGenerativeModel(ai, { model: "gemini-2.5-flash" });
    }
    getRedirectResult(auth).catch((error) => console.warn("Google 登入狀態：", error.message));
    onAuthStateChanged(auth, (user) => {
      if (stopEvents) { stopEvents(); stopEvents = null; }
      activeUser = user;
      if (!user) {
        loadLocal(); $("#profileName").textContent = "訪客"; $("#profileEmail").textContent = "本機體驗模式";
        $("#profileAvatar").textContent = "Y"; $("#topAvatar").textContent = "Y"; $("#signOutBtn").hidden = true;
      } else {
        events = []; $("#profileName").textContent = user.displayName || "我的行程";
        $("#profileEmail").textContent = user.email || "已連線 Google"; $("#profileAvatar").textContent = (user.displayName || user.email || "Y").slice(0, 1).toUpperCase();
        $("#topAvatar").textContent = (user.displayName || user.email || "Y").slice(0, 1).toUpperCase(); $("#signOutBtn").hidden = false;
        const ref = collection(firestore, "users", user.uid, "events");
        stopEvents = onSnapshot(query(ref, orderBy("date")), (snapshot) => {
          events = snapshot.docs.map((item) => ({ id: item.id, ...item.data() })); render();
          $("#profileEmail").textContent = user.email || "資料已同步";
        }, (error) => { console.error(error); showToast("無法讀取雲端行程，請確認 Firestore Rules"); });
      }
      render();
    });
  } catch (error) { console.error("Firebase 初始化失敗：", error); loadLocal(); render(); showToast("Firebase 設定未完成，已切換本機模式"); }
}

async function handleLogin() {
  if (!auth) { showToast("登入 Google 前，請先在 Firebase Console 建立專案並填入 firebase-config.js"); return; }
  const provider = new GoogleAuthProvider();
  try { await signInWithPopup(auth, provider); }
  catch (error) {
    if (["auth/popup-blocked", "auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(error.code)) {
      try { await signInWithRedirect(auth, provider); } catch (redirectError) { console.error(redirectError); showToast("Google 登入未完成"); }
    } else { console.error(error); showToast(error.code === "auth/unauthorized-domain" ? "請先在 Firebase Authentication 加入目前網域" : "Google 登入失敗，請確認 Firebase Authentication 設定"); }
  }
}

function scheduleContext() {
  const upcoming = [...events].sort((a, b) => eventDateTime(a).localeCompare(eventDateTime(b))).slice(0, 35);
  return upcoming.map((event) => `${event.date} ${event.start}-${event.end}｜${CATEGORIES[event.category]?.label || "其他"}｜${event.title}${event.location ? `（${event.location}）` : ""}${event.done ? "（已完成）" : ""}`).join("\n") || "目前沒有已安排的行程。";
}

function localAiReply(question) {
  const upcoming = events.filter((event) => event.date >= todayKey).sort((a, b) => eventDateTime(a).localeCompare(eventDateTime(b)));
  const todayEvents = eventsForDay(todayKey);
  const freeDay = !todayEvents.length ? "今天目前沒有安排，可以留一段時間休息、散步，或處理一直想做的小事。" : `今天有 ${todayEvents.length} 項行程：${todayEvents.map((event) => `${event.start} ${event.title}`).join("、")}。可以先看看行程之間有沒有留出交通與休息時間。`;
  const q = question.toLowerCase();
  if (q.includes("週") || q.includes("這週") || q.includes("忙")) return `我看到接下來有 ${upcoming.length} 項安排。${freeDay}\n\n可以把最需要專注的工作放在精神比較好的時段，每完成一項就留 10 到 15 分鐘緩衝。`;
  if (q.includes("空") || q.includes("休息") || q.includes("休閒")) return `${freeDay}\n\n安排一小段 20 分鐘的空白時間也很好，不一定要把整天排滿。`;
  if (q.includes("新增") || q.includes("加") || q.includes("幫我排")) return "我可以幫你檢視行程空檔。告訴我想安排的日期、時長和偏好的時段，再按「新增行程」把決定好的安排記下來。";
  return `依照目前的行程，${freeDay}\n\n你可以告訴我想調整哪一天，我會幫你一起看看怎樣安排得更從容。`;
}

function addChatMessage(text, role) {
  const container = $("#aiMessages");
  const item = document.createElement("div"); item.className = `chat-message ${role}`;
  if (role === "assistant") { const avatar = document.createElement("span"); avatar.className = "message-avatar"; avatar.textContent = "✳"; item.append(avatar); }
  const bubble = document.createElement("div"); bubble.className = "message-bubble"; bubble.textContent = text; item.append(bubble);
  container.append(item); container.scrollTop = container.scrollHeight;
}

async function askAi(question) {
  if (!question.trim()) return;
  addChatMessage(question.trim(), "user"); $("#aiInput").value = "";
  const container = $("#aiMessages"); const waiting = document.createElement("div"); waiting.className = "chat-message"; waiting.innerHTML = `<span class="message-avatar">✳</span><div class="message-bubble typing-dots">我整理一下你的行程…</div>`; container.append(waiting); container.scrollTop = container.scrollHeight;
  let response;
  if (aiModel) {
    try {
      const result = await aiModel.generateContent(`你是繁體中文的行程安排小幫手，說話自然、溫和而精簡。只根據下列行程提供建議。遇到時間重疊要指出，不可假裝新增、修改或刪除行程；要變更安排時請提醒使用者用行程表單自行儲存。不要要求密碼或敏感個資。\n\n目前行程：\n${scheduleContext()}\n\n使用者問題：${question.trim()}`);
      response = result.response.text();
    } catch (error) { console.error(error); response = `目前無法連線 AI 助理。${localAiReply(question)}`; }
  } else response = localAiReply(question);
  waiting.remove(); addChatMessage(response, "assistant");
}

function openAi(prompt = "") {
  $("#aiBackdrop").hidden = false;
  if (prompt) { $("#aiInput").value = prompt; askAi(prompt); }
  else setTimeout(() => $("#aiInput").focus(), 30);
}

$("#eventForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const start = $("#eventStart").value; const end = $("#eventEnd").value;
  if (end <= start) { $("#formError").textContent = "結束時間要晚於開始時間。"; return; }
  const id = $("#eventId").value || (crypto.randomUUID?.() || `event-${Date.now()}`);
  const old = events.find((item) => item.id === id);
  const data = { id, title: $("#eventTitle").value.trim(), date: $("#eventDate").value, start, end, category: $("#eventCategory").value, location: $("#eventLocation").value.trim(), description: $("#eventDescription").value.trim(), done: old?.done || false };
  try {
    await persistEvent(data);
    if (activeUser) { events = [...events.filter((item) => item.id !== id), data]; }
    closeModal(); selectedDate = data.date; visibleDate = new Date(`${data.date}T00:00:00`); render(); showToast(old ? "行程已更新" : "行程已新增");
  } catch (error) { console.error(error); $("#formError").textContent = "儲存失敗，請確認連線或 Firebase Firestore Rules。"; }
});

$("#deleteEventBtn").addEventListener("click", () => { const id = $("#eventId").value; if (id) removeEvent(id); });
$("#newEventBtn").addEventListener("click", () => openEventModal());
$("#dayAddBtn").addEventListener("click", () => openEventModal(null, selectedDate));
$$('[data-close="eventModal"]').forEach((button) => button.addEventListener("click", closeModal));
$("#eventModal").addEventListener("click", (event) => { if (event.target === $("#eventModal")) closeModal(); });
$("#prevMonth").addEventListener("click", () => { visibleDate = new Date(visibleDate.getFullYear(), visibleDate.getMonth() - 1, 1); renderCalendar(); });
$("#nextMonth").addEventListener("click", () => { visibleDate = new Date(visibleDate.getFullYear(), visibleDate.getMonth() + 1, 1); renderCalendar(); });
$("#todayBtn").addEventListener("click", () => { visibleDate = new Date(); selectedDate = todayKey; render(); });
$("#viewDayBtn").addEventListener("click", () => setView("list"));
$("#calendarAi").addEventListener("click", () => openAi(`請幫我看看 ${niceDate(selectedDate)} 的行程安排，有哪些空檔可以休息？`));
$("#sidebarAi").addEventListener("click", () => openAi());
$("#closeAi").addEventListener("click", () => { $("#aiBackdrop").hidden = true; });
$("#aiBackdrop").addEventListener("click", (event) => { if (event.target === $("#aiBackdrop")) $("#aiBackdrop").hidden = true; });
$("#aiForm").addEventListener("submit", (event) => { event.preventDefault(); askAi($("#aiInput").value); });
$("#aiMessages").addEventListener("click", (event) => { if (event.target.matches(".suggestion-chips button")) askAi(event.target.textContent); });
$("#searchInput").addEventListener("input", () => renderList());
$("#categoryFilter").addEventListener("change", renderList); $("#statusFilter").addEventListener("change", renderList);
$("#addCategory").addEventListener("click", () => showToast("目前提供工作、個人、學習、健康與其他分類"));
$("#topAvatar").addEventListener("click", handleLogin);
$("#signOutBtn").addEventListener("click", async () => { if (auth) await signOut(auth); });
$("#mobileMenu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
$$(".nav-item, .view-option").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); $("#searchInput").focus(); setView("list"); }
  if (event.key.toLowerCase() === "n" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) openEventModal();
  if (event.key === "Escape") { closeModal(); $("#aiBackdrop").hidden = true; $("#sidebar").classList.remove("open"); }
});

$("#categoryFilter").value = activeCategory;
initFirebase();
