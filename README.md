# 🔬 Clinical Trial Q&A Bot

A web app that lets you upload clinical trial documents (PDFs) and ask questions about them — answered by **Claude AI** using only the document's content.

## Features

- Upload any clinical trial PDF (protocol, ICF, CSR, IB, regulatory submission)
- AI automatically summarises the document and suggests questions
- Ask any question in natural language — get precise, document-grounded answers
- Multi-turn chat interface with conversation history
- RAG-style retrieval: relevant excerpts are selected before querying Claude
- 100% local — document never leaves your machine

## Demo

Works with:
- Clinical trial protocols
- Informed Consent Forms (ICF)
- Clinical Study Reports (CSR)
- Investigator's Brochures (IB)
- Any medical/pharmaceutical PDF

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python · Flask · PyPDF2 |
| AI | Anthropic Claude API (`claude-sonnet-4-20250514`) |
| Retrieval | Keyword-based chunk retrieval (no vector DB needed) |
| Frontend | Vanilla HTML · CSS · JavaScript |

## Quick Start

### 1. Clone

```bash
git clone https://github.com/szmsk/clinical-trial-bot.git
cd clinical-trial-bot
```

### 2. Install dependencies

```bash
pip install -r requirements.txt
```

### 3. Run the server

```bash
python server.py
```

### 4. Open in browser

Go to `http://localhost:5000`

### 5. Use the app

1. Enter your Anthropic API key (get one at [console.anthropic.com](https://console.anthropic.com))
2. Upload a clinical trial PDF
3. Ask questions!

## How It Works

```
PDF Upload
    ↓
Text extraction (PyPDF2)
    ↓
Chunking (1500 char chunks with 200 char overlap)
    ↓
User asks question
    ↓
Keyword-based retrieval → top 4 relevant chunks
    ↓
Claude API (with document context)
    ↓
Grounded answer displayed in chat
```

## Project Structure

```
clinical-trial-bot/
├── server.py           # Flask backend + PDF processing + Claude API
├── requirements.txt    # Python dependencies
├── public/
│   ├── index.html      # App UI
│   ├── style.css       # Styles
│   └── app.js          # Frontend logic
└── README.md
```

## Author

Built by **Szymon Kloskowski** as a portfolio project demonstrating:
- LLM API integration (Anthropic Claude)
- RAG-style document Q&A pipeline
- PDF processing with Python
- Flask REST API design
- Prompt engineering for grounded, accurate answers

**Contact:** kloskowskiszymon@wp.pl
**GitHub:** [github.com/szmsk](https://github.com/szmsk)
**LinkedIn:** [linkedin.com/in/szymon-kloskowski](https://linkedin.com/in/szymon-kloskowski)

## License

MIT
