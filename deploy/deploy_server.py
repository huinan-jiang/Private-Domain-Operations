#!/usr/bin/env python3
"""
私域推送一键部署 — v2
调用 api/配置推送.js（纯 HTTP，不需要浏览器）
支持定时任务：设定执行时间，到点前通知确认参数，确认后自动执行
"""

import os
import json
import subprocess
import threading
import time as _time
from datetime import datetime, timedelta, date
from flask import Flask, render_template, request, jsonify
from flask_socketio import SocketIO, emit, join_room

app = Flask(__name__)
app.secret_key = 'deploy-server-secret'
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='threading')

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PRIVATE_PUSH_DIR = os.path.dirname(BASE_DIR)  # /Users/kanyun/Documents/私域推送
EMON_DIR = os.path.join(PRIVATE_PUSH_DIR, 'emon')
EMON_API_DIR = os.path.join(EMON_DIR, 'api')
COOKIE_FILE = os.path.join(EMON_DIR, 'emon-cookie.txt')
SHIMO_URL = 'https://shimo.zhenguanyu.com/sheets/kyY7v4WpxbRzf6xR/iXZbL'
SCHEDULE_FILE = os.path.join(BASE_DIR, 'schedule.json')

# 状态
state = {'running': False, 'phase': None, 'dates': ''}
abort_event = threading.Event()
current_process = {'proc': None}
ROOM = 'deploy'

# 定时任务状态
schedule_state = {
    'timer': None,       # threading.Timer 对象
    'confirmed': False,  # 用户是否已确认
    'confirm_event': threading.Event(),
}


def get_next_week():
    today = datetime.now()
    monday = today - timedelta(days=today.weekday()) + timedelta(weeks=1)
    sunday = monday + timedelta(days=6)
    return monday.strftime('%m%d'), sunday.strftime('%m%d')


def get_cookie_status():
    """检查 cookie 文件是否存在且非空，当天已粘贴过则提示"""
    if not os.path.exists(COOKIE_FILE):
        return {'valid': False, 'reason': '未配置', 'today': False}
    content = open(COOKIE_FILE).read().strip()
    if not content:
        return {'valid': False, 'reason': '文件为空', 'today': False}
    # 判断是否今天修改的
    mtime = os.path.getmtime(COOKIE_FILE)
    today = date.today()
    file_date = date.fromtimestamp(mtime)
    is_today = (file_date == today)
    return {'valid': True, 'preview': content[:80] + '...', 'today': is_today}


# ========== 定时任务 ==========
def load_schedule():
    """读取定时配置"""
    if os.path.exists(SCHEDULE_FILE):
        with open(SCHEDULE_FILE, 'r') as f:
            return json.load(f)
    return None


def save_schedule(data):
    """保存定时配置"""
    with open(SCHEDULE_FILE, 'w') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def delete_schedule():
    if os.path.exists(SCHEDULE_FILE):
        os.remove(SCHEDULE_FILE)


def schedule_next_run():
    """根据配置安排下次执行"""
    config = load_schedule()
    if not config or not config.get('enabled'):
        return

    # 计算下次执行时间
    now = datetime.now()
    run_hour, run_minute = config.get('hour', 9), config.get('minute', 0)
    weekday = config.get('weekday', 0)  # 0=周一

    # 找下一个目标周几的时间
    days_ahead = weekday - now.weekday()
    if days_ahead < 0 or (days_ahead == 0 and now.hour * 60 + now.minute >= run_hour * 60 + run_minute):
        days_ahead += 7
    next_run = now.replace(hour=run_hour, minute=run_minute, second=0, microsecond=0) + timedelta(days=days_ahead)

    # 提前 5 分钟发通知让用户确认参数
    notify_time = next_run - timedelta(minutes=5)
    delay_notify = (notify_time - now).total_seconds()
    if delay_notify < 0:
        delay_notify = 0

    config['next_run'] = next_run.isoformat()
    save_schedule(config)

    # 取消旧 timer
    if schedule_state['timer']:
        schedule_state['timer'].cancel()

    schedule_state['timer'] = threading.Timer(delay_notify, _schedule_notify, args=[config, next_run])
    schedule_state['timer'].daemon = True
    schedule_state['timer'].start()

    print(f"  定时任务: 下次 {next_run.strftime('%m/%d %H:%M')} 执行 ({delay_notify/3600:.1f}h 后通知)")


