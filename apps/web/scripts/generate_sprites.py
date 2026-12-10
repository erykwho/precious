#!/usr/bin/env python3
"""
Deterministic starter pixel-art sprite generator for Precious (64x32 isometric 2:1).
Outputs crisp RGBA PNGs to apps/web/public/assets/sprites/ that can be freely
edited or replaced in Aseprite without changing any engine code.
"""
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "sprites")


class Canvas:
    def __init__(self, w: int, h: int):
        self.w = w
        self.h = h
        self.buf = bytearray(w * h * 4)

    def px(self, x: int, y: int, rgba):
        if 0 <= x < self.w and 0 <= y < self.h:
            i = (y * self.w + x) * 4
            a = rgba[3]
            if a == 255:
                self.buf[i : i + 4] = bytes(rgba)
            elif a > 0:
                da = self.buf[i + 3]
                inv = 255 - a
                r = (rgba[0] * a + self.buf[i] * inv) // 255
                g = (rgba[1] * a + self.buf[i + 1] * inv) // 255
                b = (rgba[2] * a + self.buf[i + 2] * inv) // 255
                na = min(255, a + (da * inv) // 255)
                self.buf[i : i + 4] = bytes((r, g, b, na))

    def rect(self, x0, y0, w, h, rgba):
        for y in range(int(y0), int(y0 + h)):
            for x in range(int(x0), int(x0 + w)):
                self.px(x, y, rgba)

    def poly(self, pts, rgba):
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        min_x = max(0, int(min(xs)))
        max_x = min(self.w - 1, int(max(xs)))
        min_y = max(0, int(min(ys)))
        max_y = min(self.h - 1, int(max(ys)))
        n = len(pts)
        for y in range(min_y, max_y + 1):
            py = y + 0.5
            for x in range(min_x, max_x + 1):
                px = x + 0.5
                inside = False
                j = n - 1
                for i in range(n):
                    xi, yi = pts[i]
                    xj, yj = pts[j]
                    if ((yi > py) != (yj > py)) and (
                        px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi
                    ):
                        inside = not inside
                    j = i
                if inside:
                    self.px(x, y, rgba)

    def save(self, filename: str):
        path = os.path.join(OUT_DIR, filename)
        os.makedirs(os.path.dirname(path), exist_ok=True)

        def chunk(ctype, data):
            c = ctype + data
            return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

        raw = bytearray()
        stride = self.w * 4
        for y in range(self.h):
            raw.append(0)
            raw.extend(self.buf[y * stride : (y + 1) * stride])
        ihdr = struct.pack(">IIBBBBB", self.w, self.h, 8, 6, 0, 0, 0)
        png = (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
            + chunk(b"IEND", b"")
        )
        with open(path, "wb") as f:
            f.write(png)


def iso_diamond(cx, cy, hw=32, hh=16):
    return [(cx, cy - hh), (cx + hw, cy), (cx, cy + hh), (cx - hw, cy)]


def in_diamond(x, y, cx=32, cy=16, hw=32, hh=16):
    return abs(x - cx) / hw + abs(y - cy) / hh <= 1.0


def make_floors():
    # Grass
    c = Canvas(64, 32)
    c.poly(iso_diamond(32, 16), (62, 118, 76, 255))
    for y in range(32):
        for x in range(64):
            if in_diamond(x + 0.5, y + 0.5):
                h = (x * 73 + y * 139) % 29
                if h == 0:
                    c.px(x, y, (82, 146, 94, 255))
                elif h == 7:
                    c.px(x, y, (49, 96, 61, 255))
    c.save("floor_grass.png")

    # Park
    c = Canvas(64, 32)
    c.poly(iso_diamond(32, 16), (48, 128, 86, 255))
    for y in range(32):
        for x in range(64):
            if in_diamond(x + 0.5, y + 0.5):
                h = (x * 59 + y * 101) % 23
                if h == 0:
                    c.px(x, y, (72, 164, 110, 255))
                elif h == 5:
                    c.px(x, y, (38, 102, 68, 255))
    c.save("floor_park.png")

    # Sidewalk
    c = Canvas(64, 32)
    c.poly(iso_diamond(32, 16), (154, 166, 182, 255))
    for y in range(32):
        for x in range(64):
            if in_diamond(x + 0.5, y + 0.5):
                u = (x - 32) / 32.0 + (y - 16) / 16.0
                v = (y - 16) / 16.0 - (x - 32) / 32.0
                if abs(u) < 0.06 or abs(v) < 0.06:
                    c.px(x, y, (124, 136, 152, 255))
                elif (x * 17 + y * 31) % 19 == 0:
                    c.px(x, y, (168, 179, 194, 255))
    c.save("floor_sidewalk.png")

    # Road
    c = Canvas(64, 32)
    c.poly(iso_diamond(32, 16), (52, 64, 82, 255))
    for y in range(32):
        for x in range(64):
            if in_diamond(x + 0.5, y + 0.5):
                h = (x * 41 + y * 83) % 17
                if h == 0:
                    c.px(x, y, (64, 78, 98, 255))
                elif h == 4:
                    c.px(x, y, (42, 52, 68, 255))
    c.save("floor_road.png")

    # Wood floor (Bedroom & Living Room)
    c = Canvas(64, 32)
    c.poly(iso_diamond(32, 16), (156, 108, 68, 255))
    for y in range(32):
        for x in range(64):
            if in_diamond(x + 0.5, y + 0.5):
                u = (x - 32) / 32.0 + (y - 16) / 16.0
                v = (y - 16) / 16.0 - (x - 32) / 32.0
                plank = int((u + 2.0) * 4.0)
                if abs(((u + 2.0) * 4.0) % 1.0) < 0.12:
                    c.px(x, y, (112, 74, 44, 255))
                elif plank % 2 == 0:
                    c.px(x, y, (168, 118, 76, 255))
                elif (int((v + 2.0) * 3.0) + plank) % 4 == 0 and abs(((v + 2.0) * 3.0) % 1.0) < 0.1:
                    c.px(x, y, (120, 80, 48, 255))
    c.save("floor_wood.png")

    # Ceramic tile (Kitchen & Bathroom)
    c = Canvas(64, 32)
    c.poly(iso_diamond(32, 16), (214, 222, 232, 255))
    for y in range(32):
        for x in range(64):
            if in_diamond(x + 0.5, y + 0.5):
                u = (x - 32) / 32.0 + (y - 16) / 16.0
                v = (y - 16) / 16.0 - (x - 32) / 32.0
                gu = abs(((u + 2.0) * 2.0) % 1.0)
                gv = abs(((v + 2.0) * 2.0) % 1.0)
                if gu < 0.08 or gv < 0.08:
                    c.px(x, y, (172, 184, 198, 255))
                elif (int((u + 2.0) * 2.0) + int((v + 2.0) * 2.0)) % 2 == 0:
                    c.px(x, y, (226, 232, 240, 255))
    c.save("floor_tile.png")


def draw_wall_segment(side: str, height: int, mode: str, filename: str):
    """
    64x96 sprite, tile center at (32, 80).
    side='n' -> North edge: (32, 64) to (64, 80)
    side='w' -> West edge:  (0, 80) to (32, 64)
    mode: 'wall' | 'cut' | 'window' | 'door_closed' | 'door_open'
    """
    c = Canvas(64, 96)
    base_col = (212, 200, 180, 255) if side == "w" else (182, 170, 152, 255)
    trim_col = (132, 118, 102, 255)
    top_col = (232, 224, 210, 255)
    dark_col = (74, 62, 52, 255)

    if side == "n":
        x0, y0 = 32, 64
        x1, y1 = 64, 80
    else:
        x0, y0 = 0, 80
        x1, y1 = 32, 64

    def edge_pt(t, h_offset):
        x = x0 + (x1 - x0) * t
        y = y0 + (y1 - y0) * t - h_offset
        return (x, y)

    if mode == "door_open":
        # Left jamb, right jamb, and top lintel
        c.poly([edge_pt(0.0, 0), edge_pt(0.18, 0), edge_pt(0.18, height), edge_pt(0.0, height)], base_col)
        c.poly([edge_pt(0.82, 0), edge_pt(1.0, 0), edge_pt(1.0, height), edge_pt(0.82, height)], base_col)
        c.poly([edge_pt(0.0, height - 10), edge_pt(1.0, height - 10), edge_pt(1.0, height), edge_pt(0.0, height)], base_col)
        # Wooden doorframe trim
        c.poly([edge_pt(0.16, 0), edge_pt(0.22, 0), edge_pt(0.22, height - 8), edge_pt(0.16, height - 8)], dark_col)
        c.poly([edge_pt(0.78, 0), edge_pt(0.84, 0), edge_pt(0.84, height - 8), edge_pt(0.78, height - 8)], dark_col)
        c.poly([edge_pt(0.16, height - 11), edge_pt(0.84, height - 11), edge_pt(0.84, height - 8), edge_pt(0.16, height - 8)], dark_col)
    else:
        # Full or cutaway solid wall body
        c.poly([edge_pt(0.0, 0), edge_pt(1.0, 0), edge_pt(1.0, height), edge_pt(0.0, height)], base_col)
        # Baseboard trim
        c.poly([edge_pt(0.0, 0), edge_pt(1.0, 0), edge_pt(1.0, 4), edge_pt(0.0, 4)], trim_col)

        if mode == "window":
            # Frame + cyan glass pane
            c.poly([edge_pt(0.2, 16), edge_pt(0.8, 16), edge_pt(0.8, 38), edge_pt(0.2, 38)], dark_col)
            c.poly([edge_pt(0.25, 18), edge_pt(0.75, 18), edge_pt(0.75, 36), edge_pt(0.25, 36)], (118, 206, 242, 235))
            # Glass highlight & mullion
            c.poly([edge_pt(0.28, 30), edge_pt(0.45, 30), edge_pt(0.45, 34), edge_pt(0.28, 34)], (210, 244, 255, 255))
            c.poly([edge_pt(0.48, 18), edge_pt(0.52, 18), edge_pt(0.52, 36), edge_pt(0.48, 36)], dark_col)

        elif mode == "door_closed":
            # Wooden door leaf + frame + brass handle
            c.poly([edge_pt(0.18, 0), edge_pt(0.82, 0), edge_pt(0.82, height - 8), edge_pt(0.18, height - 8)], dark_col)
            door_col = (138, 86, 48, 255) if side == "w" else (118, 72, 40, 255)
            c.poly([edge_pt(0.23, 0), edge_pt(0.77, 0), edge_pt(0.77, height - 11), edge_pt(0.23, height - 11)], door_col)
            # Brass doorknob
            kx, ky = edge_pt(0.68, 18)
            c.rect(kx - 1, ky - 1, 3, 3, (250, 204, 21, 255))

    # Top cap highlight
    c.poly([edge_pt(0.0, height - 2), edge_pt(1.0, height - 2), edge_pt(1.0, height + 1), edge_pt(0.0, height + 1)], top_col)
    c.save(filename)


def make_walls_and_roof():
    for side in ("n", "w"):
        draw_wall_segment(side, 48, "wall", f"wall_{side}.png")
        draw_wall_segment(side, 12, "cut", f"wall_cut_{side}.png")
        draw_wall_segment(side, 48, "window", f"window_{side}.png")
        draw_wall_segment(side, 48, "door_closed", f"door_closed_{side}.png")
        draw_wall_segment(side, 48, "door_open", f"door_open_{side}.png")

    # Roof tiles (64x48, center at (32, 32))
    roof_variants = [
        ("roof_terracotta.png", (154, 68, 52, 255), (176, 82, 62, 255), (132, 56, 42, 255)),
        ("roof_slate.png", (71, 85, 105, 255), (90, 108, 132, 255), (54, 66, 84, 255)),
        ("roof_brick.png", (112, 66, 52, 255), (132, 80, 64, 255), (92, 52, 40, 255)),
    ]
    for filename, base_r, hi_r, lo_r in roof_variants:
        c = Canvas(64, 48)
        c.poly(iso_diamond(32, 24, 33, 17), base_r)
        for y in range(48):
            for x in range(64):
                if in_diamond(x + 0.5, y + 0.5, 32, 24, 32, 16):
                    row = int((y + (x - 32) * 0.5) // 4)
                    if row % 2 == 0:
                        c.px(x, y, hi_r)
                    if (x + y) % 11 == 0:
                        c.px(x, y, lo_r)
        c.save(filename)


def draw_iso_box(c: Canvas, cx, cy, hw, hh, h, top_col, left_col, right_col):
    c.poly([(cx, cy - hh - h), (cx + hw, cy - h), (cx, cy + hh - h), (cx - hw, cy - h)], top_col)
    c.poly([(cx - hw, cy - h), (cx, cy + hh - h), (cx, cy + hh), (cx - hw, cy)], left_col)
    c.poly([(cx + hw, cy - h), (cx, cy + hh - h), (cx, cy + hh), (cx + hw, cy)], right_col)


def make_furniture():
    # Bed (64x64, tile center at (32, 48))
    c = Canvas(64, 64)
    # Wooden frame
    draw_iso_box(c, 32, 46, 22, 11, 8, (148, 98, 56, 255), (120, 76, 42, 255), (96, 60, 32, 255))
    # Blanket (sky/teal)
    draw_iso_box(c, 32, 42, 20, 10, 5, (56, 168, 218, 255), (36, 132, 182, 255), (28, 106, 148, 255))
    # Pillow (white)
    draw_iso_box(c, 24, 36, 8, 4, 4, (248, 250, 252, 255), (218, 226, 236, 255), (192, 202, 216, 255))
    c.save("prop_bed.png")

    # Fridge (tall silver/white appliance)
    c = Canvas(64, 64)
    draw_iso_box(c, 32, 48, 14, 7, 32, (236, 242, 248, 255), (206, 216, 228, 255), (176, 188, 204, 255))
    # Freezer seam & handle
    c.rect(34, 28, 10, 2, (120, 134, 152, 255))
    c.rect(36, 21, 2, 5, (96, 110, 128, 255))
    c.rect(36, 33, 2, 7, (96, 110, 128, 255))
    c.save("prop_fridge.png")

    # Sofa (warm burgundy/brown)
    c = Canvas(64, 64)
    draw_iso_box(c, 32, 48, 20, 10, 10, (186, 92, 74, 255), (154, 70, 56, 255), (126, 54, 42, 255))
    # Backrest
    draw_iso_box(c, 26, 40, 14, 7, 12, (202, 104, 84, 255), (168, 78, 62, 255), (138, 60, 48, 255))
    c.save("prop_sofa.png")

    # Table (wooden)
    c = Canvas(64, 64)
    # Legs
    c.rect(20, 40, 3, 10, (96, 60, 34, 255))
    c.rect(41, 40, 3, 10, (96, 60, 34, 255))
    c.rect(31, 46, 3, 10, (82, 50, 28, 255))
    # Tabletop
    draw_iso_box(c, 32, 38, 18, 9, 4, (188, 132, 82, 255), (152, 102, 58, 255), (124, 80, 44, 255))
    c.save("prop_table.png")

    # Shower stall
    c = Canvas(64, 64)
    draw_iso_box(c, 32, 48, 18, 9, 4, (226, 236, 246, 255), (186, 202, 218, 255), (158, 176, 196, 255))
    # Chrome pipe & showerhead
    c.rect(28, 16, 2, 26, (148, 163, 184, 255))
    c.rect(28, 15, 7, 3, (203, 213, 225, 255))
    c.rect(32, 19, 4, 2, (56, 189, 248, 220))
    c.save("prop_shower.png")


def make_actors():
    # 4-directional player (48x64, feet at (24, 56))
    for direction in ("ne", "se", "sw", "nw"):
        c = Canvas(48, 64)
        # Shadow
        c.poly(iso_diamond(24, 56, 11, 5), (2, 6, 23, 110))
        # Legs (jeans)
        c.rect(19, 44, 4, 11, (37, 99, 235, 255))
        c.rect(25, 44, 4, 11, (29, 78, 216, 255))
        # Shoes
        c.rect(18, 53, 5, 3, (30, 41, 59, 255))
        c.rect(25, 53, 5, 3, (30, 41, 59, 255))
        # Torso (coral/red jacket)
        c.rect(16, 28, 16, 17, (225, 65, 92, 255))
        c.rect(16, 28, 16, 2, (244, 114, 134, 255))
        # Head
        c.rect(18, 14, 12, 13, (253, 224, 174, 255))
        # Hair
        c.rect(17, 12, 14, 5, (58, 38, 28, 255))
        if direction in ("se", "sw"):
            # Facing camera: draw eyes
            ex = 22 if direction == "se" else 20
            c.rect(ex, 20, 2, 2, (15, 23, 42, 255))
            c.rect(ex + 5, 20, 2, 2, (15, 23, 42, 255))
        else:
            # Facing away: hair covers back of head
            c.rect(18, 15, 12, 7, (58, 38, 28, 255))
        c.save(f"player_{direction}.png")

    # Hostile NPC (48x64)
    c = Canvas(48, 64)
    c.poly(iso_diamond(24, 56, 12, 6), (2, 6, 23, 130))
    c.rect(19, 44, 4, 11, (30, 41, 59, 255))
    c.rect(25, 44, 4, 11, (15, 23, 42, 255))
    c.rect(15, 27, 18, 18, (153, 27, 27, 255))
    c.rect(17, 13, 14, 14, (30, 41, 59, 255))
    c.rect(20, 19, 2, 2, (248, 113, 113, 255))
    c.rect(26, 19, 2, 2, (248, 113, 113, 255))
    c.save("npc_hostile.png")


if __name__ == "__main__":
    make_floors()
    make_walls_and_roof()
    make_furniture()
    make_actors()
    print(f"Generated starter pixel-art sprites in {OUT_DIR}")
