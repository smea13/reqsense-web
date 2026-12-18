const API_BASE = "https://reqsense-web.onrender.com";
let chatHistory = [];

// Sekme geçişleri
const titles = {
  qa: ["Soru-Cevap Asistanı", "Şartname maddeleri hakkında sorular sorun; yanıtlar sayfa referanslarıyla doğrulanır."],
  trace: ["İzlenebilirlik & Eksikler", "Kullanıcı ihtiyaçları ile sistem kuralları arasındaki bağları haritalandırır."],
  ieee: ["IEEE 830 Kalite Denetimi", "Belgedeki muğlak ve ölçülemez ifadeleri uluslararası standartlara göre tarar."],
  bdd: ["Gherkin (BDD) Test Üretici", "Kurallardan otomatik pozitif ve negatif test senaryoları üretir."],
  diff: ["Sürüm Kıyaslama (v1 vs v2)", "İki şartname sürümü arasındaki farkları ve etkilenen testleri analiz eder."]
};

document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    document.getElementById(`tab-${tab}`).classList.add("active");
    document.getElementById("pageTitle").textContent = titles[tab][0];
    document.getElementById("pageSub").textContent = titles[tab][1];
  });
});

// 1. Belge Yükleme
document.getElementById("uploadBtn").addEventListener("click", async () => {
  const files = document.getElementById("fileInput").files;
  const statusEl = document.getElementById("uploadStatus");
  const badge = document.getElementById("apiBadge");

  if (!files.length) {
    statusEl.textContent = "⚠️ Lütfen en az bir PDF veya DOCX dosyası seçin.";
    return;
  }

  const formData = new FormData();
  for (const f of files) formData.append("files", f);

  statusEl.textContent = "⏳ İndeksleniyor (429 korumalı)...";
  try {
    const res = await fetch(`${API_BASE}/upload`, { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Yükleme hatası");

    statusEl.textContent = `✅ ${data.files.length} belge hazır (${data.metrics.chunks} parça, ${data.metrics.index_time} sn)`;
    badge.className = "badge badge-ok";
    badge.textContent = `● Aktif: ${data.files.join(", ")}`;
  } catch (err) {
    statusEl.textContent = `❌ Hata: ${err.message}`;
  }
});

// 2. Soru-Cevap
async function sendQuestion() {
  const input = document.getElementById("questionInput");
  const chatBox = document.getElementById("chatBox");
  const q = input.value.trim();
  if (!q) return;

  chatBox.innerHTML += `<div class="msg user">${q}</div>`;
  input.value = "";
  const loadingId = "loading-" + Date.now();
  chatBox.innerHTML += `<div id="${loadingId}" class="msg assistant">Belgeler taranıyor...</div>`;
  chatBox.scrollTop = chatBox.scrollHeight;

  try {
    const res = await fetch(`${API_BASE}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q, history: chatHistory.slice(-4).join("\n") })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Hata");

    document.getElementById(loadingId).textContent = `${data.answer}\n\n⏱️ ${data.elapsed} sn`;
    chatHistory.push(`Kullanıcı: ${q}`, `Asistan: ${data.answer}`);
  } catch (err) {
    document.getElementById(loadingId).textContent = `❌ ${err.message}`;
  }
  chatBox.scrollTop = chatBox.scrollHeight;
}

document.getElementById("askBtn").addEventListener("click", sendQuestion);
document.getElementById("questionInput").addEventListener("keydown", e => {
  if (e.key === "Enter") sendQuestion();
});

// 3. İzlenebilirlik Analizi
document.getElementById("analyzeBtn").addEventListener("click", async () => {
  const kpi = document.getElementById("kpiGrid");
  const tables = document.getElementById("traceTables");
  tables.innerHTML = "<div class='result-card'>⏳ İlişkiler çıkarılıyor...</div>";

  try {
    const res = await fetch(`${API_BASE}/analyze`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Hata");

    kpi.innerHTML = `
      <div class="kpi-card"><span>Eşleşen Kayıt</span><h3>${(data.matrix || []).length}</h3></div>
      <div class="kpi-card"><span>Eksik / Sahipsiz</span><h3 style="color:#ef4444">${(data.missing || []).length}</h3></div>
      <div class="kpi-card"><span>Çelişki Uyarısı</span><h3 style="color:#f59e0b">${(data.conflicts || []).length}</h3></div>
    `;

    // PyVis yerine doğrudan tarayıcıda vis-network çizimi
    const nodes = new vis.DataSet((data.graph?.nodes || []).map(n => ({
      id: n.id,
      label: n.id,
      title: n.label,
      color: n.status === "missing" ? "#ef4444" : (n.status === "orphan" ? "#f59e0b" : "#6366f1")
    })));
    const edges = new vis.DataSet((data.graph?.edges || []).map(e => ({ from: e.from, to: e.to, arrows: "to" })));
    new vis.Network(document.getElementById("networkGraph"), { nodes, edges }, {
      physics: { stabilization: true }
    });

    const rows = (data.matrix || []).map(m =>
      `<tr><td>${m.Kullanici_Ihtiyaci}</td><td>${m.Sistem_Kurali}</td><td>${m.Ekran_Test}</td><td>${m.Durum}</td></tr>`
    ).join("");
    tables.innerHTML = `<table><thead><tr><th>Kullanıcı İhtiyacı</th><th>Sistem Kurali</th><th>Ekran/Test</th><th>Durum</th></tr></thead><tbody>${rows}</tbody></table>`;
  } catch (err) {
    tables.innerHTML = `<div class='result-card'>❌ ${err.message}</div>`;
  }
});

// 4. IEEE 830 Denetimi
document.getElementById("ieeeBtn").addEventListener("click", async () => {
  const out = document.getElementById("ieeeResult");
  out.textContent = "⏳ IEEE 830 standartlarına göre taranıyor...";
  try {
    const res = await fetch(`${API_BASE}/ieee830`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Hata");
    out.textContent = data.report;
  } catch (err) {
    out.textContent = `❌ ${err.message}`;
  }
});

// 5. Gherkin (BDD) Test Üretimi
document.getElementById("bddBtn").addEventListener("click", async () => {
  const out = document.getElementById("bddResult");
  const target = document.getElementById("bddTarget").value.trim();
  out.textContent = "⏳ Gherkin senaryoları üretiliyor...";
  try {
    const res = await fetch(`${API_BASE}/bdd`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Hata");
    out.textContent = data.gherkin;
  } catch (err) {
    out.textContent = `❌ ${err.message}`;
  }
});

// 6. Sürüm Kıyaslama
document.getElementById("diffBtn").addEventListener("click", async () => {
  const out = document.getElementById("diffResult");
  const v1 = document.getElementById("v1File").files[0];
  const v2 = document.getElementById("v2File").files[0];
  if (!v2) {
    out.textContent = "⚠️ Lütfen karşılaştırmak için en azından Yeni Sürüm (v2) dosyasını seçin.";
    return;
  }
  const formData = new FormData();
  formData.append("v2", v2);
  if (v1) formData.append("v1", v1);

  out.textContent = "⏳ Sürümler karşılaştırılıyor...";
  try {
    const res = await fetch(`${API_BASE}/diff`, { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Hata");
    out.textContent = data.diff;
  } catch (err) {
    out.textContent = `❌ ${err.message}`;
  }
});
