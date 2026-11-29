// ===== 最初のカテゴリ（アプリの「カテゴリの編集」から追加・削除できます） =====
const DEFAULT_CATEGORIES = {
  expense: ["食費", "日用品", "交通費", "外食", "趣味", "衣服", "住居", "光熱費", "通信費", "医療", "その他"],
  income: ["給料", "賞与", "臨時収入", "その他"],
};
const CAT_KEY = "kakeibo-categories";

function isValidCategories(c) {
  return c && Array.isArray(c.expense) && Array.isArray(c.income) && c.expense.length > 0 && c.income.length > 0;
}
function loadCategories() {
  try {
    const c = JSON.parse(localStorage.getItem(CAT_KEY));
    if (isValidCategories(c)) return c;
  } catch {}
  return JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
}
let CATEGORIES = loadCategories();

const STORAGE_KEY = "kakeibo-records";
const FIXED_KEY = "kakeibo-fixed";
const FAV_KEY = "kakeibo-favorites";

// ===== 状態 =====
let records = load(STORAGE_KEY); // 全データ [{id, type, amount, category, date, memo, fixedId?}]
let fixed = load(FIXED_KEY);     // 固定費 [{id, type, amount, category, day, name, lastMonth}]
let favorites = load(FAV_KEY);   // ワンタップ入力 [{id, type, amount, category, memo}]
let quickEditMode = false;       // ワンタップ入力の削除モード
let currentType = "expense";     // 入力中の種類
let currentCategory = CATEGORIES.expense[0];
let editingId = null;            // 編集中のデータのid（新規ならnull）
let viewMonth = new Date();      // 表示中の月
viewMonth.setDate(1);

// ===== 要素 =====
const $ = (id) => document.getElementById(id);
const form = $("form");
const amountInput = $("amount");
const dateInput = $("date");
const memoInput = $("memo");

