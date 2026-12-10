"""Render static review screens. All records and amounts are fictional."""
from pathlib import Path
import sys
from PIL import Image, ImageDraw

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "PRT-001-v0.7"))
import render as ui

W, H, S = ui.W, ui.H, ui.S
INK, MUTED, TEAL, BG, WHITE, LINE = ui.INK, ui.MUTED, ui.TEAL, ui.BG, ui.WHITE, ui.LINE
BLUE, GOLD, RED = "#487EA5", "#D2A454", "#B76555"


def top(title, sub=None, back=False):
    im, d = ui.base(title, back, sub)
    return im, d


def label(d, x, y, value, size=13, color=INK, weight="regular", anchor=None):
    ui.text(d, (x, y), value, size, color, weight, anchor)


def c(d, y, h, fill=WHITE):
    ui.card(d, y, h, fill=fill)


def btn(d, y, value, secondary=False):
    ui.button(d, y, value, secondary=secondary)


def tag(d, x, y, value, color=TEAL, fill="#E4F3F0", width=None):
    width = width or (len(value) * 13 + 20)
    ui.box(d, (x, y, x+width, y+27), fill, 13)
    label(d, x+width/2, y+13, value, 11, color, "medium", "mm")


def first():
    im, d = top("知账")
    ui.box(d, (0, 110, 390, 406), "#E7F4F0")
    label(d, 24, 140, "把分散账单，", 30, INK, "bold")
    label(d, 24, 184, "看成一笔明白账。", 29, INK, "bold")
    label(d, 25, 253, "微信 · 支付宝 · 云闪付 · 银行卡", 15, TEAL, "medium")
    label(d, 25, 284, "导入后按分类、月份和来源看消费。", 14)
    label(d, 25, 312, "支付与退费拿不准？留给你比对。", 14)
    c(d, 373, 97)
    label(d, 38, 391, "多来源账单一起整理", 17, INK, "bold")
    label(d, 38, 425, "本机保存 · 交叉导入去重 · 随时补充", 12, MUTED)
    for y, no, head, body in [(515,"01","选来源与文件","可分批导入不同平台"),
                              (580,"02","看图表报告","期间可切换，不必重导"),
                              (645,"03","处理存疑订单","先比对，再合并、删除或修改")]:
        label(d, 28, y, no, 15, TEAL, "bold")
        label(d, 72, y-2, head, 16, INK, "medium")
        label(d, 72, y+24, body, 12, MUTED)
    btn(d, 724, "导入账单")
    label(d, 195, 796, "静态原型 · 虚构样例", 11, MUTED, anchor="mm")
    return im


def sources():
    im, d = top("导入账单", "先选来源，再选择本机文件", True)
    for y, name, desc, code, color in [
        (131,"微信","账单导出文件","微","#E6F4E9"),
        (219,"支付宝","账单导出文件","支","#E7F2FA"),
        (307,"云闪付","交易明细文件","云","#FAEDE9"),
        (395,"银行卡","银行流水文件；选择发卡行","银","#F7F0E1")]:
        c(d,y,76)
        ui.box(d,(34,y+16,77,y+59),color,12)
        label(d,55,y+36,code,16,INK,"bold","mm")
        label(d,91,y+13,name,16,INK,"bold")
        label(d,91,y+42,desc,11,MUTED)
        label(d,345,y+26,"+",22,TEAL,anchor="mm")
    label(d,24,499,"本次已选 · 4 份",17,INK,"bold")
    for y, name, source in [(533,"微信账单.xlsx","微信"),(584,"支付宝账单.csv","支付宝"),
                            (635,"云闪付明细.csv","云闪付"),(686,"招商银行流水.csv","银行卡")]:
        c(d,y,45)
        label(d,34,y+9,name,13,INK,"medium")
        tag(d,291,y+9,source,TEAL,"#E4F3F0",65)
    btn(d,754,"开始整理 4 份文件")
    return im


