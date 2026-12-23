import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Jost } from "next/font/google";
import ColumnField from "./column-field";
import ScrollLink from "./scroll-link";
import "./globals.css";

// next/font downloads these from Google Fonts at build time and serves them
// from our own site, so visitors' browsers never contact Google.
const garamond = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300"],
  variable: "--font-garamond",
  display: "swap",
});
const jost = Jost({
  subsets: ["latin"],
  weight: ["300", "400"],
  variable: "--font-jost",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sargassum Map",
  description:
    "A free quicklook map of the satellite signal for floating sargassum across the Caribbean, Gulf of Mexico and western Atlantic, from USF satellite data.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
  themeColor: "#0a181a",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${garamond.variable} ${jost.variable}`}>
      <body>
        <ColumnField />
        <div className="frame">
          {children}
          <footer className="foot" aria-labelledby="credits-title">
            <h2 className="cap label" id="credits-title">Credits and sources</h2>
            <dl className="credits">
              <div>
                <dt>Satellite data</dt>
                <dd>
                  The Alternate Floating Algae Index (AFAI), 7-day composite, by Chuanmin Hu at the{" "}
                  <a href="https://optics.marine.usf.edu/" target="_blank" rel="noopener noreferrer">USF Optical Oceanography Lab</a>,
                  College of Marine Science (see its{" "}
                  <a href="https://optics.marine.usf.edu/projects/saws.html" target="_blank" rel="noopener noreferrer">Sargassum Watch System</a>).
                  Made available by{" "}
                  <a href="https://www.aoml.noaa.gov/phod/" target="_blank" rel="noopener noreferrer">NOAA AOML’s Physical Oceanography Division</a>{" "}
                  through the{" "}
                  <a href="https://cwcgom.aoml.noaa.gov/erddap/info/noaa_aoml_atlantic_oceanwatch_AFAI_7D/index.html" target="_blank" rel="noopener noreferrer">CoastWatch/OceanWatch ERDDAP server</a>.
                </dd>
              </div>
              <div>
                <dt>Method</dt>
                <dd>
                  AFAI:{" "}
                  <a href="https://doi.org/10.1016/j.rse.2015.05.022" target="_blank" rel="noopener noreferrer">Hu et al. 2015</a> and{" "}
                  <a href="https://doi.org/10.1016/j.rse.2016.04.019" target="_blank" rel="noopener noreferrer">Wang &amp; Hu 2016</a>. Why
                  this map is a quicklook:{" "}
                  <a href="https://doi.org/10.1016/j.hal.2025.102840" target="_blank" rel="noopener noreferrer">Hu et al. 2025</a>. The
                  smoothing, coastal band, regional index and summary are this site’s own.
                </dd>
              </div>
              <div>
                <dt>Other layers</dt>
                <dd>
                  Percent cover: USF’s weekly density from its{" "}
                  <a href="https://optics.marine.usf.edu/projects/saws.html" target="_blank" rel="noopener noreferrer">Sargassum Watch System</a>,
                  redrawn. Monthly tonnage: USF’s{" "}
                  <a href="https://optics.marine.usf.edu/projects/saws.html" target="_blank" rel="noopener noreferrer">Sargassum outlook bulletins</a>,
                  Optical Oceanography Lab, USF College of Marine Science. Beaching risk:{" "}
                  <a href="https://cwcgom.aoml.noaa.gov/SIR/" target="_blank" rel="noopener noreferrer">NOAA’s Sargassum Inundation Risk</a>{" "}
                  (NOAA/AOML, NOAA CoastWatch and USF). Their own estimates, not this map’s signal.
                </dd>
              </div>
              <div>
                <dt>Ground measurements</dt>
                <dd>
                  La Parguera, Puerto Rico: the Sargassum Monitoring Program of the University of Puerto Rico at
                  Mayagüez and CARICOOS, from the{" "}
                  <a href="https://dm3.caricoos.org/erddap/tabledap/Sargassum_Biomass_SC.html" target="_blank" rel="noopener noreferrer">CARICOOS ERDDAP server</a>.
                </dd>
              </div>
              <div>
                <dt>La Parguera map</dt>
                <dd>
                  Redrawn for this site. Depth:{" "}
                  <a href="https://doi.org/10.25921/ds9v-ky35" target="_blank" rel="noopener noreferrer">NOAA NCEI’s CUDEM</a>,
                  corrected near the town with the{" "}
                  <a href="https://www.fisheries.noaa.gov/inport/item/65633" target="_blank" rel="noopener noreferrer">NOAA NGS lidar survey of 2019</a>.
                  Mangroves and land:{" "}
                  <a href="https://esa-worldcover.org/" target="_blank" rel="noopener noreferrer">© ESA WorldCover project 2021</a>{" "}
                  (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>),
                  contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium. Shoreline:
                  contains modified Copernicus Sentinel-2 data (2025 and 2026).
                </dd>
              </div>
              <div>
                <dt>Coastlines</dt>
                <dd>
                  Made with <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a>, and
                  zoomed in and on the La Parguera map’s wide view, <a href="https://www.soest.hawaii.edu/pwessel/gshhg/" target="_blank" rel="noopener noreferrer">GSHHG</a> by
                  Wessel and Smith (LGPL).
                </dd>
              </div>
              <div>
                <dt>Code</dt>
                <dd>
                  <a href="https://github.com/PuriyaMirza/sargasso" target="_blank" rel="noopener noreferrer">github.com/PuriyaMirza/sargasso</a>
                </dd>
              </div>
            </dl>
            <p className="disclaimer">
              Experimental; may contain inaccuracies; not for navigation or legal use. A quicklook signal,
              not amounts or a forecast. Not an official USF, NOAA or CARICOOS product, and not endorsed by them.
            </p>
            <div className="foot-row">
              <p>Satellite data from USF via NOAA ERDDAP · Land by Natural Earth</p>
              <ScrollLink to="map-view">Back to map{"\u00a0↑"}</ScrollLink>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
