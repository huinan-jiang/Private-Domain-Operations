#!/usr/bin/env python3
"""
一键生成所有推送文案并写入石墨表格
流程：
  1. AI生成小课包文案（7天 × 私信/社群/朋友圈）
  2. 复用小课包内容生成斑马文案
  3. AI生成会员文案（7天 × 私信/社群/朋友圈）
  4. 将小课包+会员文案写入石墨表格，供下游 Emon RPA 直接消费
"""

import sys
import os
import json
import urllib.parse
from datetime import date, timedelta

# 添加脚本目录到路径
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ai_generate_content import generate_ai_content_for_baike_xiaoke
from ai_generate_huiyuan import generate_ai_content_for_huiyuan
from ai_generate_banma import replace_links

# ========== 石墨配置 ==========
SHIMO_TOKEN_PATH = os.path.expanduser('~/.openclaw/workspace/.config/tokens/shimo.token')
SHIMO_API_BASE = 'https://shimo.zhenguanyu.com'
SHIMO_SHEET_GUID = 'kyY7v4WpxbRzf6xR'
SHIMO_SHEET_NAME = '百科私域推送'
SHIMO_START_ROW = 211  # 从第211行开始写入


def get_next_monday():
    today = date.today()
    days_ahead = 7 - today.weekday()
    return today + timedelta(days=days_ahead)


def date_to_excel_serial(d):
    """date -> Excel 日期序号"""
    from datetime import datetime
    epoch = datetime(1899, 12, 30).date()
    return (d - epoch).days


def get_shimo_token():
    if not os.path.exists(SHIMO_TOKEN_PATH):
        print(f'Token 文件不存在: {SHIMO_TOKEN_PATH}')
        return None
    return open(SHIMO_TOKEN_PATH).read().strip()


def shimo_read(guid, range_str):
    """读取石墨表格数据"""
    import requests
    token = get_shimo_token()
    if not token:
        return None
    encoded = urllib.parse.quote(range_str)
    url = f'{SHIMO_API_BASE}/api/sas/files/{guid}/sheets/values?range={encoded}'
    resp = requests.get(url, headers={'Authorization': f'Bearer {token}'})
    data = resp.json()
    if 'error' in data:
        print(f'读取石墨失败: {data["error"]}')
        return None
    return data.get('values', [])


def shimo_write(guid, range_str, values):
    """写入石墨表格数据"""
    import requests
    token = get_shimo_token()
    if not token:
        return False
    url = f'{SHIMO_API_BASE}/api/sas/files/{guid}/sheets/values'
    payload = {
        'range': range_str,
        'resource': {'values': values}
    }
    resp = requests.post(url,
        headers={
            'Authorization': f'Bearer {token}',
            'Content-Type': 'application/json'
        },
        json=payload
    )
    return resp.status_code in (200, 204)


def find_target_rows(start_date, days):
    """根据已知基准点直接计算目标日期的行号。
    基准：2026-04-07 = 第226行，之后每天+1，连续无空行。
    """
    ANCHOR_DATE = date(2026, 4, 7)
    ANCHOR_ROW = 226

    row_map = {}
    for i in range(days):
        d = start_date + timedelta(days=i)
        row = ANCHOR_ROW + (d - ANCHOR_DATE).days
        if row < 1:
            print(f'  警告: {d} 计算行号 {row} 无效，跳过')
            continue
        row_map[i] = row

    print(f'  行号范围: {row_map[0]}~{row_map[days-1]}')
    return row_map


def write_copy_to_shimo(xiaoke_results, huiyuan_results, start_date):
    """将生成的文案写入石墨表格

    石墨列结构:
      A=日期serial, B=周几,
      C=会员私信, D=会员社群, E=会员朋友圈,
      F=小课包私信, G=小课包社群, H=小课包朋友圈
    """
    days = max(len(xiaoke_results), len(huiyuan_results))
    print('\n' + '=' * 60)
    print('  写入石墨表格')
    print('=' * 60)

    # 找到目标行
    row_map = find_target_rows(start_date, days)
    if not row_map:
        print('  无法定位目标行，跳过写入')
        return False

    success_count = 0
    for day_idx in range(days):
        d = start_date + timedelta(days=day_idx)
        mmdd = d.strftime('%m%d')

        if day_idx not in row_map:
            print(f'  {mmdd}: 未找到对应行，跳过')
            continue

        sheet_row = row_map[day_idx]

        # 构造该行 A~H 的值
        huiyuan = huiyuan_results[day_idx] if day_idx < len(huiyuan_results) else {}
        xiaoke = xiaoke_results[day_idx] if day_idx < len(xiaoke_results) else {}

        WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
        weekday = d.weekday()  # 0=周一, 1=周二, ..., 5=周六, 6=周日
        date_str = f'{d.month:02d}-{d.day:02d}'
        row_values = [[
            date_str,                                           # A列：日期 MM-DD
            WEEKDAY_NAMES[weekday],                             # B列：周几
            huiyuan.get('私信', '') if weekday == 1 else '',    # C列：会员私信只在周二
            huiyuan.get('社群', ''),    # D列
            huiyuan.get('朋友圈', ''),  # E列
            xiaoke.get('私信', '') if weekday == 5 else '',     # F列：小课包私信只在周六
            xiaoke.get('社群', ''),     # G列
            xiaoke.get('朋友圈', ''),   # H列
        ]]

        range_str = f'{SHIMO_SHEET_NAME}!A{sheet_row}:H{sheet_row}'
        ok = shimo_write(SHIMO_SHEET_GUID, range_str, row_values)
        if ok:
            success_count += 1
            print(f'  {mmdd} (行{sheet_row}): OK')
        else:
            print(f'  {mmdd} (行{sheet_row}): 写入失败')

    print(f'\n  写入完成: {success_count}/{days} 天')
    return success_count == days