def imported():
    im,d=top("导入结果","不同来源已合入本机账本",True)
    c(d,134,150)
    label(d,37,153,"本批整理",16,INK,"bold")
    for x,n,t in [(72,"716","新增"),(177,"82","已去重"),(290,"2","存疑订单")]:
        label(d,x,195,n,26,TEAL if x!=290 else GOLD,"bold","mt")
        label(d,x,248,t,12,MUTED,anchor="mt")
    label(d,24,314,"来源覆盖",17,INK,"bold")
    for y,name,n in [(354,"微信","280 笔"),(403,"支付宝","200 笔"),
                     (452,"云闪付","140 笔"),(501,"银行卡","96 笔")]:
        c(d,y,43)
        label(d,37,y+12,name,14,INK,"medium")
        label(d,350,y+12,n,13,TEAL,anchor="ra")
    c(d,564,84,"#FFF3E6")
    label(d,36,576,"2 组需要比对",15,ui.AMBER,"bold")
    label(d,36,601,"支付后退费、跨来源疑似同笔",12,INK)
    label(d,36,625,"查看存疑订单  →",12,ui.AMBER,"medium")
    label(d,24,671,"已保存数据：2025.12 — 2026.12",13,INK)
    label(d,24,696,"存疑金额在报告中单列提示",11,MUTED)
    btn(d,748,"查看图表报告")
    return im


def donut(d, cx, cy, values, colors):
    box=(int((cx-66)*S),int((cy-66)*S),int((cx+66)*S),int((cy+66)*S))
    start=-90
    total=sum(values)
    for value,color in zip(values,colors):
        stop=start+360*value/total
        d.arc(box,start,stop,fill=color,width=26*S)
        start=stop
    ui.circle(d,(cx-43,cy-43,cx+43,cy+43),WHITE)


def report(after=False):
    im,d=top("消费概览")
    label(d,24,102,"本机账单 · 2025.12—2026.12",12,MUTED)
    x=20
    for txt,w in [("近一年",74),("近三个月",88),("自定义",74),("自然年",74)]:
        ui.pill(d,x,132,txt,txt=="近一年",w);x+=w+8
    label(d,24,179,"截至 12 月 9 日 23:59 · 不含今天",11,MUTED)
    c(d,208,112,TEAL)
    label(d,38,222,"已识别消费净额",13,"#D6EEEA")
    label(d,38,239,"¥ 12,432.00" if after else "¥ 12,480.00",30,WHITE,"bold")
    label(d,38,282,"已分类 ¥12,432 · 待分类 ¥0" if after else "已分类 ¥12,480 · 待分类 ¥0",10,"#D6EEEA")
    label(d,38,300,"性质待确认 ¥0 · 查看来源  ›" if after else "性质待确认 ¥0 · 退款 ¥48 · 看存疑  ›",10,"#D6EEEA")
    c(d,333,248)
    label(d,37,350,"消费结构",17,INK,"bold")
    vals=[4000,3152 if after else 3200,2400,1800,1080]
    cols=[TEAL,"#66A99A",BLUE,GOLD,"#C9D5CC"]
    donut(d,108,461,vals,cols)
    label(d,108,446,"5 类",14,INK,"bold","mm")
    label(d,108,474,"已归类",10,MUTED,anchor="mm")
    for i,(name,amount,color) in enumerate(zip(["餐饮","购物","居住","交通","其他"],vals,cols)):
        y=386+i*35
        ui.box(d,(202,y+8,212,y+18),color,3)
        label(d,221,y,name,12,INK)
        label(d,350,y,f"¥ {amount:,}",12,INK,anchor="ra")
    label(d,24,603,"最近 8 个月走势",17,INK,"bold")
    c(d,640,100)
    for i,h in enumerate([29,43,51,35,63,53,67,60]):
        x=44+i*39
        ui.box(d,(x,712-h,x+19,712),TEAL if i==7 else "#9CCDC2",4)
    label(d,42,718,"5 月",10,MUTED)
    label(d,334,718,"12 月",10,MUTED,anchor="ra")
    ui.nav(d,"概览")
    return im


def chart_detail():
    im,d=top("来源与趋势","近一年 · 四种来源；按已整理交易统计",True)
    label(d,24,130,"来源构成",18,INK,"bold")
    c(d,171,276)
    vals=[5000,4000,2000,1480]
    cols=[TEAL,BLUE,GOLD,"#93B6A2"]
    donut(d,108,300,vals,cols)
    label(d,108,290,"¥12,480",15,INK,"bold","mm")
    for i,(name,amount,color) in enumerate(zip(["微信","支付宝","云闪付","银行卡"],vals,cols)):
        y=219+i*48
        ui.box(d,(194,y+8,205,y+19),color,3)
        label(d,214,y,name,13,INK)
        label(d,351,y,f"¥ {amount:,}",12,INK,anchor="ra")
    label(d,24,470,"最近 8 个月比较",18,INK,"bold")
    c(d,510,191)
    heights=[42,66,72,58,88,79,102,93]
    for i,h in enumerate(heights):
        x=44+i*39
        ui.box(d,(x,659-h,x+19,659),TEAL if i==7 else "#9CCDC2",3)
    label(d,46,668,"5 月",11,MUTED)
    label(d,339,668,"12 月",11,MUTED,anchor="ra")
    label(d,24,717,"同笔跨来源只计一次；来源归属规则待确认",11,MUTED)
    btn(d,753,"返回报告",True)
    return im