def _schedule_notify(config, run_time):
    """定时到期，通知前端确认参数"""
    schedule_state['confirmed'] = False
    schedule_state['confirm_event'].clear()

    # 通知前端
    socketio.emit('event', {
        'type': 'schedule_confirm',
        'text': f'定时任务即将在 {run_time.strftime("%H:%M")} 执行',
        'config': config,
    }, room=ROOM)

    # 等待确认（最多等到执行时间 + 2分钟）
    timeout = (run_time - datetime.now()).total_seconds() + 120
    if timeout < 0:
        timeout = 120
    confirmed = schedule_state['confirm_event'].wait(timeout=timeout)

    if not confirmed:
        # 超时未确认，用默认参数执行
        socketio.emit('event', {'type': 'log', 'text': '未确认，使用默认参数执行'}, room=ROOM)

    # 执行
    start, end = get_next_week()
    options = {
        'mode': config.get('mode', 'all'),
        'dacu': config.get('dacu', False),
        'generate': config.get('generate', True),
    }

    # 如果用户修改了参数，用修改后的
    if schedule_state.get('updated_options'):
        options.update(schedule_state['updated_options'])
        schedule_state['updated_options'] = None

    run_deploy(start, end, options)

    # 安排下一次
    schedule_next_run()


def run_deploy(start_date, end_date, options):
    """执行配置推送"""
    state['running'] = True
    state['dates'] = f'{start_date}~{end_date}'
    abort_event.clear()

    try:
        # 构建命令
        cmd = ['node', 'api/配置推送.js', start_date, end_date]

        mode = options.get('mode', 'all')
        if mode == '小课包':
            cmd.append('--小课包')
        elif mode == '会员':
            cmd.append('--会员')

        if options.get('dacu'):
            cmd.append('--dacu')
        if options.get('generate'):
            cmd.append('--generate')
        if options.get('format_prompt'):
            cmd.extend(['--format-prompt', options['format_prompt']])

        socketio.emit('event', {
            'type': 'start',
            'text': f'执行: {" ".join(cmd)}',
        }, room=ROOM)

        # 执行
        proc = subprocess.Popen(
            cmd, cwd=EMON_DIR,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, bufsize=1, env={**os.environ}
        )
        current_process['proc'] = proc

        for line in iter(proc.stdout.readline, ''):
            if abort_event.is_set():
                proc.kill()
                current_process['proc'] = None
                socketio.emit('event', {'type': 'fail', 'text': '已中止'}, room=ROOM)
                return
            line = line.rstrip()
            if line:
                socketio.emit('event', {'type': 'log', 'text': line}, room=ROOM)

        proc.wait(timeout=600)
        current_process['proc'] = None

        if proc.returncode == 0:
            socketio.emit('event', {'type': 'done', 'text': '配置完成'}, room=ROOM)
        else:
            socketio.emit('event', {'type': 'fail', 'text': f'退出码: {proc.returncode}'}, room=ROOM)

    except Exception as e:
        current_process['proc'] = None
        socketio.emit('event', {'type': 'fail', 'text': f'异常: {e}'}, room=ROOM)
    finally:
        state['running'] = False
        state['dates'] = ''


# ========== 路由 ==========
@app.route('/')
def index():
    start, end = get_next_week()
    cookie_status = get_cookie_status()
    return render_template('deploy.html',
                           start_date=start, end_date=end,
                           shimo_url=SHIMO_URL,
                           cookie_valid=cookie_status['valid'])


@app.route('/api/cookie', methods=['GET'])
def api_cookie_get():
    return jsonify(get_cookie_status())


