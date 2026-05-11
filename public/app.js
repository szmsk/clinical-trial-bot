'use strict';

// ── State ──────────────────────────────────────────────────────────────────
let docId       = null;
let isThinking  = false;
let chatHistory = [];

// ── API key toggle ─────────────────────────────────────────────────────────
function toggleKey() {
  const inp = document.getElementById('apiKey');
  inp.type = inp.type === 'password' ? 'text' : 'password';
}

// ── Drag & drop ────────────────────────────────────────────────────────────
function handleDragOver(e) {
  e.preventDefault();
  document.getElementById('dropZone').classList.add('dragover');
}
function handleDragLeave(e) {
  document.getElementById('dropZone').classList.remove('dragover');
}
function handleDrop(e) {
  e.preventDefault();
  document.getElementById('dropZone').classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file) processFile(file);
}
function handleFile(e) {
  const file = e.target.files[0];
  if (file) processFile(file);
}

// ── Upload & process PDF ───────────────────────────────────────────────────
async function processFile(file) {
  const apiKey = document.getElementById('apiKey').value.trim();

  if (!file.name.toLowerCase().endsWith('.pdf')) {
    return showUploadError('Only PDF files are supported.');
  }
  if (!apiKey) {
    return showUploadError('Please enter your Anthropic API key first.');
  }

  // Show progress
  document.getElementById('dropZone').style.display    = 'none';
  document.getElementById('uploadProgress').style.display = 'block';
  document.getElementById('docInfo').style.display     = 'none';
  animateProgress();

  const formData = new FormData();
  formData.append('file', file);
  formData.append('apiKey', apiKey);

  try {
    const res  = await fetch('/api/upload', { method: 'POST', body: formData });
    const data = await res.json();

    if (!res.ok) throw new Error(data.error || 'Upload failed');

    // Store doc id
    docId = data.doc_id;

    // Update UI
    document.getElementById('uploadProgress').style.display = 'none';
    document.getElementById('docInfo').style.display        = 'block';
    document.getElementById('docName').textContent          = data.filename;
    document.getElementById('docStats').textContent =
      `${data.pages} pages · ${data.chunks} chunks · ${(data.chars / 1000).toFixed(1)}k chars`;
    document.getElementById('docSummary').textContent = data.summary || '';

    // Suggested questions
    if (data.suggested_questions?.length) {
      const card = document.getElementById('suggestCard');
      const list = document.getElementById('suggestedList');
      list.innerHTML = '';
      data.suggested_questions.forEach(q => {
        const btn = document.createElement('button');
        btn.className = 'suggest-btn';
        btn.textContent = q;
        btn.onclick = () => fillQuestion(q);
        list.appendChild(btn);
      });
      card.style.display = 'block';
    }

    // Enable chat
    enableChat();

    // System message in chat
    addBotMessage(
      `✅ Document loaded: **${data.filename}**\n\n${data.summary}\n\nYou can now ask questions about this document.`,
      null, true
    );

  } catch (err) {
    document.getElementById('uploadProgress').style.display = 'none';
    document.getElementById('dropZone').style.display       = 'block';
    showUploadError(err.message);
  }
}

function animateProgress() {
  const fill  = document.getElementById('progressFill');
  const label = document.getElementById('progressLabel');
  let pct = 0;
  const steps = [
    [30,  800,  'Extracting text...'],
    [60,  1400, 'Chunking document...'],
    [85,  2200, 'Generating summary...'],
    [95,  3500, 'Almost done...'],
  ];
  steps.forEach(([target, delay, text]) => {
    setTimeout(() => {
      fill.style.width = target + '%';
      label.textContent = text;
    }, delay);
  });
}

function showUploadError(msg) {
  addBotMessage(`⚠️ ${msg}`, null, false, true);
}

function removeDoc() {
  docId = null;
  chatHistory = [];
  document.getElementById('dropZone').style.display    = 'block';
  document.getElementById('docInfo').style.display     = 'none';
  document.getElementById('suggestCard').style.display = 'none';
  document.getElementById('fileInput').value           = '';
  disableChat();
  clearChat();
}

// ── Chat enable/disable ────────────────────────────────────────────────────
function enableChat() {
  const input = document.getElementById('questionInput');
  const btn   = document.getElementById('sendBtn');
  input.disabled = false;
  btn.disabled   = false;
  input.placeholder = 'Ask a question about the document…';
  document.getElementById('inputHint').textContent = 'Press Enter to send · Shift+Enter for new line';
  input.focus();
}

