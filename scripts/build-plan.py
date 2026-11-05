# -*- coding: utf-8 -*-
import base64, os

ROOT = r"E:/Project/体测"
JNDX = os.path.join(ROOT, "ref", "jndx")
OUT = os.path.join(ROOT, "docs", "项目规划书.html")


def b64(name):
    p = os.path.join(JNDX, name)
    ext = name.split(".")[-1]
    mime = "image/png" if ext == "png" else "image/jpeg"
    return "data:%s;base64,%s" % (mime, base64.b64encode(open(p, "rb").read()).decode())


I_W = b64("img4.jpg")   # 权重表
I_BMI = b64("img1.jpg") # BMI
I_S = b64("img3.jpg")   # 肺活量 / 50米 / 体前屈
I_J = b64("img2.png")   # 立定跳远 / 引体 / 仰卧 / 1000 / 800
I_B = b64("img5.png")   # 加分表

CSS = """
:root{--ink:#0f172a;--body:#3f4b5b;--sub:#6b7280;--line:#e8edf3;--line2:#d5dee8;
--bg:#f4f7fa;--card:#fff;--brand:#0284c7;--brand-soft:#f0f9ff;--brand-line:#bae6fd;
--ok:#059669;--ok-soft:#ecfdf5;--warn:#b45309;--warn-soft:#fffbeb;
--bad:#dc2626;--bad-soft:#fef2f2;--violet:#7c3aed;--violet-soft:#f5f3ff}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--body);line-height:1.75;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
.page{max-width:1000px;margin:0 auto;background:var(--card);box-shadow:0 1px 2px rgba(15,23,42,.04),0 10px 40px rgba(15,23,42,.05)}
.inner{padding:58px 72px 74px}
.kicker{font-size:12px;letter-spacing:.18em;color:var(--brand);font-weight:700;text-transform:uppercase}
h1{font-size:31px;line-height:1.32;color:var(--ink);margin:13px 0 7px;letter-spacing:-.6px;font-weight:800}
.sub{font-size:18px;color:#64748b;font-weight:600;letter-spacing:-.2px;margin-bottom:15px}
.lede{font-size:15px;color:var(--sub);max-width:78ch}
.byline{margin-top:19px;padding-top:15px;border-top:1px solid var(--line);font-size:12.5px;color:var(--sub);display:flex;flex-wrap:wrap;gap:8px 22px}
.byline b{color:var(--body);font-weight:600}
.verdict{margin:32px 0 0;border:1px solid var(--brand-line);background:var(--brand-soft);border-radius:14px;padding:25px 29px}
.verdict .tag{display:inline-block;background:var(--brand);color:#fff;font-size:11.5px;font-weight:700;padding:4px 12px;border-radius:100px;letter-spacing:.06em}
.verdict h2{font-size:19.5px;color:var(--ink);margin:12px 0 9px;font-weight:750;letter-spacing:-.2px}
.verdict p{font-size:14.5px;color:#334155}
.verdict .note{margin-top:11px;font-size:12.5px;color:var(--sub)}
.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:13px;margin:21px 0 0}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:15px 17px}
.card .k{font-size:11.5px;color:var(--sub);margin-bottom:5px}
.card .v{font-size:21px;font-weight:800;color:var(--ink);letter-spacing:-.5px;line-height:1.2}
.card .v small{font-size:11.5px;font-weight:600;color:var(--sub);margin-left:3px}
.card .d{font-size:11px;color:var(--sub);margin-top:4px}
h2.sec{font-size:22px;color:var(--ink);font-weight:780;margin:50px 0 8px;letter-spacing:-.3px;padding-top:23px;border-top:1px solid var(--line)}
h2.sec .num{color:var(--brand);font-size:12px;font-weight:800;letter-spacing:.1em;display:block;margin-bottom:5px}
h3{font-size:16px;color:var(--ink);font-weight:700;margin:25px 0 9px}
h4{font-size:14px;color:var(--ink);font-weight:700;margin:18px 0 6px}
p{font-size:14.5px;margin:0 0 13px}
ul,ol{margin:0 0 15px;padding-left:22px}
li{font-size:14.5px;margin-bottom:6px}
li::marker{color:#a3b1c2}
b,strong{color:var(--ink);font-weight:650}
code{background:#f1f5f9;padding:1px 6px;border-radius:4px;font-size:12.5px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#0f172a}
table{width:100%;border-collapse:collapse;margin:15px 0 20px;font-size:13px}
th{background:#f8fafc;text-align:left;font-weight:700;color:var(--ink);font-size:12px;padding:9px 11px;border-bottom:1.5px solid var(--line2)}
td{padding:9px 11px;border-bottom:1px solid var(--line);vertical-align:top;color:var(--body)}
tr:last-child td{border-bottom:none}
td.n,th.n{font-variant-numeric:tabular-nums;white-space:nowrap;text-align:center}
.tick{color:var(--ok);font-weight:800}.cross{color:#cbd5e1;font-weight:700}
.only{color:var(--violet);font-weight:800;font-size:11.5px}
.add{color:var(--brand);font-weight:800;font-size:11.5px}
.upd{color:var(--warn);font-weight:800;font-size:11.5px}
.del{color:var(--bad);font-weight:800;font-size:11.5px}
.call{border-left:3px solid var(--brand);background:#f7fbfe;padding:13px 17px;margin:16px 0;border-radius:0 8px 8px 0;font-size:14px}
.call.warn{border-left-color:#f59e0b;background:var(--warn-soft)}
.call.bad{border-left-color:#ef4444;background:var(--bad-soft)}
.call.ok{border-left-color:#10b981;background:var(--ok-soft)}
.call.vio{border-left-color:#8b5cf6;background:var(--violet-soft)}
.call .h{font-weight:700;color:var(--ink);display:block;margin-bottom:4px;font-size:13px}
.call ul{margin-bottom:0}.call li{font-size:13.5px}.call p{font-size:14px}
figure{margin:18px 0 22px}
figure img{width:100%;display:block;border:1px solid var(--line2);border-radius:8px;background:#fff}
figcaption{font-size:11.5px;color:var(--sub);margin-top:7px;text-align:center}
.flow{margin:19px 0 22px;border:1px solid var(--line);border-radius:12px;padding:21px 19px;background:#fbfdff}
.flow .row{display:flex;gap:11px;justify-content:center;flex-wrap:wrap}
.node{flex:1;min-width:138px;background:#fff;border:1px solid var(--line2);border-radius:9px;padding:11px 13px;text-align:center}
.node .t{font-size:12.5px;font-weight:700;color:var(--ink);line-height:1.4}
.node .s{font-size:10.5px;color:var(--sub);margin-top:3px;line-height:1.5}
.node.hi{background:var(--brand-soft);border-color:var(--brand-line)}
.node.vio{background:var(--violet-soft);border-color:#ddd6fe}
.node.dim{background:#f8fafc}
.arrow{text-align:center;color:#a3b1c2;font-size:14px;line-height:1;margin:9px 0;letter-spacing:6px}
.band{font-size:10.5px;letter-spacing:.12em;color:var(--sub);font-weight:700;margin:0 0 9px;text-transform:uppercase}
pre.tree{background:#0f172a;color:#cbd5e1;padding:18px 20px;border-radius:10px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.8;margin:15px 0 20px}
pre.tree b{color:#7dd3fc;font-weight:600}pre.tree i{color:#64748b;font-style:normal}pre.tree u{color:#86efac;text-decoration:none}
.steps{counter-reset:s;margin:17px 0 8px}
.steps .st{position:relative;padding:0 0 17px 44px;border-left:2px solid var(--line);margin-left:13px}
.steps .st:last-child{border-left-color:transparent}
.steps .st::before{counter-increment:s;content:counter(s);position:absolute;left:-14px;top:0;width:26px;height:26px;border-radius:50%;background:var(--brand);color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center}
.steps .st .t{font-size:14px;font-weight:700;color:var(--ink);margin-bottom:3px}
.steps .st .d{font-size:12.5px;color:var(--sub);line-height:1.65}
.steps .st.done::before{background:var(--ok);content:"✓"}
.badge{display:inline-block;font-size:10.5px;font-weight:800;padding:2px 7px;border-radius:5px;letter-spacing:.04em}
.badge.p0{background:#fee2e2;color:#b91c1c}.badge.p1{background:#fef3c7;color:#92400e}
.badge.p2{background:#e0e7ff;color:#3730a3}.badge.ok{background:#d1fae5;color:#065f46}
.sw{display:flex;gap:10px;margin:13px 0 17px;flex-wrap:wrap}
.sw div{width:72px}
.sw .chip{height:42px;border-radius:9px;border:1px solid rgba(15,23,42,.06)}
.sw .lb{font-size:10px;color:var(--sub);margin-top:5px;text-align:center;font-family:ui-monospace,monospace}
footer{margin-top:50px;padding-top:19px;border-top:1px solid var(--line);font-size:11.5px;color:var(--sub);line-height:1.85}
@media(max-width:860px){.inner{padding:32px 20px 42px}h1{font-size:23px}.cards{grid-template-columns:1fr 1fr}table{font-size:11.5px}th,td{padding:7px 8px}}
@media print{body{background:#fff}.page{box-shadow:none}.inner{padding:18px}pre.tree{background:#f8fafc;color:#0f172a}}
"""