// ===== 保存と読み込み（ブラウザ内のlocalStorageを使用） =====
function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || [];
  } catch {
    return [];
  }
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}
function saveFixed() {
  localStorage.setItem(FIXED_KEY, JSON.stringify(fixed));
}
function saveFav() {
  localStorage.setItem(FAV_KEY, JSON.stringify(favorites));
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ===== ユーティリティ =====
const yen = (n) => "¥" + n.toLocaleString("ja-JP");
function dateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function todayStr() {
  return dateStr(new Date());
}
// "2026-11-27" を端末の時刻（日本時間など）の日付として読む
function parseDate(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function monthKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ===== 入力フォーム =====
function setType(type) {
  currentType = type;
  document.querySelectorAll(".toggle button").forEach((b) => {
    b.classList.toggle("active", b.dataset.type === type);
  });
  if (!CATEGORIES[type].includes(currentCategory)) currentCategory = CATEGORIES[type][0];
  renderCategories();
}

function renderCategories() {
  const box = $("categories");
  box.innerHTML = "";
  const list = [...CATEGORIES[currentType]];
  // 削除済みのカテゴリの明細を編集するときは、そのカテゴリも表示する
  if (!list.includes(currentCategory)) list.push(currentCategory);
  list.forEach((cat) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = cat;
    b.classList.toggle("active", cat === currentCategory);
    b.onclick = () => {
      currentCategory = cat;
      renderCategories();
    };
    box.appendChild(b);
  });
}

function resetForm() {
  editingId = null;
  amountInput.value = "";
  memoInput.value = "";
  dateInput.value = todayStr();
  $("submitBtn").textContent = "追加";
  $("cancelEdit").classList.add("hidden");
  updateCalcResult();
  updateDateButtons();
  $("suggest").innerHTML = "";
}

// ===== 金額欄の計算（例：300+150 → 450） =====
// 安全のため eval は使わず、四則演算だけを自前で計算する
function calcAmount(str) {
  const s = str
    .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) // 全角→半角
    .replace(/[＋]/g, "+")
    .replace(/[－−ー]/g, "-")
    .replace(/[×＊xX]/g, "*")
    .replace(/[÷／]/g, "/")
    .replace(/[,，\s円¥￥]/g, "");
  if (!/^[\d.+\-*/]+$/.test(s)) return NaN;

  let i = 0;
  function num() {
    if (s[i] === "-") { i++; return -num(); }
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) throw new Error();
    i += m[0].length;
    return parseFloat(m[0]);
  }
  function term() { // 掛け算・割り算を先に計算
    let v = num();
    while (s[i] === "*" || s[i] === "/") {
      const op = s[i++];
      const r = num();
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function expr() {
    let v = term();
    while (s[i] === "+" || s[i] === "-") {
      const op = s[i++];
      const r = term();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  try {
    const v = expr();
    return i === s.length && isFinite(v) ? v : NaN;
  } catch {
    return NaN;
  }
}

// 式が入っているときだけ、下に計算結果を表示する
function updateCalcResult() {
  const v = amountInput.value.trim();
  const box = $("calcResult");
  if (!/\d.*[+\-*/＋－−ー×÷]/.test(v)) {
    box.textContent = "";
    return;
  }
  const n = calcAmount(v);
  box.textContent = isNaN(n) ? "…" : `= ${yen(Math.round(n))}`;
}
amountInput.addEventListener("input", updateCalcResult);

document.querySelectorAll(".calc button").forEach((b) => {
  // ※ iPhoneでは pointerdown で preventDefault するとタップが無効になるので使わない
  b.onclick = () => {
    const op = b.dataset.op;
    let v = amountInput.value.trim();
    if (op === "=") {
      const n = calcAmount(v);
      if (!isNaN(n)) amountInput.value = Math.round(n);
    } else if (v) {
      // 最後が記号なら置き換える（＋を押してから×に変えたいときなど）
      amountInput.value = v.replace(/[+\-*/＋－−ー×÷]$/, "") + op;
    }
    updateCalcResult();
    // 続けて数字を打てるように、金額欄にカーソルを戻す（末尾へ）
    amountInput.focus();
    const len = amountInput.value.length;
    amountInput.setSelectionRange(len, len);
  };
});

// ===== 日付の「今日」「昨日」ボタン =====
function updateDateButtons() {
  document.querySelectorAll(".date-row button").forEach((b) => {
    const d = new Date();
    d.setDate(d.getDate() + Number(b.dataset.day));
    b.classList.toggle("active", dateInput.value === dateStr(d));
  });
}
document.querySelectorAll(".date-row button").forEach((b) => {
  b.onclick = () => {
    const d = new Date();
    d.setDate(d.getDate() + Number(b.dataset.day));
    dateInput.value = dateStr(d);
    updateDateButtons();
  };
});
dateInput.addEventListener("change", updateDateButtons);

// ===== メモの候補（過去の入力から） =====
function memoHistory() {
  const seen = new Map();
  [...records]
    .sort((a, b) => b.date.localeCompare(a.date))
    .forEach((r) => {
      if (r.memo && !r.fixedId && !seen.has(r.memo)) seen.set(r.memo, r);
    });
  return [...seen.values()]; // 新しい順・重複なし
}

function renderSuggest() {
  const box = $("suggest");
  box.innerHTML = "";
  const q = memoInput.value.trim().toLowerCase();
  if (!q) return;
  memoHistory()
    .filter((r) => r.memo.toLowerCase().includes(q) && r.memo.toLowerCase() !== q)
    .slice(0, 5)
    .forEach((r) => {
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `${escapeHtml(r.memo)}<small>${escapeHtml(r.category)}</small>`;
      b.onclick = () => {
        memoInput.value = r.memo;
        setType(r.type);
        currentCategory = r.category; // カテゴリも前回と同じにする
        renderCategories();
        box.innerHTML = "";
      };
      box.appendChild(b);
    });
}
memoInput.addEventListener("input", renderSuggest);
// 候補をタップする前に消えないよう、少し待ってから消す
memoInput.addEventListener("blur", () => setTimeout(() => ($("suggest").innerHTML = ""), 300));

// ===== お知らせ（画面下） =====
let toastTimer;
function showToast(msg, undo) {
  $("toastMsg").textContent = msg;
  const u = $("toastUndo");
  u.classList.toggle("hidden", !undo);
  u.onclick = () => {
    undo();
    $("toast").classList.add("hidden");
  };
  $("toast").classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.add("hidden"), 4000);
}

// ===== ワンタップ入力 =====
function renderFavorites() {
  const box = $("quickList");
  box.innerHTML = "";
  $("quickEdit").classList.toggle("hidden", !favorites.length);
  if (!favorites.length) {
    quickEditMode = false;
    box.innerHTML = `<p class="empty">よく使う入力は、入力欄の下の「☆」から登録できます</p>`;
    return;
  }
  $("quickEdit").textContent = quickEditMode ? "完了" : "編集";
  favorites.forEach((f) => {
    const label = f.memo || f.category;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "quick-chip" + (quickEditMode ? " deleting" : "");
    b.innerHTML = `${escapeHtml(label)}<small>${f.type === "income" ? "+" : ""}${yen(f.amount)}</small>`;
    b.onclick = () => {
      if (quickEditMode) {
        if (confirm(`ワンタップ入力「${label}」を削除しますか？`)) {
          favorites = favorites.filter((x) => x.id !== f.id);
          saveFav();
          renderFavorites();
        }
        return;
      }
      // 日付は入力欄の日付（「昨日」を選んでおけば昨日の分として登録）
      const rec = {
        id: newId(),
        type: f.type,
        amount: f.amount,
        category: f.category,
        date: dateInput.value || todayStr(),
        memo: f.memo,
      };
      records.push(rec);
      save();
      const d = parseDate(rec.date);
      viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      render();
      showToast(`${label} ${yen(f.amount)} を追加しました`, () => {
        records = records.filter((x) => x.id !== rec.id);
        save();
        render();
      });
    };
    box.appendChild(b);
  });
}

$("quickEdit").onclick = () => {
  quickEditMode = !quickEditMode;
  renderFavorites();
};

$("saveQuick").onclick = () => {
  const amount = Math.round(calcAmount(amountInput.value));
  if (!amount || amount <= 0) {
    alert("金額を入れてから登録してください");
    return;
  }
  const fav = { type: currentType, amount, category: currentCategory, memo: memoInput.value.trim() };
  if (favorites.some((f) => f.type === fav.type && f.amount === fav.amount && f.category === fav.category && f.memo === fav.memo)) {
    showToast("同じ内容がすでに登録されています");
    return;
  }
  favorites.push({ id: newId(), ...fav });
  saveFav();
  renderFavorites();
  showToast(`「${fav.memo || fav.category}」をワンタップ入力に登録しました`);
};

function startEdit(id) {
  const r = records.find((x) => x.id === id);
  if (!r) return;
  editingId = id;
  setType(r.type);
  currentCategory = r.category;
  renderCategories();
  amountInput.value = r.amount;
  dateInput.value = r.date;
  memoInput.value = r.memo;
  updateCalcResult();
  updateDateButtons();
  $("submitBtn").textContent = "更新";
  $("cancelEdit").classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const amount = Math.round(calcAmount(amountInput.value));
  if (!amount || amount <= 0) {
    alert("金額を確認してください");
    return;
  }

  const data = {
    type: currentType,
    amount,
    category: currentCategory,
    date: dateInput.value,
    memo: memoInput.value.trim(),
  };

  if (editingId) {
    Object.assign(records.find((x) => x.id === editingId), data);
  } else {
    records.push({ id: newId(), ...data });
  }
  save();

  // 入力した日付の月を表示する
  const d = parseDate(data.date);
  viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  resetForm();
  render();
});

$("cancelEdit").onclick = resetForm;
document.querySelectorAll(".toggle button").forEach((b) => {
  b.onclick = () => setType(b.dataset.type);
});

// ===== 月の切り替え =====
$("prevMonth").onclick = () => {
  viewMonth.setMonth(viewMonth.getMonth() - 1);
  render();
};
$("nextMonth").onclick = () => {
  viewMonth.setMonth(viewMonth.getMonth() + 1);
  render();
};

// ===== 画面の描画 =====
function render() {
  $("monthLabel").textContent = `${viewMonth.getFullYear()}年${viewMonth.getMonth() + 1}月`;

  const key = monthKey(viewMonth);
  const monthly = records
    .filter((r) => r.date.startsWith(key))
    .sort((a, b) => b.date.localeCompare(a.date));

  // 集計
  const income = monthly.filter((r) => r.type === "income").reduce((s, r) => s + r.amount, 0);
  const expense = monthly.filter((r) => r.type === "expense").reduce((s, r) => s + r.amount, 0);
  $("sumIncome").textContent = yen(income);
  $("sumExpense").textContent = yen(expense);
  const bal = $("sumBalance");
  bal.textContent = yen(income - expense);
  bal.className = income - expense < 0 ? "expense" : "income";

  // カテゴリ別内訳（円グラフ＋バー）
  renderBreakdown(monthly, expense);

  // 固定費の一覧・ワンタップ入力
  renderFixed();
  renderFavorites();

  // 明細（日付ごと）
  const list = $("list");
  list.innerHTML = "";
  if (!monthly.length) {
    list.innerHTML = `<li class="empty">記録がありません</li>`;
    return;
  }
  let lastDate = "";
  monthly.forEach((r) => {
    if (r.date !== lastDate) {
      lastDate = r.date;
      const d = parseDate(r.date);
      const w = "日月火水木金土"[d.getDay()];
      list.insertAdjacentHTML("beforeend", `<li class="date-head">${d.getMonth() + 1}/${d.getDate()}（${w}）</li>`);
    }
    const li = document.createElement("li");
    li.className = "item";
    li.innerHTML = `
      <div class="info">
        <div class="cat">${escapeHtml(r.category)}${r.fixedId ? '<span class="tag">固定</span>' : ""}</div>
        ${r.memo ? `<div class="memo">${escapeHtml(r.memo)}</div>` : ""}
      </div>
      <div class="amt ${r.type}">${r.type === "expense" ? "-" : "+"}${yen(r.amount)}</div>
      <button type="button" data-act="edit">編集</button>
      <button type="button" data-act="del">削除</button>`;
    li.querySelector('[data-act="edit"]').onclick = () => startEdit(r.id);
    li.querySelector('[data-act="del"]').onclick = () => {
      if (confirm(`${r.category} ${yen(r.amount)} を削除しますか？`)) {
        records = records.filter((x) => x.id !== r.id);
        save();
        render();
      }
    };
    list.appendChild(li);
  });
}

// ===== 支出の内訳（円グラフ） =====
// 黒背景で見分けやすい色の順番（色覚の違いにも配慮した並び）
const PIE_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef"];
const OTHER_COLOR = "#6b6f6e"; // 「その他」はグレー
let selectedCat = null;        // タップで選んだ項目

function renderBreakdown(monthly, expense) {
  const byCat = {};
  monthly.filter((r) => r.type === "expense").forEach((r) => {
    byCat[r.category] = (byCat[r.category] || 0) + r.amount;
  });
  let entries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

  const pieWrap = $("pieWrap");
  if (!entries.length) {
    pieWrap.classList.add("hidden");
    $("breakdown").innerHTML = `<p class="empty">この月の支出はまだありません</p>`;
    return;
  }
  pieWrap.classList.remove("hidden");

  // 項目が多すぎると見づらいので、上位7つ以外は「その他」にまとめる
  if (entries.length > 8) {
    const head = entries.filter(([c]) => c !== "その他").slice(0, 7);
    const names = new Set(head.map(([c]) => c));
    const rest = entries.filter(([c]) => !names.has(c)).reduce((s, [, v]) => s + v, 0);
    entries = [...head, ["その他", rest]];
  }

  // 色を割り当てる（その他は常にグレー）
  let ci = 0;
  const slices = entries.map(([cat, sum]) => ({
    cat,
    sum,
    pct: Math.round((sum / expense) * 100),
    color: cat === "その他" ? OTHER_COLOR : PIE_COLORS[ci++],
  }));

  if (!slices.some((s) => s.cat === selectedCat)) selectedCat = null;

  // --- 円グラフを描く ---
  const svg = $("pie");
  const C = 100, R = 92, r = 58; // 中心・外側の半径・内側の半径
  const pt = (rad, a) => `${(C + rad * Math.cos(a)).toFixed(2)} ${(C + rad * Math.sin(a)).toFixed(2)}`;
  let angle = -Math.PI / 2; // 12時の位置から時計回り
  svg.innerHTML = "";
  slices.forEach((s) => {
    let el;
    if (slices.length === 1) {
      // 1項目だけのときはリングをそのまま描く
      el = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      el.setAttribute("cx", C);
      el.setAttribute("cy", C);
      el.setAttribute("r", (R + r) / 2);
      el.setAttribute("fill", "none");
      el.style.stroke = s.color;
      el.style.strokeWidth = R - r;
    } else {
      const a0 = angle;
      const a1 = angle + (s.sum / expense) * Math.PI * 2;
      angle = a1;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      el = document.createElementNS("http://www.w3.org/2000/svg", "path");
      el.setAttribute(
        "d",
        `M ${pt(R, a0)} A ${R} ${R} 0 ${large} 1 ${pt(R, a1)} L ${pt(r, a1)} A ${r} ${r} 0 ${large} 0 ${pt(r, a0)} Z`
      );
      el.setAttribute("fill", s.color);
    }
    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = `${s.cat} ${yen(s.sum)}（${s.pct}%）`;
    el.appendChild(title);
    if (selectedCat && selectedCat !== s.cat) el.classList.add("dim");
    el.onclick = () => selectSlice(s.cat);
    svg.appendChild(el);
  });

  // --- 中央の表示（選んだ項目 or 合計） ---
  const sel = slices.find((s) => s.cat === selectedCat);
  $("pieLabel").textContent = sel ? sel.cat : "支出合計";
  $("pieValue").textContent = yen(sel ? sel.sum : expense);
  $("piePct").textContent = sel ? `${sel.pct}%` : "";

  // --- 下の一覧（凡例） ---
  const box = $("breakdown");
  box.innerHTML = "";
  slices.forEach((s) => {
    const row = document.createElement("div");
    row.className = "bar-row" + (selectedCat && selectedCat !== s.cat ? " dim" : "");
    row.innerHTML = `
      <div class="bar-label">
        <span class="name"><i class="swatch" style="background:${s.color}"></i>${escapeHtml(s.cat)}</span>
        <span>${yen(s.sum)}（${s.pct}%）</span>
      </div>
      <div class="bar"><div style="width:${s.pct}%;background:${s.color}"></div></div>`;
    row.onclick = () => selectSlice(s.cat);
    box.appendChild(row);
  });
}

// 同じ項目をもう一度タップすると選択解除
function selectSlice(cat) {
  selectedCat = selectedCat === cat ? null : cat;
  render();
}

// ===== 固定費 =====
// "2026-11" の次の月 "2026-12" を返す
function nextMonthKey(key) {
  const [y, m] = key.split("-").map(Number);
  return monthKey(new Date(y, m, 1)); // m は1始まりなので、そのまま渡すと翌月になる
}
// その月に登録する日（31日指定で30日までの月なら30日）
function dayInMonth(key, day) {
  const [y, m] = key.split("-").map(Number);
  return Math.min(day, new Date(y, m, 0).getDate());
}

// まだ登録していない月の固定費を明細に追加する（アプリを開いたときに実行）
function applyFixed() {
  const now = new Date();
  const curKey = monthKey(now);
  let added = 0;
  fixed.forEach((t) => {
    while (true) {
      const key = nextMonthKey(t.lastMonth);
      if (key > curKey) break;
      const day = dayInMonth(key, t.day);
      if (key === curKey && day > now.getDate()) break; // 今月の登録日がまだ来ていない
      records.push({
        id: newId(),
        type: t.type,
        amount: t.amount,
        category: t.category,
        date: `${key}-${String(day).padStart(2, "0")}`,
        memo: t.name,
        fixedId: t.id,
      });
      t.lastMonth = key;
      added++;
    }
  });
  if (added) {
    save();
    saveFixed();
  }
  return added;
}

function renderFixedCategories() {
  const sel = $("fixedCategory");
  sel.innerHTML = CATEGORIES[$("fixedType").value]
    .map((c) => `<option>${escapeHtml(c)}</option>`)
    .join("");
}
$("fixedType").onchange = renderFixedCategories;

function renderFixed() {
  const list = $("fixedList");
  list.innerHTML = "";
  if (!fixed.length) {
    list.innerHTML = `<li class="empty">まだ登録されていません</li>`;
    return;
  }
  [...fixed].sort((a, b) => a.day - b.day).forEach((t) => {
    const li = document.createElement("li");
    li.className = "item";
    li.innerHTML = `
      <div class="info">
        <div class="cat">${escapeHtml(t.name || t.category)}</div>
        <div class="memo">${escapeHtml(t.category)}・毎月${t.day}日</div>
      </div>
      <div class="amt ${t.type}">${t.type === "expense" ? "-" : "+"}${yen(t.amount)}</div>
      <button type="button">削除</button>`;
    li.querySelector("button").onclick = () => {
      if (confirm(`固定費「${t.name || t.category}」を削除しますか？\n（これまでに登録された明細は残ります）`)) {
        fixed = fixed.filter((x) => x.id !== t.id);
        saveFixed();
        render();
      }
    };
    list.appendChild(li);
  });
}

$("fixedForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const amount = Math.round(Number($("fixedAmount").value));
  const day = Math.round(Number($("fixedDay").value));
  if (!amount || amount <= 0 || day < 1 || day > 31) return;

  // 今月の登録日がもう過ぎていたら来月から（手入力済みの分と重複しないように）
  const now = new Date();
  const curKey = monthKey(now);
  const prevKey = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const lastMonth = dayInMonth(curKey, day) <= now.getDate() ? curKey : prevKey;

  fixed.push({
    id: newId(),
    type: $("fixedType").value,
    category: $("fixedCategory").value,
    amount,
    day,
    name: $("fixedName").value.trim(),
    lastMonth,
  });
  saveFixed();

  $("fixedAmount").value = "";
  $("fixedName").value = "";
  $("fixedDay").value = 1;
  $("fixedAdd").open = false;
  applyFixed();
  render();
});

