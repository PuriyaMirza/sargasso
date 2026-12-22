// "Learn" section under the map: what sargassum is, why the blooms are
// growing, and what's being done. Static text and hand-drawn SVG; every
// claim is cited in Sources at the end (checked by science-reviewer).
//
// Illustration colors follow the page: paper and stone for lines and words,
// navy for water, near-black for land, and the map's coral for sargassum
// itself (coral means sargassum, as on the map).

import type { ReactNode } from "react";

import RefLinks from "./ref-links";

const PAPER = "#f6f3ee";
const STONE = "#a39b8c";
const LINE = "#5b5d58";
const WATER = "#0b0d2e";
const LAND = "#0f1114";
const WEED = "#fe9f6d"; // sargassum (the map's coral)

// The owner asked to hide the illustrations for now (2026-12-01). They stay in
// this file; set this to true to show them again.
const SHOW_GRAPHICS = false;

export default function Learn() {
  return (
    <section className="block learn" aria-labelledby="learn-title">
      <p className="cap label">Learn</p>
      <h2 id="learn-title" className="block-title">
        <span className="wide-only">Sargassum, the Sargasso Sea and the belt</span>
        <span className="phone-only">Sargassum, <br />The Sargasso Sea, <br />And the Belt</span>
      </h2>
      <RefLinks>
      <div className="learn-part">
        <div className="learn-head"><span className="cap">Part 01</span><h3>A seaweed that never touches the seafloor</h3></div>
        <div className="learn-body">
        <div className="learn-text">
          <p>
            Sargassum is a brown seaweed. Most seaweeds grow anchored to rock, but the two kinds that
            drift in the open Atlantic, <i>Sargassum natans</i> and <i>Sargassum fluitans</i>, spend their
            whole lives floating. Small gas-filled bladders keep them at the surface, and they spread by
            breaking into pieces that keep growing.<sup className="learn-ref"><a href="#src-6">6</a></sup>
          </p>
          <p>
            At sea the floating mats are a moving habitat: young sea turtles shelter in them, and fish,
            crabs, shrimp and seabirds feed around them. The trouble starts when large amounts wash
            ashore and rot.
          </p>
          <h4>The Sargasso Sea</h4>
          <p>
            The Sargasso Sea is the only sea with no coastline. It sits in the middle of the North
            Atlantic, around Bermuda, and is defined by the currents that circle it: the Gulf Stream to
            the west, the North Atlantic Current to the north, the Canary Current to the east and the
            North Equatorial Current to the south. Together they turn in a slow clockwise loop, a gyre,
            whose calmer middle gathers floating weed. The name is usually traced to Portuguese sailors
            and their word <i>sargaço</i>, and European and American eels travel there to spawn.<sup className="learn-ref"><a href="#src-6">6</a></sup>
          </p>
          <h4>The Great Atlantic Sargassum Belt</h4>
          <p>
            Since 2011 a second, much larger band of sargassum has formed most years across the tropical
            Atlantic, from West Africa to the Caribbean and the Gulf of Mexico. Scientists call it the
            Great Atlantic Sargassum Belt. In June 2018 it stretched more than 8,850 km and held over 20
            million tonnes.<sup className="learn-ref"><a href="#src-1">1</a></sup> It is not the Sargasso Sea: it lies farther south, in warmer water, closer to
            river and dust nutrients, and in the path of currents that carry it toward Caribbean beaches.
          </p>
        </div>
        {SHOW_GRAPHICS && (
        <div className="learn-figures">
            <figure className="learn-figure">
              <FrondSvg />
              <figcaption>Floating sargassum: leaf-like blades on branching stems, and gas-filled bladders that keep it at the surface.</figcaption>
            </figure>
            <figure className="learn-figure">
              <AtlanticSvg />
              <figcaption>Schematic, not to scale: the currents that circle the Sargasso Sea, and where the belt forms in the tropical Atlantic.</figcaption>
            </figure>
          </div>
        )}
        </div>
      </div>

      <div className="learn-part">
        <div className="learn-head"><span className="cap">Part 02</span><h3>Why the blooms have been getting larger</h3></div>
        <div className="learn-body">
        <div className="learn-text">
          <p>
            Before 2011, mass strandings of sargassum in the Caribbean and West Africa were rare. Since
            then big years have become common; USF’s estimate for July 2025, about 38 million tonnes,
            was a record at the time.<sup className="learn-ref"><a href="#src-4">4</a></sup> Scientists point to several causes working together; how much
            each one matters is still being studied.
          </p>
          <ul className="learn-list">
            <li>
              <strong>A push south.</strong> Unusual winds and currents in the winter of 2009–2010, during
              an extreme negative phase of the North Atlantic Oscillation, appear to have carried sargassum
              from the Sargasso Sea region into the tropical Atlantic, where conditions let it establish a
              lasting population.<sup className="learn-ref"><a href="#src-2">2</a></sup>
            </li>
            <li>
              <strong>More nutrients.</strong> Sargassum grows faster when nitrogen and phosphorus are
              plentiful. Likely sources include the Amazon River, which carries runoff from farms and
              cities; deep, nutrient-rich water rising to the surface off West Africa; and possibly
              Saharan dust, which brings iron and phosphorus.<sup className="learn-ref"><a href="#src-1">1</a></sup><sup className="learn-ref"><a href="#src-2">2</a></sup> Compared with samples from the 1980s,
              recent sargassum holds more nitrogen, which points to more nitrogen in the water.<sup className="learn-ref"><a href="#src-3">3</a></sup>
            </li>
            <li>
              <strong>Warm, sunny water.</strong> Warm water and plenty of light let the belt grow for
              months at a time.<sup className="learn-ref"><a href="#src-1">1</a></sup>
            </li>
          </ul>
          <p>
            Each year follows a rough cycle: growth from late winter, a peak around June or July and a
            decline in autumn. What survives the winter is thought to seed the next year’s bloom.<sup className="learn-ref"><a href="#src-1">1</a></sup><sup className="learn-ref"><a href="#src-4">4</a></sup>
          </p>
        </div>
        {SHOW_GRAPHICS && (
        <div className="learn-figures">
            <figure className="learn-figure">
              <DriversSvg />
              <figcaption>What feeds the belt. Schematic; the arrows show sources, not exact paths.</figcaption>
            </figure>
            <figure className="learn-figure">
              <TimelineSvg />
              <figcaption>Milestones. Tonnages are published and USF estimates of wet weight, not this map’s relative index.</figcaption>
            </figure>
          </div>
        )}
        </div>
      </div>

      <div className="learn-part">
        <div className="learn-head"><span className="cap">Part 03</span><h3>What’s being done</h3></div>
        <div className="learn-body">
        <div className="learn-text">
          <p>
            Nobody can stop the belt from forming, so most work aims to see it coming, keep it off the
            busiest shores, clear it quickly and find uses for it.
          </p>
          <p>
            Out at sea, sargassum is valuable habitat. The aim is not to remove it from the ocean, but to
            protect coasts, health and livelihoods when too much arrives at once.
          </p>
        </div>
        <ul className="learn-cards">
          <li className="learn-card">
            {SHOW_GRAPHICS && <SatelliteIcon />}
            <h4>Watch and warn</h4>
            <p>
              Satellites track the belt. USF’s Sargassum Watch System publishes monthly outlooks, and NOAA
              rates the risk for each stretch of coast daily.<sup className="learn-ref"><a href="#src-4">4</a></sup><sup className="learn-ref"><a href="#src-5">5</a></sup> Warnings help
              towns, hotels and fishers plan.
            </p>
          </li>
          <li className="learn-card">
            {SHOW_GRAPHICS && <BarrierIcon />}
            <h4>Barriers at sea</h4>
            <p>
              Floating booms anchored offshore steer or hold sargassum so boats can collect it before it
              reaches the beach; Mexico’s navy runs collection boats and kilometres of barriers off
              Quintana Roo.<sup className="learn-ref"><a href="#src-10">10</a></sup>{" "}
              Barriers need constant upkeep, can break in storms, and must be placed with care for turtles
              and reefs.
            </p>
          </li>
          <li className="learn-card">
            {SHOW_GRAPHICS && <RakeIcon />}
            <h4>Fast cleanup</h4>
            <p>
              Once ashore, sargassum starts to rot within a couple of days (about 48 hours), releasing
              hydrogen sulfide (the rotten-egg smell) and ammonia, which can irritate eyes and lungs and
              cause headaches.<sup className="learn-ref"><a href="#src-7">7</a></sup><sup className="learn-ref"><a href="#src-8">8</a></sup> Quick removal helps, but heavy machines can compact sand, worsen
              erosion and disturb turtle nests.
            </p>
          </li>
          <li className="learn-card">
            {SHOW_GRAPHICS && <ReuseIcon />}
            <h4>Turn it into something</h4>
            <p>
              Researchers and start-ups are testing sargassum as building blocks, biogas, compost, paper and
              bioplastic. One hurdle: sargassum often holds arsenic above the limits for animal feed, so any
              use as food, feed or fertilizer needs testing and treatment first.<sup className="learn-ref"><a href="#src-9">9</a></sup>
            </p>
          </li>
        </ul>
        </div>
      </div>

      <div className="learn-part learn-sources">
        <div className="learn-head"><span className="cap">References</span><h3>Sources</h3></div>
        <div className="learn-body">
        <ol>
          <li id="src-1" tabIndex={-1}>
            Wang, M. et al. (2019). The great Atlantic <i>Sargassum</i> belt. <i>Science</i> 365, 83–87.{" "}
            <a href="https://doi.org/10.1126/science.aaw7912" target="_blank" rel="noopener noreferrer">doi:10.1126/science.aaw7912</a>
          </li>
          <li id="src-2" tabIndex={-1}>
            Johns, E. M. et al. (2020). The establishment of a pelagic <i>Sargassum</i> population in the
            tropical Atlantic: biological consequences of a basin-scale long distance dispersal event.{" "}
            <i>Progress in Oceanography</i> 182, 102269.{" "}
            <a href="https://doi.org/10.1016/j.pocean.2020.102269" target="_blank" rel="noopener noreferrer">doi:10.1016/j.pocean.2020.102269</a>
          </li>
          <li id="src-3" tabIndex={-1}>
            Lapointe, B. E. et al. (2021). Nutrient content and stoichiometry of pelagic <i>Sargassum</i>{" "}
            reflects increasing nitrogen availability in the Atlantic Basin. <i>Nature Communications</i> 12, 3060.{" "}
            <a href="https://doi.org/10.1038/s41467-021-23135-7" target="_blank" rel="noopener noreferrer">doi:10.1038/s41467-021-23135-7</a>
          </li>
          <li id="src-4" tabIndex={-1}>
            USF Optical Oceanography Lab, <i>Outlook of 2025 Sargassum blooms</i> (monthly bulletins) and
            the Sargassum Watch System.{" "}
            <a href="https://optics.marine.usf.edu/projects/saws.html" target="_blank" rel="noopener noreferrer">optics.marine.usf.edu</a>
          </li>
          <li id="src-5" tabIndex={-1}>
            NOAA AOML, Sargassum Inundation Risk.{" "}
            <a href="https://cwcgom.aoml.noaa.gov/SIR/" target="_blank" rel="noopener noreferrer">cwcgom.aoml.noaa.gov/SIR</a>
          </li>
          <li id="src-6" tabIndex={-1}>
            Sargasso Sea Commission, About the Sargasso Sea.{" "}
            <a href="https://www.sargassoseacommission.org/" target="_blank" rel="noopener noreferrer">sargassoseacommission.org</a>
          </li>
          <li id="src-7" tabIndex={-1}>
            Resiere, D. et al. (2018). <i>Sargassum</i> seaweed on Caribbean islands: an international public
            health concern. <i>The Lancet</i> 392, 2691.{" "}
            <a href="https://doi.org/10.1016/S0140-6736(18)32777-6" target="_blank" rel="noopener noreferrer">doi:10.1016/S0140-6736(18)32777-6</a>
          </li>
          <li id="src-8" tabIndex={-1}>
            US EPA, <i>Sargassum</i> Inundation Events (SIEs): Impacts on Human Health.{" "}
            <a href="https://www.epa.gov/habs/sargassum-inundation-events-sies-impacts-human-health" target="_blank" rel="noopener noreferrer">epa.gov</a>
          </li>
          <li id="src-9" tabIndex={-1}>
            Rodríguez-Martínez, R. E. et al. (2020). Element concentrations in pelagic <i>Sargassum</i> along
            the Mexican Caribbean coast in 2018–2019. <i>PeerJ</i>.{" "}
            <a href="https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7049257/" target="_blank" rel="noopener noreferrer">ncbi.nlm.nih.gov/pmc/articles/PMC7049257</a>
          </li>
          <li id="src-10" tabIndex={-1}>
            Riviera Maya News, Mexican Navy deploys 7,545 meters of sargassum barriers along Quintana Roo coast.{" "}
            <a href="https://www.rivieramayanews.mx/mexican-navy-deploys-7545-meters-of-sargassum-barriers-along-quintana-roo-coast/" target="_blank" rel="noopener noreferrer">rivieramayanews.mx</a>
          </li>
        </ol>
        </div>
      </div>
      </RefLinks>
    </section>
  );
}

