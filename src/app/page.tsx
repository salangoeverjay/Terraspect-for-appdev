import Link from "next/link";

const MODULES = [
  { title: "Suitability map", body: "All 40 barangays coloured by how well they suit commercial, residential, industrial, agricultural or reforestation use." },
  { title: "Suitability ranking", body: "Each barangay's score, class and the seven weighted criteria behind it, from CLUP 2020 data." },
  { title: "Site proposals", body: "Signed-in users file proposed sites; planners review, approve or reject them." },
  { title: "AHP weights", body: "Admins tune how much each criterion counts for each land use, and the ranking updates at once." },
];

const FIGURES = [
  ["40", "barangays assessed"],
  ["5", "land uses"],
  ["7", "AHP-weighted criteria"],
  ["4", "suitability classes"],
];

export default function Home() {
  return (
    <>
      <section className="border-b border-line bg-brand-900 text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-[1.2fr_1fr] md:py-24">
          <div>
            <p className="mb-4 text-sm font-medium text-brand-100">Panabo City, Davao del Norte</p>
            <h1 className="text-4xl font-semibold leading-tight md:text-5xl">Where should the city grow next?</h1>
            <p className="mt-5 max-w-xl text-lg text-brand-100">
              TerraSpec scores every barangay for five land uses from flood, slope, liquefaction, population, market,
              soil and zoning data, so planners can compare sites on evidence.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/map" className="btn bg-white text-brand-900 hover:bg-brand-50">Open the map</Link>
              <Link href="/signup" className="btn border border-white/40 text-white hover:bg-white/10">Create an account</Link>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-4 self-end">
            {FIGURES.map(([value, label]) => (
              <div key={label} className="rounded-xl border border-white/15 bg-white/5 p-5">
                <dt className="text-sm text-brand-100">{label}</dt>
                <dd className="mt-1 text-3xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-2xl font-semibold">What you can do</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {MODULES.map((m) => (
            <div key={m.title} className="card p-5">
              <h3 className="font-semibold">{m.title}</h3>
              <p className="mt-2 text-sm text-muted">{m.body}</p>
            </div>
          ))}
        </div>
        <div className="card mt-10 p-6">
          <h2 className="text-lg font-semibold">How a score is made</h2>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-muted">
            <li>Remove land the zoning plan excludes for that use, plus very-high flood and high landslide land. Under 5% usable land means Not Suitable.</li>
            <li>Score each of the seven criteria from 0 to 1.</li>
            <li>Multiply each score by its AHP weight and add them up (weights total 1.00).</li>
            <li>Classify: 75% and up Highly, 50% Moderately, 25% Low, below that Not Suitable.</li>
          </ol>
        </div>
      </section>
    </>
  );
}
