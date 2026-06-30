# 私域推送项目记忆

## 项目路径
- 项目目录: `/Users/kanyun/Documents/私域推送`
- 部署包: `/Users/kanyun/Documents/部署包/private-domain-system/standalone/`
- 石墨工具: `/Users/kanyun/Downloads/shimo-manager/`
- 两个地方都有 `data/链接.xlsx`，改一个要同步另一个

## 石墨表格
- 推送汇总石墨链接: `https://shimo.zhenguanyu.com/sheets/kyY7v4WpxbRzf6xR/iXZbL`
- GUID: `kyY7v4WpxbRzf6xR`
- 工作表名: `百科私域推送`（小课包在F/G/H列，会员在C/D/E列）
- 石墨用户ID: `20924114`

## 小课包主题循环逻辑（重要！）
- 13个主题按链接.xlsx顺序**连续循环**，推完13个再从头
- 顺序: 蘑菇→火星→月球→钟表→建筑里的神兽→有毒生物→伪装大师→非洲动物→敦煌→钱币→四大发明→极地动物→长江黄河
- 每次生成7天，从上次停的位置接着排
- 新一批开头不能和上一批末尾是同一主题（防重复）
- 进度文件: `data/推送进度.json`，记录 `小课包位置` 和 `小课包上次末尾主题`

## 小课包渠道推送规则（重要！）
- **私信**: 只在**周六**推送
- **社群(群发)**: 每天都推
- **朋友圈**: 每天都推
- 写入石墨时：非周六的F列（私信）不写入

## 会员渠道推送规则（重要！）
- **私信(C列)**: 只在**周二**推送
- **社群(D列)**: 每天都推
- **朋友圈(E列)**: 每天都推
- 写入石墨时：非周二的C列（私信）不写入

## emon自动配置（重要！）
- emon目录: `/Users/kanyun/Documents/emon-automation/`
- 素材目录: `/Users/kanyun/Documents/emon-automation/素材/`
- 小课包朋友圈图片: `素材/小课包朋友圈/主题·百科朋友圈.jpg`
- **所有emon自动配置（小课包、会员等）的文案都必须从石墨读取，不要读本地xlsx**
- 流程：先从石墨读取对应日期的文案→生成临时xlsx到素材目录→运行emon脚本
- 缺素材图：敦煌、有毒生物、伪装大师（朋友圈图片未配）

## 关键文件
- 文案生成: `scripts/generate/ai_generate_content.py`（小课包）
- 文案生成: `scripts/generate/ai_generate_huiyuan.py`（会员）
- 更新脚本: `scripts/update/update_all_with_new_format.py`
- 链接配置: `data/链接.xlsx`
- Flask应用: `app.py`（端口5004）
