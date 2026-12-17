"""Mockups of other ways to draw the map (handoff doc, section 6). numpy + PIL only.

Run from the repo root:  python3 docs/validation/map-visuals/reimagine_mockups.py OUT_DIR
Mockups only: thresholds here are placeholders, not a levels method.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / "public" / "data"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(".")
OUT.mkdir(parents=True, exist_ok=True)

# View: Gulf + Caribbean, phone-shaped.
VIEW = dict(west=-91.0, east=-63.0, south=8.0, north=31.5)
OUT_W = 780  # 390 px phone at 2x

EMBER = [(0.0, "#0b0d2e"), (0.2, "#1b1847"), (0.36, "#3b1c6e"), (0.52, "#8c2981"),
         (0.68, "#de4968"), (0.84, "#fe9f6d"), (1.0, "#fcfdbf")]
WATER = "#0b0d2e"
DUSTY = "#5f7f96"
LAND = "#2e2f2b"
FOG = "#39425e"       # soft veil for "no reading"
CALM = "#0d1733"      # flat sea for signal-only styles
CITIES = [("Miami", -80.19, 25.76, "l"), ("Tampa", -82.46, 27.95, "r"), ("Havana", -82.37, 23.11, "r"),
          ("Cancún", -86.85, 21.16, "l"), ("Kingston", -76.79, 17.97, "r"), ("San Juan", -66.11, 18.47, "l"),
          ("Cartagena", -75.51, 10.39, "l"), ("Santo Domingo", -69.93, 18.49, "l")]


def rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)


def merc(lat):
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def blur(a, sigma):
    """Separable Gaussian blur, edges repeated."""
    r = max(1, int(math.ceil(sigma * 3)))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2).astype(np.float32)
    k /= k.sum()
    a = a.astype(np.float32)
    for axis in (0, 1):
        pad = [(r, r) if i == axis else (0, 0) for i in (0, 1)]
        p = np.pad(a, pad, mode="edge")
        a = sum(k[i] * np.take(p, np.arange(i, i + a.shape[axis]), axis=axis) for i in range(2 * r + 1))
    return a


def smoothstep(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    out = np.zeros(t.shape + (3,), np.float32)
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        m = (t >= p0) & (t <= p1)
        f = ((t - p0) / (p1 - p0))[m][:, None]
        out[m] = rgb(c0) * (1 - f) + rgb(c1) * f
    return out


def mix(a, b, w):
    """a where w=0, b where w=1; a and b are colours or images."""
    w = w[..., None]
    return a * (1 - w) + b * w


class Frame:
    """A code PNG cropped to VIEW, with baseline and land on the same grid."""

    def __init__(self, png, bounds):
        full = np.asarray(Image.open(png))
        H, W = full.shape
        self.b = bounds
        mn, ms = merc(bounds["north"]), merc(bounds["south"])
        fx = lambda lon: (lon - bounds["west"]) / (bounds["east"] - bounds["west"]) * W
        fy = lambda lat: (mn - merc(lat)) / (mn - ms) * H
        self.x0, self.x1 = round(fx(VIEW["west"])), round(fx(VIEW["east"]))
        self.y0, self.y1 = round(fy(VIEW["north"])), round(fy(VIEW["south"]))
        self.fx, self.fy = fx, fy
        self.codes = full[self.y0:self.y1, self.x0:self.x1].astype(np.float32)
        self.h, self.w = self.codes.shape
        base = Image.open(DATA / "monthly-baseline.png").resize((W, H), Image.BILINEAR)
        self.base = np.asarray(base)[self.y0:self.y1, self.x0:self.x1].astype(np.float32)
        self.land = self.land_mask(1) > 0.5
        # 10 km coastal strip (2 px at 5 km): cleared, as on the site.
        near = np.asarray(Image.fromarray((self.land * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
        self.coast = near & ~self.land
        self.valid = (self.codes > 0) & ~near
        self.scale = OUT_W / self.w

    def land_mask(self, scale):
        """Land rasterised at `scale` x the cropped grid, antialiased, 0..1."""
        ss = 3 if scale > 1 else 1
        W, H = round(self.w * scale) * ss, round(self.h * scale) * ss
        im = Image.new("L", (W, H), 0)
        d = ImageDraw.Draw(im)
        k = scale * ss
        geo = json.load(open(DATA / "land.geojson"))
        for g in geo["geometries"]:
            polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            for poly in polys:
                pts = [((self.fx(x) - self.x0) * k, (self.fy(max(min(y, 80), -80)) - self.y0) * k) for x, y in poly[0]]
                if len(pts) >= 3:
                    d.polygon(pts, fill=255)
        if ss > 1:
            im = im.resize((W // ss, H // ss), Image.LANCZOS)
        return np.asarray(im).astype(np.float32) / 255

    def px(self, lon, lat):
        return (self.fx(lon) - self.x0) * self.scale, (self.fy(lat) - self.y0) * self.scale


def clean(valid, codes):
    """Drop stray readings in mostly-empty areas, fill small holes. Returns (values, valid, confidence)."""
    dens = blur(valid.astype(np.float32), 2.0)
    keep = valid & (dens > 0.4)                       # isolated dots go
    wsum = blur(keep.astype(np.float32), 1.5)
    vsum = blur(np.where(keep, codes, 0), 1.5)
    filled = np.where(keep, codes, vsum / np.maximum(wsum, 1e-6))
    ok = keep | (wsum > 0.45)                         # small holes close
    conf = blur(ok.astype(np.float32), 3.0)           # how much data stands behind each spot
    return filled, ok, conf


def nsmooth(values, ok, sigma):
    w = blur(ok.astype(np.float32), sigma)
    v = blur(np.where(ok, values, 0), sigma)
    return v / np.maximum(w, 1e-6)


def up(img, f):
    """Upscale an RGB float image to output size."""
    W, H = OUT_W, round(f.h * f.scale)
    return np.asarray(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)).astype(np.float32)


def upf(a, f, mode=Image.BICUBIC):
    W, H = OUT_W, round(f.h * f.scale)
    return np.asarray(Image.fromarray(a.astype(np.float32), "F").resize((W, H), mode))


def signal(f, values, ok, sigma=1.2, margin=10.0, top=60.0):
    """Reading above each spot's usual level (History's baseline), 0..1. Placeholder numbers."""
    s = nsmooth(values - f.base, ok, sigma)
    return np.clip((s - margin) / (top - margin), 0, 1)


GLOW = [(0.0, "#8c2981"), (0.3, "#de4968"), (0.65, "#fe9f6d"), (1.0, "#fcfdbf")]


def fog_weight(conf_hi):
    """0 where there is solid data, 1 deep inside a gap; soft in between."""
    return 1 - smoothstep(conf_hi, 0.3, 0.75)


# ---- the styles: each returns an RGB float image at output size (before land) ----

def style_now(f):
    """Today's site: ember heat map, dusty-blue no data, hard edges."""
    wsum = blur(f.valid.astype(np.float32), 2.0)
    vsum = blur(np.where(f.valid, f.codes, 0), 2.0)
    ok = f.valid | (wsum > 0.35)
    vals = np.where(f.valid, f.codes, vsum / np.maximum(wsum, 1e-6))
    sm = nsmooth(vals, ok, 1.0)
    img = ramp((sm - 1) / 254, EMBER)
    img[~ok] = rgb(DUSTY)
    img[f.coast] = rgb("#3a3d5c")
    return up(img, f)


