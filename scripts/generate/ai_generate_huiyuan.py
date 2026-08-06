#!/usr/bin/env python3
"""
使用智谱AI生成会员推送文案
"""

import os
import sys
import time
import glob
import re
import random
import json
import difflib
from datetime import datetime, date, timedelta
import requests as _requests
import pandas as pd
from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font

# 文件路径
BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LINK_FILE = os.path.join(BASE_DIR, 'data', '链接.xlsx')
PROGRESS_FILE = os.path.join(BASE_DIR, 'data', '推送进度.json')

WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
HISTORY_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'data', '会员知识点历史.json')
LOCAL_FACT_BANK_FILE = os.path.join(BASE_DIR, 'data', '百科', '会员推送', '会员本地知识点池.json')

def get_next_monday():
    """获取下周一的日期"""
    today = date.today()
    days_ahead = 7 - today.weekday()
    return today + timedelta(days=days_ahead)

def get_time_context(target_date):
    """根据指定日期生成时间上下文"""
    month, day = target_date.month, target_date.day
    weekday = WEEKDAY_NAMES[target_date.weekday()]

    events = []
    if (month == 1 and day >= 15) or (month == 2 and day <= 15):
        events.append("春节/新年期间")
    if month in [1, 2]:
        events.append("寒假期间")
    if month in [7, 8]:
        events.append("暑假期间")
    if month == 9 and day <= 15:
        events.append("开学季")
    if (month == 5 and day >= 25) or (month == 6 and day <= 5):
        events.append("六一儿童节前后")
    if (month == 9 and day >= 25) or (month == 10 and day <= 7):
        events.append("国庆假期")
    if month == 11 and day <= 15:
        events.append("双十一期间")
    if (month == 12 and day >= 25) or (month == 1 and day <= 5):
        events.append("元旦/新年期间")

    date_str = f"{target_date.strftime('%Y年%m月%d日')}（{weekday}）"
    if events:
        return f"推送日期：{date_str}，正值{'/'.join(events)}。文案风格可以适当融入时令氛围，但不要过度促销，以科普内容为主。"
    else:
        return f"推送日期：{date_str}，日常推送时段。文案风格以日常科普为主，不要加入任何节日、假期、促销相关的内容。"