/* ---------- Illustrations (decorative detail; the text carries the facts) ---------- */

const BLADE = "M0 0 C 7 -5, 26 -6, 36 0 C 26 6, 7 5, 0 0 Z";

function FrondSvg() {
  const blades: [number, number, number][] = [
    [62, 178, -70], [80, 160, 20], [96, 146, -60], [118, 128, 30], [138, 118, -40],
    [160, 104, 40], [182, 94, -30], [206, 82, 35], [228, 72, -25], [252, 58, 25],
    [150, 150, 70], [178, 156, 100], [212, 128, 60], [236, 132, 95],
  ];
  const bladders: [number, number][] = [
    [104, 160], [126, 150], [170, 128], [196, 116], [222, 104], [246, 88], [270, 50], [164, 170], [240, 150],
  ];
  return (
    <svg viewBox="0 0 320 220" role="img" aria-labelledby="frond-t" className="learn-svg">
      <title id="frond-t">Drawing of a sargassum branch with blades and round gas bladders</title>
      <rect width="320" height="220" fill={WATER} />
      <g fill="none" stroke={STONE} strokeWidth="2" strokeLinecap="round">
        <path d="M40 205 C 70 170, 95 145, 135 122 S 215 82, 285 40" />
        <path d="M140 120 C 150 140, 160 160, 172 176" />
        <path d="M200 98 C 215 112, 228 128, 246 150" />
      </g>
      <g fill={LAND} stroke={STONE} strokeWidth="1.2">
        {blades.map(([x, y, r], i) => (
          <path key={i} d={BLADE} transform={`translate(${x} ${y}) rotate(${r})`} />
        ))}
      </g>
      <g stroke={STONE} strokeWidth="1">
        {bladders.map(([x, y], i) => (
          <g key={i}>
            <line x1={x} y1={y} x2={x + 4} y2={y + 6} />
            <circle cx={x} cy={y} r="5" fill={WEED} />
          </g>
        ))}
      </g>
      <g fill={PAPER} fontSize="12" fontFamily="inherit">
        <line x1="244" y1="156" x2="256" y2="182" stroke={PAPER} strokeWidth="0.8" />
        <text x="232" y="196">gas bladder</text>
        <text x="232" y="210" fill={STONE}>keeps it afloat</text>
        <line x1="96" y1="146" x2="70" y2="118" stroke={PAPER} strokeWidth="0.8" />
        <text x="30" y="112">blade</text>
        <line x1="58" y1="186" x2="22" y2="196" stroke={PAPER} strokeWidth="0.8" />
        <text x="8" y="214">stem</text>
      </g>
    </svg>
  );
}

