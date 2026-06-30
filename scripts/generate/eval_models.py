#!/usr/bin/env python3
"""
离线评测：多模型文案生成对比
用法：
  python eval_models.py                      # 默认5个主题
  python eval_models.py --themes 蘑菇 火星   # 指定主题
  python eval_models.py --days 3             # 指定天数（从进度位置取主题）
"""

import os
import sys
import json
import time
import re
import random
from datetime import date, timedelta
from pathlib import Path

import pandas as pd
from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LINK_FILE = os.path.join(BASE_DIR, 'data', '链接.xlsx')

# ========== 模型配置 ==========
# 每个模型需要: name, call(prompt) -> str
MODELS = {}

# 1. 智谱 glm-4-flash（当前线上模型）
try:
    from zhipuai import ZhipuAI
    _zhipu_client = ZhipuAI(api_key="d8c5ab6aadbe46c78d74ac8849fee2e4.tKEySxr3Kq9YLsgi")

    def _call_zhipu(prompt, model_name="glm-4-flash"):
        resp = _zhipu_client.chat.completions.create(
            model=model_name,
            messages=[
                {"role": "system", "content": "你是一个专业的营销文案撰写专家，擅长为儿童教育产品撰写吸引人的推广文案。"},
                {"role": "user", "content": prompt}
            ],
            temperature=0.8, top_p=0.9
        )
        return resp.choices[0].message.content.strip()

    MODELS['glm-4-flash'] = lambda p: _call_zhipu(p, "glm-4-flash")
    MODELS['glm-4-plus'] = lambda p: _call_zhipu(p, "glm-4-plus")
except ImportError:
    print("⚠️  zhipuai 未安装，跳过智谱模型")

# 2. Claude (Anthropic)
try:
    import anthropic
    _anthropic_client = anthropic.Anthropic()  # 读 ANTHROPIC_API_KEY 环境变量

    def _call_claude(prompt, model_name="claude-sonnet-4-20250514"):
        resp = _anthropic_client.messages.create(
            model=model_name,
            max_tokens=1024,
            system="你是一个专业的营销文案撰写专家，擅长为儿童教育产品撰写吸引人的推广文案。",
            messages=[{"role": "user", "content": prompt}],
            temperature=0.8,
        )
        return resp.content[0].text.strip()

    MODELS['claude-sonnet'] = lambda p: _call_claude(p, "claude-sonnet-4-20250514")
except (ImportError, Exception) as e:
    print(f"⚠️  anthropic 未安装或未配置: {e}")