def suspected():
    im,d=top("存疑订单","先比对来源，再决定怎么处理",True)
    c(d,131,91,"#FFF3E6")
    label(d,36,148,"待你处理 · 2 组",17,ui.AMBER,"bold")
    label(d,36,181,"未确认的退款不会自动冲减报告",12,INK)
    c(d,246,190)
    tag(d,35,263,"支付后退费",ui.AMBER,"#FFF3E6",100)
    label(d,35,302,"星河书店 · 同一订单候选",16,INK,"bold")
    label(d,35,337,"支付宝支付  ¥128.00",14,INK)
    label(d,35,365,"银行卡退费  ¥48.00",14,INK)
    label(d,35,402,"比对两条记录  →",13,TEAL,"medium")
    c(d,453,155)
    tag(d,35,470,"跨来源同笔？",ui.AMBER,"#FFF3E6",112)
    label(d,35,510,"云闪付 / 银行卡 · ¥68.00",16,INK,"bold")
    label(d,35,548,"时间相近，交易标识尚待核对",12,MUTED)
    label(d,35,578,"查看两条记录  →",13,TEAL,"medium")
    label(d,24,638,"报告中的待处理提示会保留到你作决定",12,MUTED)
    btn(d,748,"返回报告",True)
    return im


def comparison():
    im,d=top("比对存疑订单","星河书店 · 支付与退费候选",True)
    for y,kind,source,amt,date,ref in [
        (134,"原支付","支付宝","− ¥128.00","12 月 1 日 14:20","订单尾号 8621"),
        (303,"后续退费","银行卡","+ ¥48.00","12 月 5 日 11:08","退款单尾号 4473")]:
        c(d,y,151)
        tag(d,35,y+13,kind,TEAL,"#E4F3F0",72)
        label(d,350,y+16,source,12,MUTED,anchor="ra")
        label(d,35,y+51,amt,25,INK,"bold")
        label(d,35,y+99,date+" · "+ref,11,MUTED)
        label(d,35,y+121,"查看原始来源  ›",11,TEAL)
    c(d,478,94,"#FFF3E6")
    label(d,35,493,"建议比对依据",14,ui.AMBER,"bold")
    label(d,35,523,"商户相同；退费晚于支付；金额可部分对应",11,INK)
    label(d,35,548,"仍需你判断，不自动关联",11,ui.AMBER)
    c(d,590,75)
    label(d,35,607,"若确认合并",13,MUTED)
    label(d,35,632,"¥128.00 − ¥48.00 = 净消费 ¥80.00",15,TEAL,"bold")
    btn(d,690,"选择处理方式")
    btn(d,753,"暂不处理",True)
    return im


def actions():
    im=comparison()
    d=ImageDraw.Draw(im)
    ui.box(d,(0,130,390,820),"#D8E2DE")
    ui.box(d,(0,323,390,820),WHITE,24)
    label(d,24,345,"如何处理这两条记录？",20,INK,"bold")
    for y,title,sub in [(394,"合并支付与退费","预览净消费 ¥80.00，保留两条原始来源"),
                        (468,"删除原支付","预览统计变化；可撤销"),
                        (542,"删除后续退费","预览统计变化；可撤销"),
                        (616,"修改原支付","单独改金额、日期或备注"),
                        (690,"修改后续退费","单独改金额、日期或备注")]:
        label(d,32,y,title,15,TEAL,"medium")
        label(d,32,y+26,sub,11,MUTED)
        ui.line(d,(25,y+57,365,y+57))
    label(d,195,786,"取消 · 返回比对",12,MUTED,anchor="mm")
    return im


def edit():
    im,d=top("修改一条记录","示例：修改后续退费；原始字段仍可追溯",True)
    c(d,139,87)
    label(d,35,156,"当前选择",12,MUTED)
    label(d,35,185,"银行卡退费  + ¥48.00",17,INK,"bold")
    for y,name,value in [(258,"金额","¥ 48.00"),(342,"交易日期","2026-12-05"),(426,"备注","星河书店部分退费")]:
        c(d,y,72)
        label(d,35,y+10,name,11,MUTED)
        label(d,35,y+32,value,16,INK,"medium")
        label(d,346,y+34,"编辑 ›",12,TEAL,anchor="ra")
    c(d,522,107,"#FFF3E6")
    label(d,35,539,"保存前预览",14,ui.AMBER,"bold")
    label(d,35,569,"如将退费改为 ¥40：合并后净消费 ¥88",12,INK)
    label(d,35,596,"原始导入值 ¥48 保留，修改原因另记",11,MUTED)
    label(d,24,660,"键盘与日期选择在双端分别细化",11,MUTED)
    btn(d,704,"保存这条修改")
    return im


