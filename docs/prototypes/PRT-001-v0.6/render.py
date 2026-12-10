"""Render the static mobile review prototype. This is design artwork, not app code."""

from pathlib import Path
import calendar
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).parent
S = 2
W, H = 390, 844
FONT = r"C:\Windows\Fonts\Noto Sans SC (TrueType).otf"
BOLD = r"C:\Windows\Fonts\Noto Sans SC Bold (TrueType).otf"
MED = r"C:\Windows\Fonts\Noto Sans SC Medium (TrueType).otf"

INK = "#192B35"
MUTED = "#70838A"
TEAL = "#176E68"
TEAL2 = "#E4F3F0"
BG = "#F6F8F7"
WHITE = "#FFFFFF"
LINE = "#E6ECEA"
AMBER = "#B76D20"
AMBER_BG = "#FFF3E6"


def font(size, weight="regular"):
    return ImageFont.truetype({"regular": FONT, "medium": MED, "bold": BOLD}[weight], size * S)


def box(d, xy, fill, radius=0, outline=None, width=1):
    xy = tuple(int(v * S) for v in xy)
    if radius:
        d.rounded_rectangle(xy, radius * S, fill=fill, outline=outline, width=width * S)
    else:
        d.rectangle(xy, fill=fill, outline=outline, width=width * S)


def text(d, xy, value, size=14, color=INK, weight="regular", anchor=None):
    d.text((int(xy[0] * S), int(xy[1] * S)), value, font=font(size, weight), fill=color, anchor=anchor)


def line(d, xy, fill=LINE, width=1):
    d.line(tuple(int(v * S) for v in xy), fill=fill, width=width * S)


def circle(d, xy, fill, outline=None, width=1):
    d.ellipse(tuple(int(v * S) for v in xy), fill=fill, outline=outline, width=width * S)


def base(title=None, back=False, subtitle=None):
    im = Image.new("RGB", (W * S, H * S), BG)
    d = ImageDraw.Draw(im)
    box(d, (0, 0, W, 30), WHITE)
    text(d, (24, 11), "9:41", 12, INK, "medium")
    circle(d, (330, 13, 339, 22), INK)
    box(d, (347, 13, 360, 22), INK, 2)
    if title:
        if back:
            text(d, (22, 48), "‹", 32, INK, "medium")
            text(d, (56, 53), title, 20, INK, "bold")
        else:
            text(d, (24, 53), title, 24, INK, "bold")
        if subtitle:
            text(d, (24, 89), subtitle, 12, MUTED)
    box(d, (0, 820, W, H), WHITE)
    box(d, (142, 832, 248, 836), INK, 3)
    return im, d


def card(d, y, h, x=20, w=350, fill=WHITE, radius=20):
    box(d, (x, y, x + w, y + h), fill, radius)


def pill(d, x, y, label, selected=False, w=None):
    width = w or max(66, len(label) * 14 + 26)
    box(d, (x, y, x + width, y + 34), TEAL if selected else WHITE, 17,
        None if selected else LINE)
    text(d, (x + width / 2, y + 17), label, 12,
         WHITE if selected else INK, "medium", "mm")
    return width


def button(d, y, label, hint=None, secondary=False):
    box(d, (20, y, 370, y + 54), WHITE if secondary else TEAL, 17,
        TEAL if secondary else None)
    text(d, (195, y + 26), label, 15, TEAL if secondary else WHITE,
         "bold", "mm")
    if hint:
        text(d, (195, y + 68), hint, 11, MUTED, anchor="mm")


def nav(d, active):
    box(d, (0, 751, 390, 820), WHITE)
    line(d, (0, 751, 390, 751))
    for x, label in [(67, "概览"), (195, "待确认"), (323, "导入")]:
        chosen = active == label
        color = TEAL if chosen else MUTED
        if label == "概览":
            d.polygon([(int((x-12)*S), int(779*S)), (int(x*S), int(766*S)),
                       (int((x+12)*S), int(779*S))], outline=color)
            box(d, (x-9, 779, x+9, 789), WHITE, outline=color)
        elif label == "待确认":
            box(d, (x-10, 766, x+10, 790), WHITE, 3, color)
            line(d, (x-5, 773, x+5, 773), color)
            line(d, (x-5, 780, x+5, 780), color)
        else:
            line(d, (x-10, 778, x+10, 778), color, 2)
            line(d, (x, 768, x, 788), color, 2)
        text(d, (x, 797), label, 11, TEAL if chosen else MUTED,
             "medium" if chosen else "regular", "mm")


def first_use():
    im, d = base()
    box(d, (0, 30, 390, 422), "#E9F5F1")
    circle(d, (276, 64, 431, 219), "#D7EBE6")
    circle(d, (-56, 299, 87, 442), "#D7EBE6")
    text(d, (26, 62), "知 账", 18, TEAL, "bold")
    text(d, (26, 133), "每一笔花销，", 30, INK, "bold")
    text(d, (26, 175), "都看得明白。", 30, INK, "bold")
    text(d, (26, 234), "导入微信账单，先看分类汇总。", 15, INK)
    text(d, (26, 260), "拿不准的交易，留给你慢慢确认。", 15, INK)
    card(d, 316, 104, 22, 346)
    box(d, (38, 337, 72, 371), TEAL2, 11)
    text(d, (55, 354), "↗", 19, TEAL, "bold", "mm")
    text(d, (86, 335), "从一年的账单开始", 16, INK, "bold")
    text(d, (86, 365), "之后可继续导入，重复交易自动去重", 12, MUTED)
    text(d, (25, 452), "你可以这样使用", 17, INK, "bold")
    for y, n, head, body in [
        (500, "01", "导入账单", "多份文件可以一起选"),
        (570, "02", "查看报告", "按近一年、三个月或自选期间看"),
        (640, "03", "完善分类", "只确认需要你判断的部分"),
    ]:
        text(d, (27, y), n, 13, TEAL, "bold")
        text(d, (69, y - 2), head, 15, INK, "medium")
        text(d, (69, y + 24), body, 12, MUTED)
    button(d, 724, "导入微信账单")
    text(d, (195, 795), "账单保存在本机 · 虚构样例演示", 11, MUTED, anchor="mm")
    return im


