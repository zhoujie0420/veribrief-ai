// VeriBrief AI — Core Claim Extraction, Primary-Source Grounding & Certificate Engine
// Runs identically in modern browsers and Node.js 20+ (zero external dependencies)

const STOPWORDS = new Set([
  "the", "and", "for", "that", "with", "from", "this", "were", "have", "has",
  "been", "into", "over", "under", "about", "their", "there", "which", "while",
  "where", "when", "what", "will", "would", "could", "should", "than", "then",
  "also", "more", "most", "such", "only", "both", "each", "other", "some", "many",
  "very", "much", "across", "between", "through", "during", "after", "before",
  "using", "used", "based", "according", "study", "paper", "report", "shows",
  "found", "states", "claimed", "percent", "million", "billion"
]);

const DOI_REGEX = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/g;

/**
 * Extract atomic verifiable claims from arbitrary text.
 */
export function extractClaims(rawText) {
  const cleaned = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  // Split on sentence boundaries while avoiding breaking decimals or DOIs like 10.1038/s41586
  const protectedText = cleaned.replace(DOI_REGEX, (m) => m.replace(/\./g, "__DOT__"));
  const rawSentences = protectedText
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((s) => s.replace(/__DOT__/g, ".").trim())
    .filter((s) => s.length >= 24);

  return rawSentences.slice(0, 12).map((text, idx) => {
    const dois = [...text.matchAll(DOI_REGEX)].map((m) => m[1].replace(/[.,;)]+$/, ""));
    const numbers = [...text.matchAll(/\b\d+(?:\.\d+)?%?(?:\s?(?:million|billion|GW|MW|qubits|°C|nm))?\b/gi)].map((m) => m[0]);
    const years = [...text.matchAll(/\b(19|20)\d{2}\b/g)].map((m) => m[0]);
    const keywords = extractKeywords(text);
    const kind = dois.length > 0
      ? "CITATION_DOI"
      : numbers.length > 0
        ? "STATISTICAL"
        : years.length > 0
          ? "TEMPORAL_EVENT"
          : "FACTUAL_ASSERTION";

    return {
      id: `C${idx + 1}`,
      text,
      kind,
      dois,
      numbers: [...new Set(numbers)].slice(0, 6),
      years: [...new Set(years)].slice(0, 4),
      keywords
    };
  });
}

export function extractKeywords(text) {
  const withoutDoi = text.replace(DOI_REGEX, " ");
  const tokens = withoutDoi
    .replace(/[^A-Za-z0-9-\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t.toLowerCase()) && !/^\d+$/.test(t));

  // Prioritize capitalized named entities / technical terms first
  const ranked = [...new Set(tokens)].sort((a, b) => {
    const aCap = /^[A-Z]/.test(a) ? 1 : 0;
    const bCap = /^[A-Z]/.test(b) ? 1 : 0;
    if (bCap !== aCap) return bCap - aCap;
    return b.length - a.length;
  });
  return ranked.slice(0, 7);
}

/**
 * Compute token overlap ratio (0..1) between claim keywords and evidence text.
 */
export function computeOverlap(keywords, evidenceText) {
  if (!keywords.length || !evidenceText) return 0;
  const hay = evidenceText.toLowerCase();
  let hits = 0;
  for (const kw of keywords) {
    if (hay.includes(kw.toLowerCase())) hits++;
  }
  return hits / keywords.length;
}

/**
 * Live Crossref DOI existence audit (catches fabricated AI citations!).
 */
export async function verifyDoiCrossref(doi, fetchImpl = fetch) {
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  try {
    const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
    if (res.status === 404) {
      return { source: "Crossref", doi, exists: false, title: null, year: null, url: `https://doi.org/${doi}` };
    }
    if (!res.ok) {
      return { source: "Crossref", doi, exists: null, error: `HTTP ${res.status}`, url: `https://doi.org/${doi}` };
    }
    const json = await res.json();
    const msg = json?.message || {};
    const title = Array.isArray(msg.title) ? msg.title[0] : (msg.title || doi);
    const year = msg.published?.["date-parts"]?.[0]?.[0] || msg.created?.["date-parts"]?.[0]?.[0] || null;
    return { source: "Crossref", doi, exists: true, title, year, url: `https://doi.org/${doi}` };
  } catch (err) {
    return { source: "Crossref", doi, exists: null, error: err.message, url: `https://doi.org/${doi}` };
  }
}

/**
 * Live OpenAlex academic literature search (250M+ works, CORS open, zero key).
 */
