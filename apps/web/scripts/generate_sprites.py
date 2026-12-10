#!/usr/bin/env python3
"""
HiDPI (2x) semi-realistic isometric 2D sprite generator for Precious.
Uses Pillow with supersampling, procedural surface textures (stucco, wood grain,
asphalt aggregate, grass patches, roof shingles), ambient-occlusion shadows,
and full proportional human figures.

Output dimensions (2x logical size, rendered at scale=0.5 in PixiJS):
- Floors:     128 x 64   (anchor 0.5, 0.5)
- Walls:      128 x 192  (anchor 0.5, 80/96)
- Roofs:      128 x 96   (anchor 0.5, 32/48)
- Furniture:  128 x 128  (anchor 0.5, 48/64)
- Characters:  96 x 128  (anchor 0.5, 56/64)
"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "sprites-v2")


def hash2d(x: int, y: int, seed: int = 0) -> float:
    n = (x * 374761393 + y * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFFFFFF) / 4294967295.0


def value_noise(x: float, y: float, seed: int = 0) -> float:
    ix, iy = int(math.floor(x)), int(math.floor(y))
    fx, fy = x - ix, y - iy
    u = fx * fx * (3 - 2 * fx)
    v = fy * fy * (3 - 2 * fy)
    a = hash2d(ix, iy, seed)
    b = hash2d(ix + 1, iy, seed)
    c = hash2d(ix, iy + 1, seed)
    d = hash2d(ix + 1, iy + 1, seed)
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v


def fbm(x: float, y: float, seed: int = 0) -> float:
    return (
        0.55 * value_noise(x, y, seed)
        + 0.30 * value_noise(x * 2.1, y * 2.1, seed + 17)
        + 0.15 * value_noise(x * 4.3, y * 4.3, seed + 31)
    )


def clamp_byte(v: float) -> int:
    return max(0, min(255, int(round(v))))


def lerp_col(c1, c2, t: float):
    t = max(0.0, min(1.0, t))
    return (
        clamp_byte(c1[0] + (c2[0] - c1[0]) * t),
        clamp_byte(c1[1] + (c2[1] - c1[1]) * t),
        clamp_byte(c1[2] + (c2[2] - c1[2]) * t),
        clamp_byte(c1[3] + (c2[3] - c1[3]) * t) if len(c1) > 3 else 255,
    )


def save_img(img: Image.Image, filename: str):
    os.makedirs(OUT_DIR, exist_ok=True)
    img.save(os.path.join(OUT_DIR, filename), "PNG", optimize=True)


def in_diamond(x: float, y: float, cx: float, cy: float, hw: float, hh: float) -> bool:
    return abs(x - cx) / hw + abs(y - cy) / hh <= 1.0


def diamond_pts(cx: float, cy: float, hw: float, hh: float):
    return [(cx, cy - hh), (cx + hw, cy), (cx, cy + hh), (cx - hw, cy)]


# ---------------------------------------------------------------------------
# 1. FLOORS (128 x 64)
# ---------------------------------------------------------------------------
def make_floors():
    W, H = 128, 64
    cx, cy, hw, hh = 64.0, 32.0, 64.0, 32.0

    # Grass & Park
    for fname, base_a, base_b, tuft_col, seed in [
        ("floor_grass.png", (64, 112, 68, 255), (86, 138, 78, 255), (108, 158, 92, 255), 11),
        ("floor_park.png", (52, 120, 78, 255), (72, 148, 94, 255), (96, 174, 112, 255), 29),
    ]:
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        px = img.load()
        for y in range(H):
            for x in range(W):
                if not in_diamond(x + 0.5, y + 0.5, cx, cy, hw, hh):
                    continue
                n = fbm(x * 0.08, y * 0.12, seed)
                fine = hash2d(x, y, seed + 5)
                col = lerp_col(base_a, base_b, n)
                if fine > 0.90:
                    col = lerp_col(col, tuft_col, 0.55)
                elif fine < 0.08:
                    col = lerp_col(col, (38, 66, 40, 255), 0.35)
                px[x, y] = col
        save_img(img, fname)

    # Sidewalk (beveled concrete paving slabs with subtle weathering)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = img.load()
    for y in range(H):
        for x in range(W):
            if not in_diamond(x + 0.5, y + 0.5, cx, cy, hw, hh):
                continue
            u = (x - cx) / hw + (y - cy) / hh  # [-1, 1]
            v = (y - cy) / hh - (x - cx) / hw  # [-1, 1]
            n = fbm(x * 0.11, y * 0.14, 43)
            base = lerp_col((148, 156, 168, 255), (176, 184, 194, 255), n)
            # Slab joints at u=0, v=0 and outer bevel
            joint = abs(u) < 0.035 or abs(v) < 0.035 or abs(u) > 0.96 or abs(v) > 0.96
            hi = (0.035 <= u <= 0.07) or (0.035 <= v <= 0.07)
            if joint:
                col = lerp_col(base, (98, 106, 118, 255), 0.65)
            elif hi:
                col = lerp_col(base, (214, 222, 232, 255), 0.35)
            else:
                speck = hash2d(x, y, 47)
                col = lerp_col(base, (124, 132, 144, 255), 0.2 if speck < 0.15 else 0.0)
            px[x, y] = col
    save_img(img, "floor_sidewalk.png")

    # Road (textured dark asphalt with aggregate noise)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = img.load()
    for y in range(H):
        for x in range(W):
            if not in_diamond(x + 0.5, y + 0.5, cx, cy, hw, hh):
                continue
            n = fbm(x * 0.12, y * 0.12, 61)
            grain = hash2d(x, y, 67)
            col = lerp_col((44, 52, 64, 255), (62, 72, 86, 255), n)
            if grain > 0.85:
                col = lerp_col(col, (92, 102, 118, 255), 0.25)
            elif grain < 0.15:
                col = lerp_col(col, (26, 32, 42, 255), 0.3)
            px[x, y] = col
    save_img(img, "floor_road.png")

    # Hardwood Floor (varnished planks with wood grain & staggered joints)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = img.load()
    for y in range(H):
        for x in range(W):
            if not in_diamond(x + 0.5, y + 0.5, cx, cy, hw, hh):
                continue
            u = (x - cx) / hw + (y - cy) / hh + 1.0  # [0, 2]
            v = (y - cy) / hh - (x - cx) / hw + 1.0  # [0, 2]
            plank_pos = u * 3.0
            plank_idx = int(math.floor(plank_pos))
            plank_frac = plank_pos - plank_idx
            stagger = (v * 1.5 + (plank_idx % 2) * 0.5) % 1.0

            plank_var = hash2d(plank_idx, 3, 83)
            grain = value_noise(u * 18.0, v * 4.5, 89 + plank_idx)
            base = lerp_col((132, 88, 52, 255), (174, 122, 76, 255), 0.35 * plank_var + 0.65 * grain)

            if plank_frac < 0.07 or stagger < 0.04:
                col = lerp_col(base, (68, 42, 22, 255), 0.72)
            elif plank_frac < 0.14:
                col = lerp_col(base, (214, 168, 118, 255), 0.22)
            else:
                col = base
            px[x, y] = col
    save_img(img, "floor_wood.png")

    # Glazed Ceramic Tile (Kitchen & Bathroom)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = img.load()
    for y in range(H):
        for x in range(W):
            if not in_diamond(x + 0.5, y + 0.5, cx, cy, hw, hh):
                continue
            u = (x - cx) / hw + (y - cy) / hh + 1.0
            v = (y - cy) / hh - (x - cx) / hw + 1.0
            gu = (u * 2.0) % 1.0
            gv = (v * 2.0) % 1.0
            tile_idx = int(u * 2.0) + int(v * 2.0)
            n = fbm(x * 0.1, y * 0.1, 101)
            base = lerp_col((206, 214, 224, 255), (232, 238, 246, 255), 0.5 * n + (0.25 if tile_idx % 2 == 0 else 0.0))
            if gu < 0.055 or gv < 0.055:
                col = (146, 158, 174, 255)
            elif gu < 0.11 or gv < 0.11:
                col = lerp_col(base, (255, 255, 255, 255), 0.35)
            else:
                col = base
            px[x, y] = col
    save_img(img, "floor_tile.png")


# ---------------------------------------------------------------------------
# 2. WALLS, WINDOWS, DOORS (128 x 192, anchor 0.5, 80/96 -> center at (64, 160))
# ---------------------------------------------------------------------------
def draw_detailed_wall(side: str, height: int, mode: str, filename: str):
    # Supersample 2x (256x384 -> 128x192)
    S = 2
    W, H = 128 * S, 192 * S
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img, "RGBA")

    # In 128x192 space: tile center is (64, 160). Top=(64,128), Right=(128,160), Left=(0,160)
    if side == "n":
        x0, y0 = 64.0 * S, 128.0 * S
        x1, y1 = 128.0 * S, 160.0 * S
        base_top = (196, 186, 170, 255)
        base_bot = (162, 150, 134, 255)
        brick_col = (124, 112, 100, 255)
        cap_col = (224, 216, 204, 255)
    else:
        x0, y0 = 0.0 * S, 160.0 * S
        x1, y1 = 64.0 * S, 128.0 * S
        base_top = (224, 214, 198, 255)
        base_bot = (190, 178, 160, 255)
        brick_col = (146, 134, 120, 255)
        cap_col = (240, 234, 224, 255)

    h_px = height * 2.0 * S  # Logical wall height (48 -> 96 in 2x -> 192 in 4x)
    wood_dark = (72, 48, 32, 255)
    wood_mid = (128, 82, 48, 255)
    wood_light = (158, 106, 64, 255)

    def pt(t: float, elev: float):
        return (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - elev)

    def draw_stucco_panel(t0: float, t1: float, e0: float, e1: float):
        # Vertical gradient strips for natural daylight falloff
        strips = 16
        for i in range(strips):
            f0 = i / strips
            f1 = (i + 1) / strips
            col = lerp_col(base_bot, base_top, f0)
            draw.polygon(
                [
                    pt(t0, e0 + (e1 - e0) * f0),
                    pt(t1, e0 + (e1 - e0) * f0),
                    pt(t1, e0 + (e1 - e0) * f1),
                    pt(t0, e0 + (e1 - e0) * f1),
                ],
                fill=col,
            )
        # Subtle horizontal siding / plaster courses (100% opaque, natural variation)
        courses = 7
        for c_i in range(1, courses):
            ee = e0 + (e1 - e0) * (c_i / courses)
            shade = lerp_col(base_bot, (112, 100, 88, 255), 0.22)
            hi = lerp_col(base_top, (255, 252, 245, 255), 0.18)
            draw.line([pt(t0, ee), pt(t1, ee)], fill=shade, width=2)
            draw.line([pt(t0, ee + 2), pt(t1, ee + 2)], fill=hi, width=1)

    if mode == "door_open":
        draw_stucco_panel(0.0, 0.20, 0, h_px)
        draw_stucco_panel(0.80, 1.0, 0, h_px)
        draw_stucco_panel(0.0, 1.0, h_px * 0.80, h_px)
        # Foundation trim on jambs
        draw.polygon([pt(0.0, 0), pt(0.20, 0), pt(0.20, h_px * 0.14), pt(0.0, h_px * 0.14)], fill=brick_col)
        draw.polygon([pt(0.80, 0), pt(1.0, 0), pt(1.0, h_px * 0.14), pt(0.80, h_px * 0.14)], fill=brick_col)
        # Doorframe molding
        draw.polygon([pt(0.17, 0), pt(0.23, 0), pt(0.23, h_px * 0.82), pt(0.17, h_px * 0.82)], fill=wood_dark)
        draw.polygon([pt(0.77, 0), pt(0.83, 0), pt(0.83, h_px * 0.82), pt(0.77, h_px * 0.82)], fill=wood_dark)
        draw.polygon([pt(0.17, h_px * 0.78), pt(0.83, h_px * 0.78), pt(0.83, h_px * 0.83), pt(0.17, h_px * 0.83)], fill=wood_dark)
    else:
        draw_stucco_panel(0.0, 1.0, 0, h_px)

        # Stone foundation wainscot along bottom
        found_h = min(h_px * 0.16, 26.0)
        draw.polygon([pt(0.0, 0), pt(1.0, 0), pt(1.0, found_h), pt(0.0, found_h)], fill=brick_col)
        draw.polygon([pt(0.0, found_h - 3), pt(1.0, found_h - 3), pt(1.0, found_h + 2), pt(0.0, found_h + 2)], fill=cap_col)
        # Vertical stone block joints
        for b in (0.25, 0.50, 0.75):
            draw.line([pt(b, 0), pt(b, found_h)], fill=(78, 68, 58, 160), width=2)

        # Ambient occlusion shadow right at ground line
        draw.polygon([pt(0.0, 0), pt(1.0, 0), pt(1.0, 6), pt(0.0, 6)], fill=(15, 23, 42, 90))

        if mode == "window":
            # Recessed window frame + sill shadow
            draw.polygon([pt(0.18, h_px * 0.30), pt(0.82, h_px * 0.30), pt(0.82, h_px * 0.34), pt(0.18, h_px * 0.34)], fill=(15, 23, 42, 110))
            draw.polygon([pt(0.18, h_px * 0.34), pt(0.82, h_px * 0.34), pt(0.82, h_px * 0.80), pt(0.18, h_px * 0.80)], fill=wood_dark)
            # Glass gradient (sky blue to deep slate reflection)
            for gi in range(8):
                f0, f1 = gi / 8.0, (gi + 1) / 8.0
                gcol = lerp_col((56, 108, 146, 240), (146, 212, 244, 240), f0)
                draw.polygon(
                    [
                        pt(0.23, h_px * (0.38 + 0.38 * f0)),
                        pt(0.77, h_px * (0.38 + 0.38 * f0)),
                        pt(0.77, h_px * (0.38 + 0.38 * f1)),
                        pt(0.23, h_px * (0.38 + 0.38 * f1)),
                    ],
                    fill=gcol,
                )
            # Diagonal glass reflection streak
            draw.polygon(
                [pt(0.26, h_px * 0.62), pt(0.46, h_px * 0.74), pt(0.56, h_px * 0.74), pt(0.26, h_px * 0.54)],
                fill=(230, 248, 255, 130),
            )
            # Window mullions (crossbar) & protruding sill
            draw.polygon([pt(0.48, h_px * 0.37), pt(0.52, h_px * 0.37), pt(0.52, h_px * 0.77), pt(0.48, h_px * 0.77)], fill=wood_dark)
            draw.polygon([pt(0.22, h_px * 0.56), pt(0.78, h_px * 0.56), pt(0.78, h_px * 0.60), pt(0.22, h_px * 0.60)], fill=wood_dark)
            draw.polygon([pt(0.15, h_px * 0.33), pt(0.85, h_px * 0.33), pt(0.85, h_px * 0.38), pt(0.15, h_px * 0.38)], fill=cap_col)

        elif mode == "door_closed":
            # Frame
            draw.polygon([pt(0.17, 0), pt(0.83, 0), pt(0.83, h_px * 0.83), pt(0.17, h_px * 0.83)], fill=wood_dark)
            # Main door slab
            draw.polygon([pt(0.22, 0), pt(0.78, 0), pt(0.78, h_px * 0.79), pt(0.22, h_px * 0.79)], fill=wood_mid)
            # Two recessed architectural panels
            draw.polygon([pt(0.29, h_px * 0.44), pt(0.71, h_px * 0.44), pt(0.71, h_px * 0.72), pt(0.29, h_px * 0.72)], fill=wood_light)
            draw.polygon([pt(0.32, h_px * 0.47), pt(0.68, h_px * 0.47), pt(0.68, h_px * 0.69), pt(0.32, h_px * 0.69)], fill=wood_mid)
            draw.polygon([pt(0.29, h_px * 0.10), pt(0.71, h_px * 0.10), pt(0.71, h_px * 0.36), pt(0.29, h_px * 0.36)], fill=wood_light)
            draw.polygon([pt(0.32, h_px * 0.13), pt(0.68, h_px * 0.13), pt(0.68, h_px * 0.33), pt(0.32, h_px * 0.33)], fill=wood_mid)
            # Brass handle plate & knob
            kp = pt(0.69, h_px * 0.38)
            draw.ellipse([kp[0] - 5, kp[1] - 5, kp[0] + 5, kp[1] + 5], fill=(234, 179, 8, 255), outline=(120, 80, 12, 255), width=2)

    # Top cornice / cutaway architectural cap
    cap_h = 10.0 if mode != "cut" else 12.0
    draw.polygon([pt(0.0, h_px - cap_h * 0.5), pt(1.0, h_px - cap_h * 0.5), pt(1.0, h_px + cap_h * 0.5), pt(0.0, h_px + cap_h * 0.5)], fill=cap_col)
    if mode == "cut":
        # Inner cross-section dark core for cutaway walls
        draw.line([pt(0.0, h_px), pt(1.0, h_px)], fill=(51, 65, 85, 220), width=4)

    out = img.resize((128, 192), Image.Resampling.LANCZOS)
    # Subtle per-pixel stucco micro-texture on opaque wall pixels
    opx = out.load()
    seed_w = 401 if side == "w" else 409
    for y in range(192):
        for x in range(128):
            r, g, b, a = opx[x, y]
            if a > 235:
                n = (fbm(x * 0.18, y * 0.18, seed_w) - 0.5) * 18.0
                opx[x, y] = (clamp_byte(r + n), clamp_byte(g + n), clamp_byte(b + n), a)
    save_img(out, filename)


def make_walls_and_roofs():
    for side in ("n", "w"):
        draw_detailed_wall(side, 48, "wall", f"wall_{side}.png")
        draw_detailed_wall(side, 12, "cut", f"wall_cut_{side}.png")
        draw_detailed_wall(side, 48, "window", f"window_{side}.png")
        draw_detailed_wall(side, 48, "door_closed", f"door_closed_{side}.png")
        draw_detailed_wall(side, 48, "door_open", f"door_open_{side}.png")

    # Roofs (128 x 96, center at (64, 64)) — overlapping realistic shingle rows
    roof_variants = [
        ("roof_terracotta.png", (156, 70, 52, 255), (188, 92, 68, 255), (108, 44, 34, 255), 301),
        ("roof_slate.png", (70, 84, 104, 255), (98, 116, 140, 255), (44, 54, 70, 255), 317),
        ("roof_brick.png", (116, 68, 52, 255), (144, 88, 68, 255), (76, 42, 32, 255), 331),
    ]
    W, H = 128, 96
    for fname, mid_c, hi_c, lo_c, seed in roof_variants:
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        px = img.load()
        for y in range(H):
            for x in range(W):
                if not in_diamond(x + 0.5, y + 0.5, 64.0, 48.0, 65.0, 33.0):
                    continue
                u = (x - 64.0) / 64.0 + (y - 48.0) / 32.0 + 1.0  # [0, 2]
                v = (y - 48.0) / 32.0 - (x - 64.0) / 64.0 + 1.0  # [0, 2]
                row_f = (v * 4.5) % 1.0
                row_i = int(v * 4.5)
                col_f = (u * 5.0 + (row_i % 2) * 0.5) % 1.0
                col_i = int(u * 5.0 + (row_i % 2) * 0.5)

                shingle_var = hash2d(col_i, row_i, seed)
                weather = fbm(x * 0.09, y * 0.09, seed + 5)
                col = lerp_col(lo_c, hi_c, 0.35 + 0.35 * shingle_var + 0.30 * weather)
                # Shingle overlap shadow at bottom edge & highlight at top edge
                if row_f > 0.82 or col_f < 0.08:
                    col = lerp_col(col, lo_c, 0.70)
                elif row_f < 0.18:
                    col = lerp_col(col, hi_c, 0.45)
                px[x, y] = col
        save_img(img, fname)


# ---------------------------------------------------------------------------
# 3. FURNITURE PROPS (128 x 128, supersampled 256x256 -> 128x128, center at (64, 96))
# ---------------------------------------------------------------------------
def iso_box(draw: ImageDraw.ImageDraw, cx, cy, hw, hh, h, top_c, left_c, right_c, outline=None):
    draw.polygon([(cx, cy - hh - h), (cx + hw, cy - h), (cx, cy + hh - h), (cx - hw, cy - h)], fill=top_c, outline=outline)
    draw.polygon([(cx - hw, cy - h), (cx, cy + hh - h), (cx, cy + hh), (cx - hw, cy)], fill=left_c, outline=outline)
    draw.polygon([(cx + hw, cy - h), (cx, cy + hh - h), (cx, cy + hh), (cx + hw, cy)], fill=right_c, outline=outline)


def add_ground_shadow(base: Image.Image, cx, cy, rx, ry, alpha=110):
    sh = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(sh, "RGBA")
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(10, 15, 28, alpha))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=6))
    return Image.alpha_composite(base, sh)


def make_furniture():
    S = 2
    W, H = 128 * S, 128 * S

    # BED
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    img = add_ground_shadow(img, 128, 198, 92, 44, 120)
    d = ImageDraw.Draw(img, "RGBA")
    # Slim wooden headboard along the back-left edge of the bed
    d.polygon([(46, 152), (128, 111), (128, 78), (46, 119)], fill=(124, 78, 42, 255), outline=(82, 50, 26, 255))
    d.polygon([(46, 119), (128, 78), (136, 82), (54, 123)], fill=(154, 102, 58, 255))
    d.polygon([(54, 123), (136, 82), (136, 115), (54, 156)], fill=(102, 64, 34, 255))
    # Bed frame base
    iso_box(d, 128, 192, 84, 42, 24, (148, 98, 56, 255), (118, 76, 42, 255), (92, 58, 30, 255))
    # White mattress
    iso_box(d, 128, 174, 78, 39, 18, (242, 245, 250, 255), (212, 218, 228, 255), (186, 194, 208, 255))
    # Draped duvet blanket (rich slate-teal with fold highlight)
    iso_box(d, 140, 178, 62, 31, 18, (54, 146, 186, 255), (38, 112, 148, 255), (28, 86, 118, 255))
    # Folded sheet cuff
    iso_box(d, 118, 158, 44, 22, 6, (226, 238, 246, 255), (192, 208, 220, 255), (168, 186, 202, 255))
    # Two plump pillows
    d.ellipse([76, 128, 124, 154], fill=(248, 250, 252, 255), outline=(196, 206, 220, 255), width=2)
    d.ellipse([104, 142, 152, 168], fill=(242, 246, 250, 255), outline=(188, 198, 212, 255), width=2)
    save_img(img.resize((128, 128), Image.Resampling.LANCZOS), "prop_bed.png")

    # FRIDGE (modern brushed steel / cream enamel)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    img = add_ground_shadow(img, 128, 198, 64, 32, 120)
    d = ImageDraw.Draw(img, "RGBA")
    iso_box(d, 128, 192, 52, 26, 128, (238, 242, 248, 255), (208, 216, 228, 255), (176, 188, 202, 255))
    # Specular vertical shine on left face
    d.polygon([(82, 72), (96, 79), (96, 196), (82, 189)], fill=(255, 255, 255, 70))
    # Freezer door seam
    d.line([(128, 116), (180, 90)], fill=(100, 116, 139, 255), width=4)
    # Chrome handles
    d.line([(140, 82), (140, 104)], fill=(71, 85, 105, 255), width=6)
    d.line([(139, 82), (139, 104)], fill=(226, 232, 240, 255), width=2)
    d.line([(140, 124), (140, 160)], fill=(71, 85, 105, 255), width=6)
    d.line([(139, 124), (139, 160)], fill=(226, 232, 240, 255), width=2)
    save_img(img.resize((128, 128), Image.Resampling.LANCZOS), "prop_fridge.png")

    # SOFA (plush 3-cushion fabric sofa)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    img = add_ground_shadow(img, 128, 198, 88, 42, 120)
    d = ImageDraw.Draw(img, "RGBA")
    # Base & wooden legs
    iso_box(d, 128, 190, 76, 38, 26, (158, 76, 62, 255), (128, 58, 46, 255), (102, 44, 36, 255))
    # Cushions
    iso_box(d, 134, 170, 66, 33, 16, (186, 94, 76, 255), (154, 72, 58, 255), (126, 56, 44, 255))
    # Backrest
    iso_box(d, 104, 152, 54, 27, 46, (198, 104, 86, 255), (162, 78, 64, 255), (132, 60, 48, 255))
    # Armrests
    iso_box(d, 74, 174, 22, 11, 32, (192, 98, 80, 255), (152, 72, 58, 255), (122, 54, 42, 255))
    iso_box(d, 176, 174, 22, 11, 32, (192, 98, 80, 255), (152, 72, 58, 255), (122, 54, 42, 255))
    # Accent throw pillow (warm ochre)
    d.ellipse([96, 132, 130, 156], fill=(234, 179, 8, 255), outline=(161, 98, 7, 255), width=2)
    save_img(img.resize((128, 128), Image.Resampling.LANCZOS), "prop_sofa.png")

    # TABLE (polished hardwood dining table + coffee mug)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    img = add_ground_shadow(img, 128, 198, 74, 36, 110)
    d = ImageDraw.Draw(img, "RGBA")
    # Four legs
    for lx, ly in [(76, 158), (176, 158), (126, 184), (126, 134)]:
        d.rectangle([lx - 5, ly, lx + 5, ly + 42], fill=(92, 56, 30, 255))
    # Tabletop
    iso_box(d, 128, 156, 72, 36, 14, (192, 136, 84, 255), (152, 102, 58, 255), (120, 76, 40, 255))
    # Wood plank sheen line
    d.line([(80, 142), (176, 142)], fill=(218, 168, 116, 110), width=3)
    # Little white ceramic mug on table
    d.ellipse([118, 130, 136, 142], fill=(248, 250, 252, 255), outline=(148, 163, 184, 255), width=2)
    save_img(img.resize((128, 128), Image.Resampling.LANCZOS), "prop_table.png")

    # SHOWER (modern porcelain tray + glass panel + chrome fixtures)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    img = add_ground_shadow(img, 128, 198, 76, 38, 100)
    d = ImageDraw.Draw(img, "RGBA")
    iso_box(d, 128, 192, 72, 36, 14, (236, 242, 248, 255), (192, 206, 220, 255), (164, 180, 198, 255))
    # Drain grate
    d.ellipse([118, 174, 138, 184], fill=(100, 116, 139, 255))
    # Translucent glass screen
    d.polygon([(58, 178), (128, 142), (128, 56), (58, 92)], fill=(147, 197, 253, 85), outline=(224, 242, 254, 190))
    # Chrome pipe & showerhead
    d.line([(112, 164), (112, 64)], fill=(148, 163, 184, 255), width=7)
    d.line([(110, 164), (110, 64)], fill=(241, 245, 249, 255), width=2)
    d.line([(112, 64), (134, 72)], fill=(148, 163, 184, 255), width=6)
    d.ellipse([126, 68, 146, 80], fill=(203, 213, 225, 255), outline=(100, 116, 139, 255), width=2)
    save_img(img.resize((128, 128), Image.Resampling.LANCZOS), "prop_shower.png")


# ---------------------------------------------------------------------------
# 4. ARTICULATED HUMAN CHARACTERS & 8-FRAME WALK CYCLE SHEET
#    Cell size: 96 x 128 (2x HiDPI, supersampled at 192 x 256 -> 96 x 128)
#    Sheet: player_walk_sheet.png = 9 cols (0=idle, 1..8=walk) x 4 rows (NE, SE, SW, NW)
# ---------------------------------------------------------------------------
def draw_capsule(d: ImageDraw.ImageDraw, p0, p1, radius: float, fill, highlight=None):
    """Draws a smooth articulated limb segment with rounded joints."""
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    length = math.hypot(dx, dy) or 1.0
    nx, ny = -dy / length * radius, dx / length * radius

    d.polygon(
        [(x0 + nx, y0 + ny), (x1 + nx, y1 + ny), (x1 - nx, y1 - ny), (x0 - nx, y0 - ny)],
        fill=fill,
    )
    d.ellipse([x0 - radius, y0 - radius, x0 + radius, y0 + radius], fill=fill)
    d.ellipse([x1 - radius, y1 - radius, x1 + radius, y1 + radius], fill=fill)
    if highlight is not None:
        hx0, hy0 = x0 + nx * 0.35, y0 + ny * 0.35
        hx1, hy1 = x1 + nx * 0.35, y1 + ny * 0.35
        d.line([(hx0, hy0), (hx1, hy1)], fill=highlight, width=max(2, int(radius * 0.35)))


def draw_human_frame(direction: str, hostile: bool, phase: float | None = None) -> Image.Image:
    """
    Renders a single 96x128 HiDPI character frame.
    phase=None -> natural standing idle pose.
    phase in [0, 2*pi) -> biomechanical 8-frame walk cycle with contra-lateral arm/leg swing.
    """
    S = 2
    W, H = 96 * S, 128 * S  # 192 x 256, feet baseline at y=222
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    if hostile:
        jacket_main = (127, 29, 29, 255)
        jacket_dark = (84, 18, 22, 255)
        jacket_hi = (165, 42, 42, 255)
        pants_main = (30, 41, 59, 255)
        pants_dark = (15, 23, 42, 255)
        pants_hi = (51, 65, 85, 160)
        skin = (226, 186, 152, 255)
        skin_sh = (188, 146, 114, 255)
        hair = (24, 24, 30, 255)
    else:
        jacket_main = (196, 62, 74, 255)
        jacket_dark = (146, 40, 52, 255)
        jacket_hi = (228, 92, 102, 255)
        pants_main = (46, 76, 124, 255)
        pants_dark = (30, 52, 88, 255)
        pants_hi = (78, 114, 168, 150)
        skin = (242, 198, 160, 255)
        skin_sh = (206, 158, 122, 255)
        hair = (64, 42, 28, 255)

    shirt_inner = (241, 245, 249, 255)
    shoe_col = (38, 44, 54, 255)
    shoe_sole = (203, 213, 225, 255)

    facing_front = direction in ("se", "sw")
    facing_right = direction in ("se", "ne")
    flip = 1 if facing_right else -1  # +1 walks right on screen, -1 walks left

    # Biomechanical gait parameters
    if phase is None:
        l_swing = 0.0
        r_swing = 0.0
        l_knee_bend = 0.0
        r_knee_bend = 0.0
        bob = 0.0
        stride_spread = 0.0
    else:
        # Left leg phase = phase, right leg phase = phase + pi
        l_swing = math.sin(phase)
        r_swing = -l_swing
        # Knee bends smoothly during forward recovery swing (cos > 0)
        l_knee_bend = max(0.0, math.cos(phase)) * 0.72
        r_knee_bend = max(0.0, math.cos(phase + math.pi)) * 0.72
        # Realistic double-frequency hip bob: lowest on contact, highest on passing
        bob = -abs(math.sin(phase)) * 4.5
        stride_spread = abs(l_swing)

    # Dynamic ground shadow widens slightly at full stride
    img = add_ground_shadow(img, 96, 224, 34 + stride_spread * 6, 15, 130)
    d = ImageDraw.Draw(img, "RGBA")

    hip_y = 152.0 + bob
    sh_y = 102.0 + bob
    thigh_len = 34.0
    shin_len = 32.0
    uarm_len = 26.0
    farm_len = 24.0

    def compute_leg(hip_x: float, swing: float, knee_bend: float):
        # Forward stride angle along walk direction (flip)
        hip_ang = swing * 0.48 * flip
        knee_x = hip_x + math.sin(hip_ang) * thigh_len
        knee_y = hip_y + math.cos(hip_ang) * thigh_len
        # Shin bends backward relative to forward walk direction
        shin_ang = hip_ang - knee_bend * 0.95 * flip
        ankle_x = knee_x + math.sin(shin_ang) * shin_len
        ankle_y = knee_y + math.cos(shin_ang) * shin_len
        return (hip_x, hip_y), (knee_x, knee_y), (ankle_x, ankle_y)

    def compute_arm(sh_x: float, swing: float):
        # Contra-lateral arm swing with natural forward elbow bend
        sh_ang = swing * 0.52 * flip
        elbow_x = sh_x + math.sin(sh_ang) * uarm_len
        elbow_y = sh_y + math.cos(sh_ang) * uarm_len
        elbow_bend = (0.24 + max(0.0, swing) * 0.34) * flip
        fore_ang = sh_ang + elbow_bend
        wrist_x = elbow_x + math.sin(fore_ang) * farm_len
        wrist_y = elbow_y + math.cos(fore_ang) * farm_len
        return (sh_x, sh_y), (elbow_x, elbow_y), (wrist_x, wrist_y)

    def draw_shoe(ankle, col):
        ax, ay = ankle
        d.rounded_rectangle([ax - 10, ay - 4, ax + 12 + 3 * flip, ay + 9], radius=5, fill=col)
        d.line([ax - 8, ay + 7, ax + 10 + 3 * flip, ay + 7], fill=shoe_sole, width=3)

    # Back-side limbs (drawn behind torso)
    back_hip_x = 96.0 - 9.0 * flip
    front_hip_x = 96.0 + 9.0 * flip
    back_sh_x = 96.0 - 21.0 * flip
    front_sh_x = 96.0 + 21.0 * flip

    # Back leg (left leg when facing right, right leg when facing left)
    b_hip, b_knee, b_ankle = compute_leg(back_hip_x, l_swing, l_knee_bend)
    draw_capsule(d, b_hip, b_knee, 8.5, pants_dark)
    draw_capsule(d, b_knee, b_ankle, 7.5, pants_dark)
    draw_shoe(b_ankle, (28, 34, 44, 255))

    # Back arm swings opposite to back leg -> r_swing
    ba_sh, ba_el, ba_wr = compute_arm(back_sh_x, r_swing)
    draw_capsule(d, ba_sh, ba_el, 7.5, jacket_dark)
    draw_capsule(d, ba_el, ba_wr, 6.5, jacket_dark)
    d.ellipse([ba_wr[0] - 6, ba_wr[1] - 6, ba_wr[0] + 6, ba_wr[1] + 6], fill=skin_sh)

    # Front leg
    f_hip, f_knee, f_ankle = compute_leg(front_hip_x, r_swing, r_knee_bend)
    draw_capsule(d, f_hip, f_knee, 9.0, pants_main, pants_hi)
    draw_capsule(d, f_knee, f_ankle, 7.8, pants_main, pants_hi)
    draw_shoe(f_ankle, shoe_col)

    # Belt
    d.rounded_rectangle([74, hip_y - 6, 118, hip_y + 4], radius=4, fill=(48, 34, 24, 255))
    d.rectangle([92, hip_y - 5, 100, hip_y + 3], fill=(218, 180, 68, 255))

    # --- TORSO / JACKET ---
    torso_top = 96.0 + bob
    torso_bot = hip_y - 2.0
    d.polygon(
        [(69, torso_top + 2), (123, torso_top + 2), (118, torso_bot), (74, torso_bot)],
        fill=jacket_main,
        outline=jacket_dark,
    )
    d.polygon([(71, torso_top), (121, torso_top), (118, torso_top + 12), (74, torso_top + 12)], fill=jacket_hi)
    if facing_front:
        d.polygon([(88, torso_top), (104, torso_top), (98, torso_top + 32), (94, torso_top + 32)], fill=shirt_inner)
        d.line([(96, torso_top + 30), (96, torso_bot - 2)], fill=jacket_dark, width=3)
    else:
        d.line([(96, torso_top + 6), (96, torso_bot - 2)], fill=jacket_dark, width=3)

    # Front arm swings opposite to front leg -> l_swing
    fa_sh, fa_el, fa_wr = compute_arm(front_sh_x, l_swing)
    draw_capsule(d, fa_sh, fa_el, 8.5, jacket_main, jacket_hi)
    draw_capsule(d, fa_el, fa_wr, 7.2, jacket_main, jacket_hi)
    d.ellipse([fa_wr[0] - 7, fa_wr[1] - 7, fa_wr[0] + 7, fa_wr[1] + 7], fill=skin, outline=skin_sh, width=2)

    # --- NECK & HEAD ---
    head_y = bob
    d.rounded_rectangle([88, 82 + head_y, 104, 100 + head_y], radius=4, fill=skin_sh)
    d.ellipse([72, 42 + head_y, 120, 92 + head_y], fill=skin, outline=skin_sh, width=2)
    ex = 96 - 23 * flip
    d.ellipse([ex - 5, 62 + head_y, ex + 5, 76 + head_y], fill=skin_sh)

    if hostile:
        d.pieslice([66, 34 + head_y, 126, 98 + head_y], 165, 375, fill=jacket_dark, outline=(15, 23, 42, 255), width=2)
        d.ellipse([76, 52 + head_y, 116, 86 + head_y], fill=(24, 24, 34, 220))
        if facing_front:
            eye_off = 5 * flip
            d.ellipse([86 + eye_off, 64 + head_y, 92 + eye_off, 70 + head_y], fill=(248, 113, 113, 255))
            d.ellipse([102 + eye_off, 64 + head_y, 108 + eye_off, 70 + head_y], fill=(248, 113, 113, 255))
    else:
        if facing_front:
            d.pieslice([69, 35 + head_y, 123, 86 + head_y], 185, 355, fill=hair)
            d.ellipse([72, 38 + head_y, 118, 56 + head_y], fill=hair)
            tx = 96 - 21 * flip
            d.ellipse([tx - 6, 48 + head_y, tx + 6, 66 + head_y], fill=hair)
            d.arc([78, 41 + head_y, 114, 60 + head_y], 200, 330, fill=(116, 82, 56, 220), width=4)
            eo = 5 * flip
            d.ellipse([83 + eo, 64 + head_y, 89 + eo, 71 + head_y], fill=(22, 28, 42, 255))
            d.ellipse([100 + eo, 64 + head_y, 106 + eo, 71 + head_y], fill=(22, 28, 42, 255))
            d.point((85 + eo, 66 + head_y), fill=(255, 255, 255, 255))
            d.point((102 + eo, 66 + head_y), fill=(255, 255, 255, 255))
            d.line([(81 + eo, 60 + head_y), (90 + eo, 59 + head_y)], fill=hair, width=2)
            d.line([(99 + eo, 59 + head_y), (108 + eo, 60 + head_y)], fill=hair, width=2)
            d.line([(93 + eo, 78 + head_y), (99 + eo, 78 + head_y)], fill=(176, 118, 96, 220), width=2)
        else:
            d.ellipse([70, 38 + head_y, 122, 86 + head_y], fill=hair)
            d.arc([78, 44 + head_y, 114, 68 + head_y], 200, 330, fill=(116, 82, 56, 200), width=4)

    return img.resize((96, 128), Image.Resampling.LANCZOS)


def make_actors():
    directions = ("ne", "se", "sw", "nw")
    walk_frames = 8
    cell_w, cell_h = 96, 128
    # Sprite sheet: 9 columns (col 0 = idle, cols 1..8 = walk cycle) x 4 rows (NE, SE, SW, NW)
    sheet = Image.new("RGBA", (cell_w * (walk_frames + 1), cell_h * len(directions)), (0, 0, 0, 0))

    for row_idx, direction in enumerate(directions):
        idle_img = draw_human_frame(direction, hostile=False, phase=None)
        save_img(idle_img, f"player_{direction}.png")
        sheet.paste(idle_img, (0, row_idx * cell_h))

        for f in range(walk_frames):
            phase = (2.0 * math.pi * f) / walk_frames
            frame_img = draw_human_frame(direction, hostile=False, phase=phase)
            sheet.paste(frame_img, ((f + 1) * cell_w, row_idx * cell_h))

    save_img(sheet, "player_walk_sheet.png")
    save_img(draw_human_frame("se", hostile=True, phase=None), "npc_hostile.png")


if __name__ == "__main__":
    make_floors()
    make_walls_and_roofs()
    make_furniture()
    make_actors()
    print(f"Generated HiDPI semi-realistic sprites + walk sheet in {OUT_DIR}")
