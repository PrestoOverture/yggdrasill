"""Generate docs/images/modes.{en,zh}.svg: one project, two views, one switch.

Usage: python3 docs/images/modes.py docs/images
"""
import sys
from html import escape

L = {
    "en": dict(conv="Conversation", board="Board", merge="Merge", reply="Reply",
               cap_l="talk, follow up, answer", cap_r="see the whole project at a glance",
               same="same project · same Tasks"),
    "zh": dict(conv="对话", board="看板", merge="合并", reply="回复",
               cap_l="提需求、追问、回答问题", cap_r="一眼看清做完了什么、正在做什么",
               same="同一个项目 · 同一批 Task"),
}

W, H = 880, 424
LINE, GRAY, GRAY_T, INK = "#d0d7de", "#8c959f", "#57606a", "#24292f"
GREEN, GREEN_S, AMBER, AMBER_S, AMBER_T = "#dafbe1", "#1a7f37", "#fff8c5", "#bf8700", "#9a6700"
BLUE, BLUE_S = "#ddf4ff", "#0969da"
STATUS = {  # task -> (fill, stroke, text colour, glyph)
    1: (GREEN, GREEN_S, GREEN_S, "✓"),
    2: (AMBER, AMBER_S, AMBER_T, "?"),
    3: (BLUE, BLUE_S, BLUE_S, "…"),
}


def t(x, y, s, size=12, fill=GRAY_T, weight=None, anchor="middle"):
    w = f' font-weight="{weight}"' if weight else ""
    return f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}"{w} text-anchor="{anchor}">{escape(s)}</text>'


def badge(x, y, n):
    fill, stroke, col, _ = STATUS[n]
    return (f'<rect x="{x}" y="{y}" width="30" height="18" rx="9" fill="{fill}" stroke="{stroke}" stroke-width="1.2"/>'
            + t(x + 15, y + 13, f"#{n}", 11, col, 700))


def window(x, y, w, h):
    o = [f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="#ffffff" stroke="{LINE}" stroke-width="1.3"/>',
         f'<path d="M{x},{y+24} h{w}" stroke="{LINE}"/>']
    for k, col in enumerate(("#ff6159", "#ffbd2e", "#28c941")):
        o.append(f'<circle cx="{x+16+k*14}" cy="{y+12}" r="4" fill="{col}"/>')
    return o