def style_fog(f):
    """A: same heat map, but gaps become a soft veil with feathered edges."""
    vals, ok, conf = clean(f.valid, f.codes)
    sm = nsmooth(vals, ok, 1.0)
    img = up(ramp((sm - 1) / 254, EMBER), f)
    return mix(img, rgb(FOG), fog_weight(upf(conf, f)))


def style_signal(f, vals=None, ok=None, conf=None, age=None):
    """B: flat sea; only readings above the usual level glow. Gaps are a soft veil."""
    if vals is None:
        vals, ok, conf = clean(f.valid, f.codes)
    s = upf(signal(f, vals, ok), f)
    img = np.broadcast_to(rgb(CALM), s.shape + (3,)).copy()
    halo = upf(blur(signal(f, vals, ok), 2.5), f)
    img = mix(img, rgb("#8c2981"), np.clip(halo * 0.9, 0, 0.5))
    img = mix(img, ramp(s, GLOW), smoothstep(s, 0.02, 0.45))
    if age is not None:  # older readings: sea drawn a step greyer
        img = mix(img, rgb("#262d44") * 0.5 + img * 0.5, upf(age, f))
    return mix(img, rgb(FOG), fog_weight(upf(conf, f)))


def style_bands(f):
    """C: weather-map bands. Heavy smoothing, three flat steps with soft outlines."""
    vals, ok, conf = clean(f.valid, f.codes)
    s = upf(signal(f, vals, ok, sigma=2.5, margin=6.0, top=50.0), f)
    img = np.broadcast_to(rgb(CALM), s.shape + (3,)).copy()
    for lo, col in ((0.06, "#5b2378"), (0.3, "#de4968"), (0.65, "#fdd58f")):
        img = mix(img, rgb(col), smoothstep(s, lo - 0.012, lo + 0.012))
    return mix(img, rgb(FOG), fog_weight(upf(conf, f)))


def style_cells(f, n=5):
    """D: ~25 km cells. A cell needs 30% data to be drawn; otherwise it is a grey tile."""
    H, W = round(f.h * f.scale), OUT_W
    im = Image.new("RGB", (W * 2, H * 2), tuple(int(c) for c in rgb(CALM)))
    d = ImageDraw.Draw(im)
    anom = f.codes - f.base
    step = n * f.scale * 2
    for cy in range(0, f.h, n):
        for cx in range(0, f.w, n):
            sl = (slice(cy, cy + n), slice(cx, cx + n))
            if f.land[sl].mean() > 0.6:
                continue
            v = f.valid[sl]
            x, y = (cx + n / 2) * f.scale * 2, (cy + n / 2) * f.scale * 2
            if v.mean() < 0.3:
                r = step * 0.3
                d.rounded_rectangle((x - r, y - r, x + r, y + r), radius=r * 0.5, fill=(44, 52, 76))
                continue
            s = float(np.clip((anom[sl][v].mean() - 6) / 50, 0, 1))
            if s <= 0.02:
                continue
            r = step * (0.2 + 0.3 * math.sqrt(s))
            col = tuple(int(c) for c in ramp(np.array([s]), GLOW)[0])
            d.ellipse((x - r, y - r, x + r, y + r), fill=col)
    return np.asarray(im.resize((W, H), Image.LANCZOS)).astype(np.float32)