@app.route('/api/cookie', methods=['POST'])
def api_cookie_post():
    data = request.get_json()
    cookie = data.get('cookie', '').strip()
    if not cookie:
        return jsonify({'ok': False, 'error': '内容为空'}), 400
    # 当天已粘贴过则拒绝
    status = get_cookie_status()
    if status.get('today'):
        return jsonify({'ok': False, 'error': '今天已更新过 Cookie，无需重复粘贴'}), 400
    with open(COOKIE_FILE, 'w') as f:
        f.write(cookie)
    return jsonify({'ok': True})


@app.route('/api/schedule', methods=['GET'])
def api_schedule_get():
    config = load_schedule()
    return jsonify(config or {'enabled': False})


@app.route('/api/schedule', methods=['POST'])
def api_schedule_post():
    data = request.get_json()
    save_schedule(data)
    if data.get('enabled'):
        schedule_next_run()
    else:
        if schedule_state['timer']:
            schedule_state['timer'].cancel()
            schedule_state['timer'] = None
    return jsonify({'ok': True})


@app.route('/api/schedule', methods=['DELETE'])
def api_schedule_delete():
    if schedule_state['timer']:
        schedule_state['timer'].cancel()
        schedule_state['timer'] = None
    delete_schedule()
    return jsonify({'ok': True})


# ========== 链接管理 ==========
LINKS_FILE = os.path.join(PRIVATE_PUSH_DIR, 'data', '链接.xlsx')


@app.route('/api/links', methods=['GET'])
def api_links_get():
    import pandas as pd
    try:
        xl = pd.ExcelFile(LINKS_FILE, engine='openpyxl')
        result = {}
        for sheet in xl.sheet_names:
            df = pd.read_excel(xl, sheet_name=sheet, engine='openpyxl')
            result[sheet] = df.fillna('').to_dict('records')
        return jsonify(result)
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/links', methods=['POST'])
def api_links_post():
    import pandas as pd
    from openpyxl import load_workbook
    data = request.get_json()
    changes = data.get('changes', [])
    if not changes:
        return jsonify({'ok': True})
    try:
        wb = load_workbook(LINKS_FILE)
        for ch in changes:
            ws = wb[ch['sheet']]
            # 找列索引
            header = [cell.value for cell in ws[1]]
            col_idx = header.index(ch['col']) + 1
            row_idx = ch['row'] + 2  # +1 for header, +1 for 1-indexed
            ws.cell(row=row_idx, column=col_idx, value=ch['value'])
        wb.save(LINKS_FILE)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500


# ========== 素材列表 ==========
MATERIAL_DIR = os.path.join(EMON_DIR, '素材')
MATERIAL_FOLDERS = ['群发', '朋友圈', '私信', '小课包', '小课包朋友圈']

# 小课包主题循环
XKB_THEMES = ['蘑菇', '火星', '月球', '钟表', '建筑里的神兽', '有毒生物', '伪装大师',
              '非洲动物', '故宫', '敦煌', '钱币', '四大发明', '极地动物', '长江黄河']


@app.route('/api/materials', methods=['GET'])
def api_materials_get():
    result = {}
    for folder in MATERIAL_FOLDERS:
        path = os.path.join(MATERIAL_DIR, folder)
        if os.path.isdir(path):
            files = sorted([f for f in os.listdir(path) if not f.startswith('.')],
                           reverse=True)
            result[folder] = files
        else:
            result[folder] = []
    return jsonify(result)


@app.route('/api/materials/upload', methods=['POST'])
def api_materials_upload():
    folder = request.form.get('folder', '')
    if folder not in MATERIAL_FOLDERS:
        return jsonify({'ok': False, 'error': f'无效目录: {folder}'}), 400
    path = os.path.join(MATERIAL_DIR, folder)
    os.makedirs(path, exist_ok=True)
    uploaded = []
    for f in request.files.getlist('files'):
        if f.filename:
            save_path = os.path.join(path, f.filename)
            f.save(save_path)
            uploaded.append(f.filename)
    return jsonify({'ok': True, 'uploaded': uploaded})


