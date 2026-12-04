"""Generate docs/images/tree.{en,zh}.svg: Yggdrasill as a mythic world tree."""
import math
import random
import sys
from html import escape

W, H = 880, 696
SERIF = "'Trajan Pro', Cinzel, Georgia, 'Times New Roman', serif"

L = {
    "en": dict(task_sub="worker agent", root_title="COORDINATOR", root_sub="the main agent · the root",
               motto=["In Norse myth, the world tree Yggdrasill holds the nine worlds in its branches.",
                      "Here, the coordinator is the root, and every worker agent is a branch carrying its own Task."]),
    "zh": dict(task_sub="子 Agent", root_title="COORDINATOR", root_sub="主 Agent · 树根",
               motto=["北欧神话中，世界之树 Yggdrasill 用枝干撑起九个世界。",
                      "在这里，主 Agent 是树根，每个子 Agent 是一根枝桠，各自撑起一个 Task。"]),
}

ORBS = [  # (cx, cy, colour light, colour mid, colour dark, banner above?)
    (120, 335, "#d9fbff", "#4fd1e8", "#0b5f78", True),
    (205, 455, "#f3e4ff", "#b07cf0", "#4b237f", False),
    (760, 335, "#fff1d6", "#f59e3b", "#8a2c0b", True),
    (675, 455, "#e6ffe9", "#5fd47a", "#145c2a", False),
]
ROOT = (440, 536)


def banner(cx, y, w, title, sub, size=14):
    x = cx - w / 2
    h = 36
    d = f"M{x},{y} h{w} l-11,{h/2} l11,{h/2} h{-w} l11,{-h/2} z"
    return (f'<path d="{d}" fill="url(#gold)" stroke="#6b3d16" stroke-width="1.2"/>'
            f'<path d="M{x+14},{y+3.5} h{w-28}" stroke="#fff3c4" stroke-opacity="0.6" stroke-width="1"/>'
            f'<text x="{cx}" y="{y+17}" text-anchor="middle" font-family="{SERIF}" font-size="{size}" '
            f'font-weight="700" letter-spacing="2" fill="#3b1f0b">{escape(title)}</text>'
            f'<text x="{cx}" y="{y+29.5}" text-anchor="middle" font-size="9.5" letter-spacing="0.6" '
            f'fill="#5a3412">{escape(sub)}</text>')