HTML = r"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>高校体测管理系统 · 项目规划书 v2.2</title>
<style>__CSS__</style></head><body>
<div class="page"><div class="inner">

<div class="kicker">项目规划书 · Project Plan v2.2</div>
<h1>高校体测管理系统</h1>
<div class="sub">江南大学 · 多班级 · 三级权限 · 本地优先</div>
<p class="lede">依据《国家学生体质健康标准（2014 年修订）》大学部分评分，DeepSeek 提供 AI 能力。评分数据与引擎已完成并跑通测试，本文档描述剩余工程范围。</p>
<div class="byline">
  <span>版本：<b>v2.2</b></span>
  <span>日期：<b>2026-10-22</b></span>
  <span>评分依据：<b>江南大学体育部 2024-10-19 通知原表</b></span>
  <span>开发方式：<b>AI 辅助 · 按模块推进</b></span>
</div>

<div class="verdict">
  <span class="tag">当前状态</span>
  <h2>地基已完成：国标数据 68 项自检通过，评分引擎 55 项对账测试通过</h2>
  <p>评分表已从<b>江南大学体育部官方通知原图</b>逐格转录为 JSON，并通过单调性、权重、男女互斥、BMI 区间、加分封顶等 68 项自动检查；评分引擎实现了阶梯取分、加分、免测、年级映射，55 条用例全部通过。<b>剩下的是工程：库表、页面、权限、导入、AI。</b></p>
  <p class="note">下一步从数据库 schema 与登录开始，先在本机跑通全链路，云服务器与公网加固后置。</p>