function Arrow({ d }: { d: string }) {
  return <path d={d} fill="none" stroke={STONE} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" markerEnd="url(#learn-arrow)" />;
}

function ArrowDefs() {
  return (
    <defs>
      <marker id="learn-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 Z" fill={STONE} />
      </marker>
    </defs>
  );
}

function AtlanticSvg() {
  return (
    <svg viewBox="0 0 520 340" role="img" aria-labelledby="atl-t" className="learn-svg">
      <title id="atl-t">Schematic map of the North Atlantic: four currents circle the Sargasso Sea near Bermuda, and the sargassum belt stretches from West Africa to the Caribbean and Gulf of Mexico</title>
      <ArrowDefs />
      <rect width="520" height="340" fill={WATER} />
      {/* The belt, under the land */}
      <path d="M 436.8 243.7 L 364.0 238.0 L 301.6 232.3 L 249.6 221.0 L 208.0 209.7 L 156.0 195.5 L 104.0 184.2 L 72.8 170.0 L 57.2 147.3"
        fill="none" stroke={WEED} strokeOpacity="0.55" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
      <g fill={LAND} stroke={LINE} strokeWidth="1">
        <path d="M0.0 0.0 L228.8 0.0 L244.4 17.0 L208.0 22.7 L176.8 34.0 L156.0 48.2 L135.2 53.8 L124.8 85.0 L98.8 107.7 L101.9 140.5 L96.2 137.1 L90.0 125.8 L83.2 113.3 L52.0 116.2 L15.6 124.7 L13.0 158.7 L26.0 178.5 L46.8 177.4 L49.4 164.3 L67.6 161.5 L65.0 181.3 L62.4 192.7 L83.2 198.3 L85.8 221.0 L109.2 232.3 L119.6 235.2 L130.0 221.0 L150.8 215.3 L187.2 223.8 L208.0 235.2 L249.6 255.0 L260.0 283.3 L291.2 297.5 L338.0 311.7 L338.0 340.0 L0.0 340.0 Z" />
        <path d="M78.0 158.7 L104.0 151.9 L134.2 168.9 L117.0 171.1 L93.6 161.5 Z" />
        <path d="M133.1 171.1 L164.3 177.9 L150.8 182.5 L133.1 179.1 Z" />
        <path d="M520.0 0.0 L494.0 8.5 L512.2 22.7 L510.6 37.4 L471.6 38.5 L473.2 62.3 L487.2 76.5 L488.8 80.5 L469.6 110.5 L452.4 127.5 L431.6 164.3 L429.0 200.0 L433.2 212.5 L450.8 232.3 L460.2 244.2 L481.0 258.4 L504.4 255.0 L520.0 252.2 Z" />
      </g>
      {/* The Sargasso Sea */}
      <ellipse cx="234" cy="119" rx="78" ry="40" fill={WEED} fillOpacity="0.16" stroke={WEED} strokeDasharray="4 4" />
      <circle cx="183" cy="100.3" r="3" fill={PAPER} />
      {/* Currents: the gyre turns clockwise */}
      <Arrow d="M 104.0 138.8 L 106.6 113.3 L 130.0 85.0 L 166.4 65.2 L 218.4 53.8 L 270.4 42.5" />
      <Arrow d="M 286.0 34.0 L 338.0 22.7 L 405.6 19.8" />
      <Arrow d="M 447.2 56.7 L 431.6 102.0 L 416.0 147.3 L 400.4 175.7" />
      <Arrow d="M 384.8 192.7 L 312.0 198.3 L 249.6 201.2 L 208.0 184.2" />
      {/* Labels are 16+ units so they stay about 11 px when a phone scales the figure down. */}
      <g fill={PAPER} fontSize="16" fontFamily="inherit">
        <text x="234" y="128" fontSize="19" textAnchor="middle">Sargasso Sea</text>
        <text x="190" y="106" fill={STONE}>Bermuda</text>
        <text x="162" y="44" fill={STONE}>Gulf Stream</text>
        <text x="296" y="54" fill={STONE}>North Atlantic Current</text>
        <text x="346" y="116" fill={STONE}>Canary</text>
        <text x="346" y="134" fill={STONE}>Current</text>
        <text x="250" y="184" fill={STONE}>North Equatorial Current</text>
        <text x="500" y="276" fill={WEED} textAnchor="end">Sargassum belt (since 2011)</text>
        <text x="16" y="70" fill={STONE}>North America</text>
        <text x="510" y="150" fill={STONE} textAnchor="end">Africa</text>
        <text x="190" y="326" fill={STONE}>South America</text>
      </g>
    </svg>
  );
}

function DriversSvg() {
  return (
    <svg viewBox="0 0 520 280" role="img" aria-labelledby="drv-t" className="learn-svg">
      <title id="drv-t">Diagram: unusual winds in 2009–2010 push sargassum south; Amazon River nutrients, West African upwelling, Saharan dust and warm sunny water feed the belt</title>
      <ArrowDefs />
      <rect width="520" height="280" fill={WATER} />
      {/* Belt across the middle */}
      <path d="M40 170 C 120 150, 200 185, 280 160 S 420 150, 480 165" fill="none" stroke={WEED} strokeOpacity="0.7" strokeWidth="18" strokeLinecap="round" />
      <text x="215" y="207" fill={WEED} fontSize="18" fontFamily="inherit">the belt</text>
      {/* Sargasso Sea and the 2009–10 push */}
      <ellipse cx="110" cy="48" rx="54" ry="22" fill={WEED} fillOpacity="0.16" stroke={WEED} strokeDasharray="4 4" />
      <text x="110" y="54" fill={PAPER} fontSize="16" fontFamily="inherit" textAnchor="middle">Sargasso Sea</text>
      <Arrow d="M150 66 C 175 95, 180 120, 175 145" />
      <text x="14" y="98" fill={STONE} fontSize="16" fontFamily="inherit">2009–10: unusual</text>
      <text x="14" y="116" fill={STONE} fontSize="16" fontFamily="inherit">winds carry weed</text>
      <text x="14" y="134" fill={STONE} fontSize="16" fontFamily="inherit">south</text>
      {/* Sun: warm, sunny water */}
      <g stroke={PAPER} strokeWidth="1.6" strokeLinecap="round">
        <circle cx="300" cy="48" r="13" fill="none" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
          <line key={a} x1={300 + 18 * Math.cos((a * Math.PI) / 180)} y1={48 + 18 * Math.sin((a * Math.PI) / 180)}
            x2={300 + 25 * Math.cos((a * Math.PI) / 180)} y2={48 + 25 * Math.sin((a * Math.PI) / 180)} />
        ))}
      </g>
      <text x="300" y="98" fill={STONE} fontSize="16" fontFamily="inherit" textAnchor="middle">warm, sunny water</text>
      {/* Saharan dust */}
      <g fill={STONE}>
        {[[420, 62], [432, 72], [446, 60], [458, 76], [470, 64], [440, 86], [462, 92], [480, 82], [452, 104], [430, 98]].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="2.2" />
        ))}
      </g>
      <Arrow d="M450 112 L 442 140" />
      <text x="508" y="24" fill={STONE} fontSize="16" fontFamily="inherit" textAnchor="end">Saharan dust:</text>
      <text x="508" y="42" fill={STONE} fontSize="16" fontFamily="inherit" textAnchor="end">iron, phosphorus</text>
      {/* West African upwelling */}
      <Arrow d="M492 250 C 492 225, 492 205, 490 185" />
      <Arrow d="M470 255 C 470 230, 470 210, 468 188" />
      <text x="452" y="272" fill={STONE} fontSize="16" fontFamily="inherit" textAnchor="end">upwelling off West Africa</text>
      {/* Amazon River */}
      <path d="M20 272 C 60 262, 90 270, 130 258 S 180 250, 200 242" fill="none" stroke={STONE} strokeWidth="3" strokeLinecap="round" />
      <Arrow d="M200 242 C 202 226, 200 208, 196 188" />
      <text x="14" y="210" fill={STONE} fontSize="16" fontFamily="inherit">Amazon River:</text>
      <text x="14" y="228" fill={STONE} fontSize="16" fontFamily="inherit">nutrients from runoff</text>
    </svg>
  );
}

