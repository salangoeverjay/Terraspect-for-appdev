// Port of laravel/resources/views/pdf/report.blade.php: the same data and sections, as a print-ready
// HTML page the browser saves as PDF (A4 portrait). Styles are scoped to .rpt.
import type { ReactNode } from "react";
import { phpRound, toFloat } from "@/lib/core/php";
import type { ReportData } from "@/lib/reports/build";
import { numberFormat, phpNumber, ucfirst } from "@/lib/reports/format";

const STYLES = `
@page { size: A4 portrait; margin: 12mm; }
.rpt-page { background: #e5e7eb; min-height: 100vh; padding: 24px 12px 48px; }
.rpt { max-width: 794px; margin: 0 auto; background: #fff; box-shadow: 0 6px 24px rgb(0 0 0 / 0.12);
  font-family: 'DejaVu Sans', Arial, Helvetica, sans-serif; font-size: 11px; line-height: 1.4; color: #1a1a1a; padding: 32px 36px;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; font-variant-numeric: normal; }
.rpt *, .rpt *::before, .rpt *::after { margin: 0; padding: 0; box-sizing: border-box; }
.rpt-toolbar { max-width: 794px; margin: 0 auto 12px; display: flex; justify-content: space-between; align-items: center; gap: 12px;
  font-family: 'IBM Plex Sans', system-ui, sans-serif; font-size: 13px; color: #374151; }
.rpt-toolbar button { height: 34px; padding: 0 14px; border-radius: 8px; border: 1px solid #15803d; background: #16a34a; color: #fff; font-weight: 600; cursor: pointer; }
@media print {
  .rpt-page { background: #fff; padding: 0; min-height: 0; }
  .rpt { box-shadow: none; max-width: none; padding: 0; }
  .rpt-toolbar { display: none; }
}

.rpt .rpt-header { border-bottom: 2.5px solid #16a34a; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
.rpt .rpt-header-left h1 { font-size: 17px; font-weight: 700; color: #16a34a; letter-spacing: -0.02em; }
.rpt .rpt-header-left p { font-size: 11px; color: #6b7280; margin-top: 3px; }
.rpt .rpt-header-right { text-align: right; font-size: 10px; color: #6b7280; line-height: 1.7; }

.rpt .rpt-disclaimer { background: #fefce8; border: 1px solid #fde047; border-radius: 5px; padding: 7px 12px; font-size: 10px; color: #854d0e; margin-bottom: 16px; }

.rpt .rpt-meta-grid { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
.rpt .rpt-meta-box { flex: 1; min-width: 100px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; padding: 9px 12px; }
.rpt .rpt-meta-box-label { font-size: 9.5px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 3px; }
.rpt .rpt-meta-box-value { font-size: 13px; font-weight: 700; color: #15803d; }
.rpt .rpt-meta-box-value.warn { color: #b45309; }
.rpt .rpt-meta-box-value.danger { color: #b91c1c; }

.rpt .rpt-section { margin-bottom: 20px; break-inside: avoid-page; }
.rpt .rpt-section-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #16a34a; border-bottom: 1px solid #e5e7eb; padding-bottom: 5px; margin-bottom: 10px; }

.rpt .rpt-narrative { background: #f0fdf4; border-left: 3px solid #16a34a; border-radius: 4px; padding: 10px 14px; margin-bottom: 14px; font-size: 11.5px; line-height: 1.7; color: #1a1a1a; }
.rpt .rpt-narrative-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.1em; color: #16a34a; font-weight: 700; margin-bottom: 6px; }

.rpt .rpt-info-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.rpt .rpt-info-table td { padding: 5px 8px; border-bottom: 1px solid #f3f4f6; }
.rpt .rpt-info-table td:first-child { color: #6b7280; width: 38%; }
.rpt .rpt-info-table td:last-child { font-weight: 600; }

.rpt .rpt-score-table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
.rpt .rpt-score-table th { background: #f0fdf4; color: #166534; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.06em; padding: 7px 8px; text-align: left; border-bottom: 1.5px solid #bbf7d0; }
.rpt .rpt-score-table td { padding: 7px 8px; border-bottom: 1px solid #f3f4f6; vertical-align: middle; }
.rpt .rpt-score-table tbody tr:last-child td { border-bottom: none; }

.rpt .rpt-bar-wrap { background: #e5e7eb; border-radius: 99px; height: 5px; width: 80px; display: inline-block; vertical-align: middle; margin-left: 8px; }
.rpt .rpt-bar-fill { border-radius: 99px; height: 5px; }
.rpt .rpt-bar-high { background: #16a34a; }
.rpt .rpt-bar-mid { background: #d97706; }
.rpt .rpt-bar-low { background: #9ca3af; }

.rpt .rpt-rank-badge { display: inline-block; background: #16a34a; color: #fff; font-size: 9px; font-weight: 700; padding: 1px 6px; border-radius: 99px; }
.rpt .rpt-level-badge { display: inline-block; font-size: 9.5px; font-weight: 700; padding: 2px 8px; border-radius: 99px; }
.rpt .rpt-level-high { background: #dcfce7; color: #15803d; }
.rpt .rpt-level-mod { background: #fef9c3; color: #854d0e; }
.rpt .rpt-level-low { background: #fee2e2; color: #b91c1c; }

.rpt .rpt-hazard-row { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.rpt .rpt-hazard-box { flex: 1; min-width: 120px; border-radius: 6px; padding: 9px 12px; font-size: 10.5px; }
.rpt .rpt-hazard-yes { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; }
.rpt .rpt-hazard-no { background: #f0fdf4; border: 1px solid #bbf7d0; color: #15803d; }
.rpt .rpt-hazard-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 3px; }
.rpt .rpt-hazard-value { font-weight: 700; font-size: 12px; }

.rpt .rpt-restriction-box { background: #fef2f2; border-left: 3px solid #ef4444; border-radius: 4px; padding: 8px 12px; margin-bottom: 8px; }
.rpt .rpt-restriction-type { display: inline-block; background: #fee2e2; color: #b91c1c; font-size: 9px; font-weight: 700; padding: 1px 6px; border-radius: 4px; margin-bottom: 4px; }
.rpt .rpt-restriction-name { font-size: 11px; font-weight: 600; margin-bottom: 3px; }
.rpt .rpt-restriction-desc { font-size: 10px; color: #6b7280; line-height: 1.5; }
.rpt .rpt-no-restriction { color: #16a34a; font-size: 11px; padding: 8px 0; }

.rpt .rpt-ranking-table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
.rpt .rpt-ranking-table th { background: #1a1a1a; color: #fff; padding: 7px 9px; text-align: left; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.07em; }
.rpt .rpt-ranking-table td { padding: 6px 9px; border-bottom: 1px solid #f3f4f6; }
.rpt .rpt-ranking-table tbody tr:nth-child(even) td { background: #f9fafb; }

.rpt .rpt-footer { border-top: 1px solid #e5e7eb; padding-top: 10px; margin-top: 24px; display: flex; justify-content: space-between; gap: 16px; font-size: 9.5px; color: #9ca3af; }
`;

