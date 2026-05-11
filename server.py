"""
Clinical Trial Q&A Bot — Backend Server
Processes PDF documents and answers questions using Claude API
"""

import os
import io
import json
import math
import re
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import anthropic
import PyPDF2

app = Flask(__name__, static_folder='public', static_url_path='')
CORS(app)

# ── In-memory document store (per session via simple key) ──
documents = {}  # key -> {"text": str, "chunks": list, "filename": str, "pages": int}

CHUNK_SIZE   = 1500   # characters per chunk
CHUNK_OVERLAP = 200   # overlap between chunks for context continuity
MAX_CONTEXT   = 6000  # max characters sent to Claude as context


# ── Helpers ──────────────────────────────────────────────────────────────────

def extract_text_from_pdf(file_bytes: bytes) -> tuple[str, int]:
    """Extract all text from a PDF file. Returns (text, page_count)."""
    reader = PyPDF2.PdfReader(io.BytesIO(file_bytes))
    pages = []
    for i, page in enumerate(reader.pages):
        text = page.extract_text() or ""
        pages.append(f"[Page {i+1}]\n{text.strip()}")
    full_text = "\n\n".join(pages)
    return full_text, len(reader.pages)


def chunk_text(text: str, chunk_size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """Split text into overlapping chunks for retrieval."""
    chunks = []
    start = 0
    while start < len(text):
        end = min(start + chunk_size, len(text))
        chunk = text[start:end]
        # Try to break at sentence boundary
        if end < len(text):
            last_period = max(chunk.rfind('. '), chunk.rfind('\n'))
            if last_period > chunk_size // 2:
                end = start + last_period + 1
                chunk = text[start:end]
        chunks.append(chunk.strip())
        start = end - overlap
    return [c for c in chunks if len(c) > 50]


def simple_search(query: str, chunks: list[str], top_k: int = 4) -> list[str]:
    """
    Keyword-based retrieval (no vector DB needed).
    Scores chunks by term frequency of query words.
    """
    query_words = set(re.findall(r'\b\w{3,}\b', query.lower()))
    scores = []
    for i, chunk in enumerate(chunks):
        chunk_lower = chunk.lower()
        chunk_words = re.findall(r'\b\w{3,}\b', chunk_lower)
        if not chunk_words:
            continue
        matches = sum(1 for w in query_words if w in chunk_lower)
        # Bonus for exact phrase match
        phrase_bonus = 3 if query.lower()[:20] in chunk_lower else 0
        score = (matches / max(len(query_words), 1)) + phrase_bonus
        scores.append((score, i))
    scores.sort(reverse=True)
    top_indices = [i for _, i in scores[:top_k] if _ > 0]
    if not top_indices:
        # Fallback: return first chunks
        top_indices = list(range(min(top_k, len(chunks))))
    return [chunks[i] for i in sorted(top_indices)]


def build_context(relevant_chunks: list[str]) -> str:
    context = ""
    for i, chunk in enumerate(relevant_chunks):
        context += f"\n--- Excerpt {i+1} ---\n{chunk}\n"
        if len(context) > MAX_CONTEXT:
            break
    return context.strip()


# ── Routes ───────────────────────────────────────────────────────────────────

@app.route('/')
def index():
    return send_from_directory('public', 'index.html')


@app.route('/api/upload', methods=['POST'])
def upload_pdf():
    """Upload and process a PDF document."""
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400

    file = request.files['file']
    api_key = request.form.get('apiKey', '').strip()

    if not file.filename.lower().endswith('.pdf'):
        return jsonify({'error': 'Only PDF files are supported'}), 400
    if not api_key:
        return jsonify({'error': 'API key is required'}), 400

    try:
        file_bytes = file.read()
        if len(file_bytes) > 20 * 1024 * 1024:  # 20 MB limit
            return jsonify({'error': 'File too large (max 20 MB)'}), 400

        text, page_count = extract_text_from_pdf(file_bytes)

        if len(text.strip()) < 100:
            return jsonify({'error': 'Could not extract text from this PDF. It may be scanned/image-based.'}), 400

        chunks = chunk_text(text)

        # Store with simple session key
        doc_id = str(abs(hash(file.filename + str(len(file_bytes)))))
        documents[doc_id] = {
            'text':     text,
            'chunks':   chunks,
            'filename': file.filename,
            'pages':    page_count,
            'api_key':  api_key,
        }

        # Generate a summary using Claude
        client = anthropic.Anthropic(api_key=api_key)
        summary_prompt = f"""You are analysing a clinical trial or medical document. 
Read the following excerpt and provide:
1. A 2-3 sentence summary of what this document is about
2. 3-4 suggested questions a researcher might ask about this document

Document excerpt (first 3000 chars):
{text[:3000]}

Respond in JSON format:
{{"summary": "...", "suggested_questions": ["...", "...", "...", "..."]}}"""

        msg = client.messages.create(
            model='claude-sonnet-4-20250514',
            max_tokens=600,
            messages=[{'role': 'user', 'content': summary_prompt}]
        )
        raw = msg.content[0].text.strip()
        try:
            meta = json.loads(raw.replace('```json', '').replace('```', '').strip())
        except Exception:
            meta = {'summary': 'Document processed successfully.', 'suggested_questions': []}

        return jsonify({
            'doc_id':             doc_id,
            'filename':           file.filename,
            'pages':              page_count,
            'chunks':             len(chunks),
            'chars':              len(text),
            'summary':            meta.get('summary', ''),
            'suggested_questions': meta.get('suggested_questions', []),
        })

    except anthropic.AuthenticationError:
        return jsonify({'error': 'Invalid API key. Check your Anthropic API key.'}), 401
    except Exception as e:
        return jsonify({'error': f'Processing error: {str(e)}'}), 500


@app.route('/api/ask', methods=['POST'])
def ask_question():
    """Answer a question about the uploaded document."""
    data = request.get_json()
    doc_id   = data.get('doc_id', '')
    question = data.get('question', '').strip()

    if not doc_id or doc_id not in documents:
        return jsonify({'error': 'Document not found. Please re-upload your PDF.'}), 404
    if not question:
        return jsonify({'error': 'Please provide a question.'}), 400

    doc     = documents[doc_id]
    api_key = doc['api_key']

    try:
        # Retrieve relevant chunks
        relevant = simple_search(question, doc['chunks'], top_k=4)
        context  = build_context(relevant)

        client = anthropic.Anthropic(api_key=api_key)

        system_prompt = """You are an expert clinical research assistant specialising in clinical trial documentation, 
medical protocols, regulatory submissions, and pharmaceutical research.

You answer questions based ONLY on the provided document excerpts. 
- Be precise and cite relevant details from the document
- If the document doesn't contain enough information to answer, say so clearly
- Use clear, professional language appropriate for medical research
- If numbers, dates, or specific values are mentioned in the document, include them
- Structure longer answers with clear paragraphs"""

        user_msg = f"""Document: "{doc['filename']}" ({doc['pages']} pages)

Relevant excerpts from the document:
{context}

Question: {question}

Please answer based on the document content above."""

        msg = client.messages.create(
            model='claude-sonnet-4-20250514',
            max_tokens=1000,
            system=system_prompt,
            messages=[{'role': 'user', 'content': user_msg}]
        )

        answer = msg.content[0].text.strip()

        return jsonify({
            'answer':   answer,
            'sources':  len(relevant),
            'question': question,
        })

    except anthropic.AuthenticationError:
        return jsonify({'error': 'Invalid API key.'}), 401
    except Exception as e:
        return jsonify({'error': f'Error: {str(e)}'}), 500


@app.route('/api/status', methods=['GET'])
def status():
    return jsonify({'status': 'ok', 'docs_loaded': len(documents)})


if __name__ == '__main__':
    os.makedirs('public', exist_ok=True)
    print("🔬 Clinical Trial Q&A Bot running on http://localhost:5000")
    app.run(debug=False, port=5000)