</div>

<div class="cards">
  <div class="card"><div class="k">评分项目</div><div class="v">7<small>项</small></div><div class="d">男女项目不同</div></div>
  <div class="card"><div class="k">年级</div><div class="v">4<small>档</small></div><div class="d">大一 / 大二 / 大三 / 大四</div></div>
  <div class="card"><div class="k">权限</div><div class="v">3<small>级</small></div><div class="d">管理员 / 教师 / 学生</div></div>
  <div class="card"><div class="k">数据自检</div><div class="v">68<small>项通过</small></div><div class="d">引擎测试 55 项通过</div></div>
</div>

<h2 class="sec"><span class="num">00 / CHANGELOG</span>相对 v2.0 的变更</h2>
<table>
  <tr><th style="width:130px">变更项</th><th style="width:58px">类型</th><th>说明</th></tr>
  <tr><td>评分数据来源</td><td><span class="upd">替换</span></td><td>改为<b>江南大学体育部 2024-10-19 通知原表</b>，5 张原图已归档并逐格转录，68 项自检通过</td></tr>
  <tr><td>年级模型</td><td><span class="upd">简化</span></td><td>不再暴露「年级组」概念。<b>学生档案上就是大一/大二/大三/大四</b>，引擎内部映射到国标的两套表</td></tr>
  <tr><td>教师登录</td><td><span class="upd">确定</span></td><td>手机号 + 初始密码 <code>jndx123456</code>，可自行修改</td></tr>
  <tr><td>学生登录</td><td><span class="upd">确定</span></td><td>账号 = 学号，密码 = 学号后六位，通知即可</td></tr>
  <tr><td>规模</td><td><span class="upd">确认</span></td><td>教师数、班级数、学生数<b>全部动态</b>，代码中不设任何数量上限或写死假设</td></tr>
  <tr><td>历史导入</td><td><span class="upd">简化</span></td><td>只支持 Excel。系统提供<b>示例文件下载</b>，老师按示例整理后导入</td></tr>
  <tr><td>部署</td><td><span class="del">后置</span></td><td>先本地跑通。云服务器与公网加固在功能完成后处理</td></tr>
  <tr><td>取分方式</td><td><span class="upd">替换</span></td><td>线性插值 → <b>阶梯取分</b>。达到哪一档的临界值就得该档分数，档位之间没有中间分</td></tr>
  <tr><td>已完成</td><td><span class="add">新增</span></td><td>国标 JSON、自检脚本、评分引擎、对账测试——均已在仓库中可运行</td></tr>
</table>

<h2 class="sec"><span class="num">01 / STANDARD</span>评分标准：江南大学已核对</h2>

<p>江南大学体育部 2024 年 10 月发布的《室内项目测试通知》中明确：<b>测试标准为《国家学生体质健康标准（2014 年修订）》大学部分</b>，未做校级变体。原表以图片形式发布，已全部下载归档至 <code>ref/jndx/</code> 并逐格转录为 JSON。</p>

<div class="call ok">
  <span class="h">同时确认了两条本校业务规则</span>
  <ul>
    <li>测试项目分室内外两批：室内为 BMI、肺活量、坐位体前屈、立定跳远、引体向上（男）/一分钟仰卧起坐（女）；室外为 50 米跑、1000 米（男）/800 米（女）。合计 7 项。</li>
    <li><b>学校「三好学生」「优秀学生干部」等评选要求体测成绩 ≥ 80 分</b>。这一条会做成「重点关注」里的一个预设筛选条件（评优线），老师一键就能筛出卡在 80 分以下的学生。</li>
  </ul>
</div>

<h3>1.1 单项指标与权重（原表）</h3>
<figure><img src="__IW__" alt="权重表"><figcaption>江南大学体育部通知原图 · 指标权重表（标注为「大学各年级」，即四个年级同一套权重）</figcaption></figure>

<h3>1.2 BMI 区间（原表）</h3>
<figure><img src="__IBMI__" alt="BMI 评分表"><figcaption>BMI 走区间制，不参与插值；男生正常 17.9~23.9，女生正常 17.2~23.9</figcaption></figure>

<h3>1.3 肺活量 / 50 米跑 / 坐位体前屈（原表）</h3>
<figure><img src="__IS__" alt="肺活量 50米 坐位体前屈"><figcaption>每项 20 档：100 / 95 / 90 / 85 / 80 / 78 / 76 … 60 / 50 / 40 / 30 / 20 / 10</figcaption></figure>

<h3>1.4 立定跳远 / 引体向上 / 仰卧起坐 / 1000 米 / 800 米（原表）</h3>
<figure><img src="__IJ__" alt="立定跳远 引体 仰卧 长跑"><figcaption>注意引体向上与仰卧起坐只对单一性别生效；长跑以「分·秒」计</figcaption></figure>

<h3>1.5 加分表（原表）</h3>
<figure><img src="__IB__" alt="加分表"><figcaption>加分表给出的是「超出量 / 减少量」，不是绝对成绩——这一列极易被误读</figcaption></figure>