# 3. OpenAI / 兼容接口
try:
    from openai import OpenAI
    _openai_key = os.environ.get('OPENAI_API_KEY', '')
    if _openai_key:
        _openai_client = OpenAI(api_key=_openai_key)

        def _call_openai(prompt, model_name="gpt-4o"):
            resp = _openai_client.chat.completions.create(
                model=model_name,
                messages=[
                    {"role": "system", "content": "你是一个专业的营销文案撰写专家，擅长为儿童教育产品撰写吸引人的推广文案。"},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.8, top_p=0.9,
            )
            return resp.choices[0].message.content.strip()

        MODELS['gpt-4o'] = lambda p: _call_openai(p, "gpt-4o")
        MODELS['gpt-4o-mini'] = lambda p: _call_openai(p, "gpt-4o-mini")
except (ImportError, Exception):
    pass

# 4. DeepSeek
try:
    from openai import OpenAI as _DS_Client
    _ds_key = os.environ.get('DEEPSEEK_API_KEY', '')
    if _ds_key:
        _ds_client = _DS_Client(api_key=_ds_key, base_url="https://api.deepseek.com")

        def _call_deepseek(prompt):
            resp = _ds_client.chat.completions.create(
                model="deepseek-chat",
                messages=[
                    {"role": "system", "content": "你是一个专业的营销文案撰写专家，擅长为儿童教育产品撰写吸引人的推广文案。"},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.8, top_p=0.9,
            )
            return resp.choices[0].message.content.strip()

        MODELS['deepseek'] = _call_deepseek
except (ImportError, Exception):
    pass


# ========== Prompt（和线上一致） ==========
def build_prompt(theme, push_date):
    """构建生成prompt，与 ai_generate_content.py 保持一致"""
    weekday_names = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
    month, day = push_date.month, push_date.day
    weekday = weekday_names[push_date.weekday()]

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

    date_str = f"{push_date.strftime('%Y年%m月%d日')}（{weekday}）"
    if events:
        time_ctx = f"推送日期：{date_str}，正值{'/'.join(events)}。文案风格可以适当融入时令氛围，但不要过度促销，以科普内容为主。"
    else:
        time_ctx = f"推送日期：{date_str}，日常推送时段。文案风格以日常科普为主，不要加入任何节日、假期、促销相关的内容。"

    return f"""请为"{theme}"主题的儿童科学小课包生成推广文案内容。

背景：这是3D动画科学课程，体验价0.1元。
{time_ctx}

请生成以下内容：

1. 标题行（完整的一行标题，包含主题相关emoji和吸引人的描述）
   参考示例：
   - 🕰️ 0.1元，一堂课｜探秘钟表的"机械密码"
   - 🏞️ 0.1元，一堂课走遍母亲河
   - 🦉 欢迎来到「自然隐身术沉浸课堂」

2. 卖点描述（3行，每行严格控制在10-14字以内，描述课程价值）
   示例：
   摆钟到石英表的演变
   理解时间测量原理
   构建科学认知框架

⚠️ 重要要求：
- 标题行要完整、吸引人，可以包含emoji、价格、主题描述等
- 标题行长度适中，能在手机屏幕一行显示（不超过25字）
- 卖点必须是3行，不多不少
- **每行卖点字数严格限制：10-14字（包括emoji、标点、所有字符）**
- **超过14字的卖点不合格，必须精简**
- 内容真实、准确、有趣
- 不要输出任何【】、[]等符号和占位符
- 直接输出真实内容，不要有任何格式标记
- 必须是全新的文案，不要重复已用过的内容

请按以下格式输出：

【标题行】
完整的标题行（不要带任何括号）

【卖点】
卖点行1（不要带任何括号）
卖点行2（不要带任何括号）
卖点行3（不要带任何括号）

请直接输出。"""


# ========== 解析 ==========
def parse_response(content):
    """解析模型输出，返回 (title, [selling_points])"""
    if not content:
        return None, None
    title_line = ""
    selling_points = []
    if '【标题行】' in content:
        parts = content.split('【标题行】')[1]
        if '【卖点】' in parts:
            title_line = parts.split('【卖点】')[0].strip()
            selling_part = parts.split('【卖点】')[1].strip()
            selling_points = [l.strip() for l in selling_part.split('\n') if l.strip()]
        else:
            title_line = parts.strip()
    elif '【标题】' in content:
        parts = content.split('【标题】')[1]
        if '【卖点】' in parts:
            title_line = parts.split('【卖点】')[0].strip()
            selling_part = parts.split('【卖点】')[1].strip()
            selling_points = [l.strip() for l in selling_part.split('\n') if l.strip()]
    elif '【卖点】' in content:
        # 没有标题标签，但有卖点标签：标题=卖点之前的非空行
        before = content.split('【卖点】')[0].strip()
        lines = [l.strip() for l in before.split('\n') if l.strip()]
        if lines:
            title_line = lines[-1]  # 最后一个非空行作为标题
        selling_part = content.split('【卖点】')[1].strip()
        selling_points = [l.strip() for l in selling_part.split('\n') if l.strip()]
    title_line = re.sub(r'\[.*?\]', '', title_line).strip()
    selling_points = [re.sub(r'\[.*?\]', '', l).strip() for l in selling_points if l.strip()]
    if len(selling_points) > 3:
        selling_points = selling_points[:3]
    return title_line, selling_points


# ========== 自动评分（LLM-as-Judge） ==========
def auto_score(theme, candidates):
    """用强模型对多个候选文案打分
    candidates: [{'model': str, 'title': str, 'selling_points': [str]}]
    返回: [{'model': str, 'score': float, 'comment': str}]
    """
    candidate_text = ""
    for i, c in enumerate(candidates):
        sp_text = '\n'.join(f"  - {s}" for s in (c['selling_points'] or []))
        candidate_text += f"\n候选{i+1}（{c['model']}）：\n  标题：{c['title']}\n  卖点：\n{sp_text}\n"

    judge_prompt = f"""你是一个儿童教育营销文案评审专家。请对以下"{theme}"主题的小课包推广文案进行评分。

{candidate_text}

请从以下4个维度各打1-10分，并给出总分（4个维度的平均分）：
1. 吸引力：标题是否能吸引家长点击
2. 信息量：卖点是否清晰传达课程价值
3. 格式规范：标题长度是否合适、卖点是否在10-14字、格式是否整洁
4. 创意性：用词是否新颖、是否有记忆点

请按以下JSON格式输出，不要输出其他内容：
[
  {{"model": "模型名", "吸引力": 分数, "信息量": 分数, "格式规范": 分数, "创意性": 分数, "总分": 平均分, "点评": "一句话点评"}}
]"""

    # 优先用Claude评分，其次用智谱
    for judge_name, judge_fn in [('claude-sonnet', MODELS.get('claude-sonnet')),
                                  ('glm-4-plus', MODELS.get('glm-4-plus')),
                                  ('glm-4-flash', MODELS.get('glm-4-flash'))]:
        if not judge_fn:
            continue
        try:
            result = judge_fn(judge_prompt)
            # 提取JSON，修复常见格式问题
            match = re.search(r'\[.*\]', result, re.DOTALL)
            if match:
                json_str = match.group()
                # 修复中文标点
                json_str = json_str.replace('："', ':"').replace('"，', '",')
                json_str = json_str.replace('，"', ',"').replace('"：', '":')
                # 修复尾部逗号
                json_str = re.sub(r',\s*}', '}', json_str)
                json_str = re.sub(r',\s*]', ']', json_str)
                scores = json.loads(json_str)
                print(f"  评分模型: {judge_name}")
                return scores
        except Exception as e:
            print(f"  ⚠️  {judge_name} 评分失败: {e}")
            continue
    return []


# ========== 主流程 ==========
def main():
    import argparse
    parser = argparse.ArgumentParser(description='多模型文案生成离线评测')
    parser.add_argument('--themes', nargs='+', help='指定评测主题')
    parser.add_argument('--days', type=int, default=5, help='评测主题数量（默认5）')
    parser.add_argument('--models', nargs='+', help='指定模型（默认全部可用模型）')
    parser.add_argument('--no-score', action='store_true', help='跳过自动评分')
    args = parser.parse_args()

    ALL_THEMES = ['蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物',
                  '伪装大师', '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河']

    if args.themes:
        themes = args.themes
    else:
        themes = ALL_THEMES[:args.days]

    model_names = args.models if args.models else list(MODELS.keys())
    active_models = {k: v for k, v in MODELS.items() if k in model_names}

    if not active_models:
        print("❌ 没有可用的模型。请检查 API key 配置。")
        print(f"   已注册模型: {list(MODELS.keys())}")
        return

    print("=" * 60)
    print("  多模型文案生成离线评测")
    print("=" * 60)
    print(f"  评测主题: {', '.join(themes)}")
    print(f"  参评模型: {', '.join(active_models.keys())}")
    print(f"  自动评分: {'否' if args.no_score else '是'}")
    print("=" * 60)

    push_date = date.today() + timedelta(days=7)
    all_results = []  # [{theme, model, title, selling_points, raw, scores}]

    for theme in themes:
        print(f"\n{'─' * 50}")
        print(f"  主题: {theme}")
        print(f"{'─' * 50}")

        prompt = build_prompt(theme, push_date)
        candidates = []

        for model_name, call_fn in active_models.items():
            print(f"  [{model_name}] 生成中...", end=" ", flush=True)
            try:
                raw = call_fn(prompt)
                title, selling = parse_response(raw)
                print(f"✓ {title[:30] if title else '解析失败'}...")
                candidates.append({
                    'model': model_name,
                    'title': title,
                    'selling_points': selling,
                    'raw': raw,
                })
            except Exception as e:
                print(f"✗ {e}")
                candidates.append({
                    'model': model_name,
                    'title': None,
                    'selling_points': None,
                    'raw': str(e),
                })
            time.sleep(1)

        # 自动评分
        scores_list = []
        if not args.no_score and len([c for c in candidates if c['title']]) >= 2:
            print(f"\n  自动评分中...")
            valid = [c for c in candidates if c['title']]
            scores_list = auto_score(theme, valid)

        # 合并结果
        score_map = {s['model']: s for s in scores_list} if scores_list else {}
        for c in candidates:
            s = score_map.get(c['model'], {})
            all_results.append({
                'theme': theme,
                'model': c['model'],
                'title': c['title'] or '',
                'selling_points': '\n'.join(c['selling_points'] or []),
                'score': s.get('总分', ''),
                'attractiveness': s.get('吸引力', ''),
                'info_density': s.get('信息量', ''),
                'format': s.get('格式规范', ''),
                'creativity': s.get('创意性', ''),
                'comment': s.get('点评', ''),
                'raw': c['raw'][:500] if c['raw'] else '',
            })

    # 输出Excel
    output_dir = os.path.join(BASE_DIR, 'data', '评测')
    os.makedirs(output_dir, exist_ok=True)
    timestamp = date.today().strftime('%m%d')
    output_file = os.path.join(output_dir, f'模型评测_{timestamp}.xlsx')

    df = pd.DataFrame(all_results, columns=[
        'theme', 'model', 'title', 'selling_points',
        'score', 'attractiveness', 'info_density', 'format', 'creativity',
        'comment', 'raw'
    ])
    df.columns = ['主题', '模型', '标题', '卖点', '总分', '吸引力', '信息量', '格式规范', '创意性', '点评', '原始输出']

    with pd.ExcelWriter(output_file, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='评测结果')

    wb = load_workbook(output_file)
    ws = wb.active
    ws.column_dimensions['A'].width = 12
    ws.column_dimensions['B'].width = 14
    ws.column_dimensions['C'].width = 35
    ws.column_dimensions['D'].width = 35
    for col in ['E', 'F', 'G', 'H', 'I']:
        ws.column_dimensions[col].width = 8
    ws.column_dimensions['J'].width = 30
    ws.column_dimensions['K'].width = 50
    for row in ws.iter_rows():
        for cell in row:
            cell.font = Font(name='宋体', size=9)
            cell.alignment = Alignment(vertical='center', wrap_text=True)
    for row_idx in range(2, ws.max_row + 1):
        max_lines = max(
            str(ws.cell(row=row_idx, column=c).value or '').count('\n') + 1
            for c in range(1, 12)
        )
        ws.row_dimensions[row_idx].height = max(max_lines * 15, 30)
    wb.save(output_file)

    # 打印摘要
    print(f"\n{'=' * 60}")
    print(f"  评测完成！")
    print(f"  输出文件: {output_file}")
    print(f"{'=' * 60}")

    if scores_list:
        print(f"\n  模型平均分:")
        score_df = df[df['总分'] != ''].copy()
        if not score_df.empty:
            score_df['总分'] = pd.to_numeric(score_df['总分'])
            avg = score_df.groupby('模型')['总分'].mean().sort_values(ascending=False)
            for model_name, score in avg.items():
                print(f"    {model_name:20s} {score:.1f}")

    return output_file


if __name__ == '__main__':
    main()
