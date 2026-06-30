#!/usr/bin/env python3
"""
私域推送 Agent
自动扫描石墨缺口 → 生成文案 → 等待审批 → 部署emon任务

用法:
  python3 agent.py              # 正常运行（cron触发）
  python3 agent.py --dry-run    # 只扫描和规划，不执行
  python3 agent.py --reset      # 重置状态为idle
  python3 agent.py --approve    # 手动审批（等同于touch flag文件）
"""

import os
import sys
import json
import subprocess
import fcntl
import logging
from datetime import date, datetime, timedelta
from pathlib import Path

import requests

# ========== 配置 ==========
PROJECT_DIR = Path('/Users/kanyun/Documents/私域推送')
EMON_DIR = PROJECT_DIR / 'emon'
SHIMO_MANAGER_DIR = Path('/Users/kanyun/Downloads/shimo-manager')
SHIMO_GUID = 'kyY7v4WpxbRzf6xR'
SHIMO_SHEET_NAME = '百科私域推送'

# 行号锚点: 2026-04-07 = row 226
ANCHOR_DATE = date(2026, 4, 7)
ANCHOR_ROW = 226

WEBHOOK_URL = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=0824f5ec-4886-463c-a146-dbc8026b3060'
MENTION_USERIDS = ['liyaxinbj']

STATE_FILE = PROJECT_DIR / 'agent_state.json'
FLAG_FILE = PROJECT_DIR / 'agent_approved.flag'
LOCK_FILE = PROJECT_DIR / 'agent.lock'

LOOKAHEAD_DAYS = 7
APPROVAL_TIMEOUT_HOURS = 12

SHIMO_URL = f'https://shimo.zhenguanyu.com/sheets/{SHIMO_GUID}'

# ========== 日志 ==========
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    handlers=[
        logging.StreamHandler(),
        logging.FileHandler(PROJECT_DIR / 'logs' / 'agent.log', encoding='utf-8'),
    ]
)
log = logging.getLogger('agent')


# ========== 状态管理 ==========
def load_state():
    if STATE_FILE.exists():
        with open(STATE_FILE, 'r') as f:
            return json.load(f)
    return {'status': 'idle'}


def save_state(state):
    with open(STATE_FILE, 'w') as f:
        json.dump(state, f, ensure_ascii=False, indent=2)


# ========== 通知 ==========
def notify(content, mention=False):
    """发送企微webhook通知"""
    payload = {"msgtype": "text", "text": {"content": content}}
    if mention:
        payload["text"]["mentioned_list"] = MENTION_USERIDS
    try:
        resp = requests.post(WEBHOOK_URL, json=payload, timeout=10)
        log.info(f"通知已发送: {resp.status_code}")
    except Exception as e:
        log.error(f"通知发送失败: {e}")


# ========== 感知：扫描石墨缺口 ==========
def date_to_row(d):
    """日期转石墨行号"""
    return ANCHOR_ROW + (d - ANCHOR_DATE).days


def read_shimo(range_str):
    """读取石墨表格数据"""
    cmd = f'bash scripts/read-sheet-values.sh "{SHIMO_GUID}" "{SHIMO_SHEET_NAME}!{range_str}"'
    try:
        result = subprocess.run(
            cmd, shell=True, cwd=SHIMO_MANAGER_DIR,
            capture_output=True, text=True, timeout=30
        )
        output = result.stdout
        idx = output.find('{')
        if idx < 0:
            log.error(f"石墨返回无JSON: {output[:200]}")
            return None
        return json.loads(output[idx:])
    except subprocess.TimeoutExpired:
        log.error("石墨API超时")
        return None
    except Exception as e:
        log.error(f"石墨读取失败: {e}")
        return None