// アプリを開きっぱなしで日付が変わったときにも反映する
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && applyFixed()) render();
});

// ===== カテゴリの編集 =====
let catEditType = "expense";

function saveCategories() {
  localStorage.setItem(CAT_KEY, JSON.stringify(CATEGORIES));
}

// カテゴリを使っている所をすべて描き直す
function refreshCategoryUI() {
  if (!CATEGORIES[currentType].includes(currentCategory) && !editingId) {
    currentCategory = CATEGORIES[currentType][0];
  }
  renderCategories();
  renderFixedCategories();
  renderCatEditor();
}

function renderCatEditor() {
  document.querySelectorAll("#catType button").forEach((b) => {
    b.classList.toggle("active", b.dataset.catType === catEditType);
  });
  const box = $("catList");
  box.innerHTML = "";
  CATEGORIES[catEditType].forEach((cat) => {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `${escapeHtml(cat)}<span class="x">×</span>`;
    b.onclick = () => {
      const list = CATEGORIES[catEditType];
      if (list.length <= 1) {
        alert("カテゴリは最低1つ必要です");
        return;
      }
      if (confirm(`カテゴリ「${cat}」を削除しますか？\n（これまでの明細のカテゴリはそのまま残ります）`)) {
        CATEGORIES[catEditType] = list.filter((c) => c !== cat);
        saveCategories();
        refreshCategoryUI();
      }
    };
    box.appendChild(b);
  });
}