function TimelineSvg() {
  const x = (year: number) => 40 + ((year - 2008) / 18) * 440;
  const marks: { year: number; top: string[]; up: boolean; anchor?: "end" }[] = [
    { year: 2009.9, top: ["2009–10", "winds push weed", "into the tropics"], up: true },
    { year: 2011, top: ["2011", "first mass strandings,", "Caribbean and W. Africa"], up: false },
    { year: 2018.4, top: ["2018", "belt over 8,850 km,", "over 20 million t"], up: true },
    { year: 2025.5, top: ["2025", "about 38 million t", "(July; a record then)"], up: false, anchor: "end" },
  ];
  return (
    <svg viewBox="0 0 520 206" role="img" aria-labelledby="tl-t" className="learn-svg">
      <title id="tl-t">Timeline: 2009–10 winds push weed into the tropics; 2011 first mass strandings in the Caribbean and West Africa; 2018 belt over 8,850 km and 20 million tonnes; July 2025 about 38 million tonnes, a record at the time</title>
      <rect width="520" height="206" fill={WATER} />
      <line x1="40" y1="100" x2="490" y2="100" stroke={LINE} strokeWidth="2" />
      {[2010, 2015, 2020, 2025].map((y) => (
        <g key={y}>
          <line x1={x(y)} y1="96" x2={x(y)} y2="104" stroke={LINE} />
          <text x={x(y)} y="122" fill={STONE} fontSize="16" textAnchor="middle" fontFamily="inherit">{y}</text>
        </g>
      ))}
      {marks.map((m) => (
        <g key={m.year}>
          <line x1={x(m.year)} y1="100" x2={x(m.year)} y2={m.up ? 66 : 134} stroke={STONE} strokeWidth="1" />
          <circle cx={x(m.year)} cy="100" r="6" fill={WEED} stroke={WATER} strokeWidth="2" />
          {m.top.map((line, i) => (
            <text key={i} x={m.anchor ? x(m.year) + 8 : x(m.year)} y={m.up ? 20 + i * 19 : 154 + i * 19} fill={i === 0 ? PAPER : STONE}
              fontSize={i === 0 ? 18 : 16} textAnchor={m.anchor ?? "middle"} fontFamily="inherit">{line}</text>
          ))}
        </g>
      ))}
    </svg>
  );
}