@app.route('/api/materials/delete', methods=['POST'])
def api_materials_delete():
    data = request.get_json()
    folder = data.get('folder', '')
    filename = data.get('filename', '')
    if folder not in MATERIAL_FOLDERS:
        return jsonify({'ok': False, 'error': '无效目录'}), 400
    filepath = os.path.join(MATERIAL_DIR, folder, filename)
    if os.path.exists(filepath):
        os.remove(filepath)
        return jsonify({'ok': True})
    return jsonify({'ok': False, 'error': '文件不存在'}), 404


@app.route('/api/xkb-cycle', methods=['GET'])
def api_xkb_cycle():
    """获取小课包主题循环状态"""
    progress_file = os.path.join(PRIVATE_PUSH_DIR, 'data', '推送进度.json')
    try:
        with open(progress_file, 'r') as f:
            progress = json.load(f)
        pos = progress.get('小课包位置', 0)
        return jsonify({
            'themes': XKB_THEMES,
            'current_index': pos,
            'current_theme': XKB_THEMES[pos % len(XKB_THEMES)],
        })
    except Exception as e:
        return jsonify({'themes': XKB_THEMES, 'current_index': 0, 'current_theme': XKB_THEMES[0], 'error': str(e)})


# ========== 模板格式调整 ==========
@app.route('/api/format-template', methods=['POST'])
def api_format_template():
    data = request.get_json()
    prompt = data.get('prompt', '').strip()
    templates = data.get('templates', [])
    if not prompt or not templates:
        return jsonify({'ok': False, 'error': '参数不完整'}), 400

    try:
        from zhipuai import ZhipuAI
        client = ZhipuAI(api_key="d8c5ab6aadbe46c78d74ac8849fee2e4.tKEySxr3Kq9YLsgi")
        results = []
        for tmpl in templates:
            resp = client.chat.completions.create(
                model="glm-4-flash",
                messages=[
                    {"role": "system", "content": "你是文案排版专家。用户会给你一段推送文案模板，其中用{花括号}包裹的是变量占位符，不要修改变量名。只调整非变量部分的格式和文字。直接输出调整后的模板，不要解释。"},
                    {"role": "user", "content": f"请根据以下要求调整这段文案模板的格式：\n\n调整要求：{prompt}\n\n原始模板：\n{tmpl}\n\n调整后的模板："}
                ],
                temperature=0.3,
            )
            result = resp.choices[0].message.content.strip()
            results.append(result)
        return jsonify({'ok': True, 'results': results})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500


# ========== WebSocket ==========
@socketio.on('connect')
def handle_connect():
    join_room(ROOM)
    if state['running']:
        emit('event', {'type': 'busy', 'dates': state['dates']})


@socketio.on('start')
def handle_start(data):
    start_date = data.get('start_date', '')
    end_date = data.get('end_date', '')
    options = data.get('options', {})

    if state['running']:
        emit('event', {'type': 'busy', 'dates': state['dates']})
        return

    if not start_date or not end_date:
        emit('event', {'type': 'error', 'text': '请填写日期'})
        return

    # 检查 cookie
    status = get_cookie_status()
    if not status['valid']:
        emit('event', {'type': 'error', 'text': f'Cookie {status["reason"]}，请先粘贴 cookie'})
        return

    t = threading.Thread(target=run_deploy, args=(start_date, end_date, options))
    t.daemon = True
    t.start()


@socketio.on('abort')
def handle_abort(data=None):
    if not state['running']:
        return
    abort_event.set()
    proc = current_process.get('proc')
    if proc and proc.poll() is None:
        proc.kill()


@socketio.on('schedule_confirm')
def handle_schedule_confirm(data):
    """用户确认定时任务参数（可能修改了 mode/dacu 等）"""
    schedule_state['updated_options'] = data.get('options')
    schedule_state['confirmed'] = True
    schedule_state['confirm_event'].set()


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5006))
    print("=" * 40)
    print("  私域推送一键部署 v2")
    print(f"  http://localhost:{port}")
    print("=" * 40)
    # 启动时恢复定时任务
    schedule_next_run()
    socketio.run(app, host='0.0.0.0', port=port, debug=False, allow_unsafe_werkzeug=True)
