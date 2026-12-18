const API_BASE = "https://reqsense-web.onrender.com";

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

fileInput.addEventListener("change", () => {
  if (fileInput.files && fileInput.files[0]) {
    fileLabel.textContent = `📄 Seçilen: ${fileInput.files[0].name}`;
  } else {
    fileLabel.textContent = "📁 Belge seçmek için dokunun veya sürükleyin";
  }
});

uploadBtn.addEventListener("click", async () => {
  const file = fileInput.files && fileInput.files[0];
  if (!file) {
    showStatus("Lütfen önce bir PDF veya DOCX dosyası seçin.", "error");
    return;
  }

  const formData = new FormData();
  formData.append("file", file);

  uploadBtn.disabled = true;
  statusBadge.textContent = "Yükleniyor...";
  showStatus("Belge yükleniyor... İlk işlemde sunucunun uyanması 30–50 sn sürebilir.", "info");

  try {
    const res = await fetch(`${API_BASE}/upload`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(data.detail || `Sunucu hatası (${res.status})`);
    }

    showStatus(data.message || "Belge başarıyla yüklendi! Artık soru sorabilirsiniz.", "success");
    statusBadge.textContent = "Belge Hazır";
    addMessage(`"${file.name}" yüklendi ve indekslendi. Şimdi soru sorabilir veya soldaki hızlı analiz butonlarını kullanabilirsiniz.`, "bot");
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
      body: JSON.stringify({ question: q }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(data.detail || `Sunucu hatası (${res.status})`);
    }

    thinking.textContent = data.answer || data.response || JSON.stringify(data, null, 2);
  } catch (err) {
    thinking.textContent = `Hata: ${err.message}`;
  } finally {
    askBtn.disabled = false;
    chatBox.scrollTop = chatBox.scrollHeight;
  }
}

askForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendQuestion(questionInput.value);
});

quickBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    sendQuestion(btn.dataset.prompt);
  });
});
