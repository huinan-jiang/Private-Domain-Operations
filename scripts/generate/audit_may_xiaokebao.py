#!/usr/bin/env python3
"""
审核石墨表格中5月(0501-0531)小课包社群文案(G列)的事实性错误。
使用智谱 glm-4-plus 进行审核。
"""

import json
import re
import time
import sys

from zhipuai import ZhipuAI

# ── 配置 ──
DATA_FILE = "/Users/kanyun/.claude/projects/-Users-kanyun-Documents-----/b28405d0-bd43-4310-8a5f-a35cb64c5010/tool-results/bqw1bop6r.txt"
API_KEY = "d8c5ab6aadbe46c78d74ac8849fee2e4.tKEySxr3Kq9YLsgi"

# 小课包14个主题循环
THEMES_CYCLE = [
    "蘑菇", "火星", "月球", "钟表", "建筑里的神兽",
    "有毒生物", "伪装大师", "非洲动物", "故宫", "敦煌", "钱币",
    "四大发明", "极地动物", "长江黄河"
]

# 主题关键词映射（用于从文案中识别主题）
THEME_KEYWORDS = {
    "蘑菇": ["蘑菇", "菌", "菇"],
    "火星": ["火星", "太空", "宇航"],
    "月球": ["月球", "探月", "月相"],
    "钟表": ["钟表", "时间", "齿轮", "时钟"],
    "建筑里的神兽": ["神兽", "古建", "建筑"],
    "有毒生物": ["毒", "毒物", "毒王"],
    "伪装大师": ["伪装", "隐身", "变色"],
    "非洲动物": ["非洲", "草原"],
    "故宫": ["故宫", "紫禁城", "宫殿"],
    "敦煌": ["敦煌", "壁画"],
    "钱币": ["钱币", "财商", "流通"],
    "四大发明": ["四大发明", "造纸", "火药", "指南针", "印刷"],
    "极地动物": ["极地", "极地生物", "极地生命"],
    "长江黄河": ["长江", "黄河", "母亲河"],
}


def load_data():
    """从txt文件读取JSON数据"""
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        content = f.read()

    # 提取JSON部分（跳过前面的说明文字）
    json_start = content.index("{")
    json_str = content[json_start:]
    data = json.loads(json_str)
    return data["values"]


def extract_may_g_column(rows):
    """提取5月(0501-0531)的G列数据"""
    results = []
    for row in rows:
        date_str = row[0] if row[0] else ""
        # 匹配 05-XX 格式
        if date_str.startswith("05-"):
            g_value = row[6] if len(row) > 6 else None  # G列 = index 6
            if g_value and g_value.strip():
                results.append({
                    "date": date_str,
                    "weekday": row[1] if len(row) > 1 else "",
                    "g_text": g_value,
                })
    return results


def parse_copy(text):
    """解析文案，提取主题名、标题行、卖点"""
    lines = text.strip().split("\n")

    title_line = lines[0] if lines else ""
    # 第二行通常是链接，跳过
    # 之后的非空非链接行是卖点，直到遇到空行或 🧧
    selling_points = []
    link_lines = []
    for i, line in enumerate(lines):
        if i == 0:
            continue
        stripped = line.strip()
        if stripped.startswith("http"):
            link_lines.append(stripped)
            continue
        if stripped.startswith("🧧") or stripped == "":
            break
        # 跳过装饰行
        if all(c in "┌┐└┘┏┓┗┛╔╗╚╝━─═⭐✨💫🎭🍃🔑🗝️ " for c in stripped):
            continue
        selling_points.append(stripped)

    # 识别主题
    detected_theme = None
    full_text = title_line + " " + " ".join(selling_points)
    for theme, keywords in THEME_KEYWORDS.items():
        for kw in keywords:
            if kw in full_text:
                detected_theme = theme
                break
        if detected_theme:
            break

    return {
        "title": title_line,
        "selling_points": selling_points,
        "detected_theme": detected_theme,
    }


