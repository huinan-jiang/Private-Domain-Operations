#!/usr/bin/env python3
"""审核5月会员社群文案(D列)的科普知识点事实准确性"""

import json
import re
import time

from zhipuai import ZhipuAI

client = ZhipuAI(api_key="d8c5ab6aadbe46c78d74ac8849fee2e4.tKEySxr3Kq9YLsgi")

DATA_FILE = "/Users/kanyun/.claude/projects/-Users-kanyun-Documents-----/b28405d0-bd43-4310-8a5f-a35cb64c5010/tool-results/bqw1bop6r.txt"


def fact_check(knowledge, category):
    check_prompt = f"""你是一个严谨的科学事实审核专家。请审核以下面向儿童的科普知识是否准确。

类别：{category}
知识点：{knowledge}

请从以下角度严格审核：
1. 事实是否正确（最重要！任何科学错误都不能通过）
2. 表述是否准确（不能有歧义或误导）
3. 概念是否混淆
4. 是否适合儿童科普

请只输出JSON格式：
{{"pass": true或false, "reason": "简短说明原因"}}"""

    response = client.chat.completions.create(
        model="glm-4-plus",
        messages=[
            {"role": "system", "content": "你是一个严谨的科学事实审核专家。只输出JSON。"},
            {"role": "user", "content": check_prompt},
        ],
        temperature=0.1,
        top_p=0.9,
    )
    return response.choices[0].message.content.strip()


def parse_content(text):
    """从D列文案中解析学科类别和知识点"""
    # 提取学科: 📚【XXX】百科科普课堂
    cat_match = re.search(r"【(.+?)】", text)
    category = cat_match.group(1) if cat_match else "未知"

    # 提取知识点: 第二行（开头语+知识点），在"斑马百科"之前的内容
    lines = text.split("\n")
    # 知识点在第二行（index 1），到空行之前
    knowledge = ""
    for i, line in enumerate(lines):
        if i == 0:
            continue  # 跳过标题行
        if line.strip() == "":
            break  # 遇到空行停止
        knowledge += line.strip()

    return category, knowledge


def main():
    # 读取数据文件
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        content = f.read()

    # 提取JSON部分（跳过文件头部的描述行）
    json_start = content.index("{")
    json_str = content[json_start:]
    data = json.loads(json_str)
    rows = data["values"]

    # 筛选05-01到05-31的行，提取D列(index 3)
    may_entries = []
    for row in rows:
        date_str = row[0] if row[0] else ""
        if date_str.startswith("05-"):
            d_col = row[3] if len(row) > 3 and row[3] else None
            if d_col:
                may_entries.append((date_str, d_col))

    print(f"共找到 {len(may_entries)} 条5月会员社群文案(D列)\n")
    print("=" * 70)

    results = []
    fail_count = 0
    pass_count = 0

    for date_str, text in may_entries:
        category, knowledge = parse_content(text)
        print(f"\n📅 {date_str} | 【{category}】")
        print(f"   知识点: {knowledge}")

        # 调用审核
        try:
            result_str = fact_check(knowledge, category)
            # 解析JSON结果（处理可能的markdown包裹）
            clean = result_str.strip()
            if clean.startswith("```"):
                clean = re.sub(r"^```\w*\n?", "", clean)
                clean = re.sub(r"\n?```$", "", clean)
            result = json.loads(clean)
            passed = result.get("pass", False)
            reason = result.get("reason", "无")

            status = "PASS" if passed else "FAIL"
            if passed:
                pass_count += 1
            else:
                fail_count += 1

            print(f"   结果: {status}")
            print(f"   原因: {reason}")
            results.append(
                {
                    "date": date_str,
                    "category": category,
                    "knowledge": knowledge,
                    "pass": passed,
                    "reason": reason,
                }
            )
        except Exception as e:
            print(f"   审核出错: {e}")
            print(f"   原始返回: {result_str}")
            results.append(
                {
                    "date": date_str,
                    "category": category,
                    "knowledge": knowledge,
                    "pass": None,
                    "reason": f"审核出错: {e}",
                }
            )

        # 避免API限流
        time.sleep(0.5)

    # 汇总
    print("\n" + "=" * 70)
    print(f"\n审核汇总: 共 {len(results)} 条")
    print(f"  通过: {pass_count} 条")
    print(f"  未通过: {fail_count} 条")
    print(f"  出错: {len(results) - pass_count - fail_count} 条")

    if fail_count > 0:
        print("\n" + "=" * 70)
        print("未通过的知识点详情:")
        print("=" * 70)
        for r in results:
            if r["pass"] is False:
                print(f"\n  {r['date']} 【{r['category']}】")
                print(f"  知识点: {r['knowledge']}")
                print(f"  原因: {r['reason']}")


if __name__ == "__main__":
    main()
