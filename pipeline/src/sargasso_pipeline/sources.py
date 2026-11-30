"""Where the data comes from and how we sample it. Facts checked in Phase 0;
see docs/DECISIONS.md."""

# Identify ourselves to NOAA's servers, as CLAUDE.md asks.
USER_AGENT = "sargasso-map/0.1 (+https://github.com/PuriyaMirza/sargasso)"

# Main server first, fallback mirror second. The two servers give the same
# 7-day dataset different IDs, so each server keeps its own.
SERVERS = [
    {
        "base_url": "https://cwcgom.aoml.noaa.gov/erddap",
        "dataset_7d": "noaa_aoml_atlantic_oceanwatch_AFAI_7D",
    },
    {
        "base_url": "https://upwell.pfeg.noaa.gov/erddap",
        "dataset_7d": "noaa_aoml_ae10_d11a_85ab",
    },
]

VARIABLE = "AFAI"

# Region covered by the data, in degrees. Latitude ascends (south to north);
# longitude is negative (west of Greenwich).
LAT_MIN, LAT_MAX = 0.0, 38.0
LON_MIN, LON_MAX = -98.0, -38.0

# Take every 3rd grid cell in each direction for the daily map: about 5 km per
# pixel instead of 1.7 km, about 325 KB per image. Phase 1 used every 4th cell
# (6.7 km, 190 KB) to meet a 300 KB storage gate; the owner raised it on
# 2026-11-30 (docs/DECISIONS.md). Full detail for a small area comes from
# the site's detail route instead.
DAILY_STRIDE = 3

# The range of AFAI values the dataset reports (its `actual_range` attribute).
# The PNG encoding maps this range onto values 1..255; anything outside is
# clipped to the nearest end. This is the data's own range, not a threshold.
AFAI_MIN, AFAI_MAX = -0.002, 0.004