export async function searchOpenAlex(query, fetchImpl = fetch) {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=3&select=id,doi,display_name,publication_year,cited_by_count`;
  try {
    const res = await fetchImpl(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map((w) => ({
      source: "OpenAlex",
      title: w.display_name || "Untitled work",
      year: w.publication_year || null,
      citations: w.cited_by_count || 0,
      url: w.doi || w.id
    }));
  } catch {
    return [];
  }
}

/**
 * Live Wikipedia MediaWiki search (CORS open via origin=*, zero key).
 */
export async function searchWikipedia(query, fetchImpl = fetch) {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=2&format=json&origin=*`;
  try {
    const res = await fetchImpl(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data?.query?.search || []).map((item) => ({
      source: "Wikipedia",
      title: item.title,
      snippet: item.snippet.replace(/<[^>]+>/g, ""),
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, "_"))}`
    }));
  } catch {
    return [];
  }
}

/**
 * Optional BYOK OpenAI-compatible semantic entailment check.
 */
export async function runByokEntailment(claimText, evidenceItems, byok, fetchImpl = fetch) {
  if (!byok?.apiKey || !byok?.endpoint) return null;
  const evidenceSummary = evidenceItems
    .slice(0, 4)
    .map((e, i) => `[${i + 1}] (${e.source}) ${e.title}${e.year ? ` (${e.year})` : ""}${e.snippet ? `: ${e.snippet}` : ""}`)
    .join("\n");

  const body = {
    model: byok.model || "gpt-4o-mini",
    temperature: 0,
    messages: [
      {
        role: "system",
        content: "You are a strict fact-checking judge. Return compact JSON only: {\"status\":\"SUPPORTED|PARTIAL|FLAGGED\",\"score\":0-100,\"reason\":\"1 concise sentence\"}."
      },
      {
        role: "user",
        content: `Claim: ${claimText}\n\nRetrieved primary sources:\n${evidenceSummary || "None found."}`
      }
    ]
  };

  try {
    const res = await fetchImpl(byok.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${byok.apiKey}`
      },
      body: JSON.stringify(body)
    });
    if (!res.ok) return null;
    const json = await res.json();
    const raw = json?.choices?.[0]?.message?.content || "";
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    if (typeof parsed.score === "number" && parsed.status) return parsed;
    return null;
  } catch {
    return null;
  }
}

/**
 * Score a single claim deterministically from retrieved evidence + DOI checks.
 */
export function scoreClaim(claim, doiResults, literatureEvidence, llmOverride = null) {
  // Hard hallucination flag: fabricated / non-existent DOI!
  const missingDois = doiResults.filter((d) => d.exists === false);
  const validDois = doiResults.filter((d) => d.exists === true);

  if (missingDois.length > 0) {
    return {
      status: "FLAGGED",
      score: 12,
      reason: `Fabricated or non-existent DOI detected via Crossref: ${missingDois.map((d) => d.doi).join(", ")}.`
    };
  }

  if (llmOverride && ["SUPPORTED", "PARTIAL", "FLAGGED"].includes(llmOverride.status)) {
    return {
      status: llmOverride.status,
      score: Math.max(0, Math.min(100, Math.round(llmOverride.score))),
      reason: `[BYOK LLM] ${llmOverride.reason}`
    };
  }

  let bestOverlap = 0;
  let yearMatched = false;

  const allItems = [
    ...validDois.map((d) => ({ text: `${d.title || ""} ${d.year || ""}`, year: d.year })),
    ...literatureEvidence.map((e) => ({ text: `${e.title || ""} ${e.snippet || ""} ${e.year || ""}`, year: e.year }))
  ];

  for (const item of allItems) {
    const ov = computeOverlap(claim.keywords, item.text);
    if (ov > bestOverlap) bestOverlap = ov;
    if (claim.years.length && item.year && claim.years.includes(String(item.year))) {
      yearMatched = true;
    }
  }

  let score = Math.round(bestOverlap * 75);
  if (validDois.length > 0) score += 28;
  if (yearMatched) score += 12;
  if (literatureEvidence.length >= 2 && bestOverlap >= 0.35) score += 10;
  score = Math.max(8, Math.min(98, score));

  if (validDois.length > 0 && bestOverlap >= 0.25) {
    return {
      status: "SUPPORTED",
      score: Math.max(score, 84),
      reason: `DOI verified live in Crossref (${validDois[0].title}) with matching topical evidence.`
    };
  }

  if (score >= 62) {
    return {
      status: "SUPPORTED",
      score,
      reason: `Strong primary-source alignment (${Math.round(bestOverlap * 100)}% key-term overlap across ${literatureEvidence.length} live sources).`
    };
  }

  if (score >= 34) {
    return {
      status: "PARTIAL",
      score,
      reason: `Related literature found (${Math.round(bestOverlap * 100)}% overlap), but exact quantitative or factual details require human verification.`
    };
  }

  return {
    status: "FLAGGED",
    score,
    reason: `Low primary-source grounding (${Math.round(bestOverlap * 100)}% overlap). High risk of unsupported or hallucinated assertion.`
  };
}

/**
 * Full multi-source audit pipeline for a document.
 */
