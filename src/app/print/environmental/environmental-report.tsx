/**
 * Print-ready port of laravel/resources/views/pdf/environmental-report.blade.php: the same sections,
 * data and styling (scoped under .env-report so the shared CSS is untouched). The browser's
 * "Save as PDF" replaces dompdf's A4 download.
 */
import type { EnvironmentalData, ReportMeta } from "@/lib/places/environmental";
import { numberFormat } from "@/lib/places/environmental";

const CSS = `
.env-report, .env-report * { margin:0; padding:0; box-sizing:border-box; }
.env-report { font-family: 'DejaVu Sans', Verdana, Arial, sans-serif; font-size:11px; line-height:normal; color:#1a1a1a; background:#fff; padding:32px 36px; max-width:210mm; margin:0 auto; font-variant-numeric:normal; }

.env-report .header { border-bottom:2.5px solid #16a34a; padding-bottom:14px; margin-bottom:16px; display:flex; justify-content:space-between; align-items:flex-end; }
.env-report .header-left h1 { font-size:17px; font-weight:700; color:#16a34a; letter-spacing:-0.02em; }
.env-report .header-left p  { font-size:11px; color:#6b7280; margin-top:3px; }
.env-report .header-right   { text-align:right; font-size:10px; color:#6b7280; line-height:1.7; }

.env-report .disclaimer { background:#fefce8; border:1px solid #fde047; border-radius:5px; padding:7px 12px; font-size:10px; color:#854d0e; margin-bottom:16px; }

.env-report .stat-row { display:flex; gap:10px; margin-bottom:18px; }
.env-report .stat-box { flex:1; border-radius:7px; padding:12px 14px; }
.env-report .stat-box.flood    { background:#fef2f2; border:1px solid #fecaca; }
.env-report .stat-box.restrict { background:#fefce8; border:1px solid #fde047; }
.env-report .stat-box.protect  { background:#f0fdf4; border:1px solid #bbf7d0; }
.env-report .stat-label { font-size:9.5px; text-transform:uppercase; letter-spacing:0.08em; color:#6b7280; margin-bottom:5px; }
.env-report .stat-value { font-size:26px; font-weight:700; }
.env-report .stat-box.flood    .stat-value { color:#b91c1c; }
.env-report .stat-box.restrict .stat-value { color:#854d0e; }
.env-report .stat-box.protect  .stat-value { color:#15803d; }
.env-report .stat-sub { font-size:10px; color:#6b7280; margin-top:3px; line-height:1.4; }

.env-report .section       { margin-bottom:20px; }
.env-report .section-title { font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:#16a34a; border-bottom:1px solid #e5e7eb; padding-bottom:5px; margin-bottom:10px; }

.env-report .restriction-box  { background:#fef2f2; border-left:3px solid #ef4444; border-radius:4px; padding:9px 12px; margin-bottom:8px; break-inside:avoid; }
.env-report .restriction-type { display:inline-block; font-size:9px; font-weight:700; padding:1px 6px; border-radius:4px; margin-bottom:4px; }
.env-report .type-mangrove    { background:#dcfce7; color:#166534; }
.env-report .type-safdz       { background:#fef9c3; color:#854d0e; }
.env-report .restriction-name { font-size:11.5px; font-weight:600; margin-bottom:3px; }
.env-report .restriction-desc { font-size:10.5px; color:#6b7280; line-height:1.5; margin-bottom:5px; }
.env-report .zone-chips       { display:flex; flex-wrap:wrap; gap:4px; }
.env-report .zone-chip        { font-size:9.5px; padding:1px 6px; background:#f3f4f6; border-radius:4px; color:#374151; }

.env-report .data-table     { width:100%; border-collapse:collapse; font-size:10.5px; }
.env-report .data-table th  { background:#f0fdf4; color:#166534; font-size:9.5px; text-transform:uppercase; letter-spacing:0.06em; padding:7px 8px; text-align:left; border-bottom:1.5px solid #bbf7d0; }
.env-report .data-table td  { padding:6px 8px; border-bottom:1px solid #f3f4f6; vertical-align:middle; }
.env-report .data-table tr  { break-inside:avoid; }
.env-report .data-table tr:last-child td { border-bottom:none; }

.env-report .badge       { display:inline-block; font-size:9px; font-weight:700; padding:2px 7px; border-radius:99px; }
.env-report .badge-urban { background:#dbeafe; color:#1e40af; }
.env-report .badge-rural { background:#f3f4f6; color:#374151; }

.env-report .footer { border-top:1px solid #e5e7eb; padding-top:10px; margin-top:24px; display:flex; justify-content:space-between; gap:16px; font-size:9.5px; color:#9ca3af; }

@page { size: A4 portrait; margin: 12mm; }
@media print {
  html, body { background:#fff !important; height:auto !important; }
  .env-report { padding:0; max-width:none; }
  .env-report, .env-report * { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
}
`;

const mono = { fontFamily: "monospace" } as const;
const right = { textAlign: "right", fontFamily: "monospace" } as const;