def perceive(lookahead_days=LOOKAHEAD_DAYS):
    """扫描未来N天的文案缺口"""
    today = date.today()
    start = today + timedelta(days=1)
    end = start + timedelta(days=lookahead_days - 1)

    start_row = date_to_row(start)
    end_row = date_to_row(end)

    log.info(f"扫描范围: {start} ~ {end} (行 {start_row}~{end_row})")

    data = read_shimo(f'A{start_row}:H{end_row}')
    if not data or not data.get('values'):
        log.error("石墨数据为空")
        return None

    # 列映射: C=2, D=3, E=4, F=5, G=6, H=7
    COL_NAMES = {2: 'C(会员私信)', 3: 'D(会员社群)', 4: 'E(会员朋友圈)',
                 5: 'F(小课包私信)', 6: 'G(小课包社群)', 7: 'H(小课包朋友圈)'}

    gaps = {}
    for i, row in enumerate(data['values']):
        d = start + timedelta(days=i)
        mmdd = d.strftime('%m%d')
        weekday = d.weekday()  # 0=Mon, 1=Tue, ..., 5=Sat, 6=Sun

        missing = []
        for col_idx, col_name in COL_NAMES.items():
            # 跳过不需要的列（私信有日期限制）
            if col_idx == 2 and weekday != 1:  # 会员私信只周二
                continue
            if col_idx == 5 and weekday != 5:  # 小课包私信只周六
                continue

            cell = row[col_idx] if col_idx < len(row) else None
            if not cell or (isinstance(cell, str) and not cell.strip()):
                missing.append(col_name)

        if missing:
            gaps[mmdd] = missing

    if gaps:
        log.info(f"发现 {len(gaps)} 天有缺口:")
        for mmdd, cols in gaps.items():
            log.info(f"  {mmdd}: {', '.join(cols)}")
    else:
        log.info("未发现缺口，一切就绪")

    return gaps


# ========== 规划 ==========
def plan(gaps):
    """根据缺口确定执行计划"""
    dates = sorted(gaps.keys())
    start_mmdd = dates[0]
    end_mmdd = dates[-1]

    # 计算天数（从start到end的连续天数）
    year = date.today().year
    start_d = date(year, int(start_mmdd[:2]), int(start_mmdd[2:]))
    end_d = date(year, int(end_mmdd[:2]), int(end_mmdd[2:]))
    days = (end_d - start_d).days + 1

    # 检查日期范围内是否包含周二和周六
    has_tuesday = False
    has_saturday = False
    tuesday_mmdd = None
    saturday_mmdd = None

    for i in range(days):
        d = start_d + timedelta(days=i)
        if d.weekday() == 1:  # Tuesday
            has_tuesday = True
            tuesday_mmdd = d.strftime('%m%d')
        if d.weekday() == 5:  # Saturday
            has_saturday = True
            saturday_mmdd = d.strftime('%m%d')

    p = {
        'start': start_mmdd,
        'end': end_mmdd,
        'days': days,
        'has_tuesday': has_tuesday,
        'has_saturday': has_saturday,
        'tuesday_mmdd': tuesday_mmdd,
        'saturday_mmdd': saturday_mmdd,
    }

    log.info(f"执行计划: {start_mmdd}~{end_mmdd} ({days}天)")
    log.info(f"  含周二: {has_tuesday} ({tuesday_mmdd}), 含周六: {has_saturday} ({saturday_mmdd})")

    return p


# ========== 执行-生成 ==========
def execute_generation(start_mmdd, days):
    """调用 generate_all.py 生成文案并写入石墨"""
    log.info(f"开始生成文案: --start {start_mmdd} --days {days}")
    try:
        result = subprocess.run(
            ['python3', 'scripts/generate/generate_all.py', '--start', start_mmdd, '--days', str(days)],
            cwd=PROJECT_DIR, capture_output=True, text=True, timeout=600
        )
        if result.returncode == 0:
            log.info("文案生成成功")
            log.info(result.stdout[-500:] if len(result.stdout) > 500 else result.stdout)
            return True
        else:
            log.error(f"文案生成失败 (exit={result.returncode})")
            log.error(result.stderr[-500:] if result.stderr else "无错误输出")
            return False
    except subprocess.TimeoutExpired:
        log.error("文案生成超时 (>600s)")
        return False
    except Exception as e:
        log.error(f"文案生成异常: {e}")
        return False