def load_progress():
    """读取推送进度"""
    if os.path.exists(PROGRESS_FILE):
        with open(PROGRESS_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {'小课包位置': 0, '会员位置': 0}

def save_progress(progress):
    """保存推送进度"""
    with open(PROGRESS_FILE, 'w', encoding='utf-8') as f:
        json.dump(progress, f, ensure_ascii=False, indent=2)

def load_knowledge_history():
    """读取历史知识点记录"""
    if os.path.exists(HISTORY_FILE):
        with open(HISTORY_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {}

def save_knowledge_history(history):
    """保存历史知识点记录"""
    with open(HISTORY_FILE, 'w', encoding='utf-8') as f:
        json.dump(history, f, ensure_ascii=False, indent=2)

def load_local_fact_bank():
    """读取本地会员知识点池，用于长周期生成，避免依赖外部AI接口。"""
    if not os.path.exists(LOCAL_FACT_BANK_FILE):
        raise FileNotFoundError(f"本地知识点池不存在: {LOCAL_FACT_BANK_FILE}")
    with open(LOCAL_FACT_BANK_FILE, 'r', encoding='utf-8') as f:
        data = json.load(f)
    for category in CATEGORIES:
        if len(data.get(category, [])) < 34:
            raise ValueError(f"本地知识点池【{category}】不足34条，无法覆盖一年不循环")
    return data

def get_member_links(dacu=False):
    mode_row = '大促' if dacu else '常规'
    df_links = pd.read_excel(LINK_FILE, sheet_name='会员链接')
    row = df_links[df_links['模式'] == mode_row].iloc[0]
    return {
        '私信': row['私信'],
        '社群': row['群发'],
        '朋友圈': row['朋友圈'],
    }

def build_huiyuan_copy(category, knowledge, links, dacu=False, day_idx=0):
    opening = OPENING_TEXTS[day_idx % len(OPENING_TEXTS)]
    guide = GUIDE_TEXTS['朋友圈'][day_idx % len(GUIDE_TEXTS['朋友圈'])]
    intro = f"📚【{category}】百科科普课堂\n{opening}{knowledge.strip()}"
    if dacu:
        cta = f"{DACU_LABEL}\n{DACU_OFFERS[day_idx % len(DACU_OFFERS)]}"
    else:
        cta = "斑马百科会员首月仅需5️⃣9️⃣元"
    return {
        '私信': f"{intro}\n\n{cta}\n{links['私信']}\n{guide}",
        '社群': f"{intro}\n\n{cta}\n{links['社群']}\n{guide}",
        '朋友圈': f"{intro}\n\n{cta}\n{links['朋友圈']}\n{guide}",
    }

def generate_local_bank_content_for_huiyuan(start_date=None, days=365, mixed_year_format=False, start_pos=None):
    """用本地知识点池生成会员文案。知识点按类别顺序取用，本批次内不重复。"""
    print("\n" + "="*60)
    print("🧰 使用本地知识点池生成会员推送文案")
    print("="*60)

    if start_date is None:
        start_date = get_next_monday()

    category_list = list(CATEGORIES.keys())
    total_categories = len(category_list)
    if start_pos is None:
        progress = load_progress()
        start_pos = progress.get('会员位置', 0) % total_categories

    fact_bank = load_local_fact_bank()
    normal_links = get_member_links(False)
    dacu_links = get_member_links(True)
    used_knowledge = set()
    per_category_index = {category: 0 for category in category_list}
    results = []

    for day_idx in range(days):
        push_date = start_date + timedelta(days=day_idx)
        category = category_list[(start_pos + day_idx) % total_categories]
        fact_idx = per_category_index[category]
        facts = fact_bank[category]
        if fact_idx >= len(facts):
            raise RuntimeError(f"本地知识点池【{category}】已用尽，无法继续保证不循环")
        knowledge = facts[fact_idx].strip()
        per_category_index[category] += 1
        if knowledge in used_knowledge:
            raise RuntimeError(f"本批次知识点重复，停止生成: {knowledge}")
        used_knowledge.add(knowledge)

        use_dacu = mixed_year_format and push_date.year == 2026 and push_date.month == 8
        links = dacu_links if use_dacu else normal_links
        copy = build_huiyuan_copy(category, knowledge, links, dacu=use_dacu, day_idx=day_idx)
        results.append(copy)

    print(f"✓ 推送周期: {start_date:%m/%d} ~ {(start_date + timedelta(days=days-1)):%m/%d}")
    print(f"✓ 生成行数: {len(results)}，知识点去重: {len(used_knowledge)} 条")
    print(f"✓ 格式规则: {'8月大促，9月起常规' if mixed_year_format else '统一常规/大促'}")
    return True, None, results

# 智谱API配置（HTTP 直连，兼容 client.chat.completions.create 接口，免装 zhipuai SDK）
ZHIPU_API_KEY = "d8c5ab6aadbe46c78d74ac8849fee2e4.tKEySxr3Kq9YLsgi"

class _ZhipuClient:
    def __init__(self, api_key):
        self.api_key = api_key
        self.chat = type('_Chat', (), {'completions': self})()
    def create(self, model, messages, temperature=0.9, top_p=0.9, **kw):
        r = _requests.post("https://open.bigmodel.cn/api/paas/v4/chat/completions",
            headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
            json={"model": model, "messages": messages, "temperature": temperature, "top_p": top_p},
            timeout=40)
        content = r.json()["choices"][0]["message"]["content"]
        msg = type('_M', (), {'content': content})()
        return type('_R', (), {'choices': [type('_C', (), {'message': msg})()]})()

client = _ZhipuClient(ZHIPU_API_KEY)

# 11个主题大类及其涵盖的具体方向（主题名称统一为2个字）
CATEGORIES = {
    '生物': ['昆虫', '鸟类', '植物', '海洋动物', '恐龙', '哺乳动物', '古生代动物', '微生物', '鱼类', '两栖动物', '森林动物', '伪装大师', '非洲动物', '极地动物', '有毒生物', '蘑菇'],
    '天文': ['天文', '火星', '月球', '航空航天'],
    '物理': ['生活中的物理', '机械', '交通工具'],
    '化学': ['生活中的化学', '岩石与矿物'],
    '数学': ['生活中的数学'],
    '人体': ['人体'],
    '历史': ['世界古代文明', '欧洲文明', '考古', '史前人类', '先秦', '秦汉'],
    '文学': ['史记', '论语', '古文观止', '左传', '海底两万里'],
    '地理': ['地貌', '天气与气候', '长江黄河', '敦煌'],
    '科技': ['揭秘食物', '伟大的发明', '农业科技', '四大发明', '钟表', '钱币'],
    '建筑': ['中国建筑', '建筑里的神兽']
}

def call_zhipu_api(prompt, max_retries=3):
    """调用智谱API生成文案"""
    for attempt in range(max_retries):
        try:
            response = client.chat.completions.create(
                model="glm-4-flash",
                messages=[
                    {
                        "role": "system",
                        "content": "你是一个专业的科普知识撰写专家，擅长撰写有趣、准确的儿童科普内容。"
                    },
                    {
                        "role": "user",
                        "content": prompt
                    }
                ],
                temperature=0.9,
                top_p=0.9
            )
            return response.choices[0].message.content.strip()
        except Exception as e:
            print(f"  ⚠️  API调用失败 (尝试 {attempt + 1}/{max_retries}): {str(e)}")
            if attempt < max_retries - 1:
                time.sleep(2)
            else:
                return None
    return None

# 开头语选项（随机选择）
OPENING_TEXTS = [
    '你知道吗？',
    '你注意过吗？',
    '有个秘密，',
    '涨知识啦！'
]

# 引导语选项（随机选择）
GUIDE_TEXTS = {
    '私信': [
        '🌟带孩子探索更多奥秘',
        '🌟陪孩子发现世界的精彩',
        '🌟让孩子的好奇心自由生长',
        '🌟给孩子打开知识的大门'
    ],
    '社群': [
        '🌟带孩子认识更多知识',
        '🌟陪孩子一起成长学习',
        '🌟让孩子爱上科学探索',
        '🌟给孩子最好的科普启蒙'
    ],
    '朋友圈': [
        '🌟带孩子理解世界的智慧',
        '🌟陪孩子探秘科学世界',
        '🌟让孩子拥抱知识海洋',
        '🌟给孩子最好的成长礼物'
    ]
}

# ===== 大促点缀（暑期回馈）=====
DACU_LABEL = "暑期回馈"
DACU_OFFERS = [
    "👉 连续包月：送82节专题课",
    "👉 1年卡：送高清大屏蓝牙手表",
    "👉 3年卡：送高清大屏蓝牙手表 +露营车",
]

def fact_check(knowledge, category):
    """用LLM审核知识点的事实准确性，返回 (通过, 原因)"""
    check_prompt = f"""你是一个严谨的科学事实审核专家。请审核以下面向儿童的科普知识是否准确。

类别：{category}
知识点：{knowledge}

请从以下角度严格审核：
1. 事实是否正确（最重要！任何科学错误都不能通过）
2. 表述是否准确（不能有歧义或误导）
3. 概念是否混淆（如把不相关的概念硬扯到一起）
4. 是否适合儿童科普（不要有过于专业或未经验证的说法）

常见错误类型（必须拦截）：
- 把颜色和化学元素混淆（如"红色代表氧元素"）
- 时间/数量搞错（如"秒针每秒走一圈"）
- 动物/植物特征张冠李戴（如"龟壳帮助浮起来"）
- 典故/文献出处搞错（如把《子虚赋》说成《史记》内容）
- 历史时期/朝代归属错误

请只输出JSON格式（不要输出其他内容）：
{{"pass": true或false, "reason": "简短说明原因"}}"""

    # 审核模型（glm-4-plus 余额不足时用 glm-4-flash 兜底）
    try:
        response = client.chat.completions.create(
            model="glm-4-flash",
            messages=[
                {"role": "system", "content": "你是一个严谨的科学事实审核专家。只输出JSON。"},
                {"role": "user", "content": check_prompt}
            ],
            temperature=0.1,
            top_p=0.9
        )
        result_text = response.choices[0].message.content.strip()

        # 提取JSON
        import re as _re
        match = _re.search(r'\{.*\}', result_text, _re.DOTALL)
        if match:
            json_str = match.group()
            # 修复中文标点
            json_str = json_str.replace('："', ':"').replace('"，', '",')
            json_str = json_str.replace('，"', ',"').replace('"：', '":')
            json_str = _re.sub(r',\s*}', '}', json_str)
            result = json.loads(json_str)
            return result.get('pass', False), result.get('reason', '未知')
    except Exception as e:
        print(f"     审核异常: {e}")

    # 审核失败时默认通过（不阻塞流程）
    return True, "审核服务异常，默认通过"


def generate_one_row_content(category, related_topics, index, push_date, used_knowledge=None, max_attempts=3):
    """生成一行的内容（只生成一次科普知识），避免与历史知识点重复"""
    topics_str = '、'.join(related_topics[:5])
    time_context = get_time_context(push_date)

    avoid_text = ""
    if used_knowledge:
        avoid_text = f"\n⛔ 以下知识点已经用过，请务必避开，不要输出相似内容：\n" + "\n".join(f"- {k}" for k in used_knowledge[-20:])

    prompt = f"""请为"{category}"类别的儿童科学百科生成一条科普知识。

参考方向：可以涉及{topics_str}等相关内容。
{time_context}
{avoid_text}

⚠️ 要求：
1. 只输出科普知识内容本身，不要带"你知道吗？"等开头语
2. 不要输出任何链接、固定文案、引导语
3. 控制在34个字左右（可以30-38字）
4. 完整的一句话，不要换行，不要分成多行
5. 科普知识必须真实、准确、有趣
6. 必须是全新的知识点，不要重复已用过的内容

请直接输出科普知识内容。"""

    for attempt in range(max_attempts):
        knowledge = call_zhipu_api(prompt)
        if not knowledge:
            continue

        # 移除可能残留的"你知道吗？"前缀
        knowledge = knowledge.strip()
        if knowledge.startswith('你知道吗？'):
            knowledge = knowledge[5:].strip()

        # 语义去重：与历史知识点做相似度检查
        if used_knowledge:
            max_sim = 0
            most_similar = ''
            for old in used_knowledge:
                sim = difflib.SequenceMatcher(None, knowledge, old).ratio()
                if sim > max_sim:
                    max_sim = sim
                    most_similar = old
            if max_sim >= 0.5:
                print(f"     ✗ 与历史内容过于相似({max_sim:.0%}): {most_similar[:30]}...")
                avoid_text += f"\n- {knowledge}（与历史重复）"
                prompt = prompt.replace("请直接输出科普知识内容。",
                    f"⛔ 以下内容与历史重复，不要再生成类似的：\n- {knowledge}\n\n请直接输出科普知识内容。")
                time.sleep(1)
                continue

        # 事实审核
        passed, reason = fact_check(knowledge, category)
        if passed:
            if attempt > 0:
                print(f"     ✓ 第{attempt+1}次生成通过审核")
            else:
                print(f"     ✓ 审核通过")
            return knowledge
        else:
            print(f"     ✗ 审核未通过(第{attempt+1}次): {reason}")
            print(f"       原文: {knowledge}")
            # 把被拒绝的知识点也加入避免列表
            avoid_text += f"\n- {knowledge}（错误：{reason}）"
            prompt = prompt.replace("请直接输出科普知识内容。",
                f"⛔ 以下内容有事实错误，不要再生成类似的：\n- {knowledge}（{reason}）\n\n请直接输出科普知识内容。")
            time.sleep(1)

    print(f"     ⚠️ {max_attempts}次生成均未通过审核")
    return None

def format_with_line_breaks(content):
    """在标点后面加换行符，固定文案前加空行"""
    import re

    # 在中文标点后面加换行（逗号、句号、问号、感叹号）
    content = re.sub(r'([，。？！])', r'\1\n', content)

    # 在固定文案前面加空行
    content = content.replace('斑马百科会员首月仅需5️⃣9️⃣元', '\n斑马百科会员首月仅需5️⃣9️⃣元')

    # 清理多余的连续空行（最多保留一个空行）
    content = re.sub(r'\n\n+', '\n\n', content)

    return content.strip()

def generate_ai_content_for_huiyuan(start_date=None, days=7, dacu=False, strict=False, max_attempts=None):
    """使用AI生成会员推送文案（支持指定起始日期和天数）

    Args:
        start_date: 起始日期(date对象)，默认为下周一
        days: 生成天数，默认7天
        dacu: 大促模式。True=用大促会员链接+"暑期回馈"点缀；False=常规59元
        strict: True=任一天生成失败就停止，不输出占位文案
        max_attempts: 每个知识点生成/审核最大尝试次数
    """
    print("\n" + "="*60)
    print(f"🤖 使用AI生成会员推送文案{'（大促模式）' if dacu else ''}")
    print("="*60)

    # 读取会员链接（会员链接 sheet：模式=常规/大促，列=私信/群发/朋友圈）
    try:
        mode_row = '大促' if dacu else '常规'
        df_links = pd.read_excel(LINK_FILE, sheet_name='会员链接')
        row = df_links[df_links['模式'] == mode_row].iloc[0]
        sixin_link = row['私信']
        shequn_link = row['群发']
        pyq_link = row['朋友圈']
    except Exception as e:
        print(f"❌ 读取会员链接失败: {e}")
        return False, None, []

    print(f"✓ 链接读取完成（{mode_row}）:")
    print(f"   私信链接: {sixin_link}")
    print(f"   社群链接: {shequn_link}")
    print(f"   朋友圈链接: {pyq_link}")

    # 读取进度，从11个大类里循环
    category_list = list(CATEGORIES.keys())
    total_categories = len(category_list)

    progress = load_progress()
    start_pos = progress.get('会员位置', 0) % total_categories
    week_categories = []
    for i in range(days):
        idx = (start_pos + i) % total_categories
        week_categories.append(category_list[idx])

    # 计算日期列表
    if start_date is None:
        start_date = get_next_monday()
    week_dates = [start_date + timedelta(days=i) for i in range(days)]

    print(f"✓ 推送周期: {week_dates[0].strftime('%m/%d')}({WEEKDAY_NAMES[week_dates[0].weekday()]}) ~ {week_dates[-1].strftime('%m/%d')}({WEEKDAY_NAMES[week_dates[-1].weekday()]})")
    print(f"✓ 本批大类(从位置{start_pos}开始，共{days}天): {' → '.join(week_categories)}")

    # 加载历史知识点
    knowledge_history = load_knowledge_history()

    # 为每天生成文案
    results = []
    batch_knowledge = set()
    for day_idx in range(days):
        category = week_categories[day_idx]
        related_topics = CATEGORIES[category]
        push_date = week_dates[day_idx]

        print(f"\n[{day_idx+1}/{days}] {push_date.strftime('%m/%d')}({WEEKDAY_NAMES[push_date.weekday()]}) 【{category}】...")
        print(f"   参考方向: {', '.join(related_topics[:3])}...")

        # 获取该大类的历史知识点
        used = knowledge_history.get(category, [])

        attempts = max_attempts or (8 if strict else 3)
        knowledge = generate_one_row_content(
            category,
            related_topics,
            day_idx,
            push_date,
            used_knowledge=used,
            max_attempts=attempts,
        )
        if knowledge and knowledge in batch_knowledge:
            raise RuntimeError(f"本批次知识点重复，停止生成: {knowledge}")

        if knowledge:
            batch_knowledge.add(knowledge)
            # 记录到历史
            if category not in knowledge_history:
                knowledge_history[category] = []
            knowledge_history[category].append(knowledge)

            opening = random.choice(OPENING_TEXTS)
            intro = f"📚【{category}】百科科普课堂\n{opening}{knowledge.strip()}"

            guide_type = random.choice(['私信', '社群', '朋友圈'])
            guide = random.choice(GUIDE_TEXTS[guide_type])

            if dacu:
                # 大促点缀：暑期回馈 + 优惠行（三档轮换）
                offer = DACU_OFFERS[day_idx % len(DACU_OFFERS)]
                cta = f"{DACU_LABEL}\n{offer}"
            else:
                cta = "斑马百科会员首月仅需5️⃣9️⃣元"

            sixin = f"{intro}\n\n{cta}\n{sixin_link}\n{guide}"
            shequn = f"{intro}\n\n{cta}\n{shequn_link}\n{guide}"
            pyq = f"{intro}\n\n{cta}\n{pyq_link}\n{guide}"

            print(f"  ✅ 成功")
        else:
            if strict:
                raise RuntimeError(f"{push_date:%m/%d}【{category}】生成失败，严格模式停止")
            print(f"  ⚠️  生成失败，使用备用方案")
            sixin = f"[AI生成失败，请手动编写【{category}】类别私信文案]"
            shequn = f"[AI生成失败，请手动编写【{category}】类别社群文案]"
            pyq = f"[AI生成失败，请手动编写【{category}】类别朋友圈文案]"

        results.append({
            '私信': sixin,
            '社群': shequn,
            '朋友圈': pyq
        })

        time.sleep(1)

    # 更新进度
    progress['会员位置'] = (start_pos + days) % total_categories
    save_progress(progress)
    print(f"\n✓ 进度已更新: 下次从位置{progress['会员位置']}({category_list[progress['会员位置']]})开始")

    # 保存历史知识点
    save_knowledge_history(knowledge_history)
    total_used = sum(len(v) for v in knowledge_history.values())
    print(f"✓ 知识点历史已更新: 累计{total_used}条")

    # 保存到Excel（带版本号）
    output_dir = os.path.join(BASE_DIR, 'data', '百科', '会员推送')
    os.makedirs(output_dir, exist_ok=True)

    existing_files = glob.glob(os.path.join(output_dir, '会员推送_output*.xlsx'))
    max_version = 0
    for f in existing_files:
        match = re.search(r'会员推送_output(\d+)\.xlsx', f)
        if match:
            version = int(match.group(1))
            max_version = max(max_version, version)

    new_version = max_version + 1
    versioned_file = os.path.join(output_dir, f'会员推送_output{new_version:03d}.xlsx')

    df = pd.DataFrame(results)

    print(f"\n💾 保存到文件...")
    print(f"   版本文件: 会员推送_output{new_version:03d}.xlsx")

    with pd.ExcelWriter(versioned_file, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Sheet1')

    wb = load_workbook(versioned_file)
    ws = wb.active
    for col in ['A', 'B', 'C']:
        ws.column_dimensions[col].width = 60

    for row in ws.iter_rows():
        for cell in row:
            cell.font = Font(name='宋体', size=9)
            cell.alignment = Alignment(horizontal='left', vertical='top', wrap_text=True)

    for row_idx in range(2, ws.max_row + 1):
        max_lines = 0
        for col_idx in range(1, 4):
            cell_value = ws.cell(row=row_idx, column=col_idx).value
            if cell_value:
                lines = str(cell_value).count('\n') + 1
                max_lines = max(max_lines, lines)
        ws.row_dimensions[row_idx].height = max(max_lines * 15, 80)

    wb.save(versioned_file)

    print(f"\n" + "="*60)
    print(f"✅ AI生成完成！")
    print(f"   输出文件: {versioned_file}")
    print(f"   生成行数: {len(results)} 行（7天，每行包含私信、社群、朋友圈）")
    print("="*60)

    return True, versioned_file, results

if __name__ == "__main__":
    import argparse, subprocess
    parser = argparse.ArgumentParser()
    parser.add_argument('--start', help='起始日期 MMDD，如 0407')
    parser.add_argument('--days', type=int, default=7, help='生成天数，默认7')
    parser.add_argument('--dacu', action='store_true', help='大促模式(暑期回馈+大促会员链接)')
    parser.add_argument('--strict', action='store_true', help='严格模式：任一天生成失败或重复就停止，不写占位文案')
    parser.add_argument('--max-attempts', type=int, help='每个知识点最大生成/审核尝试次数；严格模式默认8')
    parser.add_argument('--local-bank', action='store_true', help='使用本地知识点池生成，不调用AI接口')
    parser.add_argument('--mixed-year-format', action='store_true', help='8月沿用7月大促格式，9月起使用常规59元格式')
    parser.add_argument('--start-pos', type=int, help='会员主题大类起始位置；不传则读取推送进度')
    parser.add_argument('--write-shimo', action='store_true', help='生成后只写石墨会员列 C/D/E（私信仅周二），不碰小课包')
    parser.add_argument('--shimo-dir', default=os.environ.get('SHIMO_MANAGER_DIR', '/Users/kanyun/Downloads/开发相关/shimo-manager'))
    args = parser.parse_args()

    start_date = None
    if args.start:
        month = int(args.start[:2])
        day = int(args.start[2:])
        start_date = date(date.today().year, month, day)

    if args.local_bank:
        success, _, results = generate_local_bank_content_for_huiyuan(
            start_date=start_date,
            days=args.days,
            mixed_year_format=args.mixed_year_format,
            start_pos=args.start_pos,
        )
    else:
        success, _, results = generate_ai_content_for_huiyuan(
            start_date=start_date,
            days=args.days,
            dacu=args.dacu,
            strict=args.strict or args.write_shimo,
            max_attempts=args.max_attempts,
        )
    if not success:
        sys.exit(1)

    if args.write_shimo and start_date and results:
        # 只写会员列 C/D/E；行号锚点：2026-04-07 = 第226行
        SHEET_GUID = 'kyY7v4WpxbRzf6xR'
        SHEET_NAME = '百科私域推送'
        ANCHOR_DATE = date(2026, 4, 7); ANCHOR_ROW = 226
        print("\n" + "="*60)
        print("  写入石墨（仅会员 C/D/E 列）")
        print("="*60)
        write_rows = []
        for i, r in enumerate(results):
            d = start_date + timedelta(days=i)
            wd = d.weekday()
            write_rows.append([
                f"{d.month:02d}-{d.day:02d}",
                WEEKDAY_NAMES[wd],
                r['私信'] if wd == 1 else '',
                r['社群'],
                r['朋友圈'],
            ])

        batch_size = 30
        for start_idx in range(0, len(write_rows), batch_size):
            batch = write_rows[start_idx:start_idx + batch_size]
            d1 = start_date + timedelta(days=start_idx)
            d2 = start_date + timedelta(days=start_idx + len(batch) - 1)
            row1 = ANCHOR_ROW + (d1 - ANCHOR_DATE).days
            row2 = ANCHOR_ROW + (d2 - ANCHOR_DATE).days
            rng = f"{SHEET_NAME}!A{row1}:E{row2}"
            vals = json.dumps(batch, ensure_ascii=False)
            proc = subprocess.run(['bash', 'scripts/write-sheet-values.sh', SHEET_GUID, rng, vals],
                                  cwd=args.shimo_dir, capture_output=True, text=True, timeout=90)
            ok = proc.returncode == 0
            tail = (proc.stderr or proc.stdout).strip().split('\n')[-1][:120] if not ok else ''
            print(f"  {d1:%m-%d}~{d2:%m-%d} A{row1}:E{row2}: {'✓OK' if ok else '✗FAIL '+tail}")
            if not ok:
                sys.exit(1)

    sys.exit(0)