def build(c):
    rnd = random.Random(7)
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
         "font-family=\"-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif\">"]
    o.append("<defs>")
    o.append(f'<clipPath id="card"><rect x="0" y="0" width="{W}" height="{H}" rx="14"/></clipPath>')
    o.append('<radialGradient id="sky" cx="50%" cy="45%" r="75%">'
             '<stop offset="0" stop-color="#3a2c72"/><stop offset="0.55" stop-color="#1c1746"/>'
             '<stop offset="1" stop-color="#0a0a1f"/></radialGradient>')
    o.append('<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">'
             '<stop offset="0" stop-color="#f7dc8a"/><stop offset="0.5" stop-color="#e2b75a"/>'
             '<stop offset="1" stop-color="#b9842f"/></linearGradient>')
    o.append('<linearGradient id="bark" x1="0" y1="0" x2="1" y2="0">'
             '<stop offset="0" stop-color="#3e2413"/><stop offset="0.45" stop-color="#8a5630"/>'
             '<stop offset="0.7" stop-color="#a86d3d"/><stop offset="1" stop-color="#4a2a15"/></linearGradient>')
    o.append('<linearGradient id="rock" x1="0" y1="0" x2="0" y2="1">'
             '<stop offset="0" stop-color="#6d7a52"/><stop offset="0.25" stop-color="#4a4b45"/>'
             '<stop offset="1" stop-color="#1d1b2c"/></linearGradient>')
    o.append('<radialGradient id="halo"><stop offset="0" stop-color="#ffd76a" stop-opacity="0.55"/>'
             '<stop offset="1" stop-color="#ffd76a" stop-opacity="0"/></radialGradient>')
    o.append('<filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>')
    o.append('<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2"/></filter>')
    for i, (_, _, li, mid, dk, _) in enumerate(ORBS):
        o.append(f'<radialGradient id="orb{i}" cx="38%" cy="34%" r="70%"><stop offset="0" stop-color="{li}"/>'
                 f'<stop offset="0.55" stop-color="{mid}"/><stop offset="1" stop-color="{dk}"/></radialGradient>')
    o.append('<radialGradient id="orbR" cx="40%" cy="36%" r="70%"><stop offset="0" stop-color="#fffbe8"/>'
             '<stop offset="0.5" stop-color="#ffd463"/><stop offset="1" stop-color="#a8650c"/></radialGradient>')
    o.append("</defs>")

    o.append('<g clip-path="url(#card)">')
    o.append(f'<rect width="{W}" height="{H}" fill="url(#sky)"/>')
    # nebula
    for cx, cy, rx, ry, col, op in ((200, 160, 220, 90, "#7b4bd6", 0.28), (690, 420, 240, 100, "#3d5bd6", 0.22),
                                    (560, 120, 160, 70, "#c04bb0", 0.16), (180, 500, 200, 80, "#4b3bb0", 0.2)):
        o.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{col}" opacity="{op}" filter="url(#blur)"/>')
    # stars
    for _ in range(120):
        x, y = rnd.uniform(6, W - 6), rnd.uniform(6, H - 6)
        r = rnd.choice((0.5, 0.7, 0.9, 1.1, 1.5))
        o.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="#ffffff" opacity="{rnd.uniform(0.35, 0.95):.2f}"/>')
    for x, y in ((70, 110), (812, 96), (604, 560), (300, 586), (842, 520), (36, 420)):
        o.append(f'<path d="M{x},{y-6} L{x+1.2},{y-1.2} L{x+6},{y} L{x+1.2},{y+1.2} L{x},{y+6} '
                 f'L{x-1.2},{y+1.2} L{x-6},{y} L{x-1.2},{y-1.2} Z" fill="#fff6d8" opacity="0.9"/>')

    o.append('<g transform="translate(0,56)">')
    # canopy halo
    o.append('<ellipse cx="440" cy="205" rx="300" ry="150" fill="url(#halo)"/>')

    # branches out to the task orbs
    o.append('<g fill="none" stroke="#5c361b" stroke-linecap="round">')
    branch_paths = []
    for cx, cy, *_ in ORBS:
        left = cx < 440
        sx = 428 if left else 452
        sy = 340 if cy < 400 else 410
        mx = (sx + cx) / 2
        d = f"M{sx},{sy} C{mx + (20 if left else -20)},{sy - 30} {cx + (60 if left else -60)},{cy - 70} {cx},{cy - 34}"
        branch_paths.append(d)
        o.append(f'<path d="{d}" stroke-width="9"/>')
        o.append(f'<path d="{d}" stroke="#a5703f" stroke-width="2.5" stroke-opacity="0.6"/>')
        # a curling vine around the orb
        s = 1 if left else -1
        o.append(f'<path d="M{cx - s*30},{cy - 18} C{cx - s*48},{cy + 4} {cx - s*40},{cy + 34} {cx - s*14},{cy + 38}" '
                 f'stroke-width="3" stroke="#6d4322"/>')
    o.append("</g>")

    # trunk
    o.append('<path d="M396,486 C418,440 402,392 418,340 C430,300 424,268 430,236 L452,236 '
             'C458,268 452,302 466,342 C482,394 462,440 486,486 Z" fill="url(#bark)"/>')
    o.append('<g fill="none" stroke="#2e1a0d" stroke-width="1.6" stroke-opacity="0.7" stroke-linecap="round">'
             '<path d="M428,470 C438,430 424,392 440,350 C450,320 438,290 444,250"/>'
             '<path d="M452,476 C446,440 462,400 452,360"/>'
             '<path d="M414,460 C424,430 414,410 424,380"/></g>')

    # canopy: a dark base, then hundreds of leaves lit from above
    lobes = [(440, 190, 250, 92), (250, 238, 112, 58), (630, 238, 112, 58), (440, 152, 170, 58),
             (330, 172, 120, 56), (550, 172, 120, 56)]
    for cx, cy, ax, ay in lobes:
        o.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{ax*0.97:.0f}" ry="{ay*0.95:.0f}" fill="#6e4a14"/>')
    pal = ["#5e3f10", "#7f5718", "#a2711f", "#c48d27", "#dda733", "#efc24a", "#f8da74", "#fff0b0"]
    leaves = []
    for _ in range(1500):
        cx, cy, ax, ay = rnd.choice(lobes)
        a = rnd.uniform(0, 2 * math.pi)
        rr = math.sqrt(rnd.uniform(0, 1))
        x, y = cx + math.cos(a) * rr * ax, cy + math.sin(a) * rr * ay
        lit = 1 - (y - 90) / 240 + rnd.uniform(-0.18, 0.18) - 0.25 * rr
        idx = min(len(pal) - 1, max(0, int(lit * len(pal))))
        leaves.append((idx, x, y))
    leaves.sort()
    for idx, x, y in leaves:
        o.append(f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{rnd.uniform(4.5, 8):.1f}" ry="{rnd.uniform(2.5, 4.5):.1f}" '
                 f'transform="rotate({rnd.uniform(-60, 60):.0f} {x:.1f} {y:.1f})" fill="{pal[idx]}"/>')
    for _ in range(14):
        cx, cy, ax, ay = rnd.choice(lobes[:1] + lobes[3:])
        x, y = cx + rnd.uniform(-0.7, 0.7) * ax, cy + rnd.uniform(-0.6, 0.2) * ay
        o.append(f'<path d="M{x:.1f},{y-4:.1f} L{x+0.9:.1f},{y-0.9:.1f} L{x+4:.1f},{y:.1f} L{x+0.9:.1f},{y+0.9:.1f} '
                 f'L{x:.1f},{y+4:.1f} L{x-0.9:.1f},{y+0.9:.1f} L{x-4:.1f},{y:.1f} L{x-0.9:.1f},{y-0.9:.1f} Z" fill="#fffbe6" opacity="0.9"/>')

    # floating island the tree stands on
    o.append('<path d="M290,486 C340,474 540,474 590,486 C570,512 520,520 488,532 C466,540 414,540 392,532 '
             'C360,520 310,512 290,486 Z" fill="url(#rock)"/>')
    o.append('<ellipse cx="440" cy="486" rx="150" ry="9" fill="#7f9a55"/>')
    o.append('<ellipse cx="440" cy="484" rx="138" ry="5" fill="#a7c070" opacity="0.7"/>')

    # glowing roots reaching down to the coordinator
    rx, ry = ROOT
    roots = ["M430,500 C424,512 432,520 436,{y}", "M450,500 C456,512 448,520 444,{y}",
             "M400,512 C392,530 380,546 360,562", "M480,512 C488,530 500,546 520,562",
             "M418,520 C410,540 404,560 396,584", "M462,520 C470,540 476,560 484,584"]
    o.append('<g fill="none" stroke="#ffd76a" stroke-linecap="round">')
    for d in roots:
        d = d.format(y=ry - 24)
        o.append(f'<path d="{d}" stroke-width="5" stroke-opacity="0.45" filter="url(#soft)"/>')
        o.append(f'<path d="{d}" stroke-width="1.6"/>')
    o.append("</g>")

    # task orbs
    for i, (cx, cy, li, mid, dk, above) in enumerate(ORBS):
        o.append(f'<circle cx="{cx}" cy="{cy}" r="46" fill="{mid}" opacity="0.45" filter="url(#blur)"/>')
        o.append(f'<circle cx="{cx}" cy="{cy}" r="32" fill="url(#orb{i})" stroke="{li}" stroke-width="1.5" stroke-opacity="0.8"/>')
        # git-branch glyph: each worker grows on its own branch
        o.append(f'<g transform="translate({cx},{cy})" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" opacity="0.92">'
                 '<path d="M-7,-13 V13"/><path d="M8,-9 C8,2 -7,0 -7,8"/>'
                 '<circle cx="-7" cy="-13" r="3.2" fill="#ffffff"/><circle cx="-7" cy="13" r="3.2" fill="#ffffff"/>'
                 '<circle cx="8" cy="-9" r="3.2" fill="#ffffff"/></g>')
        o.append(f'<ellipse cx="{cx-10}" cy="{cy-14}" rx="9" ry="5" fill="#ffffff" opacity="0.35" transform="rotate(-30 {cx-10} {cy-14})"/>')
        by = cy - 82 if above else cy + 44
        o.append(banner(cx, by, 132, f"TASK #{i+1}", c["task_sub"]))

    # the coordinator orb at the root
    o.append(f'<circle cx="{rx}" cy="{ry}" r="44" fill="#ffcc4d" opacity="0.55" filter="url(#blur)"/>')
    o.append(f'<circle cx="{rx}" cy="{ry}" r="24" fill="url(#orbR)" stroke="#fff3c4" stroke-width="1.5"/>')
    o.append(f'<path d="M{rx},{ry-11} L{rx+3},{ry-3} L{rx+11},{ry} L{rx+3},{ry+3} L{rx},{ry+11} L{rx-3},{ry+3} '
             f'L{rx-11},{ry} L{rx-3},{ry-3} Z" fill="#ffffff" opacity="0.95"/>')
    o.append(f'<circle cx="{rx}" cy="{ry}" r="31" fill="none" stroke="#ffd76a" stroke-width="1" stroke-dasharray="1 4" opacity="0.8"/>')
    o.append(banner(rx, ry + 42, 220, c["root_title"], c["root_sub"], 15))

    o.append("</g>")
    # title and motto
    o.append(f'<text x="440" y="60" text-anchor="middle" font-family="{SERIF}" font-size="40" letter-spacing="12" '
             f'fill="#b9a8ff" opacity="0.55" filter="url(#soft)">YGGDRASILL</text>')
    o.append(f'<text x="440" y="60" text-anchor="middle" font-family="{SERIF}" font-size="40" letter-spacing="12" '
             f'fill="#d6ccff">YGGDRASILL</text>')
    for k, (line, col) in enumerate(zip(c["motto"], ("#f1e3b0", "#cfc4f5"))):
        o.append(f'<text x="440" y="{96 + k*24}" text-anchor="middle" font-family="{SERIF}" font-size="15.5" '
                 f'font-style="italic" letter-spacing="0.4" fill="{col}">{escape(line)}</text>')
    o.append("</g>")
    o.append(f'<rect x="0.5" y="0.5" width="{W-1}" height="{H-1}" rx="14" fill="none" stroke="#2c2560"/>')
    o.append("</svg>")
    return "\n".join(o) + "\n"


out = sys.argv[1]
for lang, c in L.items():
    with open(f"{out}/tree.{lang}.svg", "w") as f:
        f.write(build(c))
