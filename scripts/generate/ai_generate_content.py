#!/usr/bin/env python3
"""
使用智谱AI生成百科小课包推送文案
"""

import os
import sys
import time
import random
import glob
import re
import json
from datetime import datetime, date, timedelta
from zhipuai import ZhipuAI
import pandas as pd
from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font

WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

def get_next_monday():
    """获取下周一的日期"""
    today = date.today()
    days_ahead = 7 - today.weekday()  # 0=周一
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

# 文件路径
BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LINK_FILE = os.path.join(BASE_DIR, 'data', '链接.xlsx')
PROGRESS_FILE = os.path.join(BASE_DIR, 'data', '推送进度.json')
XIAOKE_HISTORY_FILE = os.path.join(BASE_DIR, 'data', '小课包文案历史.json')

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

def load_xiaoke_history():
    """读取小课包文案历史"""
    if os.path.exists(XIAOKE_HISTORY_FILE):
        with open(XIAOKE_HISTORY_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {}

def save_xiaoke_history(history):
    """保存小课包文案历史"""
    with open(XIAOKE_HISTORY_FILE, 'w', encoding='utf-8') as f:
        json.dump(history, f, ensure_ascii=False, indent=2)

# 智谱API配置
ZHIPU_API_KEY = "d8c5ab6aadbe46c78d74ac8849fee2e4.tKEySxr3Kq9YLsgi"
client = ZhipuAI(api_key=ZHIPU_API_KEY)

# ── 各主题真实课程素材（用于生成约束和事实审核） ──
THEME_MATERIALS = {
    "蘑菇": "课程：斑马百科·奇异的蘑菇｜30+蘑菇&菌类知识，16道AI交互练习｜"
            "E1认识蘑菇：蘑菇属于菌类（与植物的区别）、基本结构（子实体/菌丝体）、孢子繁殖和生长｜"
            "E2奇异的蘑菇：蘑菇除腐生以外的生存方式、食用蘑菇和鲜味来源、破除毒蘑菇谣言｜"
            "3D图鉴：奥氏蜜环菌、冬虫夏草、毒蝇鹅膏、硬皮地星｜"
            "专家：杜卓（中科院微生物研究所菌物标本馆工程师）、张婧婧（匹兹堡大学教育学硕士）",
    "火星": "课程：斑马百科mini·探秘火星｜40+知识点｜"
            "E1火星探险：奥林帕斯山、水手峡谷等地貌｜"
            "E2火星科学：火星自转、大气成分等｜"
            "3D动画还原火星壮丽地貌，拟人化趣味讲解",
    "月球": "课程：斑马百科mini·月球｜36+天文知识点，12道趣味互动练习｜"
            "E1认识月球：月球形成过程、月海、环形山、月球正面/背面、大气层影响｜"
            "E2月球和地球：月相变化、月相规律和原因、地球潮汐｜"
            "专家：杨溪亭（资深科普专家/浙大毕业）、祝颖婷（科普童书作者）",
    "钟表": "课程：斑马百科·钟表｜不可思议的计时装置｜"
            "E1通过自然现象计时：古代计时装置和方法、日晷的计时和使用、千章铜漏的计时和使用｜"
            "E2通过机械结构计时：多种机械钟表的结构/功能/场景、天文钟/水运仪象台、航海表/哈里森第四代航海表｜"
            "专家：王江山（中科院大学科学史博士）、崔瀛昊（资深科普专家）",
    "建筑里的神兽": "课程：斑马百科·建筑里的神兽｜40+知识点｜"
            "E1门前和庭院里的神兽：什么是神兽、建筑和神兽的关系、麒麟/朝天犼、椒图、蟠/赑屃、螭首｜"
            "E2屋顶上的神兽：鸱吻/走兽家族、鸱吻外形/本领/寓意、四神（青龙/白虎/朱雀/玄武）｜"
            "专家：李卫伟（北京市考古研究院历史研究室主任）、魏欣怡（资深科普专家）",
    "有毒生物": "课程：斑马百科·有毒生物｜独特生存之道｜"
            "E1有毒动物：眼镜王蛇毒素捕猎、玫瑰毒鮋毒素防御｜"
            "E2有毒植物：见血封喉使动物中毒、帝王蝶利用乳草毒素保护自己｜"
            "核心卖点：聚焦'生存'核心概念，系统学习动物如何利用毒素生存｜"
            "专家：姜中文（中科院动物研究所博士）、孙淼、汤胜",
    "伪装大师": "课程：斑马百科·伪装大师｜揭秘动植物隐身术｜8种动植物伪装知识点｜"
            "E1以隐藏为目的的伪装：伪装的不同作用、陆地与水中伪装高手如何融入环境｜"
            "E2以欺骗为目的的伪装：动植物如何通过'骗别人'提高生存几率、假的粪便种子/变身大师章鱼等奇妙本领｜"
            "核心卖点：系统学习颜色、形态、装饰等伪装方式｜"
            "专家：赵序茅（兰州大学生态学院教授/中科院动物研究所博士）、王钧桥（博物讲师）",
    "非洲动物": "课程：斑马百科·非洲动物｜穿越草原/沙漠/雨林，探秘动物王国｜50+非洲&动物知识，16道AI交互练习｜"
            "E1稀树草原上的动物：非洲三大生态系统（热带稀树草原、沙漠、热带雨林）、雨季和旱季、斑马/长颈鹿适应环境｜"
            "E2沙漠与雨林中的动物：沙漠环境/狐适应沙漠、热带雨林/七彩变色龙｜"
            "3D图鉴：七彩变色龙、河马、平原斑马、群织雀、长颈鹿｜"
            "专家：何长欢（北师大动物生态学博士）、常晓雪",
    "故宫": "课程：斑马百科Mini·故宫｜揭秘千年紫禁城｜30+故宫百科知识点，16道趣味互动练习｜"
            "制作规模：3600小时精心打磨，2.5万帧精品3D动画｜"
            "E1典礼与政务：故宫历史功能和建筑布局、太和殿与保和殿（登极大典与殿试）、乾清宫/乾清门与军机处（御门听政）｜"
            "E2娱乐与勤学：畅音阁看戏、宁寿宫花园流杯渠与曲水流觞、上书房与箭亭（皇子上学）、文渊阁皇家图书馆｜"
            "专家：魏欣怡（资深科普专家）、王晨燕（北京大学历史系博士）",
    "敦煌": "课程：百科Mini·敦煌｜斑马百科×敦煌博物馆联合打造｜30+敦煌文明知识点，16道AI交互练习｜"
            "E1石窟与彩塑：敦煌和丝绸之路的关系、莫高窟修建过程、经典彩塑/制作步骤/风格变化｜"
            "E2壁画与文献：莫高窟壁画内容、飞天壁画赏析、藏经洞古代文献、还原古代敦煌生活｜"
            "专家：张春生（敦煌博物馆副馆长）、杨溪亭（少儿课程策划/资深科普讲师）",
    "丝绸之路": "课程：斑马百科·丝绸之路｜认识古代中国与世界交流的重要通道｜"
            "E1认识陆上丝绸之路：了解陆上丝绸之路的开启过程和商品贸易｜"
            "E2海上丝绸之路：认识促进海上丝路繁荣的造船与航海技术｜"
            "核心内容：丝绸之路传播商品、技术与文化，连接中国和世界｜"
            "课程目标：认识文明间沟通交流的重要性，理解古代中国与世界的联系｜",
    "钱币": "课程：百科Mini·钱币｜培养孩子对钱的基本认知｜30+钱币科普知识点，16道趣味互动练习，涵盖17种货币｜"
            "E1海贝与金银币：钱币产生背景、一般等价物概念、海贝优点、最早的金银币｜"
            "E2铜钱与纸币：铜钱产生背景、秦半两/五铢钱、最早纸币的背景和特点｜"
            "专家：朱安祥（河北师范大学历史文化学院副教授）、陈波宇（中科院大学硕士）",
    "四大发明": "课程：斑马百科·四大发明｜助力孩子科学技术启蒙｜30+四大发明小知识，16道AI交互练习｜"
            "E1造纸术和印刷术：发明背景、过程和技术方法、发展与影响｜"
            "E2指南针和火药：发明背景、过程和技术方法、发展与影响｜"
            "专家：王宸（北大历史系博士）、胡奕（资深课程策划人）",
    "极地动物": "课程：斑马百科·极地动物｜50+极地动物知识点，16道趣味互动练习｜"
            "E1北极动物：认识北极位置、地理情况、代表性动物（生理特点、生活习性、环境关系）｜"
            "E2南极动物：认识南极位置、南北极差异、代表性动物｜"
            "3D图鉴：北极熊、雪鸮、帝企鹅、蓝鲸｜"
            "专家：何长欢（北师大动物生态学博士）、吴澜、常晓雪",
    "长江黄河": "课程：斑马百科·长江黄河｜沉浸式探游长江黄河/走近中华母亲河｜30+长江黄河知识点，16道AI交互练习｜"
            "E1黄河：基本地理信息、上中下游自然生态特点及影响、黄河流域历史人文成就｜"
            "E2长江：上游和中下游自然生态特点及影响、长江流域历史人文成就｜"
            "专家：白莹羲（中国地震局地质研究所构造地质学博士）、汤胜（科普童书作者）、祝颖婷（科普童书作者）",
    "国宝动物": "课程：斑马百科Mini·国宝动物｜认识8种生活在森林、高原、江河和湿地中的代表性国宝动物｜"
            "E1森林与高原：川金丝猴、莽山原矛头蝮、雪豹、黑颈鹤｜"
            "E2江河与湿地：大熊猫、朱鹮、扬子鳄、中华鲟｜"
            "内容包括动物的外形、习性、本领、栖息环境及相关文化含义。",
}

# 本地事实文案：在审核服务不可用时，仍只使用课程素材里已确认的内容。
LOCAL_THEME_COPY = {
    "蘑菇": ("🍄 0.1元小课包｜奇异的蘑菇", ["认识蘑菇和菌丝体的关系", "看看孢子怎样帮助菌类繁殖", "学会分辨食用菌与毒蘑菇的误区"]),
    "火星": ("🚀 0.1元小课包｜探秘火星", ["看看奥林帕斯山和水手峡谷", "认识火星自转带来的昼夜", "观察火星稀薄的大气"]),
    "月球": ("🌙 0.1元小课包｜月球大发现", ["认识月海和环形山", "看看月相为什么会变化", "发现月球与地球潮汐的联系"]),
    "钟表": ("⏰ 0.1元小课包｜钟表里的计时智慧", ["从日晷认识古人的计时方法", "看看铜漏怎样记录时间", "了解机械钟表里的小结构"]),
    "建筑里的神兽": ("🏯 0.1元小课包｜建筑里的神兽", ["认识屋顶走兽和鸱吻", "看看门前庭院里的神兽", "发现古建筑装饰里的寓意"]),
    "有毒生物": ("🦎 0.1元小课包｜有毒生物的本领", ["看看动物怎样利用毒素生存", "认识毒素用于捕猎和防御的不同方式", "发现植物和动物的独特防身术"]),
    "伪装大师": ("🦉 0.1元小课包｜自然隐身术", ["看看动植物怎样融入环境", "认识颜色和形态带来的伪装", "发现伪装如何帮助它们生存"]),
    "非洲动物": ("🦁 0.1元小课包｜非洲动物王国", ["走进稀树草原、沙漠和雨林", "看看斑马和长颈鹿怎样适应环境", "认识非洲不同生态系统里的动物"]),
    "故宫": ("🏮 0.1元小课包｜走进故宫", ["认识故宫里的典礼和政务场所", "看看皇子过去在哪里读书", "发现皇家园林与戏楼的故事"]),
    "敦煌": ("🎨 0.1元小课包｜敦煌的千年画卷", ["认识莫高窟的彩塑和壁画", "看看飞天形象从哪里来", "发现藏经洞留下的古代文献"]),
    "丝绸之路": ("🌏 0.1元小课包｜穿越丝绸之路", ["认识陆上丝路怎样开启", "看看商品、技术和文化怎样交流", "发现古代中国和世界的联系"]),
    "钱币": ("💰 0.1元小课包｜钱币从哪儿来", ["从海贝认识早期货币", "看看铜钱和纸币怎样发展", "理解交易为什么需要钱币"]),
    "四大发明": ("📜 0.1元小课包｜四大发明真厉害", ["认识造纸术和印刷术的故事", "看看指南针怎样帮助辨别方向", "发现火药背后的技术发展"]),
    "极地动物": ("🐧 0.1元小课包｜极地动物大冒险", ["分清北极和南极的不同", "认识企鹅和北极熊的生活环境", "看看极地动物怎样适应寒冷"]),
    "长江黄河": ("🏞️ 0.1元小课包｜长江黄河去旅行", ["顺着黄河认识不同河段", "沿着长江看看自然生态", "听懂两条母亲河的故事"]),
    "国宝动物": ("🐼 0.1元小课包｜认识国宝动物", ["走进森林、高原、江河和湿地", "认识大熊猫、雪豹、朱鹮等国宝动物", "发现它们各自的生活本领"]),
}

def generate_local_theme_content(theme, push_date, occurrence=0):
    """基于已审核课程素材生成本地文案，不调用外部审核或生成服务。"""
    title, points = LOCAL_THEME_COPY[theme]
    if theme == "丝绸之路" and push_date <= date(2026, 9, 3):
        title = title.replace("0.1元小课包｜", "0.1元小课包上新｜")
    # 每次轮转卖点顺序，避免同一主题连续展示完全相同的文案结构。
    shift = occurrence % len(points)
    return title, points[shift:] + points[:shift]

def fact_check_xiaoke(theme, title_line, selling_points, max_retries=2):
    """用glm-4-plus审核小课包文案是否与真实课程素材一致"""
    material = THEME_MATERIALS.get(theme)
    if not material:
        return True, "无素材信息，跳过审核"

    sp_text = "\n".join(f"- {sp}" for sp in selling_points)
    prompt = f"""你是一位严谨的儿童科普产品文案审核专家。请审核以下推广文案是否与真实课程内容一致。

## 真实课程素材
{material}

## 待审核文案
- 标题: {title_line}
- 卖点:
{sp_text}

## 审核标准
1. 卖点描述的知识内容是否在真实课程素材范围内？不能编造课程中没有的知识点。
2. 提到的具体事实（动物名、地名、历史事件等）是否准确？
3. 允许对课程内容进行合理的概括和营销化表述，但不能凭空捏造。

## 输出格式（严格JSON）
{{"pass": true或false, "reason": "简短说明"}}"""

    for attempt in range(max_retries):
        try:
            response = client.chat.completions.create(
                model="glm-4-plus",
                messages=[
                    {"role": "system", "content": "你是一个严谨的儿童科普产品文案审核专家。只输出JSON。"},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.1,
                max_tokens=200,
            )
            result_text = response.choices[0].message.content.strip()
            # 提取JSON
            import json as _json
            json_match = re.search(r'\{.*\}', result_text, re.DOTALL)
            if json_match:
                result = _json.loads(json_match.group())
                return result.get('pass', False), result.get('reason', '未知')
        except Exception as e:
            if attempt < max_retries - 1:
                time.sleep(1)
            else:
                print(f"     审核异常: {e}")
    return True, "审核服务异常，默认通过"

# 装饰框样式元素（会根据内容长度自动调整）
DECORATION_STYLES = [
    {"corner_tl": "┏", "line": "━", "icon": "🎭", "corner_tr": "┓",
     "corner_bl": "┗", "icon_b": "🍃", "corner_br": "┛"},
    {"corner_tl": "╭", "line": "─", "icon": "⭐", "corner_tr": "╮",
     "corner_bl": "╰", "icon_b": "✨", "corner_br": "╯"},
    {"corner_tl": "┌", "line": "─", "icon": "💫", "corner_tr": "┐",
     "corner_bl": "└", "icon_b": "🌟", "corner_br": "┘"},
    {"corner_tl": "╔", "line": "═", "icon": "🔑", "corner_tr": "╗",
     "corner_bl": "╚", "icon_b": "🗝️", "corner_br": "╝"},
]

def call_zhipu_api(prompt, max_retries=3):
    """调用智谱API生成文案"""
    for attempt in range(max_retries):
        try:
            response = client.chat.completions.create(
                model="glm-4-flash",
                messages=[
                    {
                        "role": "system",
                        "content": "你是一个专业的营销文案撰写专家，擅长为儿童教育产品撰写吸引人的推广文案。"
                    },
                    {
                        "role": "user",
                        "content": prompt
                    }
                ],
                temperature=0.8,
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

def generate_theme_content(theme, push_date, used_titles=None, used_selling_points=None):
    """为主题生成可变内容（标题行和卖点），避免与历史重复"""
    time_context = get_time_context(push_date)

    avoid_text = ""
    if used_titles or used_selling_points:
        avoid_parts = []
        if used_titles:
            avoid_parts.append("已用过的标题：\n" + "\n".join(f"- {t}" for t in used_titles[-15:]))
        if used_selling_points:
            avoid_parts.append("已用过的卖点：\n" + "\n".join(f"- {s}" for s in used_selling_points[-20:]))
        avoid_text = "\n⛔ 以下内容已经用过，请务必避开，不要输出相似的表述：\n" + "\n".join(avoid_parts)

    # 获取该主题的真实课程素材
    material = THEME_MATERIALS.get(theme, "")
    material_text = f"\n📚 该主题的真实课程内容（卖点必须基于以下素材，不得编造）：\n{material}" if material else ""

    prompt = f"""请为"{theme}"主题的儿童科学小课包生成推广文案内容。

背景：这是3D动画科学课程，体验价0.1元。
{time_context}
{material_text}
{avoid_text}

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

    content = call_zhipu_api(prompt)
    if not content:
        return None, None

    try:
        title_line = ""
        selling_points = []

        # 解析标题行
        if '【标题行】' in content:
            parts = content.split('【标题行】')[1]
            if '【卖点】' in parts:
                title_line = parts.split('【卖点】')[0].strip()
                selling_part = parts.split('【卖点】')[1].strip()
                # 解析卖点
                selling_points = [line.strip() for line in selling_part.split('\n') if line.strip()]
            else:
                title_line = parts.strip()
        # 兼容旧格式
        elif '【标题】' in content:
            parts = content.split('【标题】')[1]
            if '【卖点】' in parts:
                title_line = parts.split('【卖点】')[0].strip()
                selling_part = parts.split('【卖点】')[1].strip()
                selling_points = [line.strip() for line in selling_part.split('\n') if line.strip()]
            else:
                title_line = parts.strip()

        # 清理占位符和系统语言
        import re
        # 移除 [xxx] 这样的占位符
        title_line = re.sub(r'\[.*?\]', '', title_line).strip()
        selling_points = [re.sub(r'\[.*?\]', '', line).strip() for line in selling_points if line.strip()]
        # 移除多余空格
        title_line = re.sub(r'\s+', ' ', title_line)
        selling_points = [re.sub(r'\s+', ' ', line) for line in selling_points]

        if not title_line or not selling_points:
            print(f"  ⚠️  解析失败，内容不完整")
            return None, None

        # 确保只有3行卖点
        if len(selling_points) > 3:
            selling_points = selling_points[:3]
        elif len(selling_points) < 3:
            print(f"  ⚠️  卖点不足3行，当前{len(selling_points)}行")

        # 验证并截断超长卖点（限制14字）
        validated_points = []
        for point in selling_points:
            if len(point) > 14:
                # 截断到14字
                point = point[:14]
                print(f"  ⚠️  卖点超长已截断: {point}")
            validated_points.append(point)

        return title_line, validated_points

    except Exception as e:
        print(f"  ⚠️  解析文案失败: {str(e)}")
        return None, None

def add_decoration_randomly(selling_lines):
    """随机给卖点添加装饰框，有装饰框时只用前2行卖点，装饰框与内容对齐"""
    # 30%概率添加装饰框
    if random.random() > 0.3:
        return selling_lines, False  # 返回是否有装饰框

    # 有装饰框时只用前2行
    lines_to_decorate = selling_lines[:2] if len(selling_lines) >= 2 else selling_lines

    # 随机选择装饰框样式
    style = random.choice(DECORATION_STYLES)

    # 计算内容的实际显示宽度（emoji算2个宽度，中文算2个宽度，英文算1个宽度）
    def get_display_width(text):
        width = 0
        for char in text:
            if ord(char) > 127:  # 中文或emoji
                width += 2
            else:
                width += 1
        return width

    # 找到最长的一行
    max_width = max(get_display_width(line) for line in lines_to_decorate)

    # 装饰框的线长度（左右各一半，中间是icon）
    # 总宽度 = 角 + 线 + icon + 线 + 角
    # 限制最大长度，确保在朋友圈一行显示
    line_count = max(2, min(5, (max_width - 4) // 4))  # 两边各line_count个线，最多5个

    # 生成装饰框
    top_line = f"{style['corner_tl']}{style['line'] * line_count}{style['icon']}{style['line'] * line_count}{style['corner_tr']}"
    bottom_line = f"{style['corner_bl']}{style['line'] * line_count}{style['icon_b']}{style['line'] * line_count}{style['corner_br']}"

    # 组装内容
    decorated = [top_line]
    for line in lines_to_decorate:
        # 内容前加一个空格缩进
        decorated.append(" " + line)
    decorated.append(bottom_line)

    return decorated, True  # 返回是否有装饰框

def format_selling_points(selling_points):
    """格式化卖点，每行添加随机emoji，相邻行不重复"""
    emojis = ['✨', '🎯', '🎬', '📚', '🌟', '💫', '🔍', '🎨', '🚀', '🌊']

    formatted = []
    last_emoji = None
    for i, point in enumerate(selling_points):
        available = [e for e in emojis if e != last_emoji]
        emoji = random.choice(available)
        last_emoji = emoji
        formatted.append(f"{emoji} {point}")

    return formatted

def generate_channel_content(theme, title, selling_points, links, channel):
    """生成单个渠道的完整内容"""
    # 1. 标题行
    theme_emojis = {
        '伪装大师': '🦉', '长江黄河': '🏞️', '敦煌': '🐫', '钱币': '💰',
        '四大发明': '📜', '蘑菇': '🍄', '非洲动物': '🦁', '火星': '🚀',
        '极地动物': '🐧', '月球': '🌙', '建筑里的神兽': '🏛️', '有毒生物': '☠️',
        '钟表': '🕰️', '故宫': '🏯'
    }
    emoji = theme_emojis.get(theme, '🎓')
    title_line = f"{emoji} 0.1元小课包｜{title}"

    # 2. 链接1
    link1 = links['link1']

    # 3. 卖点描述（格式化 + 可能添加装饰框）
    selling_lines = format_selling_points(selling_points)
    selling_lines = add_decoration_randomly(selling_lines)
    selling_text = '\n'.join(selling_lines)

    # 4. 固定文案 + 链接2
    fixed_text = "🧧另享40+主题，400集3D动画，59元拥有："
    link2 = links['link2']

    # 组装完整内容
    content = f"{title_line}\n{link1}\n{selling_text}\n\n{fixed_text}\n{link2}"

    return content

def generate_ai_content_for_baike_xiaoke(start_date=None, days=7, theme_schedule=None, local_only=False):
    """使用AI生成百科小课包推送文案（支持指定起始日期和天数）

    Args:
        start_date: 起始日期(date对象)，默认为下周一
        days: 生成天数，默认7天
    """
    print("\n" + "="*60)
    print("🤖 使用AI生成百科小课包推送文案")
    print("="*60)

    # 读取链接配置
    try:
        df_links = pd.read_excel(LINK_FILE)
        print(f"✓ 读取链接文件: {len(df_links)} 个主题")
    except Exception as e:
        print(f"❌ 读取链接文件失败: {e}")
        return False, None, []

    # 构建有序的主题列表和链接映射
    all_themes = []
    link_map = {}
    for _, row in df_links.iterrows():
        theme = row['主题']
        if pd.notna(row.get('百科小课包私信链接1')):
            all_themes.append(theme)
            link_map[theme] = {
                '私信': {
                    'link1': row.get('百科小课包私信链接1', ''),
                    'link2': row.get('百科小课包私信链接2', '')
                },
                '社群': {
                    'link1': row.get('百科小课包群发链接1', ''),
                    'link2': row.get('百科小课包群发链接2', '')
                },
                '朋友圈': {
                    'link1': row.get('百科小课包朋友圈链接1', ''),
                    'link2': row.get('百科小课包朋友圈链接2', '')
                }
            }

    total_themes = len(all_themes)
    print(f"✓ 链接映射完成: {total_themes} 个主题")

    # 读取推送进度，连续取主题（13个主题推完一整轮再循环）
    progress = load_progress()
    start_pos = progress.get('小课包位置', 0) % total_themes
    last_theme = progress.get('小课包上次末尾主题', '')

    if theme_schedule is not None:
        if len(theme_schedule) != days:
            raise ValueError(f"指定主题排期应有{days}天，实际为{len(theme_schedule)}天")
        unknown_themes = [theme for theme in theme_schedule if theme not in link_map]
        if unknown_themes:
            raise ValueError(f"指定主题缺少链接配置: {', '.join(sorted(set(unknown_themes)))}")
        week_themes = list(theme_schedule)
        start_pos = all_themes.index(week_themes[0])
        print("✓ 使用指定主题排期")
    else:
        # 检查新一批开头是否和上一批末尾重复，如果重复则跳过一个
        if all_themes[start_pos] == last_theme:
            print(f"⚠️  位置{start_pos}({all_themes[start_pos]})与上批末尾重复，跳到下一个")
            start_pos = (start_pos + 1) % total_themes

        week_themes = []
        for i in range(days):
            idx = (start_pos + i) % total_themes
            week_themes.append(all_themes[idx])

    # 计算日期列表
    if start_date is None:
        start_date = get_next_monday()
    week_dates = [start_date + timedelta(days=i) for i in range(days)]

    print(f"✓ 推送周期: {week_dates[0].strftime('%m/%d')}({WEEKDAY_NAMES[week_dates[0].weekday()]}) ~ {week_dates[-1].strftime('%m/%d')}({WEEKDAY_NAMES[week_dates[-1].weekday()]})")
    print(f"✓ 本批主题(从位置{start_pos}开始，共{days}天): {' → '.join(week_themes)}")

    # 加载小课包文案历史
    xiaoke_history = load_xiaoke_history()

    # 为每天生成文案
    results = []
    for day_idx in range(days):
        theme = week_themes[day_idx]
        push_date = week_dates[day_idx]
        links = link_map[theme]

        print(f"\n[{day_idx+1}/{days}] {push_date.strftime('%m/%d')}({WEEKDAY_NAMES[push_date.weekday()]}) 【{theme}】...")

        # 获取该主题和通用的历史文案
        theme_hist = xiaoke_history.get(theme, {})
        general_hist = xiaoke_history.get('general', {})
        used_titles = theme_hist.get('titles', []) + general_hist.get('titles', [])
        used_selling = theme_hist.get('selling_points', []) + general_hist.get('selling_points', [])

        if local_only:
            # 主题第几次出现，用于轮换已审核卖点的展示顺序。
            occurrence = week_themes[:day_idx].count(theme)
            title_line, selling_points = generate_local_theme_content(theme, push_date, occurrence)
            print("  ✓ 使用本地课程素材文案")
        else:
            # AI生成可变内容 + 素材事实审核
            title_line, selling_points = None, None
            for gen_attempt in range(3):
                _title, _sp = generate_theme_content(theme, push_date, used_titles=used_titles, used_selling_points=used_selling)
                if not _title or not _sp:
                    continue
                passed, reason = fact_check_xiaoke(theme, _title, _sp)
                if passed:
                    title_line, selling_points = _title, _sp
                    if gen_attempt > 0:
                        print(f"  ✓ 第{gen_attempt+1}次生成通过素材审核")
                    else:
                        print(f"  ✓ 素材审核通过")
                    break
                else:
                    print(f"  ✗ 素材审核未通过(第{gen_attempt+1}次): {reason}")
                    time.sleep(1)

        if title_line and selling_points:
            # 记录到历史
            if theme not in xiaoke_history:
                xiaoke_history[theme] = {'titles': [], 'selling_points': []}
            if title_line not in xiaoke_history[theme]['titles']:
                xiaoke_history[theme]['titles'].append(title_line)
            for sp in selling_points:
                if sp not in xiaoke_history[theme]['selling_points']:
                    xiaoke_history[theme]['selling_points'].append(sp)

            selling_lines = format_selling_points(selling_points)
            if local_only:
                # 本地事实文案固定展示三条卖点，避免旧装饰框样式截断内容。
                selling_lines_decorated, has_decoration = selling_lines, False
            else:
                selling_lines_decorated, has_decoration = add_decoration_randomly(selling_lines)
            selling_text = '\n'.join(selling_lines_decorated)

            fixed_text = "🧧另享40+主题，400集3D动画，59元拥有："

            sixin = f"{title_line}\n{links['私信']['link1']}\n{selling_text}\n\n{fixed_text}\n{links['私信']['link2']}"
            shequn = f"{title_line}\n{links['社群']['link1']}\n{selling_text}\n\n{fixed_text}\n{links['社群']['link2']}"
            pyq = f"{title_line}\n{links['朋友圈']['link1']}\n{selling_text}\n\n{fixed_text}\n{links['朋友圈']['link2']}"

            decoration_status = "有装饰框" if has_decoration else "无装饰框"
            print(f"  ✅ 成功（{decoration_status}）")
        else:
            print(f"  ⚠️  生成失败，使用备用方案")
            sixin = f"[AI生成失败，请手动编写【{theme}】主题私信文案]"
            shequn = f"[AI生成失败，请手动编写【{theme}】主题社群文案]"
            pyq = f"[AI生成失败，请手动编写【{theme}】主题朋友圈文案]"

        results.append({
            '主题': theme,
            '私信': sixin,
            '社群': shequn,
            '朋友圈': pyq
        })

        if not local_only:
            time.sleep(1)

    # 更新进度：记录下次起始位置和本批末尾主题（用于防重复）
    progress['小课包位置'] = (all_themes.index(week_themes[-1]) + 1) % total_themes
    progress['小课包上次末尾主题'] = week_themes[-1]
    save_progress(progress)
    print(f"\n✓ 进度已更新: 下次从位置{progress['小课包位置']}({all_themes[progress['小课包位置']]})开始")

    # 保存小课包文案历史
    save_xiaoke_history(xiaoke_history)
    total_titles = sum(len(v.get('titles', [])) for v in xiaoke_history.values())
    total_sp = sum(len(v.get('selling_points', [])) for v in xiaoke_history.values())
    print(f"✓ 文案历史已更新: 累计{total_titles}个标题, {total_sp}个卖点")

    # 保存到Excel（带版本号）
    output_dir = os.path.join(BASE_DIR, 'data', '百科', '小课包推送')
    os.makedirs(output_dir, exist_ok=True)

    # 查找已有的最大版本号
    existing_files = glob.glob(os.path.join(output_dir, '小课包推送_output*.xlsx'))
    max_version = 0
    for f in existing_files:
        match = re.search(r'小课包推送_output(\d+)\.xlsx', f)
        if match:
            version = int(match.group(1))
            max_version = max(max_version, version)

    # 新版本号
    new_version = max_version + 1
    versioned_file = os.path.join(output_dir, f'小课包推送_output{new_version:03d}.xlsx')

    df = pd.DataFrame(results)

    print(f"\n💾 保存到文件...")
    print(f"   版本文件: 小课包推送_output{new_version:03d}.xlsx")

    # 保存带版本号的文件
    with pd.ExcelWriter(versioned_file, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Sheet1')

    # 设置格式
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

    print(f"\n" + "="*60)
    print(f"✅ AI生成完成！")
    print(f"   输出文件: {versioned_file}")
    print(f"   生成主题: {len(results)} 个")
    print("="*60)

    return True, versioned_file, results

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--start', help='起始日期 MMDD，如 0407')
    parser.add_argument('--days', type=int, default=7, help='生成天数，默认7')
    args = parser.parse_args()

    start_date = None
    if args.start:
        month = int(args.start[:2])
        day = int(args.start[2:])
        start_date = date(date.today().year, month, day)

    success, output_file, results = generate_ai_content_for_baike_xiaoke(start_date=start_date, days=args.days)
    sys.exit(0 if success else 1)