def importing():
    im, d = base("导入账单", True)
    text(d, (24, 105), "选择微信导出的账单文件", 18, INK, "bold")
    text(d, (24, 137), "可以分段、跨年导入；不必先选统计年份。", 12, MUTED)
    card(d, 178, 122)
    box(d, (38, 196, 352, 233), TEAL2, 10)
    text(d, (51, 203), "1  微信 → 我 → 服务 → 钱包 → 账单", 13, TEAL, "medium")
    text(d, (42, 251), "2  导出后在手机文件中选取账单", 13, INK)
    text(d, (42, 274), "    文件格式以实际样本验证为准", 11, MUTED)
    text(d, (24, 331), "已选择 · 2 份", 17, INK, "bold")
    for y, name, dates, badge in [
        (370, "微信账单_上半年.xlsx", "2025.12 — 2026.06", "待导入"),
        (461, "微信账单_下半年.xlsx", "2026.04 — 2026.12", "待导入"),
    ]:
        card(d, y, 80)
        box(d, (35, y + 18, 72, y + 59), "#E8F0EE", 10)
        text(d, (53, y + 39), "▤", 20, TEAL, "medium", "mm")
        text(d, (84, y + 14), name, 14, INK, "medium")
        text(d, (84, y + 44), dates, 11, MUTED)
        text(d, (343, y + 19), "×", 18, MUTED, anchor="mm")
    box(d, (20, 564, 370, 612), WHITE, 14, LINE)
    text(d, (195, 589), "+  继续添加文件", 14, TEAL, "medium", "mm")
    card(d, 632, 72, fill=AMBER_BG)
    text(d, (35, 648), "重叠月份会自动去重", 13, AMBER, "bold")
    text(d, (35, 673), "导入的数据会留在本机，以后可继续补充。", 11, AMBER)
    button(d, 728, "开始整理 2 份账单")
    return im


def import_result():
    im, d = base("导入结果", True)
    circle(d, (163, 110, 227, 174), TEAL2)
    text(d, (195, 139), "✓", 29, TEAL, "bold", "mm")
    text(d, (195, 191), "这批账单整理好了", 22, INK, "bold", "mm")
    text(d, (195, 226), "2 份文件 · 共读取 1,162 条记录", 12, MUTED, anchor="mm")
    card(d, 263, 151)
    for x, num, label, color in [(76, "842", "新增交易", TEAL),
                                 (195, "316", "已去重", INK),
                                 (312, "4", "需查看", AMBER)]:
        text(d, (x, 286), num, 28, color, "bold", "mt")
        text(d, (x, 335), label, 12, MUTED, anchor="mt")
    line(d, (40, 367, 350, 367))
    text(d, (40, 379), "已有数据覆盖", 12, MUTED)
    text(d, (350, 378), "2025.12 — 2026.12", 12, INK, "medium", "ra")
    text(d, (24, 446), "需要留意", 17, INK, "bold")
    card(d, 484, 116, fill=AMBER_BG)
    text(d, (36, 499), "4 条暂未计入确定结果", 14, AMBER, "bold")
    text(d, (36, 529), "2 条交易内容有差异 · 2 条字段不完整", 12, INK)
    text(d, (36, 560), "查看明细  →", 12, AMBER, "medium")
    text(d, (24, 632), "已保存到本机", 15, INK, "medium")
    text(d, (24, 659), "下次打开直接看报告，也可继续补充账单。", 12, MUTED)
    button(d, 724, "查看消费报告")
    return im


def report(after=False):
    im, d = base("消费概览")
    text(d, (351, 60), "⋯", 22, INK, anchor="mm")
    text(d, (24, 101), "本机账单  2025.12 — 2026.12", 12, MUTED)
    x = 20
    for label, selected, width in [("近一年", True, 72), ("近三个月", False, 88),
                                    ("自定义", False, 72), ("自然年", False, 72)]:
        pill(d, x, 134, label, selected, width)
        x += width + 8
    text(d, (24, 179), "截至 12 月 9 日 23:59 · 不含今天", 11, MUTED)
    card(d, 209, 198, fill=TEAL)
    text(d, (40, 228), "已识别消费净额", 13, "#D6EEEA")
    text(d, (40, 257), "¥ 32,480.60", 31, WHITE, "bold")
    text(d, (40, 314), "已分类", 11, "#D6EEEA")
    text(d, (40, 337), "¥ 31,020.60" if after else "¥ 29,940.60", 19, WHITE, "bold")
    line(d, (196, 318, 196, 372), "#67A49D")
    text(d, (220, 314), "待分类", 11, "#D6EEEA")
    text(d, (220, 337), "¥ 1,460.00" if after else "¥ 2,540.00", 19, WHITE, "bold")
    text(d, (40, 381), "另有 ¥ 680.00 性质待确认，未计入上方", 11, "#D6EEEA")
    card(d, 422, 87, fill=AMBER_BG)
    text(d, (35, 438), "还有一些金额需要你的判断", 14, AMBER, "bold")
    text(d, (35, 464), "待分类和性质待确认可随时处理", 11, INK)
    text(d, (335, 462), "→", 17, AMBER, anchor="mm")
    text(d, (24, 530), "花在哪里", 18, INK, "bold")
    text(d, (347, 535), "查看全部  ›", 11, TEAL, anchor="ra")
    cats = [
        ("餐饮", "¥ 8,640.50", 0.88, "#2C827B"),
        ("购物", "¥ 7,220.30" if not after else "¥ 8,300.30", 0.74, "#5EA69A"),
        ("居住", "¥ 5,400.00", 0.55, "#91BAA4"),
        ("交通", "¥ 3,210.40", 0.33, "#D5B575"),
    ]
    for y, (name, amount, ratio, color) in zip([574, 619, 664, 709], cats):
        text(d, (24, y), name, 13, INK, "medium")
        text(d, (361, y), amount, 12, INK, anchor="ra")
        box(d, (24, y + 27, 366, y + 32), LINE, 3)
        box(d, (24, y + 27, 24 + 342 * ratio, y + 32), color, 3)
    nav(d, "概览")
    if after:
        box(d, (51, 687, 339, 734), INK, 15)
        text(d, (195, 710), "已确认 5 笔 · 撤销", 13, WHITE, "medium", "mm")
    return im