/* Card icons: stroke drawings, decorative (the card heading names each). */
function IconFrame({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" className="learn-icon"
      fill="none" stroke={STONE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

function SatelliteIcon() {
  return (
    <IconFrame>
      <rect x="26" y="20" width="12" height="12" transform="rotate(45 32 26)" />
      <rect x="8" y="10" width="14" height="8" transform="rotate(45 15 14)" />
      <rect x="42" y="34" width="14" height="8" transform="rotate(45 49 38)" />
      <path d="M22 44 C 26 50, 34 52, 40 50" stroke={WEED} />
      <path d="M16 50 C 24 58, 38 60, 46 56" stroke={WEED} />
    </IconFrame>
  );
}

function BarrierIcon() {
  return (
    <IconFrame>
      <path d="M4 40 C 12 36, 20 44, 28 40 S 44 36, 52 40 S 60 42, 62 40" />
      <path d="M6 34 L 58 34" strokeDasharray="6 4" stroke={PAPER} />
      <circle cx="10" cy="34" r="3" fill={PAPER} />
      <circle cx="54" cy="34" r="3" fill={PAPER} />
      <path d="M14 26 C 18 22, 22 24, 24 28 M30 24 C 34 20, 38 22, 40 26" stroke={WEED} />
    </IconFrame>
  );
}

function RakeIcon() {
  return (
    <IconFrame>
      <path d="M6 50 C 18 46, 30 48, 42 46 S 58 46, 60 48" />
      <path d="M44 8 L 26 40" />
      <path d="M18 36 L 34 44 M20 40 L 18 46 M25 42 L 23 48 M30 45 L 28 51" />
      <circle cx="44" cy="42" r="3" stroke={WEED} />
      <circle cx="51" cy="40" r="2.5" stroke={WEED} />
    </IconFrame>
  );
}

function ReuseIcon() {
  return (
    <IconFrame>
      <rect x="8" y="34" width="22" height="12" />
      <rect x="19" y="22" width="22" height="12" />
      <rect x="30" y="34" width="22" height="12" />
      <path d="M46 12 C 52 12, 56 16, 56 22 L 52 20 M56 22 L 59 18" stroke={WEED} />
    </IconFrame>
  );
}
