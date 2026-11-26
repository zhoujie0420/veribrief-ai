import { auditDocument, formatMarkdownReport } from "./engine.js";

const PRESETS = {
  ai_climate: `The Transformer neural network architecture was introduced in the 2017 paper "Attention Is All You Need" by Vaswani et al., which replaced recurrent layers with self-attention mechanisms. Global solar photovoltaic electricity generation surpassed 1,600 TWh in 2023 according to international energy analyses. According to a 2025 paper (DOI: 10.9999/fake.hallucinated.2025.88421), single-atom cold fusion turbines now supply 48% of global data center power.`,
  biomed_doi: `The CRISPR-Cas9 programmable RNA-guided DNA endonuclease system was demonstrated by Jinek et al. in Science 2012 (DOI: 10.1126/science.1225829). AlphaFold2 achieved atomic-accuracy protein structure prediction in the CASP14 assessment published in Nature 2021 (DOI: 10.1038/s41586-021-03819-2). A purported clinical trial in The Lancet (DOI: 10.1016/S0140-6736(26)99999-X) claims that drinking liquid xenon reverses cellular aging in 72 hours.`,
  quantum_news: `Shor's quantum algorithm for integer factorization was formulated by Peter Shor in 1994 and runs in polynomial time on a fault-tolerant quantum computer. In 2019, Google AI Quantum published a Nature study demonstrating quantum supremacy using the 53-qubit Sycamore processor (DOI: 10.1038/s41586-019-1666-5). Quantum error correction surface codes suppress logical error rates as physical qubit grids scale below threshold.`
};

const els = {
  draftInput: document.getElementById("draftInput"),
  auditBtn: document.getElementById("auditBtn"),
  clearBtn: document.getElementById("clearBtn"),
  srcOpenAlex: document.getElementById("srcOpenAlex"),
  srcCrossref: document.getElementById("srcCrossref"),
  srcWiki: document.getElementById("srcWiki"),
  kpiTrust: document.getElementById("kpiTrust"),
  kpiVerdict: document.getElementById("kpiVerdict"),
  kpiTotal: document.getElementById("kpiTotal"),
  kpiSources: document.getElementById("kpiSources"),
  kpiSupported: document.getElementById("kpiSupported"),
  kpiFlagged: document.getElementById("kpiFlagged"),
  heatmapBar: document.getElementById("heatmapBar"),
  certHashPreview: document.getElementById("certHashPreview"),
  claimsList: document.getElementById("claimsList"),
  exportJsonBtn: document.getElementById("exportJsonBtn"),
  exportMdBtn: document.getElementById("exportMdBtn"),
  toggleByokBtn: document.getElementById("toggleByokBtn"),
  byokDrawer: document.getElementById("byokDrawer"),
  byokEndpoint: document.getElementById("byokEndpoint"),
  byokModel: document.getElementById("byokModel"),
  byokKey: document.getElementById("byokKey"),
  saveByokBtn: document.getElementById("saveByokBtn"),
  modeBadge: document.getElementById("modeBadge")
};

let lastReport = null;
let byokConfig = { endpoint: els.byokEndpoint.value, model: els.byokModel.value, apiKey: "" };

function setPipelineStep(activeStep) {
  const order = ["extract", "retrieve", "score", "cert"];
  const idx = order.indexOf(activeStep);
  document.querySelectorAll(".pipeline-bar .step").forEach((el) => {
    const sIdx = order.indexOf(el.dataset.step);
    el.classList.remove("active", "done");
    if (activeStep === "done" || sIdx < idx) el.classList.add("done");
    else if (sIdx === idx) el.classList.add("active");
  });
}

function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[c]));
}