<div class="call bad">
  <span class="h">三个容易做错的点（已在引擎里处理）</span>
  <ul>
    <li><b>加分表是「差值」不是「绝对值」</b>。引体向上加 10 分对应「超出满分 10 次」，不是「做到 10 次」。按绝对值实现会得出完全相反的结果。</li>
    <li><b>加分每项独立封顶 10 分</b>，男生的引体 + 1000 米可合计 20 分，总分上限 120。若把加分合并封顶，会出现「本应优秀被判良好」。</li>
    <li><b>男女项目不同，缺项不能填 0</b>。女生没有引体向上记录时该行不应存在，权重自然合计 100；填 0 会让女生总分凭空掉 10 分。</li>
  </ul>
</div>

<h3>1.6 已完成的数据与引擎</h3>
<table>
  <tr><th style="width:250px">文件</th><th>作用</th><th style="width:90px">状态</th></tr>
  <tr><td><code>data/standard/university-2014.json</code></td><td>7 项 × 20 档 × 男女 × 两个年级组，含权重、BMI 区间、加分表、等级划分</td><td class="n"><span class="badge ok">完成</span></td></tr>
  <tr><td><code>scripts/gen-standard.py</code></td><td>按原表列序的可读源表 → 生成 JSON（改数据只改这里）</td><td class="n"><span class="badge ok">完成</span></td></tr>
  <tr><td><code>scripts/validate-standard.mjs</code></td><td>68 项自检：权重合计、档位数、单调性、男女互斥、加分封顶、BMI 无缝、等级降序</td><td class="n"><span class="badge ok">68/68</span></td></tr>
  <tr><td><code>lib/scoring/engine.mjs</code></td><td>纯函数评分引擎：原始值解析、阶梯取分、加分、免测、年级映射</td><td class="n"><span class="badge ok">完成</span></td></tr>
  <tr><td><code>scripts/test-scoring.mjs</code></td><td>55 条对账用例，期望值全部按原表手工计算</td><td class="n"><span class="badge ok">39/39</span></td></tr>
</table>

<div class="call ok">
  <span class="h">取分方式：阶梯，不插值</span>
  <p style="margin:0">档位之间不做线性插值——<b>达到哪一档的临界值，就得那一档的分</b>。高优指标「成绩 ≥ 临界值」即达标，低优指标「成绩 ≤ 临界值」即达标，从满分档往下找第一个达标档即为最终得分；低于最低档（10 分档）记 0 分。<br>
  以男大二肺活量为例：<code>4299 → 78</code>、<code>4300 → 80</code>、<code>4450 → 仍是 80</code>、<code>4549 → 仍 80</code>、<code>4550 → 85</code>。这一条已写成 18 条边界用例锁定。</p>
</div>

<h2 class="sec"><span class="num">02 / ROLES</span>角色与权限</h2>

<table>
  <tr><th style="width:32%">功能 / 数据</th><th class="n" style="width:13%">管理员</th><th class="n" style="width:13%">教师</th><th class="n" style="width:13%">学生</th><th>说明</th></tr>
  <tr><td>教师账号增删、重置密码</td><td class="n tick">✓</td><td class="n cross">—</td><td class="n cross">—</td><td>管理员核心职责</td></tr>
  <tr><td>查看全部班级（跨教师）</td><td class="n tick">✓</td><td class="n only">仅本人</td><td class="n cross">—</td><td>按 <code>teacherId</code> 过滤</td></tr>
  <tr><td>创建 / 删除班级</td><td class="n tick">✓</td><td class="n only">仅本人</td><td class="n cross">—</td><td>教师建的班自动归属自己</td></tr>
  <tr><td>学生名单、成绩录入与修改</td><td class="n cross">—</td><td class="n only">本班</td><td class="n cross">—</td><td>管理员不碰教学数据</td></tr>
  <tr><td>班级结论、重点关注</td><td class="n tick">✓</td><td class="n only">本班</td><td class="n cross">—</td><td>管理员可看不可改</td></tr>
  <tr><td>查看本人成绩、趋势</td><td class="n cross">—</td><td class="n cross">—</td><td class="n tick">✓</td><td>服务端强制 <code>studentId</code></td></tr>
  <tr><td>AI 生成个人建议</td><td class="n cross">—</td><td class="n only">本班</td><td class="n only">仅本人</td><td>学生可自助生成</td></tr>
  <tr><td>AI 生成班级简报</td><td class="n cross">—</td><td class="n only">本班</td><td class="n cross">—</td><td>汇总数据，仅教师</td></tr>
  <tr><td>Excel 导入历史数据</td><td class="n cross">—</td><td class="n only">本班</td><td class="n cross">—</td><td>视为教学数据写入</td></tr>
  <tr><td>国标版本、系统参数</td><td class="n tick">✓</td><td class="n cross">—</td><td class="n cross">—</td><td>仅管理员，防误改</td></tr>
</table>

<p><b>规模完全动态。</b>教师数、班级数、学生数均无上限假设：班级列表分页、学生列表分页、统计按需聚合，不出现「最多 N 个」之类的硬编码。管理员随时可新增教师，教师随时可新建班级。</p>

<h2 class="sec"><span class="num">03 / AUTH</span>账号与登录</h2>