# ========== 审批 ==========
def check_approval():
    """检查是否已审批"""
    if FLAG_FILE.exists():
        FLAG_FILE.unlink()
        log.info("审批标记已确认，继续部署")
        return True
    return False


# ========== 执行-部署 ==========
def execute_deployment(plan_info):
    """执行emon任务创建"""
    start = plan_info['start']
    end = plan_info['end']
    tuesday = plan_info.get('tuesday_mmdd')
    saturday = plan_info.get('saturday_mmdd')
    has_tuesday = plan_info.get('has_tuesday', False)
    has_saturday = plan_info.get('has_saturday', False)

    # 构建执行步骤
    steps = []

    # 素材更新（先于任务创建）
    steps.append(('素材库更新-群发', f'node 素材库更新-api.js --qunfa {start} {end}'))
    steps.append(('素材库更新-小课包', f'node 素材库更新-api.js --xiaokebao {start} {end}'))
    if has_tuesday:
        steps.append(('素材库更新-私信', f'node 素材库更新-api.js --sixin {tuesday}'))

    # 任务创建
    steps.append(('小课包群发', f'node 小课包群发-api.js {start} {end}'))
    steps.append(('会员群发', f'node 会员群发-api.js {start} {end}'))
    steps.append(('小课包朋友圈', f'node 小课包朋友圈.js {start} {end}'))
    if has_saturday:
        steps.append(('小课包私信', f'node 小课包私信.js {saturday}'))
    if has_tuesday:
        steps.append(('会员私信', f'node 会员私信-api.js {tuesday}'))

    completed = []
    failed = []

    for step_name, cmd in steps:
        log.info(f"执行: {step_name} -> {cmd}")
        try:
            result = subprocess.run(
                cmd, shell=True, cwd=EMON_DIR,
                capture_output=True, text=True, timeout=300
            )
            if result.returncode == 0:
                log.info(f"  ✓ {step_name} 成功")
                completed.append(step_name)
            else:
                log.error(f"  ✗ {step_name} 失败 (exit={result.returncode})")
                log.error(f"    {result.stderr[-200:] if result.stderr else result.stdout[-200:]}")
                failed.append(step_name)
        except subprocess.TimeoutExpired:
            log.error(f"  ✗ {step_name} 超时")
            failed.append(step_name)
        except Exception as e:
            log.error(f"  ✗ {step_name} 异常: {e}")
            failed.append(step_name)

    return {'completed': completed, 'failed': failed}


def format_results(results):
    """格式化部署结果"""
    lines = []
    if results['completed']:
        lines.append(f"完成({len(results['completed'])}): " + ', '.join(results['completed']))
    if results['failed']:
        lines.append(f"失败({len(results['failed'])}): " + ', '.join(results['failed']))
    return '\n'.join(lines)