def style_last_seen(f, frames):
    """E: newest reading from the last four weeks; older areas a step greyer; what is left is veil."""
    vals = np.zeros_like(f.codes)
    ok = np.zeros(f.codes.shape, bool)
    age = np.zeros_like(f.codes)
    for i, fr in enumerate(frames):  # newest first, one per week
        v, o, _ = clean(fr.valid, fr.codes)
        take = o & ~ok
        vals[take], age[take], ok = v[take], min(1.0, i / 3), ok | take
    conf = blur(ok.astype(np.float32), 3.0)
    return style_signal(f, vals, ok, conf, age=blur(age, 2.0)), ok


def finish(img, f, title, note):
    """Land, city labels and a caption strip."""
    land = f.land_mask(f.scale)[: img.shape[0], : img.shape[1]]
    img = mix(img, rgb(LAND), land)
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
    for name, lon, lat, side in CITIES:
        x, y = f.px(lon, lat)
        d.ellipse((x - 6, y - 6, x + 6, y + 6), fill="white", outline="#111", width=2)
        tw = d.textlength(name, font=font)
        tx = x - 12 - tw if side == "l" else x + 12
        d.text((tx, y - 13), name, font=font, fill="white", stroke_width=3, stroke_fill="#14151a")
    cap = Image.new("RGB", (im.width, 92), "#14151a")
    c = ImageDraw.Draw(cap)
    c.text((16, 12), title, font=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 28), fill="white")
    c.text((16, 52), note, font=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20), fill="#b9c0d0")
    out = Image.new("RGB", (im.width, im.height + 92))
    out.paste(cap, (0, 0))
    out.paste(im, (0, 92))
    return out


def sheet(panels, path, cols):
    w, h = panels[0].size
    rows = math.ceil(len(panels) / cols)
    s = Image.new("RGB", (cols * w + (cols + 1) * 24, rows * h + (rows + 1) * 24), "#000")
    for i, p in enumerate(panels):
        s.paste(p, (24 + (i % cols) * (w + 24), 24 + (i // cols) * (h + 24)))
    s.save(path)


def main():
    latest = json.load(open(DATA / "latest.json"))
    monthly = json.load(open(DATA / "monthly.json"))
    day = "2026-12-14"
    f = Frame(DATA / "daily" / f"{day}.png", latest["bounds"])
    weeks = [Frame(DATA / "daily" / f"{d}.png", latest["bounds"]) for d in ("2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23")]
    e_img, e_ok = style_last_seen(f, weeks)
    sea = ~f.land & ~f.coast
    _, ok1, _ = clean(f.valid, f.codes)
    print(f"view sea with a reading: this week {ok1[sea].mean():.1%}, last 4 weeks {e_ok[sea].mean():.1%}")
    dec = [
        finish(style_now(f), f, "Now (live site)", "Heat map, dusty-blue gaps, hard edges"),
        finish(style_fog(f), f, "A  Soft veil", "Same heat map; gaps fade in as a quiet veil"),
        finish(style_signal(f), f, "B  Signal only", "Flat sea; only above-usual readings glow"),
        finish(style_bands(f), f, "C  Bands", "Weather-map steps, heavily smoothed"),
        finish(style_cells(f), f, "D  25 km cells", "Dot size = signal; grey tile = no reading"),
        finish(e_img, f, "E  Last seen (4 weeks)", "Newest reading per spot; older = greyer sea"),
    ]
    for p, n in zip(dec, "now A B C D E".split()):
        p.save(OUT / f"reimagine-dec14-{n}.png")
    sheet(dec, OUT / "reimagine-2026-12-14.png", 3)

    j = Frame(DATA / "monthly" / "2025-07.png", monthly["bounds"])
    jul = [
        finish(style_now(j), j, "Now style · July 2025", "Heat map, dusty-blue gaps, hard edges"),
        finish(style_fog(j), j, "A  Soft veil · July 2025", "Same heat map; gaps fade in as a quiet veil"),
        finish(style_signal(j), j, "B  Signal only · July 2025", "Flat sea; only above-usual readings glow"),
        finish(style_bands(j), j, "C  Bands · July 2025", "Weather-map steps, heavily smoothed"),
        finish(style_cells(j, n=4), j, "D  25 km cells · July 2025", "Dot size = signal; grey tile = no reading"),
    ]
    sheet(jul, OUT / "reimagine-2025-07.png", 3)


if __name__ == "__main__":
    main()