function renderReport(report) {
  lastReport = report;
  els.exportJsonBtn.disabled = false;
  els.exportMdBtn.disabled = false;

  els.kpiTrust.textContent = `${report.trustScore}/100`;
  els.kpiVerdict.textContent = report.verdict;
  els.kpiTotal.textContent = String(report.claims.length);
  els.kpiSources.textContent = `${report.totalSourcesChecked} live sources checked`;
  els.kpiSupported.textContent = String(report.counts.supported);
  els.kpiFlagged.textContent = String(report.counts.flagged);
  els.certHashPreview.textContent = `SHA-256: ${report.sha256.slice(0, 16)}…`;

  // Heatmap
  els.heatmapBar.innerHTML = report.claims.map((c) => {
    const cls = c.status === "SUPPORTED" ? "supported" : c.status === "PARTIAL" ? "partial" : "flagged";
    return `<div class="heat-cell ${cls}" title="${c.id}: ${c.status} (${c.score}/100)"></div>`;
  }).join("");

  // Claims list
  els.claimsList.innerHTML = report.claims.map((c) => {
    const cls = c.status === "SUPPORTED" ? "supported" : c.status === "PARTIAL" ? "partial" : "flagged";
    const doiHtml = (c.doiResults || []).map((d) => `
      <div class="evidence-item">
        <a href="${escapeHtml(d.url)}" target="_blank" rel="noopener">
          DOI ${escapeHtml(d.doi)} — ${d.exists ? escapeHtml(d.title) : "NOT FOUND IN CROSSREF (FABRICATED CITATION)"}
        </a>
        <span class="ev-tag">${d.exists ? "DOI VERIFIED" : "FAKE DOI"}</span>
      </div>
    `).join("");

    const evHtml = (c.evidence || []).slice(0, 3).map((ev) => `
      <div class="evidence-item">
        <a href="${escapeHtml(ev.url)}" target="_blank" rel="noopener">${escapeHtml(ev.title)}</a>
        <span class="ev-tag">${escapeHtml(ev.source)}${ev.year ? ` · ${ev.year}` : ""}</span>
      </div>
    `).join("");

    return `
      <article class="claim-card ${cls}">
        <div class="claim-top">
          <span class="badge badge-${cls}">${c.id} · ${c.status} (${c.score}/100)</span>
          <span class="claim-meta">${escapeHtml(c.kind)}</span>
        </div>
        <p class="claim-text">${escapeHtml(c.text)}</p>
        <p class="claim-reason">${escapeHtml(c.reason)}</p>
        <div class="evidence-list">${doiHtml}${evHtml || (!doiHtml ? `<div class="muted">No matching primary sources returned.</div>` : "")}</div>
      </article>
    `;
  }).join("");
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function runAudit() {
  const text = els.draftInput.value.trim();
  if (!text) return;
  els.auditBtn.disabled = true;
  els.auditBtn.textContent = "Auditing Live Sources…";
  try {
    const report = await auditDocument(text, {
      useOpenAlex: els.srcOpenAlex.checked,
      useCrossref: els.srcCrossref.checked,
      useWikipedia: els.srcWiki.checked,
      byok: byokConfig.apiKey ? byokConfig : null,
      onProgress: setPipelineStep
    });
    setPipelineStep("done");
    renderReport(report);
  } finally {
    els.auditBtn.disabled = false;
    els.auditBtn.textContent = "Run Live Evidence Audit";
  }
}

document.querySelectorAll(".chip[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    els.draftInput.value = PRESETS[btn.dataset.preset] || "";
  });
});

els.auditBtn.addEventListener("click", runAudit);
els.clearBtn.addEventListener("click", () => { els.draftInput.value = ""; });

els.toggleByokBtn.addEventListener("click", () => {
  els.byokDrawer.classList.toggle("hidden");
});

els.saveByokBtn.addEventListener("click", () => {
  byokConfig = {
    endpoint: els.byokEndpoint.value.trim(),
    model: els.byokModel.value.trim() || "gpt-4o-mini",
    apiKey: els.byokKey.value.trim()
  };
  els.modeBadge.textContent = byokConfig.apiKey
    ? `BYOK LLM: ${byokConfig.model}`
    : "Zero-Key Instant Mode";
  els.byokDrawer.classList.add("hidden");
});

els.exportJsonBtn.addEventListener("click", () => {
  if (!lastReport) return;
  downloadFile("veribrief-audit-certificate.json", JSON.stringify(lastReport, null, 2), "application/json");
});

els.exportMdBtn.addEventListener("click", () => {
  if (!lastReport) return;
  downloadFile("veribrief-audit-certificate.md", formatMarkdownReport(lastReport), "text/markdown");
});

// Preload Biomedical + Fake DOI preset on first load for instant judge demo
els.draftInput.value = PRESETS.biomed_doi;