function disableChat() {
  const input = document.getElementById('questionInput');
  const btn   = document.getElementById('sendBtn');
  input.disabled = true;
  btn.disabled   = true;
  input.placeholder = 'Upload a PDF to start asking questions';
  document.getElementById('inputHint').textContent = 'Upload a PDF to start asking questions';
}

// ── Send question ──────────────────────────────────────────────────────────
async function sendQuestion() {
  if (isThinking) return;

  const input    = document.getElementById('questionInput');
  const question = input.value.trim();

  if (!question) return;
  if (!docId) return showUploadError('Please upload a document first.');

  // Add user message
  addUserMessage(question);
  input.value = '';
  autoResize(input);

  // Thinking indicator
  isThinking = true;
  document.getElementById('sendBtn').disabled = true;
  const thinkingId = addThinkingIndicator();

  try {
    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doc_id: docId, question }),
    });
    const data = await res.json();

    removeThinkingIndicator(thinkingId);

    if (!res.ok) throw new Error(data.error || 'Request failed');

    addBotMessage(data.answer, data.sources);
    chatHistory.push({ q: question, a: data.answer });

  } catch (err) {
    removeThinkingIndicator(thinkingId);
    addBotMessage(`⚠️ ${err.message}`, null, false, true);
  }

  isThinking = false;
  if (docId) document.getElementById('sendBtn').disabled = false;
}

function fillQuestion(q) {
  const input = document.getElementById('questionInput');
  input.value = q;
  autoResize(input);
  input.focus();
}

// ── Chat rendering ─────────────────────────────────────────────────────────
function addUserMessage(text) {
  const msgs = document.getElementById('chatMessages');

  // Remove welcome message if present
  const welcome = msgs.querySelector('.welcome-msg');
  if (welcome) welcome.remove();

  const msg = document.createElement('div');
  msg.className = 'msg user';
  msg.innerHTML = `
    <div class="msg-avatar">SK</div>
    <div class="msg-bubble">${escHtml(text)}</div>
  `;
  msgs.appendChild(msg);
  scrollBottom();
}

function addBotMessage(text, sources = null, isSystem = false, isError = false) {
  const msgs = document.getElementById('chatMessages');

  const welcome = msgs.querySelector('.welcome-msg');
  if (welcome) welcome.remove();

  const msg = document.createElement('div');
  msg.className = 'msg bot' + (isError ? ' msg-error' : '');

  const sourceBadge = (sources && !isError)
    ? `<div class="source-badge">📖 ${sources} document excerpt${sources !== 1 ? 's' : ''} used</div>`
    : '';

  // Convert **bold** markdown
  const formatted = escHtml(text).replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

  msg.innerHTML = `
    <div class="msg-avatar">🔬</div>
    <div class="msg-bubble">${formatted}${sourceBadge}</div>
  `;
  msgs.appendChild(msg);
  scrollBottom();
}

function addThinkingIndicator() {
  const msgs = document.getElementById('chatMessages');
  const id   = 'think-' + Date.now();
  const msg  = document.createElement('div');
  msg.className = 'msg bot';
  msg.id = id;
  msg.innerHTML = `
    <div class="msg-avatar">🔬</div>
    <div class="msg-bubble">
      <div class="thinking-dots"><span></span><span></span><span></span></div>
    </div>
  `;
  msgs.appendChild(msg);
  scrollBottom();
  return id;
}

function removeThinkingIndicator(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

function clearChat() {
  const msgs = document.getElementById('chatMessages');
  msgs.innerHTML = `
    <div class="welcome-msg">
      <div class="welcome-icon">🔬</div>
      <h2>Clinical Trial Q&A Bot</h2>
      <p>Upload a clinical trial document (protocol, informed consent, clinical study report, investigator's brochure) and ask any question about its content.</p>
      <p class="welcome-sub">Built by Szymon Kloskowski · <a href="https://github.com/szmsk" target="_blank">github.com/szmsk</a></p>
    </div>
  `;
}

// ── Utilities ──────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '<br>');
}

function scrollBottom() {
  const msgs = document.getElementById('chatMessages');
  msgs.scrollTop = msgs.scrollHeight;
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

function handleKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendQuestion();
  }
}