# ========== 主流程 ==========
def main():
    # 命令行参数处理
    if '--reset' in sys.argv:
        save_state({'status': 'idle'})
        log.info("状态已重置为idle")
        return

    if '--approve' in sys.argv:
        FLAG_FILE.touch()
        log.info("已创建审批标记")
        return

    dry_run = '--dry-run' in sys.argv

    # 文件锁，防并发
    lock_fd = open(LOCK_FILE, 'w')
    try:
        fcntl.flock(lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except IOError:
        log.warning("另一个agent实例正在运行，退出")
        return

    # 检查deploy_server是否在运行
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(1)
        s.connect(('127.0.0.1', 5006))
        s.close()
        log.warning("deploy_server正在运行(port 5006)，退出避免冲突")
        return
    except (ConnectionRefusedError, OSError):
        pass

    state = load_state()
    log.info(f"当前状态: {state['status']}")

    # ===== 状态: idle/done → 扫描+生成 =====
    if state['status'] in ('idle', 'done'):
        gaps = perceive()
        if not gaps:
            return

        p = plan(gaps)

        if dry_run:
            log.info("[DRY-RUN] 计划已生成，不执行")
            notify(f"[DRY-RUN] 推送Agent扫描结果:\n{p['start']}~{p['end']} ({p['days']}天) 有缺口")
            return

        # 更新状态
        state = {
            'status': 'generating',
            'start': p['start'],
            'end': p['end'],
            'days': p['days'],
            'has_tuesday': p['has_tuesday'],
            'has_saturday': p['has_saturday'],
            'tuesday_mmdd': p['tuesday_mmdd'],
            'saturday_mmdd': p['saturday_mmdd'],
            'generated_at': None,
            'approved_at': None,
            'error': None,
        }
        save_state(state)

        # 执行生成
        ok = execute_generation(p['start'], p['days'])
        if not ok:
            state['status'] = 'error'
            state['error'] = '文案生成失败'
            save_state(state)
            notify(f"【推送Agent】文案生成失败\n范围: {p['start']}~{p['end']}", mention=True)
            return

        # 生成成功，等待审批
        state['status'] = 'awaiting_approval'
        state['generated_at'] = datetime.now().isoformat()
        save_state(state)

        notify(
            f"【推送Agent】文案已生成\n"
            f"范围: {p['start']}~{p['end']} ({p['days']}天)\n"
            f"请查看石墨确认: {SHIMO_URL}\n\n"
            f"确认后执行:\n"
            f"touch {FLAG_FILE}\n"
            f"或: python3 {PROJECT_DIR}/agent.py --approve",
            mention=True
        )
        log.info("文案已生成，等待审批")
        return

    # ===== 状态: awaiting_approval → 检查审批 =====
    elif state['status'] == 'awaiting_approval':
        if not check_approval():
            # 检查是否超时
            generated_at = datetime.fromisoformat(state['generated_at'])
            hours_elapsed = (datetime.now() - generated_at).total_seconds() / 3600
            if hours_elapsed > APPROVAL_TIMEOUT_HOURS:
                notify(
                    f"【推送Agent】文案等待审批已超{APPROVAL_TIMEOUT_HOURS}小时\n"
                    f"范围: {state['start']}~{state['end']}\n"
                    f"请确认或重置: python3 agent.py --reset",
                    mention=True
                )
            else:
                log.info(f"等待审批中 ({hours_elapsed:.1f}h)")
            return

        # 已审批，开始部署
        state['status'] = 'deploying'
        state['approved_at'] = datetime.now().isoformat()
        save_state(state)

        results = execute_deployment(state)

        if results['failed']:
            state['status'] = 'error'
            state['error'] = f"部分任务失败: {', '.join(results['failed'])}"
            state['results'] = results
            save_state(state)
            notify(
                f"【推送Agent】部分任务失败\n"
                f"范围: {state['start']}~{state['end']}\n"
                f"{format_results(results)}",
                mention=True
            )
        else:
            state['status'] = 'done'
            state['results'] = results
            state['deployed_at'] = datetime.now().isoformat()
            save_state(state)
            notify(
                f"【推送Agent】部署完成 ✓\n"
                f"范围: {state['start']}~{state['end']}\n"
                f"{format_results(results)}"
            )
            log.info("全部完成!")

    # ===== 状态: error → 等待人工介入 =====
    elif state['status'] == 'error':
        log.warning(f"当前处于error状态: {state.get('error')}")
        log.info("请用 python3 agent.py --reset 重置后重新运行")

    # ===== 状态: generating/deploying → 可能是上次崩溃 =====
    elif state['status'] in ('generating', 'deploying'):
        generated_at = state.get('generated_at')
        if generated_at:
            elapsed = (datetime.now() - datetime.fromisoformat(generated_at)).total_seconds() / 3600
            if elapsed > 2:
                state['status'] = 'error'
                state['error'] = f'进程似乎卡死 (已过{elapsed:.1f}h)'
                save_state(state)
                notify(f"【推送Agent】进程异常，似乎卡死\n状态: {state['status']}", mention=True)
        else:
            state['status'] = 'error'
            state['error'] = '状态异常'
            save_state(state)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        log.exception(f"Agent未捕获异常: {e}")
        try:
            notify(f"【推送Agent】未捕获异常\n{e}", mention=True)
        except:
            pass
