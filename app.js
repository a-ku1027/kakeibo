// ===== 設定：カテゴリはここを書き換えれば自由に変更できます =====
const CATEGORIES = {
  expense: ["食費", "日用品", "交通費", "外食", "趣味", "衣服", "住居", "光熱費", "通信費", "医療", "その他"],
  income: ["給料", "賞与", "臨時収入", "その他"],
};

const STORAGE_KEY = "kakeibo-records";

// ===== 状態 =====
let records = load();            // 全データ [{id, type, amount, category, date, memo}]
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
function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

// ===== ユーティリティ =====
const yen = (n) => "¥" + n.toLocaleString("ja-JP");
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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
  CATEGORIES[currentType].forEach((cat) => {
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
}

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
  $("submitBtn").textContent = "更新";
  $("cancelEdit").classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const amount = Math.round(Number(amountInput.value));
  if (!amount || amount <= 0) return;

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
    records.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...data });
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
        <div class="cat">${escapeHtml(r.category)}</div>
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

// ===== バックアップ（書き出し・読み込み） =====
$("exportBtn").onclick = () => {
  const blob = new Blob([JSON.stringify(records, null, 2)], { type: "application/json" });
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
    if (!Array.isArray(data)) throw new Error();
    if (confirm(`${data.length}件のデータを読み込みます。今のデータは置き換えられます。よろしいですか？`)) {
      records = data;
      save();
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
render();