def periods():
    im, d = base("选择统计期间", True)
    text(d, (24, 112), "常用期间", 17, INK, "bold")
    for y, title, detail, selected, drill in [
        (154, "近一年", "截至前一天 23:59，不含今天", True, False),
        (244, "近三个月", "截至前一天 23:59，不含今天", False, False),
        (334, "自定义时间", "自己选择开始和结束日期", False, True),
        (424, "自然年", "选择一个年份查看", False, True),
    ]:
        card(d, y, 76, fill=TEAL2 if selected else WHITE)
        text(d, (38, y + 13), title, 16, TEAL if selected else INK, "bold")
        text(d, (38, y + 43), detail, 11, MUTED)
        if drill:
            text(d, (340, y + 37), "›", 22, TEAL, "medium", "mm")
        else:
            circle(d, (328, y + 27, 350, y + 49), TEAL if selected else WHITE,
                   None if selected else LINE)
        if selected:
            text(d, (339, y + 38), "✓", 13, WHITE, "bold", "mm")
    card(d, 532, 116, fill=AMBER_BG)
    text(d, (36, 549), "期间只影响查看，不会删除账单", 14, AMBER, "bold")
    text(d, (36, 579), "原始数据保留在本机，随时可以切换期间。", 12, INK)
    text(d, (36, 609), "可以随时重新选择查看范围。", 11, MUTED)
    button(d, 724, "查看这一期间")
    return im


def workbench():
    im, d = base("待确认")
    text(d, (24, 102), "只处理有影响的几组，其余可以以后再看。", 12, MUTED)
    card(d, 137, 98, fill=TEAL2)
    text(d, (38, 152), "当前期间还有", 12, TEAL)
    text(d, (38, 178), "¥ 2,540.00", 24, TEAL, "bold")
    text(d, (215, 187), "待分类消费", 12, TEAL)
    text(d, (38, 211), "另有 ¥ 680.00 性质待确认", 11, MUTED)
    text(d, (24, 261), "建议先看", 17, INK, "bold")
    for y, name, detail, amount, badge, badge_color, badge_bg in [
        (300, "京东", "6 笔 · 其中 1 笔已确认", "待确认 ¥ 1,080.00", "选单确认", AMBER, AMBER_BG),
        (419, "美团外卖", "18 笔 · 描述较明确", "¥ 488.60", "可整组", TEAL, TEAL2),
        (538, "个人转账", "2 笔 · 用途不明确", "¥ 680.00", "判断性质", AMBER, AMBER_BG),
    ]:
        card(d, y, 106)
        text(d, (36, y + 14), name, 16, INK, "bold")
        text(d, (36, y + 45), detail, 11, MUTED)
        box(d, (36, y + 73, 112, y + 94), badge_bg, 10)
        text(d, (74, y + 83), badge, 10, badge_color, "medium", "mm")
        text(d, (349, y + 16), amount, 14, INK, "bold", "ra")
        text(d, (349, y + 74), "查看  ›", 11, TEAL, anchor="ra")
    text(d, (195, 700), "不用全部确认，也能先看报告", 12, MUTED, anchor="mm")
    nav(d, "待确认")
    return im


def confirm():
    im, d = base("确认这一组", True)
    card(d, 102, 97, fill=TEAL2)
    text(d, (37, 117), "京东 · 6 笔", 17, TEAL, "bold")
    text(d, (37, 149), "合计 ¥ 1,260.00", 13, INK)
    text(d, (37, 173), "其中 1 笔已由你逐笔确认，默认不改动", 11, MUTED)
    text(d, (24, 225), "选择要修改的交易", 17, INK, "bold")
    text(d, (350, 231), "已选 5 笔", 11, TEAL, anchor="ra")
    card(d, 264, 203)
    for y, checked, title, detail, amount in [
        (277, True, "生活用品", "12 月 6 日 · 订单尾号 82", "¥ 328.00"),
        (341, True, "日用品", "11 月 18 日 · 订单尾号 39", "¥ 224.00"),
        (405, False, "数码配件", "10 月 3 日 · 已确认例外", "¥ 180.00"),
    ]:
        box(d, (37, y + 14, 57, y + 34), TEAL if checked else WHITE, 6,
            None if checked else LINE)
        if checked:
            text(d, (47, y + 24), "✓", 11, WHITE, "bold", "mm")
        text(d, (70, y + 6), title, 13, INK, "medium")
        text(d, (70, y + 32), detail, 10, MUTED)
        text(d, (349, y + 8), amount, 12, INK, anchor="ra")
        if y != 405:
            line(d, (38, y + 60, 352, y + 60))
    text(d, (195, 491), "查看全部 6 笔 · 已选 5 笔  →", 11, TEAL, "medium", "mm")
    text(d, (24, 532), "归为", 16, INK, "bold")
    box(d, (20, 567, 370, 619), WHITE, 14)
    text(d, (36, 582), "购物", 15, INK, "medium")
    line(d, (336, 587, 343, 594), MUTED, 2)
    line(d, (343, 594, 350, 587), MUTED, 2)
    box(d, (20, 632, 370, 689), AMBER_BG, 14)
    text(d, (35, 643), "仅修改选中的 5 笔 · ¥ 1,080.00", 12, AMBER, "bold")
    text(d, (35, 667), "已确认例外不受影响；不自动记住以后交易", 11, MUTED)
    button(d, 718, "确认这 5 笔")
    return im