/** The blade's three-way colour choice on a percentage: >= 75, >= 50, below. */
function band<T>(pct: number, high: T, mid: T, low: T): T {
  return pct >= 75 ? high : pct >= 50 ? mid : low;
}

const tier = (value: string | null | undefined) => (value ?? "").replace(/_/g, " ");

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rpt-section">
      <div className="rpt-section-title">{title}</div>
      {children}
    </div>
  );
}

function Narrative({ text, marginBottom }: { text: string; marginBottom?: number }) {
  return (
    <div className="rpt-narrative" style={marginBottom !== undefined ? { marginBottom } : undefined}>
      <div className="rpt-narrative-label">AI-Generated Narrative — Gemini 2.5 Flash</div>
      {text}
    </div>
  );
}

/** The report sheet, as report.blade.php lays it out. */
export function ReportDocument({ report, toolbar }: { report: ReportData; toolbar?: ReactNode }) {
  const { zone, hazard, restrictions, sections } = report;
  const has = (section: string) => sections.includes(section);
  const totalPct = report.total_pct;
  const scored = totalPct !== undefined && totalPct !== null;
  const scoreClass = scored ? band(totalPct, "", "warn", "danger") : "";

  return (
    <div className="rpt-page">
      <style>{STYLES}</style>
      {toolbar}
      <div className="rpt">
        {/* ── HEADER ── */}
        <div className="rpt-header">
          <div className="rpt-header-left">
            <h1>TerraSpec — {report.report_type}</h1>
            <p>Panabo City, Davao del Norte · City Planning and Development Office (CPDO)</p>
          </div>
          <div className="rpt-header-right">
            <div>
              <strong>Report ID:</strong> {report.report_id}
            </div>
            <div>
              <strong>Generated:</strong> {report.generated_at}
            </div>
            <div>
              <strong>Prepared by:</strong> CPDO Panabo City
            </div>
          </div>
        </div>

        {/* ── DISCLAIMER ── */}
        <div className="rpt-disclaimer">
          This document is for decision-support purposes only. All suitability scores and recommendations lack legal finality and must be verified by the City Planning
          and Development Office before use in regulatory decisions.
        </div>

        {/* ── SUMMARY META BOXES ── */}
        {zone && (
          <div className="rpt-meta-grid">
            <MetaBox label="Barangay" value={zone.unit_name} />
            <MetaBox label="Classification" value={zone.unit_type} />
            <MetaBox label="Area" value={`${numberFormat(zone.total_area_ha, 1)} ha`} />
            <MetaBox label="Settlement Tier" value={tier(zone.settlement_tier)} />
            {scored && (
              <>
                <MetaBox label="Suitability Score" value={`${phpNumber(totalPct)}%`} className={scoreClass} />
                <MetaBox label="Classification" value={report.suitability_level ?? ""} className={scoreClass} />
              </>
            )}
          </div>
        )}

        {/* ── EXECUTIVE SUMMARY ── */}
        {has("Executive Summary") && zone && (
          <Section title="Executive Summary">
            {report.ai_narrative !== "" && <Narrative text={report.ai_narrative} />}
            <table className="rpt-info-table">
              <tbody>
                <Row label="Barangay / Zone Unit" value={zone.unit_name} />
                <Row label="Report Type" value={report.report_type} />
                <Row label="Land Classification" value={`${zone.unit_type} — ${tier(zone.settlement_tier)}`} />
                <Row label="Total Area" value={`${numberFormat(zone.total_area_ha, 2)} hectares`} />
                <Row label="Population (2020)" value={numberFormat(zone.population_2020)} />
                <Row label="Population Density" value={`${numberFormat(zone.population_density, 1)} persons/ha`} />
                <Row label="Dominant Soil Type" value={zone.dominant_soil_type ?? "—"} />
                <Row label="Dominant Slope Class" value={zone.dominant_slope_class ? `${zone.dominant_slope_class}°` : "—"} />
                <Row label="Land Capability Class" value={zone.land_capability_class ?? "—"} />
                <Row label="Elevation Range" value={`${zone.elevation_min}–${zone.elevation_max} m asl`} />
                <Row label="Salinity Level" value={zone.salinity_level} />
                {scored && (
                  <Row
                    label="Overall Suitability Score"
                    value={
                      <strong>
                        {phpNumber(totalPct)}% — {report.suitability_level}
                      </strong>
                    }
                  />
                )}
              </tbody>
            </table>
          </Section>
        )}

        {/* ── MCDA SCORES ── */}
        {has("MCDA Scores") && report.criteria_breakdown && (
          <Section title={`MCDA Scores — ${ucfirst(report.analysis_type ?? "")} Analysis`}>
            <table className="rpt-score-table">
              <thead>
                <tr>
                  <th>Criterion</th>
                  <th>Raw Score</th>
                  <th>Weight</th>
                  <th>Weighted Score</th>
                  <th>Bar</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(report.criteria_breakdown).map(([criterion, vals]) => {
                  const pct = phpRound(vals.score * 100);
                  return (
                    <tr key={criterion}>
                      <td style={{ fontWeight: 600 }}>{criterion}</td>
                      <td>{phpNumber(pct)}%</td>
                      <td>{phpNumber(phpRound(vals.weight * 100))}%</td>
                      <td>
                        <strong>{phpNumber(phpRound(vals.weighted * 100, 1))}%</strong>
                      </td>
                      <td>
                        <div className="rpt-bar-wrap">
                          <div className={`rpt-bar-fill ${band(pct, "rpt-bar-high", "rpt-bar-mid", "rpt-bar-low")}`} style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: "#f0fdf4" }}>
                  <td colSpan={3} style={{ fontWeight: 700, color: "#166534" }}>
                    TOTAL SUITABILITY SCORE
                  </td>
                  <td style={{ fontWeight: 700, fontSize: 13, color: "#166534" }}>{phpNumber(totalPct)}%</td>
                  <td>
                    <span className={`rpt-level-badge ${band(toFloat(totalPct), "rpt-level-high", "rpt-level-mod", "rpt-level-low")}`}>{report.suitability_level}</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </Section>
        )}

        {/* ── ENVIRONMENTAL FLAGS ── */}
        {has("Environmental Flags") && (
          <Section title="Environmental Restrictions">
            {restrictions.length > 0 ? (
              restrictions.map((r) => (
                <div className="rpt-restriction-box" key={r.restriction_id}>
                  <div>
                    <span className="rpt-restriction-type">{r.restriction_type}</span>
                  </div>
                  <div className="rpt-restriction-name">{r.restriction_name}</div>
                  <div className="rpt-restriction-desc">{r.description}</div>
                </div>
              ))
            ) : (
              <div className="rpt-no-restriction">✓ No environmental restrictions recorded for this zone.</div>
            )}
          </Section>
        )}

        {/* ── HAZARD DATA ── */}
        {has("Hazard Data") && hazard && (
          <Section title="Hazard Assessment">
            <div className="rpt-hazard-row">
              {(
                [
                  ["Flood", hazard.has_flood],
                  ["Landslide", hazard.has_landslide],
                  ["Storm Surge", hazard.has_storm_surge],
                  ["Drought", hazard.has_drought],
                  ["Sea Level Rise", hazard.has_sea_level_rise],
                ] as const
              ).map(([label, flag]) => (
                <div key={label} className={`rpt-hazard-box ${flag ? "rpt-hazard-yes" : "rpt-hazard-no"}`}>
                  <div className="rpt-hazard-label">{label}</div>
                  <div className="rpt-hazard-value">{flag ? "PRESENT" : "None"}</div>
                </div>
              ))}
            </div>
            <table className="rpt-info-table" style={{ marginTop: 8 }}>
              <tbody>
                <Row label="Flood — High Susceptibility" value={`${numberFormat(hazard.flood_high_ha, 2)} ha`} />
                <Row label="Flood — Moderate" value={`${numberFormat(hazard.flood_moderate_ha, 2)} ha`} />
                <Row label="Flood — Low" value={`${numberFormat(hazard.flood_low_ha, 2)} ha`} />
                <Row label="Liquefaction — High Susceptibility" value={`${numberFormat(hazard.liquefaction_hsa_ha, 2)} ha`} />
                <Row label="Liquefaction — Moderate" value={`${numberFormat(hazard.liquefaction_msa_ha, 2)} ha`} />
                <Row label="Storm Surge — High" value={`${numberFormat(hazard.storm_surge_high_ha, 2)} ha`} />
              </tbody>
            </table>
          </Section>
        )}

        {/* ── ZONE COMPLIANCE ── */}
        {has("Zone Compliance") && zone && (
          <Section title="Zone Compliance">
            <table className="rpt-info-table">
              <tbody>
                <Row label="Unit Type" value={zone.unit_type} />
                <Row label="Land Capability Class" value={zone.land_capability_class ?? "—"} />
                <Row label="Settlement Tier" value={tier(zone.settlement_tier)} />
                <Row label="Market Saturation Index" value={`${numberFormat(toFloat(zone.saturation_index) * 100, 1)}%`} />
                <Row label="Environmental Restrictions" value={restrictions.length > 0 ? `${restrictions.length} restriction(s) active` : "None"} />
              </tbody>
            </table>
          </Section>
        )}

        {/* ── REFORESTATION SPECIES (mangroves only) ── */}
        {has("Recommendations") && report.report_type === "Reforestation Plan" && report.mangrove && (
          <Section title="Recommended Mangrove Species by Tidal Zone">
            <table className="rpt-score-table">
              <thead>
                <tr>
                  <th>Tidal zone</th>
                  <th>Local name</th>
                  <th>Scientific name</th>
                  <th>Type</th>
                  <th>IUCN status</th>
                </tr>
              </thead>
              <tbody>
                {report.mangrove.zones.flatMap((group) =>
                  group.species.map((sp, i) => (
                    <tr key={`${group.key}-${sp.id}`}>
                      <td>{i === 0 ? group.label : ""}</td>
                      <td style={{ fontWeight: 600 }}>{sp.local_name}</td>
                      <td style={{ fontStyle: "italic", color: "#6b7280" }}>{sp.scientific_name}</td>
                      <td>{sp.category_label}</td>
                      <td>{sp.iucn_status}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
            <p style={{ fontSize: 9.5, color: "#6b7280", marginTop: 6 }}>
              Species: {report.mangrove.source}. {report.mangrove.zonation_note}
            </p>
          </Section>
        )}

        {/* ── COMPARATIVE ANALYSIS RANKINGS ── */}
        {report.report_type === "Comparative Analysis" && report.rankings && (
          <>
            {report.ai_narrative !== "" && (
              <Section title="Executive Summary">
                <Narrative text={report.ai_narrative} marginBottom={6} />
              </Section>
            )}
            <Section title={`City-Wide Suitability Rankings — ${ucfirst(report.analysis_type ?? "commercial")} Analysis (${report.ranking_scope ?? "All 40 Barangays"})`}>
              <table className="rpt-ranking-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Barangay</th>
                    <th>Type</th>
                    <th>Score</th>
                    <th>Classification</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rankings.map((r) => (
                    <tr key={`${r.rank}-${r.unit_name}`}>
                      <td>
                        <span className="rpt-rank-badge">{r.rank}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{r.unit_name}</td>
                      <td>{r.unit_type}</td>
                      <td style={{ fontWeight: 700, color: band(r.total_pct, "#16a34a", "#d97706", "#b91c1c") }}>{phpNumber(r.total_pct)}%</td>
                      <td>
                        <span className={`rpt-level-badge ${band(r.total_pct, "rpt-level-high", "rpt-level-mod", "rpt-level-low")}`}>{r.suitability_level}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          </>
        )}

        {/* ── RECOMMENDATIONS ── */}
        {has("Recommendations") && report.report_type !== "Reforestation Plan" && scored && (
          <Section title="Recommendations">
            <table className="rpt-info-table">
              <tbody>
                <Row
                  label="Overall Decision"
                  value={
                    <strong style={{ color: band(totalPct, "#16a34a", "#d97706", "#b91c1c") }}>
                      {band(
                        totalPct,
                        "Endorsed — Proceed with standard zoning requirements",
                        "Conditional — Subject to hazard mitigation requirements",
                        "Not Recommended — Significant environmental or infrastructure concerns",
                      )}
                    </strong>
                  }
                />
                <Row label="Issued by" value="City Planning and Development Office (CPDO), Panabo City" />
                <Row label="Legal Basis" value="Panabo City CLUP 2020–2029; RA 7160 Local Government Code" />
                <Row label="Important Notice" value="This score is advisory only. Final clearance requires CPDO verification." />
              </tbody>
            </table>
          </Section>
        )}

        {/* ── FOOTER ── */}
        <div className="rpt-footer">
          <div>TerraSpec DSS · Panabo City CLUP 2020–2029 · Data: DENR-MGB XI, BSWM 2019, PSA 2020</div>
          <div>
            {report.report_id} · {report.generated_at}
          </div>
        </div>
      </div>
    </div>
  );
}

function MetaBox({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  return (
    <div className="rpt-meta-box">
      <div className="rpt-meta-box-label">{label}</div>
      <div className={`rpt-meta-box-value${className ? ` ${className}` : ""}`}>{value}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <tr>
      <td>{label}</td>
      <td>{value}</td>
    </tr>
  );
}

/** A report that cannot be shown (e.g. rebuilt outside the reforestation study area). */
export function ReportUnavailable({ message }: { message: string }) {
  return (
    <div className="rpt-page">
      <style>{STYLES}</style>
      <div className="rpt">
        <div className="rpt-disclaimer" style={{ marginBottom: 0 }}>
          {message}
        </div>
      </div>
    </div>
  );
}
