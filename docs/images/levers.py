"""Generate docs/images/levers.{en,zh}.svg from one layout."""
import sys
from html import escape

L = {
    "en": dict(
        before="BEFORE", after="WITH YGGDRASILL",
        titles=["Fewer interruptions", "Faster understanding", "Faster instruction", "One conversation per project"],
        chips=["times you're needed ↓", "time to understand ↓", "time to instruct ↓", "problems solved ↑"],
        r1_before="approve · relay · babysit", r1_after=["request", "review", "merge"],
        r2_prose=["I looked into the failing login test and",
                  "traced it to the session refresh logic. I",
                  "changed the middleware, then refactored",
                  "the token store so it no longer keeps",
                  "stale entries. Three other tests were"],
        r2_before="read it all", r2_after="see which test failed at a glance",
        r3_prose=["Remember the login page we changed",
                  "yesterday? The expired-session test",
                  "fails again. Check auth.ts and the",
                  "token store, then rerun the tests, and"],
        r3_card="✗ login test", r3_msg="fix it",
        r3_before="re-explain the context", r3_after="point at it, one line",
        r4_before="a window per agent, you juggle", r4_after="the coordinator decides how many",
        prose_size=8.6,
    ),
    "zh": dict(
        before="以前", after="用 YGGDRASILL",
        titles=["少打扰", "看得更快", "下达指令更快", "一个项目一个对话"],
        chips=["需要你出面的次数 ↓", "看懂的时间 ↓", "下达指令的时间 ↓", "解决的问题数 ↑"],
        r1_before="审批 · 传话 · 盯进度", r1_after=["提需求", "看卡片", "合并"],
        r2_prose=["我查了失败的登录测试，发现问题出在会话",
                  "刷新逻辑。我改了中间件，又顺手重构了",
                  "token 存储，避免保留过期条目。另外还有",
                  "三个测试也受到影响，其中两个是之前就",
                  "存在的问题，第三个我还不太确定是不是"],
        r2_before="从头读到尾", r2_after="一眼看到哪个测试没过",
        r3_prose=["还记得昨天改的登录页吗？过期会话",
                  "那个测试又挂了。去看一下 auth.ts",
                  "和 token 存储，改完再把测试跑一遍，",
                  "还有上次提到的那个问题也顺便"],
        r3_card="✗ 登录测试", r3_msg="修一下",
        r3_before="每次重新交代上下文", r3_after="点一下，一句话",
        r4_before="一个 Agent 一个窗口，你来调度", r4_after="开几个 Agent，主 Agent 决定",
        prose_size=9,
    ),
}

AMBER, AMBER_S, AMBER_T = "#fff8c5", "#bf8700", "#9a6700"
GRAY, GRAY_T, LINE = "#8c959f", "#57606a", "#d0d7de"
GREEN, GREEN_S, RED, RED_S, BLUE, BLUE_S = "#dafbe1", "#1a7f37", "#ffebe9", "#cf222e", "#ddf4ff", "#0969da"

ROWS = [(56, 96), (162, 120), (292, 120), (422, 96)]  # (top, height)
W, H = 880, 532
BX, AX = 405, 740  # before / after centre x


def t(x, y, s, size=11.5, fill=GRAY_T, weight=None, anchor="middle", extra=""):
    w = f' font-weight="{weight}"' if weight else ""
    return f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}"{w} text-anchor="{anchor}"{extra}>{escape(s)}</text>'