def import_issue():
    im, d = base("文件需要处理", True)
    card(d, 111, 149, fill=AMBER_BG)
    text(d, (36, 129), "有 1 份文件暂时无法导入", 18, AMBER, "bold")
    text(d, (36, 165), "其他文件仍可继续，不会丢失已保存数据。", 12, INK)
    text(d, (36, 199), "微信账单_压缩包.zip", 14, INK, "medium")
    text(d, (36, 227), "请先解压，再选择里面的账单文件", 12, AMBER)
    text(d, (24, 293), "你可以", 17, INK, "bold")
    card(d, 333, 88)
    text(d, (37, 348), "重新选择文件", 15, INK, "bold")
    text(d, (37, 376), "选取解压后的微信账单文件", 11, MUTED)
    text(d, (345, 365), "→", 16, TEAL, anchor="mm")
    card(d, 437, 88)
    text(d, (37, 452), "先查看已导入结果", 15, INK, "bold")
    text(d, (37, 480), "已成功的文件照常保存和统计", 11, MUTED)
    text(d, (345, 469), "→", 16, TEAL, anchor="mm")
    card(d, 560, 104, fill=TEAL2)
    text(d, (37, 577), "已经导入的交易", 13, TEAL, "medium")
    text(d, (37, 609), "842 笔新增 · 316 笔已去重", 16, INK, "bold")
    text(d, (37, 636), "异常文件不计入上述记录", 11, MUTED)
    button(d, 724, "继续查看报告")
    return im


def uncertain_transfer():
    im, d = base("判断这笔支出", True)
    card(d, 111, 133)
    text(d, (37, 127), "转账给 陈*", 17, INK, "bold")
    text(d, (350, 128), "¥ 380.00", 17, INK, "bold", "ra")
    text(d, (37, 164), "2026 年 12 月 5 日  ·  微信转账", 12, MUTED)
    text(d, (37, 192), "仅凭转账记录，无法判断实际用途。", 12, AMBER)
    text(d, (24, 279), "这笔钱是什么用途？", 18, INK, "bold")
    for y, title, description in [
        (326, "属于消费", "可继续选择消费类别"),
        (427, "不是消费", "例如本人账户划转、借还款"),
        (528, "暂时不确定", "先单独列示，不放进消费总额"),
    ]:
        card(d, y, 84)
        text(d, (37, y + 13), title, 15, INK, "bold")
        text(d, (37, y + 43), description, 11, MUTED)
        circle(d, (329, y + 30, 350, y + 51), WHITE, LINE)
    text(d, (24, 652), "原交易记录会保留，之后还可以修改判断。", 11, MUTED)
    box(d, (20, 724, 370, 778), "#B7C8C4", 17)
    text(d, (195, 750), "选择后保存判断", 15, WHITE, "bold", "mm")
    return im


def category_overview():
    im, d = base("分类花费", True)
    text(d, (24, 105), "近一年 · 截至 12 月 9 日 23:59", 12, MUTED)
    card(d, 146, 117, fill=TEAL)
    text(d, (38, 161), "已分类消费", 12, "#D6EEEA")
    text(d, (38, 190), "¥ 29,940.60", 27, WHITE, "bold")
    text(d, (38, 235), "待分类 ¥ 2,540.00 单独列示", 11, "#D6EEEA")
    text(d, (24, 291), "各类花费", 17, INK, "bold")
    cats = [
        ("餐饮", "¥ 8,640.50", .86, "#2C827B"),
        ("购物", "¥ 7,220.30", .72, "#5EA69A"),
        ("居住", "¥ 5,400.00", .54, "#91BAA4"),
        ("交通", "¥ 3,210.40", .32, "#D5B575"),
        ("休闲娱乐", "¥ 2,450.00", .25, "#9DAFB5"),
        ("医疗健康", "¥ 1,539.40", .16, "#B1A3C2"),
        ("其他已分类", "¥ 1,480.00", .15, "#C2CFC9"),
    ]
    for i, (name, amount, ratio, color) in enumerate(cats):
        y = 330 + 58 * i
        text(d, (24, y), name, 13, INK, "medium")
        text(d, (348, y), amount, 12, INK, anchor="ra")
        text(d, (359, y), "›", 13, MUTED, anchor="ra")
        box(d, (24, y + 29, 366, y + 34), LINE, 3)
        box(d, (24, y + 29, 24 + 342 * ratio, y + 34), color, 3)
    nav(d, "概览")
    return im


