# VeriBrief AI

> **SLAY HACKS 2026** — Real-Time Evidence-Grounded Claim Auditor & Hallucination Firewall

- **Live Public Demo (GitHub Pages)**: `https://zhoujie0420.github.io/veribrief-ai/`
- **Source Code**: `https://github.com/zhoujie0420/veribrief-ai`
- **Zero-Server, Privacy-Preserving, Open-Source (MIT)**

## Problem
Generative AI models routinely produce fluent text containing subtle statistical distortions and **fabricated academic citations (hallucinated DOIs)**. Editors, students, researchers, and journalists need a fast, transparent, zero-friction firewall to verify claims against real primary sources before publishing.

## What VeriBrief AI Does
1. **Atomic Claim Decomposition**: Parses arbitrary AI outputs, essays, or research briefs into individual verifiable claims (`CITATION_DOI`, `STATISTICAL`, `TEMPORAL_EVENT`, `FACTUAL_ASSERTION`) without splitting decimals or DOIs.
2. **Live Multi-Source Primary Verification (Zero-Key)**:
   - **Crossref API**: Audits every cited DOI in real time to catch fabricated citations with 100% precision.
   - **OpenAlex API (250M+ Works)**: Cross-checks scientific & technical assertions against peer-reviewed literature.
   - **Wikipedia MediaWiki REST API**: Cross-checks named entities and historical dates.
3. **Optional BYOK LLM Semantic Entailment**: Paste any OpenAI-compatible API key (OpenAI, OpenRouter, or local Ollama) in browser memory to upgrade from deterministic overlap scoring to LLM-graded entailment — with zero backend servers.
4. **Hallucination Risk Heatmap & SHA-256 Audit Certificate**: Visualizes claim-by-claim grounding density and exports a cryptographically hashed (`Web Crypto SHA-256`) JSON or Markdown verification certificate.

## Local Testing & Development

```bash
# Run automated unit tests (Node 20+, zero dependencies)
node --test tests/auditor.test.mjs

# Run locally
python3 -m http.server 8080
```

## License
MIT License © 2026 Jie Zhou
