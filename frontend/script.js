const API_BASE = "[https://reqsense-web.onrender.com](https://reqsense-web.onrender.com)";

// Her cihaz/tarayıcı sekmesi için benzersiz oturum kimliği
const SESSION_ID = (crypto.randomUUID && crypto.randomUUID()) || `sess_${Date.now()}_${Math.random().toString(36).slice(2)}`;

const fileInput = document.getElementById("file-input");
const fileLabel = document.getElementById("file-label");
const uploadBtn = document.getElementById("upload-btn");
const uploadStatus = document.getElementById("upload-status");
const statusBadge = document.getElementById("status-badge");
const chatBox = document.getElementById("chat-box");
const askForm = document.getElementById("ask-form");
const questionInput = document.getElementById("question-input");
const askBtn = document.getElementById("ask-btn");
const quickBtns = document.querySelectorAll(".quick-btn");

function showStatus(text, type = "info") {
  uploadStatus.textContent = text;
  uploadStatus.className = `status-box ${type}`;
}

function addMessage(text, sender = "bot") {
  const div = document.createElement("div");
  div.className = `msg msg-${sender}`;
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
  return div;
}

function formatError(data, status) {
  if (!data) return `Sunucu hatası (${status})`;
  if (typeof data.detail === "string") return data.detail;
  return JSON.stringify(data.detail || data);
}

fileInput.addEventListener("change", () => {
  if (fileInput.files && fileInput.files.length > 0) {
    const names = Array.from(fileInput.files).map((f) => f.name).join(", ");
    fileLabel.textContent = `📄 Seçilen: ${names}`;
  } else {
    fileLabel.textContent = "📁 Belge seçmek için dokunun veya sürükleyin";
  }
});

uploadBtn.addEventListener("click", async () => {
  if (!fileInput.files || fileInput.files.length === 0) {
    showStatus("Lütfen önce bir PDF veya DOCX dosyası seçin.", "error");
    return;
  }

  const formData = new FormData();
  for (const file of fileInput.files) {
    formData.append("files", file);
  }
  formData.append("session_id", SESSION_ID);

  uploadBtn.disabled = true;
  statusBadge.textContent = "Yükleniyor...";
  showStatus("Belge yükleniyor ve indeksleniyor... İlk işlemde sunucunun uyanması 30–50 sn sürebilir.", "info");

  try {
    const res = await fetch(`${API_BASE}/upload`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(formatError(data, res.status));
    }

    const count = data.metrics?.chunks ? ` (${data.metrics.chunks} parça)` : "";
    showStatus(`${data.message || "Belgeler başarıyla indekslendi."}${count}`, "success");
    statusBadge.textContent = "Belge Hazır";
    addMessage(`"${data.files.join(", ")}" yüklendi ve indekslendi. Artık soru sorabilir veya soldaki analiz butonlarını kullanabilirsiniz.`, "bot");
  } catch (err) {
    showStatus(`Yükleme hatası: ${err.message}`, "error");
    statusBadge.textContent = "Hata";
  } finally {
    uploadBtn.disabled = false;
  }
});

async function sendQuestion(question) {
  const q = question.trim();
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

    if (!res.ok) {
      throw new Error(formatError(data, res.status));
    }

    thinking.textContent = data.answer || JSON.stringify(data, null, 2);
  } catch (err) {
    thinking.textContent = `Hata: ${err.message}`;
  } finally {
    askBtn.disabled = false;
    chatBox.scrollTop = chatBox.scrollHeight;
  }
}

async function runQuickEndpoint(endpoint, label, payload = {}) {
  addMessage(label, "user");
  const thinking = addMessage(`${label} çalışıyor, lütfen bekleyin...`, "bot");

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, session_id: SESSION_ID }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(formatError(data, res.status));
    }

    if (endpoint === "/ieee830") {
      thinking.textContent = data.report || JSON.stringify(data, null, 2);
    } else if (endpoint === "/bdd") {
      thinking.textContent = data.gherkin || JSON.stringify(data, null, 2);
    } else {
      thinking.textContent = JSON.stringify(data, null, 2);
    }
  } catch (err) {
    thinking.textContent = `Hata: ${err.message}`;
  } finally {
    chatBox.scrollTop = chatBox.scrollHeight;
  }
}

askForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendQuestion(questionInput.value);
});

quickBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const text = btn.textContent.trim();
    if (text.includes("IEEE 830")) {
      runQuickEndpoint("/ieee830", text);
    } else if (text.includes("İzlenebilirlik")) {
      runQuickEndpoint("/analyze", text);
    } else if (text.includes("Gherkin")) {
      runQuickEndpoint("/bdd", text, { target: "" });
    } else {
      sendQuestion(btn.dataset.prompt || text);
    }
  });
});