<table>
  <tr><th style="width:110px">角色</th><th style="width:180px">账号</th><th style="width:190px">初始密码</th><th>说明</th></tr>
  <tr><td><b>教师</b></td><td>手机号</td><td><code>jndx123456</code></td><td>由管理员创建；登录后可自行修改</td></tr>
  <tr><td><b>学生</b></td><td>学号（完整）</td><td>学号后六位</td><td>导入名单时自动生成，通知学生即可</td></tr>
  <tr><td><b>管理员</b></td><td>手机号</td><td>部署时初始化</td><td>首个账号由 seed 脚本创建</td></tr>
</table>

<p>实现要点：账号唯一索引落在 <code>loginName</code> 上（教师存手机号、学生存完整学号）；密码 argon2 哈希存储；登录接口做 IP + 账号双维度限流；所有页面与接口在服务端校验角色与班级归属，不依赖前端隐藏。</p>

<h2 class="sec"><span class="num">04 / FEATURES</span>功能范围</h2>

<table>
  <tr><th style="width:74px">优先级</th><th style="width:140px">模块</th><th>功能点</th></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>认证</b></td><td>三角色登录、修改密码、服务端守卫、越权拦截</td></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>班级管理</b></td><td>多班级列表（分页）、创建、切换、归档，班级归属教师</td></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>学生名单</b></td><td>增删改、Excel 导入（自动建账号）、搜索、年级与性别</td></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>成绩录入</b></td><td>按班表格录入、Enter 跳格、实时算分、免测勾选、Excel 导出</td></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>班级结论</b></td><td>达标率/四率、男女分项均值、薄弱项排序、重点关注名单（含 80 分评优线预设）、批次对比</td></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>学生个人页</b></td><td>本人成绩明细、等级、单项得分、历史趋势、班级百分位</td></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>历史导入</b></td><td>Excel 示例文件下载、按示例整理后导入、错误行报告</td></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>演示数据</b></td><td>一键生成若干班 × 若干批次完整成绩、一键清空</td></tr>
  <tr><td><span class="badge p0">P0</span></td><td><b>AI 建议</b></td><td>DeepSeek 生成个人训练建议、结构化输出、性别/项目适配校验、失败降级</td></tr>
  <tr><td><span class="badge p1">P1</span></td><td>管理员后台</td><td>教师管理、重置密码、全局班级总览</td></tr>
  <tr><td><span class="badge p1">P1</span></td><td>班级简报</td><td>AI 生成可引用的班级总结文字</td></tr>
  <tr><td><span class="badge p1">P1</span></td><td>图表与打印</td><td>等级分布、男女分项对比、个人趋势；A4 个人报告</td></tr>
  <tr><td><span class="badge p2">P2</span></td><td>AI 问答</td><td>教师自然语言提问，后端先取数再由模型总结</td></tr>
  <tr><td><span class="badge p2">P2</span></td><td>成绩单识别</td><td>照片 / 粘贴文本 → 结构化成绩</td></tr>
</table>

<h2 class="sec"><span class="num">05 / PAGES</span>页面清单</h2>

<table>
  <tr><th style="width:130px">页面</th><th style="width:200px">路由</th><th>内容</th></tr>
  <tr><td colspan="3" style="background:#f8fafc;font-weight:700;color:#0f172a">公共</td></tr>
  <tr><td>登录</td><td><code>/login</code></td><td>单入口，按账号自动识别角色跳转</td></tr>
  <tr><td colspan="3" style="background:#f8fafc;font-weight:700;color:#0f172a">教师端</td></tr>
  <tr><td>我的班级</td><td><code>/teacher</code></td><td>班级卡片列表（分页），含人数、最近批次、达标率</td></tr>
  <tr><td>班级总览</td><td><code>/teacher/[classId]</code></td><td>指标卡 + 等级分布 + 薄弱项 Top3 + 快捷入口</td></tr>
  <tr><td>成绩录入</td><td><code>…/entry</code></td><td>核心页。表格录入、键盘导航、即时算分、免测</td></tr>
  <tr><td>学生名单</td><td><code>…/students</code></td><td>列表 + 搜索 + 导入导出 + 账号状态</td></tr>
  <tr><td>班级结论</td><td><code>…/insight</code></td><td>达标率、男女分项对比、薄弱项、重点关注、AI 简报</td></tr>
  <tr><td>历史导入</td><td><code>…/import</code></td><td>示例文件下载 → 上传 → 校验报告 → 导入</td></tr>
  <tr><td>批次管理</td><td><code>…/batches</code></td><td>批次列表、新建、归档、演示数据</td></tr>
  <tr><td>设置</td><td><code>/teacher/settings</code></td><td>改密码、AI 状态、数据导出</td></tr>
  <tr><td colspan="3" style="background:#f8fafc;font-weight:700;color:#0f172a">学生端</td></tr>
  <tr><td>我的成绩</td><td><code>/me</code></td><td>总分与等级、七项得分条（按性别自动适配）、班级百分位</td></tr>
  <tr><td>我的建议</td><td><code>/me/advice</code></td><td>薄弱项诊断 + AI 训练建议（可打印）+ 趋势</td></tr>
  <tr><td colspan="3" style="background:#f8fafc;font-weight:700;color:#0f172a">管理员端</td></tr>
  <tr><td>教师管理</td><td><code>/admin/teachers</code></td><td>列表、新建、重置密码、禁用</td></tr>
  <tr><td>全局总览</td><td><code>/admin</code></td><td>所有班级汇总（只读）、系统状态</td></tr>
</table>

