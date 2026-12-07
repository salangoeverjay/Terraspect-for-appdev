import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { numberFormat, percentText } from "@/lib/reforestation/format";
import { parseZoneId } from "@/lib/reforestation/http";
import { ReforestationHttpError, ReforestationService, type ReforestationPlan } from "@/lib/reforestation/service";
import { PrintButton } from "./print-button";
import styles from "./plan.module.css";

export const dynamic = "force-dynamic";

const slug = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const ucfirst = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);

const reportId = (plan: ReforestationPlan): string =>
  `RPT-${createHash("md5").update(plan.zone.unit_name + plan.generatedAt).digest("hex").slice(0, 8).toUpperCase()}`;

/** Port of resources/views/pdf/reforestation-plan.blade.php as a print-ready page (the browser saves it as PDF). */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = parseZoneId((await params).id);
  if (id === null) {
    notFound();
  }

  let plan: ReforestationPlan;
  try {
    plan = await new ReforestationService(await createClient()).plan(id);
  } catch (error) {
    if (error instanceof ReforestationHttpError) {
      if (error.status === 404) {
        notFound();
      }

      return (
        <main className={styles.error}>
          <h1>{error.status}: the reforestation plan is not available</h1>
          <p>{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  const { zone, mangrove, sites, restrictions, generatedAt } = plan;
  const siteArea = sites.reduce((total, site) => total + site.area_ha, 0);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const title = `mangrove-reforestation-plan-${slug(zone.unit_name)}-${stamp}`;

  return (
    <>
      <title>{title}</title>
      <PrintButton />
      <div className={styles.sheet}>
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <h1>TerraSpec — Mangrove Reforestation Plan</h1>
            <p>Panabo City, Davao del Norte · City Planning and Development Office</p>
          </div>
          <div className={styles.headerRight}>
            <div>Report ID: {reportId(plan)}</div>
            <div>Generated: {generatedAt}</div>
            <div>Prepared by: CPDO Panabo City</div>
          </div>
        </div>

        <div className={styles.metaGrid}>
          <div className={styles.metaBox}>
            <div className={styles.metaBoxLabel}>Barangay</div>
            <div className={styles.metaBoxValue}>{zone.unit_name}</div>
          </div>
          <div className={styles.metaBox}>
            <div className={styles.metaBoxLabel}>Classification</div>
            <div className={styles.metaBoxValue}>{zone.unit_type}</div>
          </div>
          <div className={styles.metaBox}>
            <div className={styles.metaBoxLabel}>Total Area</div>
            <div className={styles.metaBoxValue}>{numberFormat(Number(zone.total_area_ha), 1)} ha</div>
          </div>
          <div className={styles.metaBox}>
            <div className={styles.metaBoxLabel}>Mangrove Sites</div>
            <div className={styles.metaBoxValue}>
              {sites.length} · {numberFormat(siteArea, 2)} ha
            </div>
          </div>
          <div className={styles.metaBox}>
            <div className={styles.metaBoxLabel}>Mangrove Species</div>
            <div className={styles.metaBoxValue}>{mangrove.species.length}</div>
          </div>
          <div className={styles.metaBox}>
            <div className={styles.metaBoxLabel}>Restrictions</div>
            <div className={`${styles.metaBoxValue} ${restrictions.length > 0 ? styles.metaBoxValueAlert : ""}`}>{restrictions.length}</div>
          </div>
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}>Zone Parameters</div>
          <table className={styles.infoTable}>
            <tbody>
              <tr>
                <td>Soil of adjacent land (CLUP PF-9)</td>
                <td>{zone.dominant_soil_type ?? "—"} (not the tidal substrate of the sites)</td>
              </tr>
              <tr>
                <td>Elevation Range</td>
                <td>
                  {zone.elevation_min}–{zone.elevation_max} m asl
                </td>
              </tr>
              <tr>
                <td>Salinity Level</td>
                <td>{zone.salinity_level}</td>
              </tr>
              <tr>
                <td>Dominant Slope Class</td>
                <td>{zone.dominant_slope_class ?? "—"}</td>
              </tr>
              <tr>
                <td>Land Capability Class</td>
                <td>{zone.land_capability_class ?? "—"}</td>
              </tr>
              <tr>
                <td>Settlement Tier</td>
                <td>{zone.settlement_tier ?? "—"}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {sites.length > 0 && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>Mangrove Reforestation Sites</div>
            <table className={styles.speciesTable}>
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Status</th>
                  <th>Year / adopter</th>
                  <th>Area</th>
                  <th>In Mangrove sub-zone</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((site) => (
                  <tr key={site.id}>
                    <td style={{ fontWeight: 600 }}>{site.name}</td>
                    <td>{ucfirst(site.status)}</td>
                    <td>{site.year ?? site.adopter ?? "—"}</td>
                    <td>{numberFormat(site.area_ha, 2)} ha</td>
                    <td>{percentText(site.mangrove_zone_share * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className={styles.section}>
          <div className={styles.sectionTitle}>Recommended Mangrove Species by Tidal Zone</div>
          <p style={{ fontSize: 10, color: "#6b7280", marginBottom: 8 }}>
            True mangroves and mangrove associates only. Plant each species in its tidal zone; the zone of each site must be confirmed in the field.
          </p>
          {mangrove.zones.map((group) => (
            <div key={group.key}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: "#166534", margin: "8px 0 4px" }}>{group.label}</div>
              <table className={styles.speciesTable}>
                <thead>
                  <tr>
                    <th>Local name</th>
                    <th>Scientific name</th>
                    <th>Family</th>
                    <th>Type</th>
                    <th>IUCN status</th>
                    <th>Habit</th>
                    <th>Planting note</th>
                  </tr>
                </thead>
                <tbody>
                  {group.species.map((sp) => (
                    <tr key={sp.id}>
                      <td style={{ fontWeight: 600 }}>{sp.local_name}</td>
                      <td style={{ fontStyle: "italic", color: "#6b7280" }}>{sp.scientific_name}</td>
                      <td>{sp.family}</td>
                      <td>{sp.category_label}</td>
                      <td style={["Vulnerable", "Near threatened"].includes(sp.iucn_status) ? { color: "#b45309", fontWeight: 700 } : undefined}>
                        {sp.iucn_status}
                      </td>
                      <td>{sp.habit}</td>
                      <td style={{ color: "#6b7280", fontSize: 9.5 }}>{sp.zone_note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <p style={{ fontSize: 9.5, color: "#6b7280", marginTop: 6 }}>
            Species: {mangrove.source}. {mangrove.zonation_note}
          </p>
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}>Planting Rules</div>
          <ul style={{ fontSize: 10.5, lineHeight: 1.6 }}>
            {mangrove.planting_rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}>Site Data Still Needed</div>
          <ul style={{ fontSize: 10.5, lineHeight: 1.6 }}>
            {mangrove.site_data_needed.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}>Environmental Restrictions</div>
          {restrictions.length > 0 ? (
            restrictions.map((r) => (
              <div key={r.restriction_id} className={styles.restrictionBox}>
                <div>
                  <span className={styles.restrictionType}>{r.restriction_type}</span>
                </div>
                <div className={styles.restrictionName}>{r.restriction_name}</div>
                <div className={styles.restrictionDesc}>{r.description}</div>
              </div>
            ))
          ) : (
            <div className={styles.noRestriction}>✓ No environmental restrictions apply to this zone.</div>
          )}
        </div>

        <div className={styles.footer}>
          <div>TerraSpec DSS · Panabo City CLUP 2020–2029 · Sources: CLUP 2020–2029, Pototan et al. 2017</div>
          <div>This document is for planning purposes only. Verify with CPDO before implementation.</div>
        </div>
      </div>
    </>
  );
}