def dining_detail():
    im, d = base("餐饮", True)
    text(d, (24, 105), "近一年 · 截至 12 月 9 日 23:59", 12, MUTED)
    card(d, 144, 115, fill=TEAL)
    text(d, (38, 158), "餐饮消费", 12, "#D6EEEA")
    text(d, (38, 188), "¥ 8,640.50", 28, WHITE, "bold")
    text(d, (38, 232), "占已分类消费约 29%", 11, "#D6EEEA")
    text(d, (24, 289), "最近 8 个月 · 12 月未结束", 17, INK, "bold")
    card(d, 326, 143)
    heights = [28, 46, 39, 58, 51, 72, 63, 83]
    for i, h in enumerate(heights):
        x = 47 + i * 40
        box(d, (x, 430-h, x+16, 430), "#71A99F" if i < 7 else TEAL, 5)
    text(d, (40, 438), "5 月", 10, MUTED)
    text(d, (340, 438), "12 月", 10, MUTED, anchor="ra")
    text(d, (24, 493), "主要商户", 17, INK, "bold")
    card(d, 531, 140)
    for y, name, amount in [(545, "连锁餐厅", "¥ 2,630.20"),
                             (583, "咖啡门店", "¥ 1,120.30"),
                             (621, "其他商户", "¥ 4,890.00")]:
        text(d, (38, y), name, 13, INK)
        text(d, (349, y), amount, 12, INK, anchor="ra")
        if y != 621:
            line(d, (38, y+30, 352, y+30))
    box(d, (20, 690, 370, 735), TEAL2, 13)
    text(d, (195, 712), "查看餐饮交易明细  →", 13, TEAL, "medium", "mm")
    nav(d, "概览")
    return im


def dining_transactions():
    im, d = base("餐饮交易", True)
    text(d, (24, 103), "近一年 · 截至 12 月 9 日 23:59", 12, MUTED)
    card(d, 145, 113, fill=TEAL2)
    text(d, (38, 161), "餐饮已分类金额", 12, TEAL)
    text(d, (38, 193), "¥ 8,640.50", 26, TEAL, "bold")
    text(d, (38, 232), "每笔交易都可以查看来源与修改分类", 11, MUTED)
    text(d, (24, 291), "2026 年 12 月", 16, INK, "bold")
    for y, date, name, desc, amount in [
        (330, "12 月 4 日", "咖啡门店", "拿铁", "¥ 32.00"),
        (417, "12 月 2 日", "连锁餐厅", "午餐", "¥ 68.00"),
    ]:
        card(d, y, 76)
        text(d, (36, y + 11), name, 14, INK, "medium")
        text(d, (36, y + 40), f"{date} · {desc}", 11, MUTED)
        text(d, (346, y + 17), amount, 13, INK, anchor="ra")
        text(d, (349, y + 47), "›", 13, TEAL, anchor="ra")
    text(d, (24, 527), "2026 年 11 月", 16, INK, "bold")
    card(d, 566, 91, fill=WHITE)
    text(d, (36, 578), "便利店", 14, INK, "medium")
    text(d, (36, 607), "11 月 19 日 · 纸巾和清洁用品", 11, MUTED)
    text(d, (36, 630), "系统归为餐饮 · 可核对", 10, AMBER)
    text(d, (347, 581), "¥ 89.00", 13, INK, anchor="ra")
    text(d, (348, 626), "›", 13, TEAL, anchor="ra")
    text(d, (195, 699), "继续下滑可看更早的交易", 11, MUTED, anchor="mm")
    nav(d, "概览")
    return im


def transaction_detail():
    im, d = base("交易详情", True)
    card(d, 111, 141)
    text(d, (37, 126), "便利店", 16, INK, "bold")
    text(d, (37, 158), "¥ 89.00", 30, INK, "bold")
    text(d, (37, 213), "2026 年 11 月 19 日  ·  交易成功", 11, MUTED)
    text(d, (24, 288), "当前分类", 17, INK, "bold")
    card(d, 327, 100, fill=TEAL2)
    text(d, (37, 344), "餐饮", 16, TEAL, "bold")
    text(d, (37, 378), "系统归类 · 依据：商户线索", 11, MUTED)
    text(d, (24, 462), "原始账单记录", 17, INK, "bold")
    card(d, 500, 152)
    for y, k, v in [(515, "商品描述", "纸巾和清洁用品"),
                    (555, "支付方式", "微信零钱"),
                    (595, "来源文件", "微信账单_下半年.xlsx")]:
        text(d, (37, y), k, 11, MUTED)
        text(d, (347, y), v, 11, INK, anchor="ra")
    text(d, (24, 681), "修改分类不会改动原始账单或消费总额。", 11, MUTED)
    button(d, 724, "修改这笔分类")
    return im


def change_category():
    im, d = base("修改分类", True)
    card(d, 109, 80, fill=TEAL2)
    text(d, (37, 122), "便利店 · ¥ 89.00", 16, TEAL, "bold")
    text(d, (37, 154), "纸巾和清洁用品", 11, INK)
    text(d, (24, 222), "归到哪个类别？", 18, INK, "bold")
    for y, name, hint, selected in [
        (268, "购物", "生活用品", True),
        (351, "餐饮", "当前系统分类", False),
        (434, "居住", "居家固定支出", False),
        (517, "其他已知消费", "用途明确，但不适合以上类别", False),
    ]:
        card(d, y, 72, fill=TEAL2 if selected else WHITE)
        text(d, (37, y + 9), name, 14, TEAL if selected else INK, "bold")
        text(d, (37, y + 37), hint, 10, MUTED)
        circle(d, (329, y + 25, 350, y + 46), TEAL if selected else WHITE,
               None if selected else LINE)
        if selected:
            text(d, (339, y + 35), "✓", 12, WHITE, "bold", "mm")
    card(d, 614, 86, fill=AMBER_BG)
    text(d, (36, 626), "仅修改这一笔：餐饮 −¥89，购物 +¥89", 12, AMBER, "bold")
    text(d, (36, 655), "消费总额不变 · 不自动修改以后交易", 11, MUTED)
    button(d, 724, "确认修改")
    return im