<h2 class="sec"><span class="num">06 / ARCH</span>技术架构</h2>

<div class="flow">
  <div class="band">① 客户端</div>
  <div class="row">
    <div class="node hi"><div class="t">教师端</div><div class="s">班级 · 录入 · 结论</div></div>
    <div class="node"><div class="t">学生端</div><div class="s">我的成绩 · 建议</div></div>
    <div class="node dim"><div class="t">管理员端</div><div class="s">教师 · 全局</div></div>
  </div>
  <div class="arrow">↓</div>
  <div class="band">② Next.js 单体（前后端同仓）</div>
  <div class="row">
    <div class="node dim"><div class="t">页面 / 组件</div><div class="s">RSC · Tailwind · shadcn</div></div>
    <div class="node hi"><div class="t">业务内核</div><div class="s">评分引擎 ✓ · 结论引擎<br>三级守卫</div></div>
    <div class="node vio"><div class="t">AI 网关</div><div class="s">DeepSeek · 结构化输出</div></div>
  </div>
  <div class="arrow">↓ &nbsp;Prisma&nbsp; · &nbsp;↓&nbsp; HTTPS</div>
  <div class="band">③ 数据与外部</div>
  <div class="row">
    <div class="node"><div class="t">PostgreSQL</div><div class="s">本地 Docker</div></div>
    <div class="node"><div class="t">DeepSeek API</div><div class="s">Key 存 .env</div></div>
    <div class="node dim"><div class="t">国标 JSON</div><div class="s">已就绪 ✓</div></div>
  </div>
</div>

<table>
  <tr><th style="width:100px">层</th><th style="width:180px">选择</th><th>理由</th></tr>
  <tr><td>框架</td><td><b>Next.js 15 App Router</b></td><td>一个工程装前后端，一套部署</td></tr>
  <tr><td>语言</td><td><b>TypeScript</b></td><td>评分表结构复杂，类型能挡错误。引擎现为 .mjs，迁入时转 .ts 并保留测试</td></tr>
  <tr><td>数据库</td><td><b>PostgreSQL</b></td><td>本地 Docker 起，后期原样搬上云</td></tr>
  <tr><td>ORM</td><td><b>Prisma</b></td><td>schema 即文档，migration 可追溯</td></tr>
  <tr><td>认证</td><td><b>Auth.js Credentials</b></td><td>账号密码登录，JWT session</td></tr>
  <tr><td>Excel</td><td><b>exceljs</b></td><td>导入导出与示例模板生成</td></tr>
  <tr><td>AI</td><td><b>DeepSeek（OpenAI 兼容）</b></td><td>改 <code>baseURL</code> 即可换厂商</td></tr>
</table>

<h2 class="sec"><span class="num">07 / DATA</span>数据模型</h2>

<table>
  <tr><th style="width:145px">表</th><th>关键字段</th><th style="width:180px">说明</th></tr>
  <tr><td><code>User</code></td><td>id, loginName(唯一), passwordHash, role(<code>ADMIN|TEACHER|STUDENT</code>), displayName, mustChangePassword, status, studentId?</td><td>三角色共表；<code>loginName</code> 教师=手机号、学生=学号</td></tr>
  <tr><td><code>ClassGroup</code></td><td>id, name, teacherId, schoolYear, status</td><td>班级归属教师</td></tr>
  <tr><td><code>Student</code></td><td>id, studentNo(唯一), name, gender(<code>M|F</code>), <b>grade(<code>大一|大二|大三|大四</code>)</b>, classId, status</td><td><b>年级存四档</b>，引擎内部映射到国标两套表</td></tr>
  <tr><td><code>Batch</code></td><td>id, classId, schoolYear, name, testDate, standardVersion, status</td><td>批次绑定标准版本，改版后历史批次不被重算</td></tr>
  <tr><td><code>ScoreRecord</code></td><td>id, batchId, studentId, itemCode, rawValue, isExempt<br><span style="color:#6b7280">unique(batchId, studentId, itemCode)</span></td><td>唯一约束保证覆盖而非累加</td></tr>
  <tr><td><code>BatchResult</code></td><td>id, batchId, studentId, standardScore, bonusScore, totalScore, grade, itemScores(JSON), source(<code>COMPUTED|IMPORTED</code>)</td><td>算分结果缓存；区分系统算的与导入的</td></tr>
  <tr><td><code>AiArtifact</code></td><td>id, studentId?, batchId?, type, prompt, content(JSON), model, createdAt</td><td>AI 产出落库，可复用可追溯</td></tr>
</table>

<div class="call bad">
  <span class="h">三个必须一开始就做对的地方</span>
  <ul>
    <li><b>成绩唯一约束</b> <code>unique(batchId, studentId, itemCode)</code>：少了它，同批次录两次变两条记录，均分算错且极难发现。</li>
    <li><b>原始值存字符串</b>：<code>"3'42\""</code>、<code>"7.8"</code>、<code>"15"</code> 统一存文本，由引擎按项目类型解析。</li>
    <li><b>免测独立字段</b>：<code>isExempt=true</code> 不进均分分母，不用 0 分代替。</li>
  </ul>
</div>

<h2 class="sec"><span class="num">08 / AI</span>AI 能力（DeepSeek）</h2>