def build(c):
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
         "font-family=\"-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', Helvetica, Arial, sans-serif\">",
         '<defs><path id="cursor" d="M0,0 L0,17 L4.5,13 L7.5,20 L10.5,18.8 L7.5,12 L13,12 Z" fill="#24292f" '
         'stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/>'
         f'<marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
         f'<path d="M0,0 L10,5 L0,10 z" fill="{GRAY}"/></marker></defs>',
         f'<rect x="1" y="1" width="{W-2}" height="{H-2}" rx="14" fill="#ffffff" stroke="{LINE}"/>']

    # the switch
    o.append(f'<rect x="320" y="18" width="240" height="36" rx="18" fill="#f6f8fa" stroke="{LINE}" stroke-width="1.3"/>')
    o.append(f'<rect x="324" y="22" width="116" height="28" rx="14" fill="#ffffff" stroke="{LINE}"/>')
    o.append(t(382, 41, c["conv"], 13, INK, 600))
    o.append(t(500, 41, c["board"], 13, GRAY_T, 600))
    o.append(f'<use href="#cursor" x="534" y="36"/>')

    # left: conversation
    x0, y0, w0, h0 = 30, 74, 384, 270
    o += window(x0, y0, w0, h0)
    o.append(f'<rect x="{x0+w0-170}" y="{y0+38}" width="156" height="28" rx="14" fill="{BLUE}"/>')
    o.append(f'<line x1="{x0+w0-156}" y1="{y0+52}" x2="{x0+w0-40}" y2="{y0+52}" stroke="{BLUE_S}" stroke-width="3" stroke-linecap="round" opacity="0.55"/>')
    o.append(f'<circle cx="{x0+24}" cy="{y0+92}" r="9" fill="#ffd463" stroke="{AMBER_S}"/>')
    o.append(f'<rect x="{x0+40}" y="{y0+78}" width="150" height="28" rx="14" fill="#f6f8fa" stroke="{LINE}"/>')
    o.append(f'<line x1="{x0+54}" y1="{y0+92}" x2="{x0+160}" y2="{y0+92}" stroke="{GRAY}" stroke-width="3" stroke-linecap="round" opacity="0.6"/>')
    for k, n in enumerate((1, 2, 3)):
        fill, stroke, col, glyph = STATUS[n]
        cy = y0 + 118 + k * 48
        o.append(f'<rect x="{x0+14}" y="{cy}" width="{w0-28}" height="40" rx="8" fill="#ffffff" stroke="{stroke}" stroke-width="1.5"/>')
        o.append(f'<rect x="{x0+14}" y="{cy}" width="5" height="40" rx="2" fill="{stroke}"/>')
        o.append(badge(x0 + 28, cy + 11, n))
        o.append(f'<line x1="{x0+70}" y1="{cy+20}" x2="{x0+180}" y2="{cy+20}" stroke="{INK}" stroke-width="3" stroke-linecap="round" opacity="0.7"/>')
        o.append(f'<circle cx="{x0+200}" cy="{cy+20}" r="9" fill="{fill}" stroke="{stroke}"/>')
        o.append(t(x0 + 200, cy + 24.5, glyph, 12, col, 700))
        if n in (1, 2):
            label = c["merge"] if n == 1 else c["reply"]
            bx = x0 + w0 - 96
            solid = n == 1
            o.append(f'<rect x="{bx}" y="{cy+8}" width="72" height="24" rx="6" fill="{GREEN_S if solid else "#ffffff"}" stroke="{GREEN_S if solid else LINE}"/>')
            o.append(t(bx + 36, cy + 24.5, label, 12, "#ffffff" if solid else INK, 600))
    o.append(t(x0 + w0 / 2, y0 + h0 + 24, c["cap_l"], 12.5))

    # right: board
    x1, y1, w1, h1 = 466, 74, 384, 270
    o += window(x1, y1, w1, h1)
    cx = x1 + w1 / 2
    feats = [(x1 + 70, 1, GREEN, GREEN_S), (cx, 2, AMBER, AMBER_S), (x1 + w1 - 70, 3, BLUE, BLUE_S)]
    o.append(f'<g fill="none" stroke="{GRAY}" stroke-width="1.3">')
    for fx, *_ in feats:
        o.append(f'<path d="M{cx},{y1+66} V{y1+82} H{fx} V{y1+98}"/>')
        for dx in (-26, 26):
            o.append(f'<path d="M{fx},{y1+140} V{y1+156} H{fx+dx} V{y1+172}"/>')
    o.append("</g>")
    o.append(f'<rect x="{cx-36}" y="{y1+42}" width="72" height="24" rx="5" fill="#ffffff" stroke="{GRAY}" stroke-width="1.3"/>')
    o.append(f'<line x1="{cx-22}" y1="{y1+54}" x2="{cx+22}" y2="{y1+54}" stroke="{INK}" stroke-width="3" stroke-linecap="round" opacity="0.6"/>')
    tests = {1: ("g", "g"), 2: ("g", "x"), 3: ("g", "w")}
    for fx, n, fill, stroke in feats:
        dash = ' stroke-dasharray="5 3"' if n == 3 else ""
        o.append(f'<rect x="{fx-48}" y="{y1+98}" width="96" height="42" rx="6" fill="{fill}" stroke="{stroke}" stroke-width="1.6"{dash}/>')
        o.append(f'<line x1="{fx-34}" y1="{y1+114}" x2="{fx+18}" y2="{y1+114}" stroke="{INK}" stroke-width="3" stroke-linecap="round" opacity="0.6"/>')
        o.append(f'<line x1="{fx-34}" y1="{y1+126}" x2="{fx+2}" y2="{y1+126}" stroke="{GRAY}" stroke-width="3" stroke-linecap="round" opacity="0.6"/>')
        o.append(badge(fx + 26, y1 + 88, n))
        for dx, kind in zip((-26, 26), tests[n]):
            tf, ts = {"g": (GREEN, GREEN_S), "x": ("#ffebe9", "#cf222e"), "w": ("#f6f8fa", GRAY)}[kind]
            o.append(f'<rect x="{fx+dx-18}" y="{y1+172}" width="36" height="20" rx="4" fill="{tf}" stroke="{ts}" stroke-width="1.3"/>')
            glyph = {"g": "✓", "x": "✗", "w": "·"}[kind]
            o.append(t(fx + dx, y1 + 186.5, glyph, 12, ts, 700))
    # a worker busy on Task 3
    o.append(f'<g fill="{BLUE_S}">' + "".join(
        f'<circle cx="{x1 + w1 - 92 + k*11}" cy="{y1+222}" r="3" opacity="{0.35 + 0.3*k}"/>' for k in range(3)) + "</g>")
    o.append(t(x1 + w1 / 2, y1 + h1 + 24, c["cap_r"], 12.5))

    # both sides are the same project
    o.append(f'<line x1="420" y1="209" x2="460" y2="209" stroke="{GRAY}" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"/>')
    o.append(f'<rect x="330" y="{H-38}" width="220" height="24" rx="12" fill="#f6f8fa" stroke="{LINE}"/>')
    o.append(t(440, H - 21.5, c["same"], 12, INK, 600))
    o.append("</svg>")
    return "\n".join(o) + "\n"


out = sys.argv[1]
for lang, c in L.items():
    with open(f"{out}/modes.{lang}.svg", "w") as f:
        f.write(build(c))