def correction_result():
    im, d = base("分类已更新", True)
    circle(d, (163, 111, 227, 175), TEAL2)
    text(d, (195, 140), "✓", 29, TEAL, "bold", "mm")
    text(d, (195, 195), "已修改这一笔", 20, INK, "bold", "mm")
    text(d, (195, 234), "便利店 · ¥ 89.00", 13, MUTED, anchor="mm")
    card(d, 284, 232)
    text(d, (37, 302), "分类金额变化", 15, INK, "bold")
    text(d, (37, 345), "餐饮", 13, INK)
    text(d, (349, 345), "¥ 8,640.50  →  ¥ 8,551.50", 12, INK, anchor="ra")
    line(d, (38, 382, 352, 382))
    text(d, (37, 397), "购物", 13, INK)
    text(d, (349, 397), "¥ 7,220.30  →  ¥ 7,309.30", 12, INK, anchor="ra")
    line(d, (38, 434, 352, 434))
    text(d, (37, 449), "已识别消费净额", 12, MUTED)
    text(d, (349, 449), "¥ 32,480.60  不变", 12, TEAL, "medium", "ra")
    card(d, 548, 79, fill=TEAL2)
    text(d, (37, 562), "原始账单仍可查看", 13, TEAL, "bold")
    text(d, (37, 590), "这次仅更新分类，不改变原交易。", 11, MUTED)
    text(d, (195, 682), "撤销本次修改", 12, TEAL, "medium", "mm")
    button(d, 724, "回到消费报告")
    return im


def group_transactions():
    im, d = base("选择这组交易", True)
    card(d, 104, 102, fill=TEAL2)
    text(d, (37, 118), "京东 · 6 笔", 16, TEAL, "bold")
    text(d, (37, 150), "组内合计 ¥ 1,260.00", 13, INK)
    text(d, (37, 176), "当前选中 5 笔 · ¥ 1,080.00", 11, TEAL, "medium")
    text(d, (24, 227), "逐笔选择", 17, INK, "bold")
    card(d, 265, 402)
    rows = [
        ("生活用品", "12 月 6 日 · 尾号 82", "¥ 328.00", True, False),
        ("日用品", "11 月 18 日 · 尾号 39", "¥ 224.00", True, False),
        ("数码配件", "10 月 3 日 · 已确认例外", "¥ 180.00", False, True),
        ("家居用品", "9 月 15 日 · 尾号 67", "¥ 200.00", True, False),
        ("洗护用品", "8 月 12 日 · 尾号 21", "¥ 180.00", True, False),
        ("厨房用品", "7 月 26 日 · 尾号 04", "¥ 148.00", True, False),
    ]
    for i, (name, detail, amount, selected, exception) in enumerate(rows):
        y = 273 + i * 65
        box(d, (37, y+12, 57, y+32), TEAL if selected else WHITE, 6,
            None if selected else LINE)
        if selected:
            text(d, (47, y+22), "✓", 11, WHITE, "bold", "mm")
        text(d, (70, y+1), name, 13, INK, "medium")
        text(d, (70, y+29), detail, 10, AMBER if exception else MUTED)
        text(d, (348, y+4), amount, 12, INK, anchor="ra")
        if i < 5:
            line(d, (38, y+60, 352, y+60))
    text(d, (195, 687), "已确认例外默认不选", 11, MUTED, anchor="mm")
    button(d, 724, "使用选中的 5 笔")
    return im


def custom_period():
    im, d = base("自定义时间", True)
    text(d, (24, 104), "选择要查看的日期", 17, INK, "bold")
    text(d, (24, 135), "选择期间不会改动已保存账单。", 12, MUTED)
    card(d, 180, 106)
    text(d, (37, 196), "开始日期", 11, MUTED)
    text(d, (37, 223), "2026 年 4 月 1 日", 16, INK, "medium")
    text(d, (213, 196), "结束日期", 11, TEAL)
    text(d, (213, 223), "2026 年 11 月 30 日", 16, TEAL, "bold")
    line(d, (195, 196, 195, 267))
    card(d, 308, 332)
    text(d, (37, 326), "‹", 25, MUTED)
    text(d, (195, 335), "2026 年 11 月", 16, INK, "bold", "mm")
    text(d, (346, 326), "›", 25, MUTED, anchor="ra")
    for i, day in enumerate("一二三四五六日"):
        text(d, (49 + i * 48, 383), day, 12, MUTED, anchor="mm")
    for row, week in enumerate(calendar.monthcalendar(2026, 11)):
        for col, day in enumerate(week):
            if day == 0:
                continue
            x, y = 49 + col * 48, 430 + row * 33
            if day == 30:
                circle(d, (x - 17, y - 17, x + 17, y + 17), TEAL)
            text(d, (x, y), str(day), 12, WHITE if day == 30 else INK,
                 "bold" if day == 30 else "regular", "mm")
    text(d, (36, 616), "已选择结束日期，可点开始日期再修改", 11, MUTED)
    card(d, 655, 53, fill=TEAL2)
    text(d, (36, 668), "本机账单覆盖 2025.12 — 2026.12", 12, TEAL, "medium")
    button(d, 724, "查看所选期间")
    return im