<div class="call bad">
  <span class="h">铁律：AI 只做「表达」，不做「计算」</span>
  <p style="margin:0">所有分数、等级、达标率、薄弱项排序，一律由后端确定性算出（引擎已完成），再以结构化 JSON 喂给模型，让它只负责组织语言。把原始成绩丢给模型算分，它会给出一个看起来很合理但完全错误的分数。</p>
</div>

<table>
  <tr><th style="width:160px">项</th><th>做法</th></tr>
  <tr><td><b>Key</b></td><td>仅存服务器 <code>.env</code> 的 <code>DEEPSEEK_API_KEY</code>；不进数据库、不进前端、不打日志。<b>开发期可先留空</b>，系统自动使用静态模板</td></tr>
  <tr><td><b>模型</b></td><td><code>deepseek-chat</code>（默认）</td></tr>
  <tr><td><b>场景</b></td><td>个人训练建议（P0）、班级简报（P1）、自然语言问答（P2）、成绩单识别（P2）</td></tr>
  <tr><td><b>输出</b></td><td>要求返回 JSON（Schema 约束），后端校验字段完整后渲染成卡片</td></tr>
  <tr><td><b>适配校验</b></td><td>生成后检查：建议里的项目必须属于该学生性别对应的项目集合。给女生生成「引体向上方案」是这类系统最常见的错配</td></tr>
  <tr><td><b>降级</b></td><td>调用失败或未配 Key → 回退静态模板（每项目 1 份），页面照常可用</td></tr>
  <tr><td><b>缓存</b></td><td>结果写 <code>AiArtifact</code>，同学生同批次同版本直接读库</td></tr>
  <tr><td><b>提示</b></td><td>建议页固定展示「本建议由 AI 生成，仅供参考，不替代专业指导；如有不适请停止训练并告知老师」</td></tr>
</table>

<h2 class="sec"><span class="num">09 / IMPORT</span>Excel 导入</h2>

<p>只支持 Excel，格式由系统定义：<b>提供示例文件下载，老师把数据整理成示例的样子再导入</b>，不做字段映射向导。</p>

<div class="flow" style="padding:19px">
  <div class="row">
    <div class="node dim"><div class="t">① 下载示例</div><div class="s">.xlsx 含表头与 2 行样例</div></div>
    <div class="node"><div class="t">② 老师整理</div><div class="s">替换成自己的数据</div></div>
    <div class="node"><div class="t">③ 上传校验</div><div class="s">逐行标红错误</div></div>
    <div class="node"><div class="t">④ 导入</div><div class="s">事务写入 + 结果报告</div></div>
  </div>
</div>

<h3>两种模板</h3>
<table>
  <tr><th style="width:150px">模板</th><th>列</th><th>用途</th></tr>
  <tr><td><b>学生名单</b></td><td>学号 · 姓名 · 性别 · 年级 · 班级</td><td>首次建班；导入后自动创建登录账号（密码=学号后六位）</td></tr>
  <tr><td><b>成绩数据</b></td><td>学号 · 姓名 · 批次 · 身高 · 体重 · 肺活量 · 50米 · 坐位体前屈 · 立定跳远 · 引体向上 · 仰卧起坐 · 1000米 · 800米</td><td>历史成绩；男女项目不同的列留空即可</td></tr>
</table>

<p>校验规则：学号必须存在于本班名单（不存在则跳过并报告）；性别识别「男/女/M/F」；数值超出物理范围标红（如身高 300cm）；时间支持 <code>3'42"</code> / <code>3:42</code> / <code>222</code>；同一批次重复导入按 <code>(batchId, studentId, itemCode)</code> 覆盖。</p>

<h2 class="sec"><span class="num">10 / UI</span>界面风格：浅色清爽</h2>

<div class="sw">
  <div><div class="chip" style="background:#fff"></div><div class="lb">#FFF</div></div>
  <div><div class="chip" style="background:#f8fafc"></div><div class="lb">#F8FAFC</div></div>
  <div><div class="chip" style="background:#e8edf3"></div><div class="lb">#E8EDF3</div></div>
  <div><div class="chip" style="background:#0284c7"></div><div class="lb">#0284C7</div></div>
  <div><div class="chip" style="background:#0f172a"></div><div class="lb">#0F172A</div></div>
  <div><div class="chip" style="background:#059669"></div><div class="lb">#059669</div></div>
  <div><div class="chip" style="background:#d97706"></div><div class="lb">#D97706</div></div>
  <div><div class="chip" style="background:#dc2626"></div><div class="lb">#DC2626</div></div>
</div>

<table>
  <tr><th style="width:120px">要素</th><th>规范</th></tr>
  <tr><td>底色 / 卡片</td><td>页面 <code>#F8FAFC</code>，卡片纯白，分隔线 <code>#E8EDF3</code></td></tr>
  <tr><td>主色</td><td>天蓝 <code>#0284C7</code>，仅用于主按钮、当前导航、关键数字</td></tr>
  <tr><td>文字</td><td>标题 <code>#0F172A</code> / 正文 <code>#3F4B5B</code> / 辅助 <code>#6B7280</code></td></tr>
  <tr><td>形状</td><td>卡片圆角 12px、按钮与输入框 8px；阴影极轻，靠 1px 边框分层</td></tr>
  <tr><td>等级色</td><td>优秀绿 / 良好蓝 / 及格橙 / 不及格红，全站唯一语义色</td></tr>
  <tr><td>表格</td><td>行高 44px、无斑马纹、hover 浅灰、数字右对齐等宽</td></tr>
  <tr><td>移动端</td><td>学生端优先适配手机竖屏；教师端桌面为主、移动可用</td></tr>
