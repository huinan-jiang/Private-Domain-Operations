const https = require('https');

const DEFAULT_WEBHOOK_URL = process.env.CAMPAIGN_WEBHOOK_URL || '';

function postJson(url, payload) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const body = JSON.stringify(payload);
    const req = https.request({
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    }, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.setTimeout(10000, () => {
      req.destroy();
      reject(new Error('notify timeout'));
    });
    req.write(body);
    req.end();
  });
}

function compactText(text, limit = 3500) {
  const content = String(text || '');
  if (content.length <= limit) return content;
  return `${content.slice(0, limit - 40)}\n...已截断，完整结果请看终端/记录文件`;
}

async function notifyText(content, options = {}) {
  const webhookUrl = options.webhookUrl || DEFAULT_WEBHOOK_URL;
  if (!webhookUrl) throw new Error('缺少企微 webhook URL');
  return postJson(webhookUrl, {
    msgtype: 'text',
    text: {
      content: compactText(content),
    },
  });
}

module.exports = {
  DEFAULT_WEBHOOK_URL,
  notifyText,
};