def audit_with_ai(client, date, weekday, parsed, raw_text):
    """使用智谱AI审核单条文案"""
    sp_text = "\n".join(parsed["selling_points"]) if parsed["selling_points"] else "(无卖点)"
    detected = parsed["detected_theme"] or "(未识别)"

    prompt = f"""你是一位严谨的儿童科普产品文案审核专家。请审核以下"斑马百科小课包"的社群推送文案，检查是否存在事实性错误。

## 待审核文案
- 日期: {date} ({weekday})
- 标题行: {parsed['title']}
- 卖点:
{sp_text}
- 自动识别的主题: {detected}

## 完整原文（供参考）
{raw_text}

## 背景
斑马百科小课包是面向儿童的3D动画科普产品，有14个主题循环推送：
蘑菇、火星、月球、钟表、建筑里的神兽、有毒生物、伪装大师、非洲动物、故宫、敦煌、钱币、四大发明、极地动物、长江黄河。

## 审核重点
1. **主题匹配**: 标题和卖点的内容是否与标识的主题一致？例如"蘑菇"主题不应出现火星内容，"钟表"主题不应出现动物内容。
2. **科学准确性**: 卖点中的科学描述是否准确？是否存在常识性错误？
3. **夸大或误导**: 是否有夸张、误导性表述？

## 输出格式
请按以下格式输出：
- 结论: [通过/存疑/有误]
- 问题详述: （如果有问题，列出具体问题；如果通过则写"无"）
"""

    try:
        response = client.chat.completions.create(
            model="glm-4-plus",
            messages=[{"role": "user", "content": prompt}],
            temperature=0.1,
            max_tokens=800,
        )
        return response.choices[0].message.content.strip()
    except Exception as e:
        return f"[API调用失败] {e}"


def main():
    print("=" * 70)
    print("小课包社群文案(G列) 5月审核 —— 智谱 glm-4-plus")
    print("=" * 70)

    # 1. 加载数据
    print("\n[1] 读取石墨数据...")
    rows = load_data()
    print(f"    共 {len(rows)} 行数据")

    # 2. 提取5月G列
    print("[2] 提取 05-01 ~ 05-31 的 G 列...")
    may_items = extract_may_g_column(rows)
    print(f"    找到 {len(may_items)} 条有内容的G列文案")

    # 检查哪些日期G列为空
    all_may_dates = [f"05-{d:02d}" for d in range(1, 32)]
    found_dates = {item["date"] for item in may_items}
    empty_dates = [d for d in all_may_dates if d not in found_dates]
    if empty_dates:
        # 检查是否在数据范围内
        data_dates = {row[0] for row in rows if row[0]}
        missing_in_data = [d for d in empty_dates if d not in data_dates]
        empty_in_data = [d for d in empty_dates if d in data_dates]
        if empty_in_data:
            print(f"    G列为空的日期: {', '.join(empty_in_data)}")
        if missing_in_data:
            print(f"    不在数据范围内: {', '.join(missing_in_data)}")

    # 3. 解析文案
    print("[3] 解析文案结构...")
    for item in may_items:
        item["parsed"] = parse_copy(item["g_text"])
        theme = item["parsed"]["detected_theme"] or "?"
        print(f"    {item['date']} ({item['weekday']}): 主题={theme}, "
              f"标题={item['parsed']['title'][:30]}...")

    # 4. AI审核
    print("\n[4] 开始AI审核（共{}条）...\n".format(len(may_items)))
    client = ZhipuAI(api_key=API_KEY)

    results = []
    for i, item in enumerate(may_items):
        date = item["date"]
        weekday = item["weekday"]
        parsed = item["parsed"]
        raw = item["g_text"]

        print(f"--- [{i+1}/{len(may_items)}] {date} ({weekday}) 主题: {parsed['detected_theme'] or '?'} ---")
        result = audit_with_ai(client, date, weekday, parsed, raw)
        results.append({
            "date": date,
            "weekday": weekday,
            "theme": parsed["detected_theme"],
            "title": parsed["title"],
            "audit_result": result,
        })
        print(result)
        print()

        # 避免速率限制
        if i < len(may_items) - 1:
            time.sleep(1)

    # 5. 汇总
    print("\n" + "=" * 70)
    print("审核汇总")
    print("=" * 70)

    issues = []
    passed = []
    for r in results:
        if "有误" in r["audit_result"] or "存疑" in r["audit_result"]:
            issues.append(r)
        else:
            passed.append(r)

    print(f"\n通过: {len(passed)} 条")
    print(f"存疑/有误: {len(issues)} 条")

    if issues:
        print("\n--- 需要关注的文案 ---")
        for r in issues:
            print(f"\n  [{r['date']}] ({r['weekday']}) 主题: {r['theme']}")
            print(f"  标题: {r['title']}")
            # 提取"问题详述"部分
            audit = r["audit_result"]
            print(f"  审核意见:")
            for line in audit.split("\n"):
                print(f"    {line}")

    print("\n审核完成。")


if __name__ == "__main__":
    main()