def remove():
    im,d=top("删除一条记录","示例：选择删除后续退费",True)
    c(d,143,108)
    label(d,36,161,"本次选择",12,MUTED)
    label(d,36,191,"银行卡退费 · ¥48.00",18,INK,"bold")
    label(d,36,222,"原支付 ¥128.00 保留",12,MUTED)
    c(d,278,153,"#FFF3E6")
    label(d,36,297,"删除前预览",15,ui.AMBER,"bold")
    label(d,36,335,"删除退费：不冲减原支付",13,INK)
    label(d,36,364,"当前报告仍为 ¥12,480.00",13,INK)
    label(d,36,394,"删除原支付则需重新计算，分别预览",11,MUTED)
    label(d,24,467,"仅作用于选中的这一条；保留可恢复记录",12,MUTED)
    btn(d,690,"确认删除后续退费")
    btn(d,754,"取消并返回",True)
    return im


def merged():
    im,d=top("处理完成","两条记录已关联，保留原始来源",True)
    c(d,142,220)
    label(d,36,163,"星河书店 · 支付后部分退费",17,INK,"bold")
    label(d,36,209,"支付",13,MUTED)
    label(d,348,209,"¥128.00",14,INK,anchor="ra")
    label(d,36,250,"退费",13,MUTED)
    label(d,348,250,"− ¥48.00",14,INK,anchor="ra")
    ui.line(d,(36,286,350,286))
    label(d,36,305,"净消费",14,TEAL,"bold")
    label(d,348,304,"¥80.00",21,TEAL,"bold","ra")
    c(d,388,128,"#E4F3F0")
    label(d,36,405,"报告变化",14,TEAL,"bold")
    label(d,36,438,"已识别消费：¥12,480 → ¥12,432",13,INK)
    label(d,36,469,"购物：¥3,200 → ¥3,152",13,INK)
    label(d,24,549,"此示例退费与支付在同一统计期间。",12,MUTED)
    label(d,24,577,"跨期间归属、其他退款行仍需单独确认。",12,MUTED)
    btn(d,690,"查看更新后的报告")
    btn(d,754,"撤销本次处理",True)
    return im


SCREENS=[("01-first-use.png",first),("02-sources.png",sources),("03-import-result.png",imported),
         ("04-chart-report.png",report),("05-suspected-list.png",suspected),
         ("06-compare-refund.png",comparison),("07-actions.png",actions),
         ("08-edit-one.png",edit),("09-delete-one.png",remove),("10-merged-result.png",merged),
         ("11-report-after.png",lambda:report(True)),("12-source-charts.png",chart_detail)]


def board(name, selected, title, subtitle):
    gap=33*S; margin=44*S; cell_w=W*S
    width=margin*2+len(selected)*cell_w+(len(selected)-1)*gap
    height=H*S+200*S
    im=Image.new("RGB",(width,height),"#EAF0ED")
    d=ImageDraw.Draw(im)
    d.text((margin,20*S),title,font=ui.font(25,"bold"),fill=INK)
    d.text((margin,62*S),subtitle,font=ui.font(13),fill=MUTED)
    for i,(caption,filename) in enumerate(selected):
        x=margin+i*(cell_w+gap)
        d.text((x,112*S),caption,font=ui.font(14,"medium"),fill=INK)
        im.paste(Image.open(HERE/filename),(x,143*S))
    im.save(HERE/name)


if __name__=="__main__":
    for name,fn in SCREENS:
        fn().save(HERE/name)
    board("review-board.png",[("01 多来源导入","02-sources.png"),("02 图表报告","04-chart-report.png"),
          ("03 存疑订单","05-suspected-list.png"),("04 比对退款","06-compare-refund.png"),
          ("05 选择处理","07-actions.png")],"个人消费账本 · 多来源与存疑订单","静态原型 · 虚构数据 · 支付 ¥128 / 退费 ¥48 → 净消费 ¥80")
    board("resolution-board.png",[("合并后金额","10-merged-result.png"),("更新报告","11-report-after.png"),
          ("修改任一条","08-edit-one.png"),("删除任一条","09-delete-one.png")],
          "存疑订单的处理结果","先预览影响，再操作；合并、删除原支付或退费、修改原支付或退费")
