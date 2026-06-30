#!/usr/bin/env python3
"""
生成斑马推送文案（直接复用小课包文案，替换链接）
"""

import os
import sys
import glob
import re
import pandas as pd
from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font

# 文件路径
BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LINK_FILE = os.path.join(BASE_DIR, 'data', '链接.xlsx')

def generate_banma_from_xiaoke(xiaoke_results, banma_links):
    """从小课包结果生成斑马推送（只替换链接）"""
    print("\n" + "="*60)
    print("🤖 生成斑马推送文案（复用小课包内容）")
    print("="*60)

    banma_results = []

    for row in xiaoke_results:
        theme = row['主题']

        if theme not in banma_links:
            print(f"  ⚠️  【{theme}】没有斑马链接，跳过")
            continue

        print(f"  📝 处理【{theme}】主题...")

        # 获取小课包的三个渠道文案
        sixin_xiaoke = row['私信']
        shequn_xiaoke = row['社群']
        pyq_xiaoke = row['朋友圈']

        # 获取斑马的链接
        banma_link = banma_links[theme]

        # 替换私信链接
        sixin_banma = replace_links(sixin_xiaoke, banma_link['私信'])

        # 替换社群链接
        shequn_banma = replace_links(shequn_xiaoke, banma_link['社群'])

        # 替换朋友圈链接
        pyq_banma = replace_links(pyq_xiaoke, banma_link['朋友圈'])

        banma_results.append({
            '主题': theme,
            '私信': sixin_banma,
            '社群': shequn_banma,
            '朋友圈': pyq_banma
        })

    print(f"\n✅ 斑马推送内容生成完成: {len(banma_results)} 个主题")
    return banma_results

def replace_links(content, new_links):
    """替换内容中的链接"""
    lines = content.split('\n')
    result_lines = []
    link_count = 0

    for line in lines:
        # 如果这一行是链接（包含 http）
        if 'http' in line:
            link_count += 1
            if link_count == 1:
                result_lines.append(new_links['link1'])
            elif link_count == 2:
                result_lines.append(new_links['link2'])
            else:
                result_lines.append(line)  # 保持原样（不应该出现）
        else:
            result_lines.append(line)

    return '\n'.join(result_lines)

def generate_ai_content_for_banma(xiaoke_output_file=None, xiaoke_results=None):
    """使用小课包内容生成斑马推送文案"""
    print("\n" + "="*60)
    print("🤖 使用小课包内容生成斑马推送文案")
    print("="*60)

    # 读取链接配置
    try:
        df_links = pd.read_excel(LINK_FILE)
        print(f"✓ 读取链接文件: {len(df_links)} 个主题")
    except Exception as e:
        print(f"❌ 读取链接文件失败: {e}")
        return False

    # 构建斑马链接映射
    banma_links = {}
    for _, row in df_links.iterrows():
        theme = row['主题']
        if pd.notna(row.get('斑马私信链接1')):
            banma_links[theme] = {
                '私信': {
                    'link1': row.get('斑马私信链接1', ''),
                    'link2': row.get('斑马私信链接2', '')
                },
                '社群': {
                    'link1': row.get('斑马群发链接1', ''),
                    'link2': row.get('斑马群发链接2', '')
                },
                '朋友圈': {
                    'link1': row.get('斑马朋友圈链接1', ''),
                    'link2': row.get('斑马朋友圈链接2', '')
                }
            }

    print(f"✓ 斑马链接映射完成: {len(banma_links)} 个主题")

    # 获取小课包结果
    if xiaoke_results is None:
        # 如果没有传入结果，读取最新的小课包输出文件
        if xiaoke_output_file is None:
            xiaoke_dir = os.path.join(BASE_DIR, 'data', '百科', '小课包推送')
            xiaoke_files = glob.glob(os.path.join(xiaoke_dir, '小课包推送_output*.xlsx'))
            if not xiaoke_files:
                print(f"❌ 未找到小课包输出文件，请先运行 ai_generate_content.py")
                return False
            # 找到最新的文件
            xiaoke_output_file = max(xiaoke_files, key=os.path.getctime)

        print(f"✓ 读取小课包输出: {os.path.basename(xiaoke_output_file)}")
        df_xiaoke = pd.read_excel(xiaoke_output_file)
        xiaoke_results = df_xiaoke.to_dict('records')

    # 生成斑马内容
    banma_results = generate_banma_from_xiaoke(xiaoke_results, banma_links)

    if not banma_results:
        print(f"❌ 没有生成任何斑马内容")
        return False

    # 保存到Excel（带版本号）
    output_dir = os.path.join(BASE_DIR, 'data', '斑马', '推送')
    os.makedirs(output_dir, exist_ok=True)

    # 查找已有的最大版本号
    existing_files = glob.glob(os.path.join(output_dir, '斑马推送_output*.xlsx'))
    max_version = 0
    for f in existing_files:
        match = re.search(r'斑马推送_output(\d+)\.xlsx', f)
        if match:
            version = int(match.group(1))
            max_version = max(max_version, version)

    # 新版本号
    new_version = max_version + 1
    versioned_file = os.path.join(output_dir, f'斑马推送_output{new_version:03d}.xlsx')

    df = pd.DataFrame(banma_results)

    # 转置：第一列为渠道名（私信/社群/朋友圈），从第二列开始每列是一个主题
    df_transposed = df.set_index('主题').T
    print(f"✓ 转置完成: {df_transposed.shape[0]} 行 × {df_transposed.shape[1]} 列")

    print(f"\n💾 保存到文件...")
    print(f"   版本文件: 斑马推送_output{new_version:03d}.xlsx")

    # 保存带版本号的文件（转置格式）
    with pd.ExcelWriter(versioned_file, engine='openpyxl') as writer:
        df_transposed.to_excel(writer, sheet_name='Sheet1')

    # 设置格式
    wb = load_workbook(versioned_file)
    ws = wb.active
    ws.column_dimensions['A'].width = 15
    for col_idx in range(2, ws.max_column + 1):
        col_letter = ws.cell(row=1, column=col_idx).column_letter
        ws.column_dimensions[col_letter].width = 50

    for row in ws.iter_rows():
        for cell in row:
            cell.font = Font(name='宋体', size=9)
            cell.alignment = Alignment(horizontal='left', vertical='center', wrap_text=True)

    for row_idx in range(2, ws.max_row + 1):
        max_lines = 0
        for col_idx in range(1, ws.max_column + 1):
            cell_value = ws.cell(row=row_idx, column=col_idx).value
            if cell_value:
                lines = str(cell_value).count('\n') + 1
                max_lines = max(max_lines, lines)
        ws.row_dimensions[row_idx].height = max(max_lines * 15, 60)

    wb.save(versioned_file)

    print(f"\n" + "="*60)
    print(f"✅ AI生成完成！")
    print(f"   输出文件: {versioned_file}")
    print(f"   生成主题: {len(banma_results)} 个")
    print("="*60)

    return True

if __name__ == "__main__":
    success = generate_ai_content_for_banma()
    sys.exit(0 if success else 1)
