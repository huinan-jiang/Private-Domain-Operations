#!/usr/bin/env python3
"""修正5月会员文案中的事实性错误 + 小课包文案瑕疵，写入石墨"""
import subprocess, json

GUID = "kyY7v4WpxbRzf6xR"
SHEET = "百科私域推送"
SHIMO_DIR = "/Users/kanyun/Downloads/开发相关/shimo-manager"

def shimo_write(range_str, values):
    full_range = f"{SHEET}!{range_str}"
    values_json = json.dumps(values, ensure_ascii=False)
    cmd = f"bash scripts/write-sheet-values.sh '{GUID}' '{full_range}' '{values_json}'"
    r = subprocess.run(cmd, shell=True, cwd=SHIMO_DIR, capture_output=True, text=True, timeout=30)
    status = "OK" if r.returncode == 0 else "FAIL"
    print(f"  {range_str}: {status} {r.stderr.strip().split(chr(10))[-1]}")

LINK_C = "https://yfdurl14.com/ApspeE"
LINK_D = "https://yfdurl14.com/Aq8mxT"
LINK_E = "https://yfdurl14.com/ApANVv"

def make(cat, opening, knowledge, link, guide):
    return f"📚【{cat}】百科科普课堂\n{opening}{knowledge}\n\n斑马百科会员首月仅需5️⃣9️⃣元\n{link}\n{guide}"

print("=" * 50)
print("修正会员文案")
print("=" * 50)

# 05-02 行251 天文
print("\n[1/5] 05-02 天文")
c, o, k, g = "天文", "科学小课堂：", "月球表面的月壤，是岩石经数十亿年太空风化后形成的细小颗粒。", "🌟给孩子最好的科普启蒙"
shimo_write("D251:E251", [[make(c,o,k,LINK_D,g), make(c,o,k,LINK_E,g)]])

# 05-04 行253 化学
print("\n[2/5] 05-04 化学")
c, o, k, g = "化学", "你知道吗？", "火山喷发时释放的二氧化硫气体，遇水会形成酸雨。", "🌟让孩子拥抱知识海洋"
shimo_write("D253:E253", [[make(c,o,k,LINK_D,g), make(c,o,k,LINK_E,g)]])

# 05-15 行264 化学
print("\n[3/5] 05-15 化学")
c, o, k, g = "化学", "你发现了吗？", "肥皂泡其实是水和表面活性剂组成的超薄三层膜，包裹着空气。", "🌟陪孩子探秘科学世界"
shimo_write("D264:E264", [[make(c,o,k,LINK_D,g), make(c,o,k,LINK_E,g)]])

# 05-26 行275 化学 (周二，C列也有)
print("\n[4/5] 05-26 化学 (含C列)")
c, o, k, g = "化学", "有个秘密，", "夏日炎炎，冰棍融化变成水，这是固态变液态的熔化现象。", "🌟带孩子认识更多知识"
shimo_write("C275:E275", [[make(c,o,k,LINK_C,g), make(c,o,k,LINK_D,g), make(c,o,k,LINK_E,g)]])

# 05-31 行280 地理
print("\n[5/5] 05-31 地理")
c, o, k, g = "地理", "你知道吗？", "敦煌月牙泉藏于鸣沙山中，因地下泉水补给而在沙漠中形成奇观。", "🌟给孩子最好的成长礼物"
shimo_write("D280:E280", [[make(c,o,k,LINK_D,g), make(c,o,k,LINK_E,g)]])

print("\n✅ 会员文案修正完成")