def write_xiaoke_to_shimo(xiaoke_results, start_date, batch_size=31):
    """仅更新小课包 F/G/H 三列，避免改动已排好的会员文案。"""
    days = len(xiaoke_results)
    row_map = find_target_rows(start_date, days)
    if not row_map:
        return False

    success_count = 0
    for first in range(0, days, batch_size):
        last = min(first + batch_size, days)
        rows = []
        for day_idx in range(first, last):
            weekday = (start_date + timedelta(days=day_idx)).weekday()
            xiaoke = xiaoke_results[day_idx]
            rows.append([
                xiaoke.get('私信', '') if weekday == 5 else '',
                xiaoke.get('社群', ''),
                xiaoke.get('朋友圈', ''),
            ])

        start_row = row_map[first]
        end_row = row_map[last - 1]
        range_str = f'{SHIMO_SHEET_NAME}!F{start_row}:H{end_row}'
        if shimo_write(SHIMO_SHEET_GUID, range_str, rows):
            success_count += last - first
            print(f'  行 {start_row}~{end_row}: OK')
        else:
            print(f'  行 {start_row}~{end_row}: 写入失败')

    print(f'小课包写入完成: {success_count}/{days} 天')
    return success_count == days


def parse_date(s):
    """解析 MMDD 格式日期"""
    month = int(s[:2])
    day = int(s[2:])
    return date(date.today().year, month, day)


def reformat_with_prompt(text, format_prompt):
    """用AI根据提示词对文案做格式调整（保留链接和核心内容，只改排版）"""
    from zhipuai import ZhipuAI
    client = ZhipuAI(api_key="d8c5ab6aadbe46c78d74ac8849fee2e4.tKEySxr3Kq9YLsgi")

    prompt = f"""请根据以下要求，对这段推送文案进行格式调整。

⚠️ 重要规则：
1. 保留所有链接（http开头的URL）不变
2. 保留核心内容（主题、卖点、价格信息）不变
3. 只调整排版格式（如emoji、换行、装饰框、行序等）
4. 直接输出调整后的文案，不要任何解释

调整要求：
{format_prompt}

原始文案：
{text}

调整后的文案："""

    try:
        response = client.chat.completions.create(
            model="glm-4-flash",
            messages=[
                {"role": "system", "content": "你是文案排版专家。只输出调整后的文案，不要解释。"},
                {"role": "user", "content": prompt}
            ],
            temperature=0.3,
        )
        result = response.choices[0].message.content.strip()
        # 验证链接没丢
        import re
        orig_links = re.findall(r'https?://\S+', text)
        new_links = re.findall(r'https?://\S+', result)
        if len(new_links) < len(orig_links):
            print(f"    ⚠️ 格式调整后链接丢失，使用原文")
            return text
        return result
    except Exception as e:
        print(f"    ⚠️ 格式调整失败: {e}，使用原文")
        return text


def apply_format_prompt(results, format_prompt, label='小课包'):
    """对一批结果应用格式调整"""
    import time
    print(f"\n  [{label}] 应用格式调整: {format_prompt[:50]}...")
    for i, row in enumerate(results):
        for channel in ['私信', '社群', '朋友圈']:
            text = row.get(channel, '')
            if text and not text.startswith('[AI生成失败'):
                row[channel] = reformat_with_prompt(text, format_prompt)
        theme = row.get('主题', f'第{i+1}天')
        print(f"    {theme} 格式调整完成")
        time.sleep(0.5)
    return results