def natural_year():
    im, d = base("选择自然年", True)
    text(d, (24, 108), "选择一个年份查看", 17, INK, "bold")
    text(d, (24, 140), "数据覆盖 2025.12 — 2026.12", 12, MUTED)
    for y, year, detail, selected in [
        (184, "2026 年", "已有 1—12 月账单，12 月仍在进行", False),
        (296, "2025 年", "仅有 12 月账单，无法代表全年", True),
    ]:
        card(d, y, 96, fill=TEAL2 if selected else WHITE)
        text(d, (37, y + 13), year, 17, TEAL if selected else INK, "bold")
        text(d, (37, y + 50), detail, 12, AMBER if selected else MUTED)
        circle(d, (329, y + 36, 350, y + 57), TEAL if selected else WHITE,
               None if selected else LINE)
        if selected:
            text(d, (339, y + 46), "✓", 12, WHITE, "bold", "mm")
    card(d, 430, 134, fill=AMBER_BG)
    text(d, (37, 448), "先看已有数据，也能看清缺口", 15, AMBER, "bold")
    text(d, (37, 481), "选 2025 年会显示已有的 12 月交易，", 12, INK)
    text(d, (37, 507), "报告会持续提示全年数据不完整。", 12, INK)
    button(d, 724, "查看 2025 年")
    return im


def partial_year_report():
    im, d = base("消费概览")
    text(d, (24, 96), "2025 年 · 自然年", 12, MUTED)
    text(d, (360, 96), "切换期间  ›", 11, TEAL, "medium", "ra")
    text(d, (24, 122), "1 月 1 日—12 月 31 日", 11, MUTED)
    card(d, 146, 111, fill=AMBER_BG)
    text(d, (37, 161), "目前仅有 2025 年 12 月账单", 16, AMBER, "bold")
    text(d, (37, 197), "下方只统计已保存交易，不能代表全年。", 11, INK)
    text(d, (37, 223), "可继续导入其他月份的账单。", 11, MUTED)
    card(d, 278, 194, fill=TEAL)
    text(d, (38, 294), "已保存交易中的消费净额", 12, "#D6EEEA")
    text(d, (38, 325), "¥ 1,820.00", 29, WHITE, "bold")
    text(d, (38, 382), "已分类  ¥ 1,400.00", 14, WHITE, "medium")
    text(d, (38, 415), "待分类  ¥ 420.00", 14, WHITE, "medium")
    text(d, (38, 449), "另有 ¥ 60.00 性质待确认", 11, "#D6EEEA")
    text(d, (24, 503), "已有记录花在哪里", 17, INK, "bold")
    for y, label, amount in [(549, "餐饮", "¥ 500.00"),
                              (593, "购物", "¥ 450.00"),
                              (637, "居住", "¥ 300.00"),
                              (681, "交通", "¥ 150.00")]:
        text(d, (24, y), label, 13, INK)
        text(d, (360, y), amount, 12, INK, anchor="ra")
        line(d, (24, y + 32, 365, y + 32))
    nav(d, "概览")
    return im


def custom_period_report():
    im, d = base("消费概览")
    text(d, (24, 96), "自定义时间", 12, MUTED)
    text(d, (360, 96), "切换期间  ›", 11, TEAL, "medium", "ra")
    text(d, (24, 122), "2026 年 4 月 1 日—11 月 30 日", 11, MUTED)
    card(d, 155, 88, fill=TEAL2)
    text(d, (37, 169), "已按所选期间查看", 15, TEAL, "bold")
    text(d, (37, 203), "期间外交易仍保存在本机，不用重新导入。", 11, MUTED)
    card(d, 263, 200, fill=TEAL)
    text(d, (38, 279), "已保存交易中的消费净额", 12, "#D6EEEA")
    text(d, (38, 313), "¥ 20,400.00", 29, WHITE, "bold")
    text(d, (38, 366), "已分类  ¥ 18,900.00", 14, WHITE, "medium")
    text(d, (38, 402), "待分类  ¥ 1,500.00", 14, WHITE, "medium")
    text(d, (38, 438), "另有 ¥ 320.00 性质待确认", 11, "#D6EEEA")
    text(d, (24, 492), "这一期间花在哪里", 17, INK, "bold")
    for y, label, amount in [(536, "餐饮", "¥ 5,800.00"),
                              (577, "购物", "¥ 4,600.00"),
                              (618, "居住", "¥ 4,000.00"),
                              (659, "交通", "¥ 2,300.00"),
                              (700, "其他已分类", "¥ 2,200.00")]:
        text(d, (24, y), label, 13, INK)
        text(d, (360, y), amount, 12, INK, anchor="ra")
        line(d, (24, y + 29, 365, y + 29))
    nav(d, "概览")
    return im


screens = [
    ("01-first-use", first_use),
    ("02-import", importing),
    ("03-import-result", import_result),
    ("04-report", lambda: report(False)),
    ("05-periods", periods),
    ("06-workbench", workbench),
    ("07-group-confirm", confirm),
    ("08-report-after", lambda: report(True)),
    ("09-file-issue", import_issue),
    ("10-transfer", uncertain_transfer),
    ("11-categories", category_overview),
    ("12-dining", dining_detail),
    ("13-dining-transactions", dining_transactions),
    ("14-transaction-detail", transaction_detail),
    ("15-change-category", change_category),
    ("16-correction-result", correction_result),
    ("17-group-transactions", group_transactions),
    ("18-custom-period", custom_period),
    ("19-natural-year", natural_year),
    ("20-partial-year-report", partial_year_report),
    ("21-custom-period-report", custom_period_report),
]