export async function auditDocument(rawText, options = {}) {
  const {
    useOpenAlex = true,
    useCrossref = true,
    useWikipedia = true,
    byok = null,
    fetchImpl = fetch,
    onProgress = null
  } = options;

  onProgress?.("extract");
  const claims = extractClaims(rawText);
  if (!claims.length) {
    return {
      generatedAt: new Date().toISOString(),
      trustScore: 0,
      verdict: "NO_CLAIMS",
      totalSourcesChecked: 0,
      counts: { supported: 0, partial: 0, flagged: 0 },
      claims: [],
      sha256: await computeSha256("empty")
    };
  }

  onProgress?.("retrieve");
  let totalSourcesChecked = 0;
  const auditedClaims = [];

  for (const claim of claims) {
    const query = claim.keywords.slice(0, 5).join(" ");
    const tasks = [];

    if (useCrossref && claim.dois.length > 0) {
      tasks.push(Promise.all(claim.dois.map((d) => verifyDoiCrossref(d, fetchImpl))));
    } else {
      tasks.push(Promise.resolve([]));
    }

    if (useOpenAlex && query) {
      tasks.push(searchOpenAlex(query, fetchImpl));
    } else {
      tasks.push(Promise.resolve([]));
    }

    if (useWikipedia && query) {
      tasks.push(searchWikipedia(query, fetchImpl));
    } else {
      tasks.push(Promise.resolve([]));
    }

    const [doiResults, oaResults, wikiResults] = await Promise.all(tasks);
    const literature = [...oaResults, ...wikiResults];
    totalSourcesChecked += doiResults.length + literature.length;

    onProgress?.("score");
    const llmOverride = byok?.apiKey
      ? await runByokEntailment(claim.text, [...doiResults, ...literature], byok, fetchImpl)
      : null;

    const evaluation = scoreClaim(claim, doiResults, literature, llmOverride);
    auditedClaims.push({
      ...claim,
      ...evaluation,
      doiResults,
      evidence: literature
    });
  }

  onProgress?.("cert");
  const avgScore = Math.round(
    auditedClaims.reduce((acc, c) => acc + c.score, 0) / auditedClaims.length
  );
  const counts = {
    supported: auditedClaims.filter((c) => c.status === "SUPPORTED").length,
    partial: auditedClaims.filter((c) => c.status === "PARTIAL").length,
    flagged: auditedClaims.filter((c) => c.status === "FLAGGED").length
  };
  const verdict = counts.flagged > 0 && avgScore < 55
    ? "HIGH HALLUCINATION RISK"
    : avgScore >= 72 && counts.flagged === 0
      ? "EVIDENCE GROUNDED"
      : "NEEDS EDITORIAL REVIEW";

  const payload = {
    tool: "VeriBrief AI v1.0",
    generatedAt: new Date().toISOString(),
    mode: byok?.apiKey ? `BYOK LLM (${byok.model || "custom"})` : "Zero-Key Deterministic Grounding",
    trustScore: avgScore,
    verdict,
    totalSourcesChecked,
    counts,
    claims: auditedClaims
  };

  const sha256 = await computeSha256(JSON.stringify({
    trustScore: payload.trustScore,
    verdict: payload.verdict,
    claims: auditedClaims.map((c) => ({ id: c.id, text: c.text, status: c.status, score: c.score }))
  }));

  return { ...payload, sha256 };
}

/**
 * Web Crypto SHA-256 digest (works in browsers & Node 20+).
 */
export async function computeSha256(str) {
  const bytes = new TextEncoder().encode(str);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return "0000000000000000";
  const hashBuf = await subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hashBuf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Format an audit report as clean Markdown for editors/reviewers.
 */
export function formatMarkdownReport(report) {
  const lines = [
    `# VeriBrief AI — Evidence Grounding Certificate`,
    ``,
    `- **Generated**: ${report.generatedAt}`,
    `- **Verification Mode**: ${report.mode}`,
    `- **Overall Trust Score**: **${report.trustScore}/100** (${report.verdict})`,
    `- **Claims Audited**: ${report.claims.length} (Supported: ${report.counts.supported}, Partial: ${report.counts.partial}, Flagged: ${report.counts.flagged})`,
    `- **Live Primary Sources Checked**: ${report.totalSourcesChecked}`,
    `- **Certificate SHA-256**: \`${report.sha256}\``,
    ``,
    `## Claim-by-Claim Audit`,
    ``
  ];

  for (const c of report.claims) {
    lines.push(`### ${c.id} · ${c.status} (${c.score}/100) [${c.kind}]`);
    lines.push(`> ${c.text}`);
    lines.push(``);
    lines.push(`- **Assessment**: ${c.reason}`);
    for (const d of c.doiResults || []) {
      lines.push(`- **DOI Audit (${d.doi})**: ${d.exists ? `VERIFIED — ${d.title}` : "NOT FOUND IN CROSSREF (HALLUCINATED CITATION)"}`);
    }
    for (const ev of (c.evidence || []).slice(0, 3)) {
      lines.push(`- **${ev.source}**: [${ev.title}](${ev.url})${ev.year ? ` (${ev.year})` : ""}`);
    }
    lines.push(``);
  }
  return lines.join("\n");
}