def build(c):
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
         "font-family=\"-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', Helvetica, Arial, sans-serif\">",
         "<defs>",
         f'<marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="{GRAY}"/></marker>',
         '<path id="cursor" d="M0,0 L0,17 L4.5,13 L7.5,20 L10.5,18.8 L7.5,12 L13,12 Z" fill="#24292f" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/>',
         '<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#ffffff"/></linearGradient>',
         "</defs>",
         f'<rect x="1" y="1" width="{W-2}" height="{H-2}" rx="14" fill="#ffffff" stroke="{LINE}"/>',
         t(BX, 40, c["before"], 11, GRAY_T, 700, extra=' letter-spacing="1"'),
         t(AX, 40, c["after"], 11, GREEN_S, 700, extra=' letter-spacing="1"')]

    for i, (top, h) in enumerate(ROWS):
        cy = top + h / 2
        o.append(f'<rect x="16" y="{top}" width="848" height="{h}" rx="10" fill="#f6f8fa"/>')
        o.append(f'<line x1="550" y1="{cy}" x2="604" y2="{cy}" stroke="{GRAY}" stroke-width="1.5" marker-end="url(#a)"/>')
        o.append(t(36, cy - 6, c["titles"][i], 15, "#24292f", 600, "start"))
        good = i == 3
        o.append(f'<rect x="36" y="{cy+4}" width="176" height="24" rx="12" fill="{GREEN if good else AMBER}" stroke="{GREEN_S if good else AMBER_S}" stroke-width="1.2"/>')
        o.append(t(124, cy + 20.5, c["chips"][i], 12, GREEN_S if good else AMBER_T, 600))

    # row 1: many alerts -> three stops
    top, h = ROWS[0]
    y = top + 44
    o.append(f'<line x1="290" y1="{y}" x2="520" y2="{y}" stroke="{LINE}" stroke-width="2"/>')
    for k in range(11):
        x = 300 + 21 * k
        o.append(f'<circle cx="{x}" cy="{y}" r="7.5" fill="{AMBER}" stroke="{AMBER_S}" stroke-width="1.3"/>')
        o.append(t(x, y + 3.5, "!", 10, AMBER_T, 700))
    o.append(t(BX, top + 86, c["r1_before"]))
    o.append(f'<line x1="640" y1="{y}" x2="840" y2="{y}" stroke="{LINE}" stroke-width="2"/>')
    for k, x in enumerate((660, 740, 820)):
        o.append(f'<circle cx="{x}" cy="{y}" r="9" fill="{AMBER}" stroke="{AMBER_S}" stroke-width="1.5"/>')
        o.append(t(x, y + 26, c["r1_after"][k], 11.5, AMBER_T, 600))

    # row 2: a wall of agent prose -> a tree with one red failure
    top, h = ROWS[1]
    bx, by, bw, bh = 300, top + 10, 210, 82
    o.append(f'<rect x="{bx}" y="{by}" width="{bw}" height="{bh}" rx="6" fill="#ffffff" stroke="{LINE}"/>')
    o.append(f'<circle cx="{bx+12}" cy="{by+11}" r="5" fill="{GRAY}"/>')
    o.append(f'<line x1="{bx+22}" y1="{by+11}" x2="{bx+58}" y2="{by+11}" stroke="{GRAY}" stroke-width="3" stroke-linecap="round"/>')
    for k, line in enumerate(c["r2_prose"]):
        o.append(t(bx + 10, by + 30 + k * 11, line, c["prose_size"], "#24292f", anchor="start"))
    o.append(f'<rect x="{bx+1}" y="{by+bh-30}" width="{bw-12}" height="29" fill="url(#fade)"/>')
    o.append(f'<rect x="{bx+bw-7}" y="{by+6}" width="3" height="{bh-12}" rx="1.5" fill="#eaeef2"/>')
    o.append(f'<rect x="{bx+bw-7}" y="{by+6}" width="3" height="10" rx="1.5" fill="{GRAY}"/>')
    o.append(t(BX, top + 110, c["r2_before"]))

    ry = top + 18
    o.append(f'<g fill="none" stroke="{GRAY}" stroke-width="1.3">')
    for cx in (681, 729, 777, 825):
        o.append(f'<path d="M{AX},{ry+14} L{AX},{ry+24} L{cx},{ry+24} L{cx},{ry+36}"/>')
    o.append("</g>")
    o.append(f'<rect x="{AX-16}" y="{ry}" width="32" height="14" rx="3" fill="#ffffff" stroke="{GRAY}" stroke-width="1.3"/>')
    for cx in (681, 729, 777, 825):
        bad = cx == 777
        o.append(f'<rect x="{cx-19}" y="{ry+36}" width="38" height="24" rx="4" fill="{RED if bad else GREEN}" stroke="{RED_S if bad else GREEN_S}" stroke-width="{2 if bad else 1.3}"/>')
        o.append(t(cx, ry + 53, "✗" if bad else "✓", 13, RED_S if bad else GREEN_S, 700))
    o.append(t(AX, top + 110, c["r2_after"]))

    # row 3: retyping context -> point at a card, one line
    top, h = ROWS[2]
    bx, by, bw, bh = 300, top + 12, 210, 74
    o.append(f'<rect x="{bx}" y="{by}" width="{bw}" height="{bh}" rx="10" fill="#ffffff" stroke="{LINE}"/>')
    n = len(c["r3_prose"])
    for k, line in enumerate(c["r3_prose"]):
        o.append(t(bx + 11, by + 19 + k * 14, line, c["prose_size"] + 0.8, "#24292f", anchor="start"))
    o.append(f'<line x1="{bx+bw-22}" y1="{by+19+(n-1)*14-9}" x2="{bx+bw-22}" y2="{by+19+(n-1)*14+2}" stroke="#24292f" stroke-width="1.5"/>')
    o.append(t(BX, top + 110, c["r3_before"]))

    cx0, cy0 = 690, top + 10
    o.append(f'<rect x="{cx0}" y="{cy0}" width="100" height="30" rx="6" fill="{RED}" stroke="{RED_S}" stroke-width="1.5"/>')
    o.append(t(cx0 + 50, cy0 + 19.5, c["r3_card"], 11.5, RED_S, 600))
    o.append(f'<use href="#cursor" x="{cx0+94}" y="{cy0+18}"/>')
    o.append(f'<line x1="{AX}" y1="{cy0+34}" x2="{AX}" y2="{cy0+50}" stroke="{GRAY}" stroke-width="1.5" marker-end="url(#a)"/>')
    py = cy0 + 54
    o.append(f'<rect x="640" y="{py}" width="200" height="32" rx="16" fill="#ffffff" stroke="{LINE}" stroke-width="1.3"/>')
    o.append(f'<rect x="648" y="{py+7}" width="92" height="18" rx="9" fill="{BLUE}" stroke="{BLUE_S}" stroke-width="1.1"/>')
    o.append(t(694, py + 20, c["r3_card"], 10.5, BLUE_S, 600))
    o.append(t(750, py + 20.5, c["r3_msg"], 12, "#24292f", anchor="start"))
    o.append(t(AX, top + 110, c["r3_after"]))

    # row 4: many windows -> one chat fanning out
    top, h = ROWS[3]
    d = top - 374
    o.append(f'<g transform="translate(0,{d})">')
    for x, y in ((318, 384), (368, 392), (418, 384)):
        o.append(f'<rect x="{x}" y="{y}" width="74" height="50" rx="5" fill="#ffffff" stroke="{GRAY}" stroke-width="1.2"/>')
        o.append(f'<rect x="{x+0.6}" y="{y+0.6}" width="72.8" height="9" rx="4" fill="#eaeef2"/>')
    o.append(f'<path d="M640,398 h44 a8,8 0 0 1 8,8 v18 a8,8 0 0 1 -8,8 h-26 l-10,9 v-9 h-8 a8,8 0 0 1 -8,-8 v-18 a8,8 0 0 1 8,-8 z" fill="{BLUE}" stroke="{BLUE_S}" stroke-width="1.3"/>')
    o.append(f'<line x1="642" y1="410" x2="682" y2="410" stroke="{BLUE_S}" stroke-width="2.5" stroke-linecap="round"/>')
    o.append(f'<line x1="642" y1="419" x2="670" y2="419" stroke="{BLUE_S}" stroke-width="2.5" stroke-linecap="round"/>')
    for y, wfill in ((391, 86), (407, 60), (423, 98), (439, 72)):
        o.append(f'<path d="M700,415 C716,415 716,{y} 732,{y}" fill="none" stroke="{GRAY}" stroke-width="1.2"/>')
        o.append(f'<rect x="736" y="{y-5}" width="104" height="10" rx="5" fill="#eaeef2"/>')
        o.append(f'<rect x="736" y="{y-5}" width="{wfill}" height="10" rx="5" fill="#2da44e"/>')
    o.append("</g>")
    o.append(t(BX, top + 86, c["r4_before"]))
    o.append(t(AX, top + 86, c["r4_after"]))

    o.append("</svg>")
    return "\n".join(o) + "\n"


out = sys.argv[1]
for lang, c in L.items():
    with open(f"{out}/levers.{lang}.svg", "w") as f:
        f.write(build(c))