document.querySelectorAll("#catType button").forEach((b) => {
  b.onclick = () => {
    catEditType = b.dataset.catType;
    renderCatEditor();
  };
});

function addCategory() {
  const input = $("newCat");
  const name = input.value.trim();
  if (!name) return;
  if (CATEGORIES[catEditType].includes(name)) {
    showToast(`「${name}」はすでにあります`);
    return;
  }
  CATEGORIES[catEditType].push(name);
  saveCategories();
  input.value = "";
  refreshCategoryUI();
  showToast(`カテゴリ「${name}」を追加しました`);
}
$("addCat").onclick = addCategory;
$("newCat").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    addCategory();
  }
});

// ===== バックアップ（書き出し・読み込み） =====
$("exportBtn").onclick = () => {
  const blob = new Blob([JSON.stringify({ records, fixed, favorites, categories: CATEGORIES }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `kakeibo-${todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};

$("importFile").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    // 古い形式（明細だけの配列）と新しい形式（明細＋固定費）の両方に対応
    const newRecords = Array.isArray(data) ? data : data.records;
    const newFixed = Array.isArray(data) ? null : data.fixed;
    if (!Array.isArray(newRecords)) throw new Error();
    const msg = `明細${newRecords.length}件${newFixed ? `・固定費${newFixed.length}件` : ""}を読み込みます。今のデータは置き換えられます。よろしいですか？`;
    if (confirm(msg)) {
      records = newRecords;
      save();
      if (Array.isArray(newFixed)) {
        fixed = newFixed;
        saveFixed();
      }
      if (!Array.isArray(data) && Array.isArray(data.favorites)) {
        favorites = data.favorites;
        saveFav();
      }
      if (!Array.isArray(data) && isValidCategories(data.categories)) {
        CATEGORIES = data.categories;
        saveCategories();
        refreshCategoryUI();
      }
      applyFixed();
      render();
    }
  } catch {
    alert("ファイルを読み込めませんでした");
  }
  e.target.value = "";
};

// ===== オフライン対応（Service Worker登録） =====
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js");
}

// ===== 起動 =====
resetForm();
setType("expense");
renderFixedCategories();
renderCatEditor();
applyFixed();
render();