def main():
    import argparse
    parser = argparse.ArgumentParser(description='一键生成所有推送文案 + 写入石墨')
    parser.add_argument('--start', help='起始日期 MMDD，如 0407，默认下周一')
    parser.add_argument('--days', type=int, default=7, help='生成天数，默认7')
    parser.add_argument('--format-prompt', dest='format_prompt', help='格式调整提示词，对生成的文案做排版微调')
    parser.add_argument('--format-file', dest='format_file', help='从文件读取格式调整提示词')
    args = parser.parse_args()

    # 读取格式提示词
    format_prompt = None
    if args.format_file:
        with open(args.format_file, 'r', encoding='utf-8') as f:
            format_prompt = f.read().strip()
    elif args.format_prompt:
        format_prompt = args.format_prompt

    start_date = parse_date(args.start) if args.start else get_next_monday()
    days = args.days
    end_date = start_date + timedelta(days=days - 1)

    print("\n" + "="*60)
    print("  一键生成所有推送文案 + 写入石墨")
    print("="*60)

    print(f"\n目标周期: {start_date.strftime('%m/%d')} ~ {end_date.strftime('%m/%d')}（共{days}天）")

    # ========== 1. 生成小课包文案 ==========
    print("\n[1/4] 生成百科小课包文案...")
    success, xiaoke_file, xiaoke_results = generate_ai_content_for_baike_xiaoke(start_date=start_date, days=days)
    if not success:
        print("\n小课包文案生成失败")
        return False

    # ========== 2. 生成斑马文案 ==========
    print("\n[2/4] 生成斑马推送文案...")

    import pandas as pd
    import glob
    import re
    from openpyxl import load_workbook
    from openpyxl.styles import Alignment, Font

    BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    LINK_FILE = os.path.join(BASE_DIR, 'data', '链接.xlsx')

    try:
        df_links = pd.read_excel(LINK_FILE)
    except Exception as e:
        print(f"\n读取链接文件失败: {e}")
        return False

    banma_links = {}
    for _, row in df_links.iterrows():
        theme = row['主题']
        if pd.notna(row.get('斑马私信链接1')):
            banma_links[theme] = {
                '私信': {'link1': row.get('斑马私信链接1', ''), 'link2': row.get('斑马私信链接2', '')},
                '社群': {'link1': row.get('斑马群发链接1', ''), 'link2': row.get('斑马群发链接2', '')},
                '朋友圈': {'link1': row.get('斑马朋友圈链接1', ''), 'link2': row.get('斑马朋友圈链接2', '')}
            }

    banma_results = []
    for row in xiaoke_results:
        theme = row['主题']
        if theme not in banma_links:
            continue
        banma_results.append({
            '主题': theme,
            '私信': replace_links(row['私信'], banma_links[theme]['私信']),
            '社群': replace_links(row['社群'], banma_links[theme]['社群']),
            '朋友圈': replace_links(row['朋友圈'], banma_links[theme]['朋友圈'])
        })

    # 保存斑马文案到本地 Excel
    output_dir = os.path.join(BASE_DIR, 'data', '斑马', '推送')
    os.makedirs(output_dir, exist_ok=True)
    existing_files = glob.glob(os.path.join(output_dir, '斑马推送_output*.xlsx'))
    max_version = 0
    for f in existing_files:
        match = re.search(r'斑马推送_output(\d+)\.xlsx', f)
        if match:
            max_version = max(max_version, int(match.group(1)))
    new_version = max_version + 1
    versioned_file = os.path.join(output_dir, f'斑马推送_output{new_version:03d}.xlsx')

    df = pd.DataFrame(banma_results)
    with pd.ExcelWriter(versioned_file, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Sheet1')

    wb = load_workbook(versioned_file)
    ws = wb.active
    ws.column_dimensions['A'].width = 15
    for col in ['B', 'C', 'D']:
        ws.column_dimensions[col].width = 50
    for row in ws.iter_rows():
        for cell in row:
            cell.font = Font(name='宋体', size=9)
            cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    for row_idx in range(2, ws.max_row + 1):
        max_lines = 0
        for col_idx in range(1, 5):
            cell_value = ws.cell(row=row_idx, column=col_idx).value
            if cell_value:
                lines = str(cell_value).count('\n') + 1
                max_lines = max(max_lines, lines)
        ws.row_dimensions[row_idx].height = max(max_lines * 15, 60)
    wb.save(versioned_file)
    print(f"  斑马推送生成完成: {versioned_file}")

    # ========== 3. 生成会员文案 ==========
    print("\n[3/4] 生成百科会员文案...")
    success2, huiyuan_file, huiyuan_results = generate_ai_content_for_huiyuan(start_date=start_date, days=days)
    if not success2:
        print("\n会员文案生成失败")
        return False

    # ========== 3.5 格式调整（可选）==========
    if format_prompt:
        print("\n[格式调整] 根据提示词微调文案排版...")
        xiaoke_results = apply_format_prompt(xiaoke_results, format_prompt, '小课包')
        huiyuan_results = apply_format_prompt(huiyuan_results, format_prompt, '会员')

    # ========== 4. 写入石墨 ==========
    print("\n[4/4] 写入石墨表格...")
    shimo_ok = write_copy_to_shimo(xiaoke_results, huiyuan_results, start_date)

    # ========== 总结 ==========
    print("\n" + "="*60)
    print("  所有推送文案生成完成！")
    print("="*60)
    print(f"  小课包: {xiaoke_file}")
    print(f"  斑马: {versioned_file}")
    print(f"  会员: {huiyuan_file}")
    print(f"  石墨写入: {'成功' if shimo_ok else '失败（请手动检查）'}")
    if shimo_ok:
        print(f"  石墨地址: https://shimo.zhenguanyu.com/sheets/{SHIMO_SHEET_GUID}")
    print("="*60)

    return True

if __name__ == "__main__":
    success = main()
    sys.exit(0 if success else 1)