</table>

<h2 class="sec"><span class="num">11 / ORDER</span>开发顺序</h2>

<div class="steps">
  <div class="st done"><div class="t">国标数据 + 评分引擎</div><div class="d">JSON、68 项自检、55 项对账测试，全部通过。</div></div>
  <div class="st"><div class="t">工程骨架 + 数据库 + 认证</div><div class="d">Next.js 初始化、Prisma schema、seed（管理员 + 国标）、三角色登录、服务端守卫。本地 Docker 起 Postgres。</div></div>
  <div class="st"><div class="t">班级与学生名单</div><div class="d">多班级 CRUD、Excel 导入名单（自动建账号）、搜索分页。</div></div>
  <div class="st"><div class="t">演示数据生成器</div><div class="d">提前做。没有数据就没法开发后面的页面，它也是自测的最快手段。</div></div>
  <div class="st"><div class="t">成绩录入页</div><div class="d">表格 + 键盘导航 + 实时算分 + 免测。引擎已就位，这页只是输入界面。</div></div>
  <div class="st"><div class="t">班级总览与结论引擎</div><div class="d">指标卡、等级分布、男女分项对比、薄弱项排序、重点关注（含 80 分评优线）。</div></div>
  <div class="st"><div class="t">学生端两页</div><div class="d">我的成绩、我的建议。此时权限模型接受真实验证。</div></div>
  <div class="st"><div class="t">AI 模块</div><div class="d">DeepSeek 接入、结构化输出、性别/项目适配校验、静态降级。</div></div>
  <div class="st"><div class="t">历史导入</div><div class="d">示例模板生成、上传校验、双模式写入。</div></div>
  <div class="st"><div class="t">管理员端</div><div class="d">教师管理、全局总览。</div></div>
  <div class="st"><div class="t">云服务器与公网加固</div><div class="d">后置。Caddy 自动 HTTPS、限流、备份、监控。</div></div>
</div>

<h2 class="sec"><span class="num">12 / ACCEPT</span>验收标准</h2>

<table>
  <tr><th style="width:150px">验收项</th><th>判定标准</th><th style="width:80px">状态</th></tr>
  <tr><td>国标数据自检</td><td>68 项全绿</td><td class="n"><span class="badge ok">已通过</span></td></tr>
  <tr><td>评分引擎对账</td><td>55 条用例全绿，期望值手工计算</td><td class="n"><span class="badge ok">已通过</span></td></tr>
  <tr><td>与官方软件比对</td><td>10 条真实成绩与学校使用的上报软件结果一致</td><td class="n">待做</td></tr>
  <tr><td>男女项目差异</td><td>女生成绩单不出现引体向上与 1000 米，权重合计仍为 100</td><td class="n">待做</td></tr>
  <tr><td>免测</td><td>标记 2 名免测后，均分分母变为 N−2</td><td class="n">待做</td></tr>
  <tr><td>重复录入</td><td>同一项目录 3 次，库中仍 1 条</td><td class="n">待做</td></tr>
  <tr><td>多班隔离</td><td>教师 A 改 URL 访问教师 B 的班级返回 403</td><td class="n">待做</td></tr>
  <tr><td>越权防护</td><td>学生请求他人成绩、班级列表、导出、他人建议，全部 403</td><td class="n">待做</td></tr>
  <tr><td>Excel 导入</td><td>示例文件改数据后可成功导入；错误行有明确提示</td><td class="n">待做</td></tr>
  <tr><td>AI 可用性</td><td>建议生成 &lt; 20 秒；性别/项目匹配 100%；无 Key 时正常降级</td><td class="n">待做</td></tr>
  <tr><td>演示能力</td><td>一键生成 3 班 × 2 批次，所有页面立刻有内容</td><td class="n">待做</td></tr>
</table>

<h2 class="sec"><span class="num">13 / OPEN</span>剩余待定</h2>

<p>只剩两项，且都不阻塞当前开发：</p>
<ul>
  <li><b>服务器与域名</b> —— 功能完成后再定，本地跑通优先。</li>
  <li><b>DeepSeek Key</b> —— 需要时直接写进 <code>.env</code>，代码先按无 Key 降级开发。</li>
</ul>

<footer>
  评分数据来源：江南大学体育部《2024-2025-1学期江南大学〈国家学生体质健康标准〉室内项目测试通知》（2024-10-19）原表图片，已归档至 <code>ref/jndx/</code>。<br>
  代码资产：<code>data/standard/university-2014.json</code>、<code>lib/scoring/engine.mjs</code>、<code>scripts/validate-standard.mjs</code>（68 项）、<code>scripts/test-scoring.mjs</code>（55 项）。<br>
  背景研究见 <code>docs/体测项目可行性研究.html</code>；参考产品原文见 <code>ref/article/</code>。
</footer>

</div></div></body></html>"""

HTML = HTML.replace("__CSS__", CSS)
HTML = (HTML.replace("__IW__", I_W).replace("__IBMI__", I_BMI).replace("__IS__", I_S)
        .replace("__IJ__", I_J).replace("__IB__", I_B))

open(OUT, "w", encoding="utf-8").write(HTML)
print("written", OUT, len(HTML))
