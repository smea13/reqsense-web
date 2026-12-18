const API_BASE = "https://reqsense-web.onrender.com";

// Her cihaz/sekme için benzersiz oturum kimliği
const SESSION_ID = (crypto.randomUUID && crypto.randomUUID()) || `sess_${Date.now()}_${Math.random().toString(36).slice(2)}`;

const navItems = document.querySelectorAll(".nav-item");
const pages = document.querySelectorAll(".page");
const fileInput = document.getElementById("file-input");
const fileLabel = document.getElementById("file-label");
const uploadBtn = document.getElementById("upload-btn");
const uploadStatus = document.getElementById("upload-status");
const activePills = document.querySelectorAll(".active-file-pill");
const activeNames = document.querySelectorAll(".active-file-name");

const chatBox = document.getElementById("chat-box");
const askForm = document.getElementById("ask-form");
const questionInput = document.getElementById("question-input");
const askBtn = document.getElementById("ask-btn");

function formatError(data, status) {
  if (!data) return `Sunucu hatası (${status})`;
  if (typeof data.detail === "string") return data.detail;
  return JSON.stringify(data.detail || data);
}

function setActiveFile(label) {
  activeNames.forEach((el) => (el.textContent = label));
  activePills.forEach((pill) => pill.classList.remove("hidden"));
}

function addMessage(text, sender = "bot") {
  const div = document.createElement("div");
  div.className = `msg msg-${sender}`;
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
  return div;
}

// Dosya seçildiğinde doğrudan kesik çizgili kutunun içinde göster
fileInput.addEventListener("change", () => {
  if (fileInput.files && fileInput.files.length > 0) {
    const names = Array.from(fileInput.files).map((f) => f.name).join(", ");
    fileLabel.textContent = `📄 ${names}`;
    fileLabel.style.color = "#f1f5f9";
  } else {
    fileLabel.textContent = "📁 PDF veya DOCX seçmek için dokunun";
    fileLabel.style.color = "";
  }
});

// Sayfa geçişi (içerikler silinmez, olduğu gibi kalır)
navItems.forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    navItems.forEach((b) => b.classList.toggle("active", b === btn));
    pages.forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));
  });
});

// Belge Yükleme
uploadBtn.addEventListener("click", async () => {
  if (!fileInput.files || fileInput.files.length === 0) {
    uploadStatus.textContent = "Lütfen önce PDF veya DOCX seçin.";
    uploadStatus.className = "upload-status error";
    return;
  }

  const formData = new FormData();
  for (const file of fileInput.files) {
    formData.append("files", file);
  }
  formData.append("session_id", SESSION_ID);

  uploadBtn.disabled = true;
  uploadStatus.textContent = "Yükleniyor ve indeksleniyor...";
  uploadStatus.className = "upload-status";

  try {
    const res = await fetch(`${API_BASE}/upload`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(formatError(data, res.status));
    }

    const label = data.files.join(", ");
    setActiveFile(label);

    // Kutu içinde doğrudan yüklenen belgenin adını yeşil göster
    fileLabel.textContent = `✅ ${label}`;
    fileLabel.style.color = "#34d399";

    const info = `${data.metrics?.files || 1} belge hazır (${data.metrics?.chunks || 0} parça, ${data.metrics?.index_time || 0} sn)`;
    uploadStatus.textContent = `✅ ${info}`;
    uploadStatus.className = "upload-status success";
    addMessage(`"${label}" başarıyla indekslendi. Şimdi soru sorabilir veya soldaki analiz sayfalarını kullanabilirsiniz.`, "bot");
  } catch (err) {
    uploadStatus.textContent = `❌ Yükleme hatası: ${err.message}`;
    uploadStatus.className = "upload-status error";
  } finally {
    uploadBtn.disabled = false;
  }
});

// Soru-Cevap
askForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = questionInput.value.trim();
  if (!q) return;

  addMessage(q, "user");
  questionInput.value = "";
  askBtn.disabled = true;
  const thinking = addMessage("Analiz ediliyor, lütfen bekleyin...", "bot");

  try {
    const res = await fetch(`${API_BASE}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q, history: "", session_id: SESSION_ID }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) throw new Error(formatError(data, res.status));
    thinking.textContent = data.answer || JSON.stringify(data, null, 2);
  } catch (err) {
    thinking.textContent = `Hata: ${err.message}`;
  } finally {
    askBtn.disabled = false;
    chatBox.scrollTop = chatBox.scrollHeight;
  }
});

// İzlenebilirlik & Eksikler
document.getElementById("btn-run-analyze").addEventListener("click", async () => {
  const out = document.getElementById("result-analyze");
  out.textContent = "İzlenebilirlik analizi çalışıyor...";
  try {
    const res = await fetch(`${API_BASE}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: SESSION_ID }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(formatError(data, res.status));
    out.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    out.textContent = `Hata: ${err.message}`;
  }
});

// IEEE 830
document.getElementById("btn-run-ieee830").addEventListener("click", async () => {
  const out = document.getElementById("result-ieee830");
  out.textContent = "IEEE 830 denetimi çalışıyor...";
  try {
    const res = await fetch(`${API_BASE}/ieee830`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: SESSION_ID }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(formatError(data, res.status));
    out.textContent = data.report || JSON.stringify(data, null, 2);
  } catch (err) {
    out.textContent = `Hata: ${err.message}`;
  }
});

// Gherkin / BDD
document.getElementById("btn-run-bdd").addEventListener("click", async () => {
  const out = document.getElementById("result-bdd");
  const target = document.getElementById("bdd-target").value.trim();
  out.textContent = "Gherkin senaryoları üretiliyor...";
  try {
    const res = await fetch(`${API_BASE}/bdd`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target, session_id: SESSION_ID }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(formatError(data, res.status));
    out.textContent = data.gherkin || JSON.stringify(data, null, 2);
  } catch (err) {
    out.textContent = `Hata: ${err.message}`;
  }
});

// Sürüm Kıyaslama
document.getElementById("btn-run-diff").addEventListener("click", async () => {
  const out = document.getElementById("result-diff");
  const v2File = document.getElementById("diff-v2-input").files[0];
  if (!v2File) {
    out.textContent = "Lütfen karşılaştırılacak yeni sürüm (v2) belgesini seçin.";
    return;
  }
  out.textContent = "Sürümler karşılaştırılıyor...";
  try {
    const formData = new FormData();
    formData.append("v2", v2File);
    formData.append("session_id", SESSION_ID);
    const res = await fetch(`${API_BASE}/diff`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(formatError(data, res.status));
    out.textContent = data.diff || JSON.stringify(data, null, 2);
  } catch (err) {
    out.textContent = `Hata: ${err.message}`;
  }
});
