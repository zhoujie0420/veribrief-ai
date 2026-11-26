import test from "node:test";
import assert from "node:assert/strict";
import {
  extractClaims,
  computeOverlap,
  scoreClaim,
  auditDocument,
  formatMarkdownReport
} from "../engine.js";

test("extractClaims parses DOIs, years, and statistical claims without splitting DOIs", () => {
  const sample = `The CRISPR-Cas9 system was demonstrated in Science 2012 (DOI: 10.1126/science.1225829). Global solar output reached 1600 TWh in 2023.`;
  const claims = extractClaims(sample);
  assert.equal(claims.length, 2);
  assert.equal(claims[0].kind, "CITATION_DOI");
  assert.deepEqual(claims[0].dois, ["10.1126/science.1225829"]);
  assert.equal(claims[1].kind, "STATISTICAL");
  assert.ok(claims[1].years.includes("2023"));
});

test("scoreClaim immediately flags fabricated DOIs as hallucination risk", () => {
  const claim = extractClaims("A 2025 paper (DOI: 10.9999/fake.hallucinated.2025.88421) claims cold fusion turbines power 48% of data centers.")[0];
  const res = scoreClaim(claim, [{ source: "Crossref", doi: "10.9999/fake.hallucinated.2025.88421", exists: false }], []);
  assert.equal(res.status, "FLAGGED");
  assert.ok(res.score <= 20);
  assert.match(res.reason, /Fabricated or non-existent DOI/i);
});

test("auditDocument produces grounded certificate with SHA-256 hash using mocked primary sources", async () => {
  const mockFetch = async (url) => {
    if (url.includes("crossref.org/works/10.1126")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          message: {
            title: ["A Programmable Dual-RNA-Guided DNA Endonuclease in Adaptive Bacterial Immunity"],
            published: { "date-parts": [[2012]] }
          }
        })
      };
    }
    if (url.includes("crossref.org/works/10.9999")) {
      return { ok: false, status: 404 };
    }
    if (url.includes("openalex.org")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [{
            id: "https://openalex.org/W2100",
            doi: "https://doi.org/10.1126/science.1225829",
            display_name: "CRISPR-Cas9 programmable RNA-guided DNA endonuclease",
            publication_year: 2012,
            cited_by_count: 15000
          }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ query: { search: [] } }) };
  };

  const text = `The CRISPR-Cas9 programmable RNA-guided DNA endonuclease was shown in Science 2012 (DOI: 10.1126/science.1225829). A fake Lancet study (DOI: 10.9999/fake.study.999) claims xenon reverses aging.`;
  const report = await auditDocument(text, { fetchImpl: mockFetch });

  assert.equal(report.claims.length, 2);
  assert.equal(report.claims[0].status, "SUPPORTED");
  assert.equal(report.claims[1].status, "FLAGGED");
  assert.equal(report.counts.supported, 1);
  assert.equal(report.counts.flagged, 1);
  assert.equal(report.sha256.length, 64);

  const md = formatMarkdownReport(report);
  assert.match(md, /Evidence Grounding Certificate/);
  assert.match(md, /HALLUCINATED CITATION/);
});

test("computeOverlap calculates accurate token recall", () => {
  const ov = computeOverlap(["CRISPR", "Cas9", "DNA", "Science"], "Programmable CRISPR-Cas9 DNA endonuclease");
  assert.equal(ov, 0.75);
});