def main():
    rendered = []
    for name, fn in screens:
        im = fn()
        im.save(OUT / f"{name}.png")
        rendered.append((name, im))
    gap, margin, label_h = 30, 40, 45
    canvas = Image.new("RGB", ((W * S + gap) * 4 + margin * 2 - gap,
                               (H * S + gap + label_h) * 2 + margin * 2 - gap), "#EAF0ED")
    d = ImageDraw.Draw(canvas)
    for idx, (name, im) in enumerate(rendered[:8]):
        col, row = idx % 4, idx // 4
        x = margin + col * (W * S + gap)
        y = margin + row * (H * S + gap + label_h)
        canvas.paste(im, (x, y))
        d.text((x, y + H * S + 7), name, fill=INK, font=font(14, "medium"))
    canvas.save(OUT / "overview.png")
    state_canvas = Image.new("RGB", (W * S * 2 + gap + margin * 2,
                                     H * S + label_h + margin * 2), "#EAF0ED")
    d = ImageDraw.Draw(state_canvas)
    for idx, (name, im) in enumerate(rendered[8:10]):
        x = margin + idx * (W * S + gap)
        state_canvas.paste(im, (x, margin))
        d.text((x, margin + H * S + 7), name, fill=INK, font=font(14, "medium"))
    state_canvas.save(OUT / "edge-states.png")
    explore_canvas = Image.new("RGB", (W * S * 2 + gap + margin * 2,
                                       H * S + label_h + margin * 2), "#EAF0ED")
    d = ImageDraw.Draw(explore_canvas)
    for idx, (name, im) in enumerate(rendered[10:12]):
        x = margin + idx * (W * S + gap)
        explore_canvas.paste(im, (x, margin))
        d.text((x, margin + H * S + 7), name, fill=INK, font=font(14, "medium"))
    explore_canvas.save(OUT / "report-details.png")
    trace_canvas = Image.new("RGB", (W * S * 4 + gap * 3 + margin * 2,
                                     H * S + label_h + margin * 2), "#EAF0ED")
    d = ImageDraw.Draw(trace_canvas)
    for idx, (name, im) in enumerate(rendered[12:16]):
        x = margin + idx * (W * S + gap)
        trace_canvas.paste(im, (x, margin))
        d.text((x, margin + H * S + 7), name, fill=INK, font=font(14, "medium"))
    trace_canvas.save(OUT / "trace-and-correct.png")
    scope_canvas = Image.new("RGB", (W * S * 2 + gap + margin * 2,
                                     H * S + label_h + margin * 2), "#EAF0ED")
    d = ImageDraw.Draw(scope_canvas)
    for idx, (name, im) in enumerate([rendered[6], rendered[16]]):
        x = margin + idx * (W * S + gap)
        scope_canvas.paste(im, (x, margin))
        d.text((x, margin + H * S + 7), name, fill=INK, font=font(14, "medium"))
    scope_canvas.save(OUT / "group-scope.png")

    period_canvas = Image.new("RGB", (W * S * 4 + gap * 3 + margin * 2,
                                      H * S + label_h + margin * 2), "#EAF0ED")
    d = ImageDraw.Draw(period_canvas)
    for idx, (name, im) in enumerate([rendered[4], rendered[17], rendered[18], rendered[19]]):
        x = margin + idx * (W * S + gap)
        period_canvas.paste(im, (x, margin))
        d.text((x, margin + H * S + 7), name, fill=INK, font=font(14, "medium"))
    period_canvas.save(OUT / "period-selection.png")

    period_results = Image.new("RGB", (W * S * 2 + gap + margin * 2,
                                      H * S + label_h + margin * 2), "#EAF0ED")
    d = ImageDraw.Draw(period_results)
    for idx, (name, im) in enumerate([rendered[20], rendered[19]]):
        x = margin + idx * (W * S + gap)
        period_results.paste(im, (x, margin))
        d.text((x, margin + H * S + 7), name, fill=INK, font=font(14, "medium"))
    period_results.save(OUT / "period-results.png")

    board = Image.new("RGB", (3000, 1650), "#EAF0ED")
    bd = ImageDraw.Draw(board)
    bd.text((90, 55), "个人消费账单 App · 使用体验原型", fill=INK,
            font=ImageFont.truetype(BOLD, 62))
    bd.text((92, 141), "从第一次导入，到看清花费，再到只确认需要判断的交易", fill=MUTED,
            font=ImageFont.truetype(FONT, 32))
    bd.rounded_rectangle((90, 213, 437, 259), radius=23, fill=TEAL2)
    bd.text((111, 221), "静态设计 · 虚构样例", fill=TEAL,
            font=ImageFont.truetype(MED, 24))
    board_steps = [
        ("01  开始", "01-first-use.png"),
        ("02  选账单", "02-import.png"),
        ("03  看导入结果", "03-import-result.png"),
        ("04  看分类报告", "04-report.png"),
        ("05  少量确认", "07-group-confirm.png"),
    ]
    screen_w, screen_h, gap, start_x = 495, 1071, 86, 90
    for i, (label, file_name) in enumerate(board_steps):
        x = start_x + i * (screen_w + gap)
        bd.text((x, 276), label, fill=INK,
                font=ImageFont.truetype(MED, 30))
        bd.rounded_rectangle((x-3, 321, x+screen_w+3, 321+screen_h+6),
                             radius=12, fill=WHITE)
        shot = Image.open(OUT / file_name).resize((screen_w, screen_h), Image.Resampling.LANCZOS)
        board.paste(shot, (x, 324))
        if i < len(board_steps)-1:
            bd.text((x+screen_w+22, 830), "→", fill=TEAL,
                    font=ImageFont.truetype(MED, 40))
    bd.rounded_rectangle((90, 1430, 2910, 1591), radius=25, fill=WHITE)
    bd.text((125, 1454), "以后打开直接看已保存报告；统计期间随时切换，不必重新导入。", fill=INK,
            font=ImageFont.truetype(MED, 30))
    bd.text((125, 1511), "重叠交易自动去重；不确定金额单列；错分可查看原始来源并逐笔修正。", fill=MUTED,
            font=ImageFont.truetype(FONT, 27))
    board.save(OUT / "review-board.png")


if __name__ == "__main__":
    main()
