import os
import re
import io
import json
import time
import uuid
import docx
import pymupdf
from typing import Optional
from typing import List, Optional
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from rank_bm25 import BM25Okapi
from dotenv import load_dotenv
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.vectorstores import Chroma
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings

load_dotenv()

if not os.getenv("GOOGLE_API_KEY"):
    raise RuntimeError("GOOGLE_API_KEY bulunamadı! backend/.env dosyasını kontrol edin.")

app = FastAPI(title="ReqSense Studio API", version="1.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

embeddings = GoogleGenerativeAIEmbeddings(model="models/gemini-embedding-001")
llm = ChatGoogleGenerativeAI(model="gemini-3.5-flash-lite", temperature=0.1)

# Her kullanıcı/cihaz için ayrı oturum deposu
SESSIONS = {}

def get_session(session_id: str):
    if session_id not in SESSIONS:
        SESSIONS[session_id] = {
            "vectorstore": None,
            "raw_chunks": [],
            "raw_metadatas": [],
            "full_text": "",
            "file_names": [],
            "metrics": {},
            "analysis_data": None
        }
    return SESSIONS[session_id]

def clean_response(content):
    if isinstance(content, list):
        return "".join([part.get("text", "") for part in content if isinstance(part, dict)])
    return str(content)

def extract_pages_from_bytes(file_bytes: bytes, filename: str):
    name = filename.lower()
    pages = []
    if name.endswith(".pdf"):
        doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        for i in range(len(doc)):
            text = doc[i].get_text("text")
            if text.strip():
                pages.append({"page": i + 1, "text": text, "source": filename})
    elif name.endswith(".docx"):
        doc = docx.Document(io.BytesIO(file_bytes))
        full_paras = [p.text for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                row_text = " | ".join([c.text.strip() for c in row.cells if c.text.strip()])
                if row_text:
                    full_paras.append(row_text)
        step = 25
        for i in range(0, len(full_paras), step):
            part = "\n".join(full_paras[i:i + step])
            if part.strip():
                pages.append({"page": (i // step) + 1, "text": part, "source": filename})
    return pages

def smart_heading_chunker(text: str, fallback_size=1200):
    pattern = r'(?=\n(?:BÖLÜM\s+\d+|MADDE\s+\d+|UR-\d+|SR-\d+|TEST-\d+|EKRAN-\d+|\d+\.\d+))'
    sections = re.split(pattern, text)
    raw_chunks = []
    splitter = RecursiveCharacterTextSplitter(chunk_size=fallback_size, chunk_overlap=150)
    for sec in sections:
        sec = sec.strip()
        if not sec:
            continue
        if len(sec) <= fallback_size:
            raw_chunks.append(sec)
        else:
            raw_chunks.extend(splitter.split_text(sec))
    
    merged, buf = [], ""
    for ch in raw_chunks:
        if len(buf) + len(ch) < 900:
            buf = (buf + "\n" + ch).strip()
        else:
            if buf:
                merged.append(buf)
            buf = ch
    if buf:
        merged.append(buf)
    return merged if merged else splitter.split_text(text)

def hybrid_search(session: dict, query: str, k=4):
    vs = session["vectorstore"]
    raw_chunks = session["raw_chunks"]
    raw_metas = session["raw_metadatas"]
    
    vector_docs = vs.similarity_search(query, k=k)
    tokenized_corpus = [doc.lower().split() for doc in raw_chunks]
    bm25 = BM25Okapi(tokenized_corpus)
    scores = bm25.get_scores(query.lower().split())
    top_idx = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)[:k]
    
    combined, seen = [], set()
    for d in vector_docs:
        if d.page_content not in seen:
            combined.append({"content": d.page_content, "metadata": d.metadata, "method": "Vektör"})
            seen.add(d.page_content)
    for idx in top_idx:
        if scores[idx] > 0 and raw_chunks[idx] not in seen:
            combined.append({"content": raw_chunks[idx], "metadata": raw_metas[idx], "method": "BM25"})
            seen.add(raw_chunks[idx])
    return combined[:k + 2]

@app.get("/")
def health_check():
    return {
        "status": "online",
        "active_sessions": len(SESSIONS)
    }

@app.post("/upload")
async def upload_documents(
    files: List[UploadFile] = File(...),
    session_id: str = Form("default")
):
    session = get_session(session_id)
    start_t = time.time()
    all_texts, all_metas = [], []
    full_text = ""
    file_names = []

    for f in files:
        content = await f.read()
        file_names.append(f.filename)
        pages = extract_pages_from_bytes(content, f.filename)
        for p in pages:
            full_text += f"\n--- [Belge: {p['source']} | Sayfa: {p['page']}] ---\n{p['text']}"
            for chunk in smart_heading_chunker(p["text"]):
                all_texts.append(chunk)
                all_metas.append({"source": p["source"], "page": p["page"]})

    if not all_texts:
        raise HTTPException(status_code=400, detail="Belgelerden metin çıkarılamadı.")

    vs = Chroma(embedding_function=embeddings, collection_name=f"col_{uuid.uuid4().hex}")
    batch_size = 40
    for i in range(0, len(all_texts), batch_size):
        b_texts = all_texts[i:i + batch_size]
        b_metas = all_metas[i:i + batch_size]
        for _ in range(4):
            try:
                vs.add_texts(texts=b_texts, metadatas=b_metas)
                break
            except Exception as e:
                if "429" in str(e) or "RESOURCE_EXHAUSTED" in str(e):
                    time.sleep(12)
                else:
                    raise HTTPException(status_code=500, detail=str(e))
        if i + batch_size < len(all_texts):
            time.sleep(1.5)

    elapsed = round(time.time() - start_t, 2)
    session.update({
        "vectorstore": vs,
        "raw_chunks": all_texts,
        "raw_metadatas": all_metas,
        "full_text": full_text,
        "file_names": file_names,
        "metrics": {"files": len(file_names), "chunks": len(all_texts), "index_time": elapsed},
        "analysis_data": None
    })
    return {"message": "Belgeler başarıyla indekslendi.", "metrics": session["metrics"], "files": file_names}

class AskRequest(BaseModel):
    query: str
    history: Optional[str] = ""
    session_id: Optional[str] = "default"

@app.post("/ask")
def ask_question(req: AskRequest):
    session = get_session(req.session_id)
    if not session["vectorstore"]:
        raise HTTPException(status_code=400, detail="Önce belge yüklemelisiniz.")
    t0 = time.time()
    search_q = f"{req.history} {req.query}".strip() if req.history else req.query
    refs = hybrid_search(session, search_q)
    context = "\n\n".join([f"[Kaynak: {r['metadata']['source']} - Sayfa {r['metadata']['page']}]\n{r['content']}" for r in refs])
    prompt = f"""Sen uzman bir yazılım gereksinim analistisin. Sadece verilen belge parçalarına dayanarak soruyu net ve yapılandırılmış yanıtla.
Bilgi belgelerde yoksa kesinlikle uydurma ve 'Bu bilgi yüklenen belgelerde yer almıyor' de.
Cevabının sonunda kullandığın her bilginin belge adını ve sayfa numarasını referans göster.

Önceki Konuşma:
{req.history or 'Yok'}

Belgeler:
{context}

Soru: {req.query}
Cevap:"""
    ans = clean_response(llm.invoke(prompt).content)
    return {"answer": ans, "refs": refs, "elapsed": round(time.time() - t0, 2)}

class SessionRequest(BaseModel):
    session_id: Optional[str] = "default"

@app.post("/analyze")
def run_traceability(req: SessionRequest):
    session = get_session(req.session_id)
    if not session["full_text"]:
        raise HTTPException(status_code=400, detail="Önce belge yüklemelisiniz.")
    prompt = f"""Aşağıdaki gereksinim belgesini analiz et ve SADECE geçerli bir JSON çıktısı döndür (başka hiçbir açıklama veya ```json etiketi yazma).
JSON yapısı tam olarak şu anahtarlara sahip olmalı:
{{
  "matrix": [{{"Kullanici_Ihtiyaci": "UR-01...", "Sistem_Kurali": "SR-01...", "Ekran_Test": "EKRAN-01 / TEST-01", "Durum": "Tam Eşleşti / Eksik"}}],
  "missing": [{{"Madde_Kodu": "UR-04", "Tur": "Unutulan İhtiyaç / Sahipsiz Kural", "Aciklama": "..."}}],
  "conflicts": [{{"Ilgili_Maddeler": "...", "Uyari": "..."}}],
  "graph": {{
    "nodes": [{{"id": "UR-01", "type": "UR", "label": "Hesap Oluşturma", "status": "ok"}}],
    "edges": [{{"from": "UR-01", "to": "SR-01"}}]
  }}
}}
Belge:
{session['full_text'][:30000]}"""
    raw = clean_response(llm.invoke(prompt).content).strip()
    raw = re.sub(r"^```json|```$", "", raw, flags=re.MULTILINE).strip()
    try:
        data = json.loads(raw)
        session["analysis_data"] = data
        return data
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"JSON ayrıştırma hatası: {e}")

@app.post("/ieee830")
def check_ieee830(req: SessionRequest):
    session = get_session(req.session_id)
    if not session["full_text"]:
        raise HTTPException(status_code=400, detail="Önce belge yüklemelisiniz.")
    prompt = f"""Sen kıdemli bir yazılım kalite mühendisisin. Aşağıdaki gereksinim belgesini **IEEE 830** standartlarına göre denetle.
Ölçülemez, muğlak veya test edilemez ifadeleri bul ve her biri için **Madde Kodu**, **Sorun** ve **Önerilen Ölçülebilir Yeni İfade** şeklinde rapor sun.
Belge: {session['full_text'][:25000]}"""
    return {"report": clean_response(llm.invoke(prompt).content)}

class BDDRequest(BaseModel):
    target: Optional[str] = ""
    session_id: Optional[str] = "default"

@app.post("/bdd")
def generate_bdd(req: BDDRequest):
    session = get_session(req.session_id)
    if not session["full_text"]:
        raise HTTPException(status_code=400, detail="Önce belge yüklemelisiniz.")
    target_text = f"Sadece '{req.target}' maddesi için" if req.target.strip() else "Belgedeki ana sistem kuralları için"
    prompt = f"""{target_text} Türkçe **Gherkin (BDD)** formatında (Özellik, Senaryo, Diyelim ki, Eğer, O zaman) pozitif ve negatif test senaryoları üret.
Belge: {session['full_text'][:25000]}"""
    return {"gherkin": clean_response(llm.invoke(prompt).content)}
    @app.post("/diff")
async def compare_versions(
    v2: UploadFile = File(...),
    v1: Optional[UploadFile] = File(None),
    session_id: str = Form("default")
):
    session = get_session(session_id)
    v1_text = session["full_text"]
    if v1:
        pages_v1 = extract_pages_from_bytes(await v1.read(), v1.filename)
        v1_text = "\n".join([p["text"] for p in pages_v1])
    if not v1_text:
        raise HTTPException(status_code=400, detail="Karşılaştırılacak v1 belgesi bulunamadı.")
    pages_v2 = extract_pages_from_bytes(await v2.read(), v2.filename)
    v2_text = "\n".join([p["text"] for p in pages_v2])
    prompt = f"""Eski (v1) ve Yeni (v2) şartname belgelerini karşılaştır ve 3 net başlıkta özetle:
1. **Eklenen / Çıkarılan Maddeler**
2. **Değişen Kurallar (Eski -> Yeni)**
3. **Etkilenen Ekran ve Testler**
--- v1 ---
{v1_text[:15000]}
--- v2 ---
{v2_text[:15000]}"""
    return {"diff": clean_response(llm.invoke(prompt).content)}