const ucfirst = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function EnvironmentalReport({ data, meta }: { data: EnvironmentalData; meta: ReportMeta }) {
  return (
    <div className="env-report">
      <style>{CSS}</style>

      {/* HEADER */}
      <div className="header">
        <div className="header-left">
          <h1>TerraSpec — City-Wide Environmental Assessment</h1>
          <p>Panabo City, Davao del Norte · City Planning and Development Office (CPDO)</p>
        </div>
        <div className="header-right">
          <div>
            <strong>Report ID:</strong> {meta.report_id}
          </div>
          <div>
            <strong>Generated:</strong> {meta.generated_at}
          </div>
          <div>
            <strong>Prepared by:</strong> CPDO Panabo City
          </div>
        </div>
      </div>

      {/* DISCLAIMER */}
      <div className="disclaimer">
        This document is for decision-support purposes only. All environmental flags and restriction data must be verified with the City Environment and
        Natural Resources Office (CENRO) before use in regulatory decisions.
      </div>

      {/* STAT SUMMARY */}
      <div className="stat-row">
        <div className="stat-box flood">
          <div className="stat-label">High Flood Susceptibility</div>
          <div className="stat-value">{data.flood_risk_count}</div>
          <div className="stat-sub">Barangays with High flood area (CLUP Table PF-19)</div>
        </div>
        <div className="stat-box restrict">
          <div className="stat-label">Landslide / Liquefaction</div>
          <div className="stat-value">
            {data.landslide_count} / {data.liquefaction_count}
          </div>
          <div className="stat-sub">Barangays with landslide area (MGB 2020) / highly susceptible liquefaction (PF-26)</div>
        </div>
        <div className="stat-box protect">
          <div className="stat-label">Protected Barangays</div>
          <div className="stat-value">{data.protected_count}</div>
          <div className="stat-sub">Mangrove, forest reserve or mangrove site restriction</div>
        </div>
      </div>

      {/* ENVIRONMENTAL RESTRICTIONS */}
      <div className="section">
        <div className="section-title">Environmental Restrictions ({data.restricted_count} barangays restricted)</div>
        {data.restrictions.map((r) => (
          <div className="restriction-box" key={r.restriction_id}>
            <div>
              <span className={`restriction-type ${r.level === "protected" ? "type-mangrove" : "type-safdz"}`}>
                {ucfirst(r.level)} · {r.restriction_type}
              </span>
            </div>
            <div className="restriction-name">{r.restriction_name}</div>
            <div className="restriction-desc">{r.description}</div>
            <div className="zone-chips">
              {r.zones.map((z, i) => (
                <span className="zone-chip" key={`${z}-${i}`}>
                  {z}
                </span>
              ))}
            </div>
          </div>
        ))}
        <div style={{ fontSize: "9.5px", color: "#6b7280" }}>Source: {data.sources.restrictions}.</div>
      </div>

      {/* HIGH FLOOD */}
      <div className="section">
        <div className="section-title">High Flood Susceptibility ({data.flood_zones.length} Barangays)</div>
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Barangay</th>
              <th>Type</th>
              <th>High Flood Area</th>
              <th>Share of Barangay (PF-19)</th>
            </tr>
          </thead>
          <tbody>
            {data.flood_zones.map((z, i) => (
              <tr key={z.zone_unit_id}>
                <td style={{ color: "#9ca3af" }}>{i + 1}</td>
                <td style={{ fontWeight: 600 }}>{z.unit_name}</td>
                <td>
                  <span className={`badge ${z.unit_type === "Urban" ? "badge-urban" : "badge-rural"}`}>{z.unit_type}</span>
                </td>
                <td style={{ fontWeight: 600, ...mono }}>{numberFormat(z.flood_high_ha, 2)} ha</td>
                <td style={mono}>{numberFormat(z.flood_high_share * 100, 1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* HAZARDS BY BARANGAY */}
      <div className="section">
        <div className="section-title">Hazards by Barangay (hectares)</div>
        <table className="data-table">
          <thead>
            <tr>
              <th>Barangay</th>
              <th style={{ textAlign: "right" }}>Flood (High)</th>
              <th style={{ textAlign: "right" }}>Flood (any)</th>
              <th style={{ textAlign: "right" }}>Landslide High / Moderate</th>
              <th style={{ textAlign: "right" }}>Liquefaction HSA</th>
            </tr>
          </thead>
          <tbody>
            {data.hazards.map((z) => (
              <tr key={z.zone_unit_id}>
                <td style={{ fontWeight: 600 }}>{z.unit_name}</td>
                <td style={right}>{z.flood_high_ha > 0 ? numberFormat(z.flood_high_ha, 1) : "—"}</td>
                <td style={right}>{z.flood_any_ha > 0 ? numberFormat(z.flood_any_ha, 1) : "—"}</td>
                <td style={right}>
                  {z.landslide_high_ha + z.landslide_moderate_ha > 0
                    ? `${numberFormat(z.landslide_high_ha, 1)} / ${numberFormat(z.landslide_moderate_ha, 1)}`
                    : "—"}
                </td>
                <td style={right}>{z.liquefaction_hsa_ha > 0 ? numberFormat(z.liquefaction_hsa_ha, 1) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: "9.5px", color: "#6b7280", marginTop: 6 }}>
          Flood: {data.sources.flood}. Landslide: {data.sources.landslide}. Liquefaction: {data.sources.liquefaction}. {data.not_loaded}
        </div>
      </div>

      {/* SUB-WATERSHEDS */}
      <div className="section">
        <div className="section-title">Sub-Watersheds (CLUP Tables PF-4 and PF-5)</div>
        {data.watersheds.map((w) => (
          <div className="restriction-box" key={w.name}>
            <div className="restriction-name">
              {w.name} · {numberFormat(w.area_ha, 2)} ha ({w.share_pct}%)
            </div>
            <div className="zone-chips">
              {w.barangays.map((b) => (
                <span className="zone-chip" key={b}>
                  {b}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* FOOTER */}
      <div className="footer">
        <div>
          TerraSpec DSS · Panabo City CLUP 2020–2029 · Data: CLUP 2020–2029 (PF-4, PF-5, PF-19, PF-26), MGB 2020 maps, Integrated Zoning Map, PSA 2023
          boundaries
        </div>
        <div>
          {meta.report_id} · {meta.generated_at}
        </div>
      </div>
    </div>
  );
}
