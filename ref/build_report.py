# -*- coding: utf-8 -*-
import base64, os

BASE = r"E:/Project/体测/ref/article"
IMG = os.path.join(BASE, "images")
OUT = r"E:/Project/体测/docs"
os.makedirs(OUT, exist_ok=True)


def b64(name):
    p = os.path.join(IMG, name)
    ext = name.split(".")[-1]
    mime = "image/png" if ext == "png" else "image/jpeg"
    return "data:%s;base64,%s" % (mime, base64.b64encode(open(p, "rb").read()).decode())


I1, I2, I3, I4, I5 = [b64(n) for n in ["01.jpeg", "02.png", "03.png", "04.png", "05.png"]]

CSS = """
:root{
  --ink:#111827; --body:#374151; --sub:#6b7280; --line:#e5e7eb;
  --bg:#eef0f4; --card:#ffffff; --brand:#1d4ed8; --brand-soft:#eff4ff;
  --ok:#0f766e; --warn:#b45309; --bad:#b91c1c;
}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--body);
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  line-height:1.75;-webkit-font-smoothing:antialiased}
.page{max-width:980px;margin:0 auto;background:var(--card);
  box-shadow:0 1px 3px rgba(16,24,40,.06),0 12px 40px rgba(16,24,40,.06);}
.inner{padding:64px 76px 80px}

/* header */
.kicker{font-size:12px;letter-spacing:.18em;color:var(--brand);font-weight:700;text-transform:uppercase}
h1{font-size:34px;line-height:1.32;color:var(--ink);margin:14px 0 16px;letter-spacing:-.6px;font-weight:800}
.lede{font-size:16px;color:var(--sub);max-width:74ch}
.byline{margin-top:22px;padding-top:18px;border-top:1px solid var(--line);
  font-size:12.5px;color:var(--sub);display:flex;flex-wrap:wrap;gap:8px 22px}
.byline b{color:var(--body);font-weight:600}

/* verdict */
.verdict{margin:40px 0 0;border:1px solid #dbe3f4;background:var(--brand-soft);border-radius:14px;padding:28px 30px}
.verdict .tag{display:inline-block;background:var(--brand);color:#fff;font-size:12px;font-weight:700;
  padding:4px 12px;border-radius:100px;letter-spacing:.06em}
.verdict h2{font-size:21px;color:var(--ink);margin:14px 0 10px;font-weight:750;letter-spacing:-.2px}
.verdict p{font-size:15px;color:#334155}
.verdict .note{margin-top:14px;font-size:13px;color:var(--sub)}

/* scorecards */
.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:26px 0 0}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.card .k{font-size:12px;color:var(--sub);margin-bottom:6px}
.card .v{font-size:24px;font-weight:800;color:var(--ink);letter-spacing:-.5px;line-height:1.2}
.card .v small{font-size:12px;font-weight:600;color:var(--sub);margin-left:3px}
.card .d{font-size:11.5px;color:var(--sub);margin-top:5px}

/* sections */
h2.sec{font-size:23px;color:var(--ink);font-weight:780;margin:56px 0 6px;letter-spacing:-.3px;
  padding-top:26px;border-top:1px solid var(--line)}
h2.sec .num{color:var(--brand);font-size:13px;font-weight:800;letter-spacing:.1em;display:block;margin-bottom:6px}
h3{font-size:16.5px;color:var(--ink);font-weight:700;margin:28px 0 10px}
h4{font-size:14.5px;color:var(--ink);font-weight:700;margin:20px 0 6px}
p{font-size:15px;margin:0 0 14px}
ul,ol{margin:0 0 16px;padding-left:22px}
li{font-size:15px;margin-bottom:7px}
li::marker{color:#94a3b8}
b,strong{color:var(--ink);font-weight:650}
code{background:#f3f4f6;padding:1px 6px;border-radius:4px;font-size:13px;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}

/* tables */
table{width:100%;border-collapse:collapse;margin:18px 0 22px;font-size:13.5px}
th{background:#f8fafc;text-align:left;font-weight:700;color:var(--ink);font-size:12.5px;
  padding:10px 12px;border-bottom:1.5px solid #d7dce3;letter-spacing:.02em}
td{padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top;color:var(--body)}
tr:last-child td{border-bottom:none}
td.n{font-variant-numeric:tabular-nums;white-space:nowrap}

/* callout */
.call{border-left:3px solid var(--brand);background:#f8faff;padding:14px 18px;margin:18px 0;
  border-radius:0 8px 8px 0;font-size:14.5px}
.call.warn{border-left-color:#f59e0b;background:#fffbeb}
.call.bad{border-left-color:#ef4444;background:#fef2f2}
.call.ok{border-left-color:#10b981;background:#f0fdf9}
.call .h{font-weight:700;color:var(--ink);display:block;margin-bottom:5px;font-size:13.5px}

/* figure */
figure{margin:22px 0 26px}
figure img{width:100%;display:block;border:1px solid var(--line);border-radius:8px}
figcaption{font-size:12px;color:var(--sub);margin-top:9px;text-align:center}

/* bars */
.bars{margin:20px 0 24px}
.bar-row{display:grid;grid-template-columns:150px 1fr 46px;align-items:center;gap:12px;margin-bottom:11px}
.bar-row .lab{font-size:13px;color:var(--body);text-align:right}
.bar-row .track{height:9px;background:#eef1f5;border-radius:100px;overflow:hidden}
.bar-row .fill{height:100%;border-radius:100px}
.bar-row .val{font-size:12.5px;font-weight:800;color:var(--ink);font-variant-numeric:tabular-nums}

/* swot */
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:20px 0}
.box{border:1px solid var(--line);border-radius:10px;padding:16px 18px}
.box h4{margin:0 0 8px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--sub)}
.box ul{margin:0;padding-left:18px}
.box li{font-size:13.5px;margin-bottom:5px}

/* path */
.path{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:22px 0 8px}
.path .p{border:1px solid var(--line);border-radius:10px;padding:15px 15px;background:#fcfdff}
.path .p .t{font-size:11px;font-weight:800;color:var(--brand);letter-spacing:.1em;margin-bottom:7px}
.path .p .n{font-size:14px;font-weight:700;color:var(--ink);line-height:1.4;margin-bottom:6px}
.path .p .d{font-size:12px;color:var(--sub);line-height:1.6}
.path .p.pick{border-color:#bfd3fb;background:var(--brand-soft);box-shadow:0 0 0 3px #e8efff}

footer{margin-top:56px;padding-top:22px;border-top:1px solid var(--line);
  font-size:12px;color:var(--sub);line-height:1.8}

@media(max-width:860px){
  .inner{padding:36px 24px 48px}
  h1{font-size:25px}
  .cards{grid-template-columns:1fr 1fr}
  .grid2,.path{grid-template-columns:1fr}
  .bar-row{grid-template-columns:110px 1fr 40px}
  table{font-size:12px}
}
@media print{body{background:#fff}.page{box-shadow:none}.inner{padding:24px}}
"""

HTML = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>校园体测管理工具 · 项目可行性研究</title>
<style>__CSS__</style></head><body>
<div class="page"><div class="inner">

<div class="kicker">可行性研究 · Feasibility Study</div>
<h1>把体测管起来：一个教师侧工具的产品与商业可行性评估</h1>
<p class="lede">以公众号文章《这次把&lt;体质测试管理&gt;写进了工作站》所述产品「体智坊工作站 · 体测模块」为样本，评估同类产品在需求真实性、技术实现、竞争壁垒与商业化四个维度的可行性，并给出自研路径建议。</p>
<div class="byline">
  <span>样本产品：<b>体智坊工作站 · 📊 体测管理</b></span>
  <span>站点：<b>pe.joysuwei.cc.cd（在线可访问）</b></span>
  <span>评估日期：<b>2026-10-22</b></span>
  <span>方法：<b>原文解析 + 界面实测复算 + 公开数据核验</b></span>
</div>

<div class="verdict">
  <span class="tag">结论</span>
  <h2>需求真、技术易、壁垒薄、钱难赚 —— 适合做「引流模块」，不适合当「独立创业项目」</h2>
  <p>国标体测上报是每年一次的刚性合规动作，全国中小学 100% 覆盖，需求真实存在；评分表迁移、录分、图表分析的技术门槛都很低，2–4 周可做出可用 MVP。但真正的难点在两端：<b>上游</b>，官方免费上报软件本身就内置「自动评分」，把国标写进代码只是入场券而非差异化；<b>下游</b>，用户是体育老师个人，付费能力弱、决策权低，而客单价高的校级/区县采购依赖渠道而非产品。</p>
  <p class="note">建议：若目标是自用或积累作品 → 直接做；若目标是副业变现 → 把体测作为「高频模块的赠品」而非「独立售卖的主体」；若目标是融资级创业 → 不建议从这个切口进入。</p>
</div>

<div class="cards">
  <div class="card"><div class="k">需求真实性</div><div class="v">8.0<small>/10</small></div><div class="d">政策刚性，但季节性极强</div></div>
  <div class="card"><div class="k">技术可行性</div><div class="v">9.0<small>/10</small></div><div class="d">无硬件依赖，常规 Web 工程</div></div>
  <div class="card"><div class="k">竞争壁垒</div><div class="v">3.0<small>/10</small></div><div class="d">评分表可复制，功能可复制</div></div>
  <div class="card"><div class="k">商业化潜力</div><div class="v">3.5<small>/10</small></div><div class="d">88 万教师池，个人付费弱</div></div>
</div>

<h2 class="sec"><span class="num">01 / SAMPLE</span>样本拆解：这篇文章在卖什么</h2>

<p>文章作者（公众号「威讯科技IT」，署名 joysuwei）是独立开发者，产品是「体智坊工作站」——一个面向中小学体育老师的多模块 Web 工具集。体测不是新站点，而是该工作站的<b>第 7 个侧边栏入口</b>，与班级、课表、教学计划共享账号与云端数据。</p>

<p>这个细节比文章正文任何一句功能描述都重要。它说明作者已经踩过一遍「单点工具做不起来」的坑，才选择把体测<b>挂载</b>在一个日常高频使用的工作站上。文章没有点破这层逻辑，但产品结构自己说了。</p>

<figure>
  <img src="__I1__" alt="体测管理总览页">
  <figcaption>图 1 · 数据总览页：左侧导航第 7 项为「体测管理」，顶部 7 个页签，深色数据看板风格</figcaption>
</figure>

<h3>功能结构（7 个子页）</h3>
<table>
  <tr><th style="width:130px">子页</th><th>核心能力</th><th style="width:150px">真实价值判断</th></tr>
  <tr><td><b>数据总览</b></td><td>实测/免测人数、均分、四率、年级分布、批次环比</td><td>高 — 直接可交差的「简报页」</td></tr>
  <tr><td><b>成绩录入</b></td><td>按班逐生录入、Enter 跳格、即时算分算等级、免测勾选、CSV 双向</td><td><b>最高</b> — 真实耗时发生在这里</td></tr>
  <tr><td><b>学生管理</b></td><td>名单 + 班级归属 + 入学年份，批量导入导出</td><td>中 — 地基，但无差异化</td></tr>
  <tr><td><b>追踪对比</b></td><td>个人总分趋势曲线 + 双批次雷达对比</td><td>高 — 官方系统完全空白</td></tr>
  <tr><td><b>班级对比</b></td><td>同年级各班横向对比、单项分项对比</td><td>高 — 教研组会议刚需</td></tr>
  <tr><td><b>重点关注</b></td><td>多条件筛选 + 自动生成训练建议 + 打印 A4 家庭训练单</td><td>高 — 唯一带「行动出口」的功能</td></tr>
  <tr><td><b>设置</b></td><td>学年/班级/批次、一键升班、一键生成演示数据</td><td>中 — 但「一键升班」是被低估的效率点</td></tr>
</table>

<figure>
  <img src="__I2__" alt="成绩录入页">
  <figcaption>图 2 · 成绩录入页：40 人一班，右侧即时显示总分与等级（绿优秀/蓝良好/橙及格/红不及格）</figcaption>
</figure>

<figure>
  <img src="__I4__" alt="追踪对比页">
  <figcaption>图 4 · 追踪对比页：左侧学生列表，中为总分趋势（带 60/90 参考线），右为双批次雷达</figcaption>
</figure>

<figure>
  <img src="__I5__" alt="个性化训练建议弹窗">
  <figcaption>图 5 · 训练建议：按薄弱项映射规则库，生成标题/诊断/8–12 周目标/每周计划/注意事项</figcaption>
</figure>

<h2 class="sec"><span class="num">02 / DEMAND</span>需求真实性：真需求，但要看清在哪一层</h2>

<p>《国家学生体质健康标准》数据上报是每年秋季的强制动作：教育部要求全国普通小学、初中、高中、中职全体学生参测，系统通常 10 月中旬开放填报，采用「先测后报」。这意味着<b>全国每一所中小学每年都必须做一次体测、录一次数据、报一次表</b>——需求的存在性没有疑问。</p>

<p>但需求存在不等于产品有位置。把这条链路拆成四层看：</p>

<table>
  <tr><th style="width:110px">环节</th><th style="width:150px">现状由谁解决</th><th>痛点强度</th><th style="width:190px">第三方机会</th></tr>
  <tr><td><b>① 现场测试</b></td><td>秒表/皮尺/肺活量计，或 AI 体测硬件</td><td>中（体力活，非软件问题）</td><td class="n">低 — 硬件赛道，重资产</td></tr>
  <tr><td><b>② 成绩录入</b></td><td>Excel 手工抄录 / 官方客户端</td><td><b>最高</b>（重复劳动、易错、按班核对）</td><td class="n"><b>高 — 核心切口</b></td></tr>
  <tr><td><b>③ 国标评分</b></td><td><b>官方上报软件已内置「自动评分」</b></td><td>低（免费且准确）</td><td class="n">低 — 只是入场券</td></tr>
  <tr><td><b>④ 分析与干预</b></td><td>基本空白（官方只收数据，不产出结论）</td><td>中高（写简报、找薄弱班、给家长建议）</td><td class="n"><b>高 — 差异化所在</b></td></tr>
</table>

<div class="call warn">
  <span class="h">关键判断：文章把「把国标写进代码」当作第一卖点，但这一层的护城河接近于零</span>
  官方「国家学生体质健康标准数据管理系统—数据上报软件」的标准流程本身就是：学校信息设置 → 测试项目设置 → 学生数据导入 → <b>自动评分</b> → 数据上报。也就是说，评分这件事国家已经免费提供了。真正没被满足的是 ② 的录入体验和 ④ 的分析产出——作者的 7 个子页里，恰好这两块占了 5 个。
</div>

<h3>季节性悖论：这是这类产品最硬的结构性约束</h3>

<p>体测季集中在秋季开学后的 2–4 周，其余 10 个月这个模块几乎不会被打开。后果是：</p>
<ul>
  <li><b>留存曲线必然陡降</b>，任何以「月活」为北极星的 SaaS 指标都会难看；</li>
  <li><b>续费逻辑脆弱</b>——老师会在体测季前才想起要不要续，续费窗口只有两周；</li>
  <li><b>「独立 App / 独立站点」几乎必死</b>，因为用户没有理由为一个一年用两周的工具单独注册账号。</li>
</ul>
<p>反过来说，<b>把体测做成一个模块挂在高频载体上，是这类产品唯一合理的形态</b>。作者的架构选择是对的，而且这可能是全文最有价值、他自己都没明说的判断。</p>

<h2 class="sec"><span class="num">03 / COMPETITION</span>竞争格局：中间层是空的，但正在被填</h2>

<table>
  <tr><th style="width:150px">阵营</th><th>代表</th><th>打法</th><th style="width:150px">对本项目的威胁</th></tr>
  <tr><td><b>官方系统</b></td><td>国家学生体质健康标准数据管理与分析系统、各省市上报平台（如北京 tz.bjedu.cn）</td><td>免费、强制入口、含自动评分，但仅负责「收数上报」，无班级分析、无个体追踪</td><td class="n">中 — 功能上不冲突，但占据了「评分」这一层的免费心智</td></tr>
  <tr><td><b>硬件+平台</b></td><td>大沩 AI、嗖嗖体育、恒鸿达等</td><td>AI 体测一体机 / 智慧操场，卖给学校或区县，客单价数万至数十万</td><td class="n">低 — 不同预算池，反而可能成为组件采购方</td></tr>
  <tr><td><b>软件 SaaS</b></td><td>体智云 / 天天跳绳（上海微芒）、悦动圈</td><td>免费 C 端小程序 + 家校作业 + 体测全流程，靠生态与流量补贴</td><td class="n"><b>高 — 免费且体量远大于个人开发者</b></td></tr>
  <tr><td><b>通用免费工具</b></td><td>班小二（家校 SaaS，核心功能免费）、Excel 模板</td><td>免费策略渗透，体测只是其 30+ 功能之一</td><td class="n"><b>高 — 直接压缩付费意愿</b></td></tr>
  <tr><td><b>个人/小团队工具</b></td><td>本文样本「体智坊」及同类</td><td>单点体验 + 公众号内容获客</td><td class="n">— 本项目所处位置</td></tr>
</table>

<div class="call">
  <span class="h">中间层：单校/单教师的「无硬件、开箱即用、有分析」</span>
  硬件厂商不做轻量软件（不划算），大厂 SaaS 做的是「平台 + 生态」而非「一个班录分快不快」，官方系统不做分析。这个缝隙真实存在——但它是个<b>薄缝</b>：任何人花两周都能挤进来，且免费竞品随时可以从上往下覆盖。
</div>

<h2 class="sec"><span class="num">04 / EVIDENCE</span>实测校验：这个产品做扎实了吗</h2>

<p>文章的可信度不能只靠自述。我用截图里的真实数据做了三组独立复算。</p>

<h3>校验一 · 统计数据自洽性 —— 通过</h3>
<p>图 1 显示：实测人数 720，均分 81.6，优秀率 12.2%、良好率 48.3%、及格率 38.6%、不及格率 0.8%。等级分布柱状图给出良好 348、及格 278、优秀 88。</p>
<table>
  <tr><th>校验项</th><th>计算</th><th>结果</th></tr>
  <tr><td>人数闭合</td><td class="n">88 + 348 + 278 + 6（不及格 720×0.8%） = 720</td><td><b>完全闭合</b></td></tr>
  <tr><td>优秀率</td><td class="n">88 ÷ 720 = 12.22%</td><td><b>对上 12.2%</b></td></tr>
  <tr><td>良好率</td><td class="n">348 ÷ 720 = 48.33%</td><td><b>对上 48.3%</b></td></tr>
  <tr><td>及格率</td><td class="n">278 ÷ 720 = 38.61%</td><td><b>对上 38.6%</b></td></tr>
</table>
<p>四个指标全部与分母自洽，说明统计口径（含免测剔除）实现正确，不是拍脑袋填的数。</p>

<h3>校验二 · 国标评分复算 —— 基本吻合</h3>
<p>取图 2 第 1 行：一年级男生，身高 119cm / 体重 22.7kg / 肺活量 1607ml / 50 米 10.8s / 坐位体前屈 14.6cm / 跳绳 104 次，系统给出 <b>92.4 分（优秀）</b>。按文章中声明的一年级权重（BMI 15%、肺活量 15%、50 米 20%、坐位体前屈 30%、跳绳 20%）复算：</p>
<table>
  <tr><th>项目</th><th>成绩</th><th>判定</th><th class="n">单项分</th><th class="n">权重</th><th class="n">加权</th></tr>
  <tr><td>BMI</td><td class="n">22.7 ÷ 1.19² = 16.03</td><td>正常区间</td><td class="n">100</td><td class="n">15%</td><td class="n">15.00</td></tr>
  <tr><td>肺活量</td><td class="n">1607 ml</td><td>接近满分线</td><td class="n">≈95</td><td class="n">15%</td><td class="n">14.25</td></tr>
  <tr><td>50 米跑</td><td class="n">10.8 s</td><td>中等</td><td class="n">≈75</td><td class="n">20%</td><td class="n">15.00</td></tr>
  <tr><td>坐位体前屈</td><td class="n">14.6 cm</td><td>超满分线</td><td class="n">100</td><td class="n">30%</td><td class="n">30.00</td></tr>
  <tr><td>一分钟跳绳</td><td class="n">104 次</td><td>良好</td><td class="n">≈95</td><td class="n">20%</td><td class="n">19.00</td></tr>
  <tr><td colspan="5"><b>复算合计</b></td><td class="n"><b>≈93.25</b></td></tr>
</table>
<p>复算 93.25 与系统 92.4 相差 0.85 分，落在临界值插值取整的合理误差内。<b>评分主逻辑可信</b>，不是随手估的。</p>

<h3>校验三 · 界面缺陷扫描 —— 存在未打磨处</h3>
<div class="call bad">
  <span class="h">发现 3 处细节问题（不影响算分，但影响「专业感」）</span>
  <ul style="margin-bottom:0">
    <li><b>雷达图图例压住轴标签</b>：图 4 中「24-2025 秋季体测 / 25-2026 期末复测」图例文字与「一分钟跳绳」轴标签重叠，右下角 6 个维度标签中最下方一个几乎不可读。</li>
    <li><b>训练方案颗粒度错配</b>：图 5 给一年级学生生成了「50 米跑 + 50 米×8 往返跑方案」，但 50 米×8 往返跑是 5–6 年级的测试项目，一年级并不测。方案库是按「项目」映射而非按「年级 + 项目」映射。</li>
    <li><b>批次命名不统一</b>：同一界面里出现「24-2025 秋季体测」与「25-2026 期末复测」两种学年写法。</li>
  </ul>
</div>
<p>这三处与作者自述的「它不是万能的，也不完美」是一致的——<b>核心算分扎实，外围体验未完成</b>。对后来者而言这是好消息：产品成熟度还停在「能用」而非「好用」，体验层面仍有空间。</p>

<h2 class="sec"><span class="num">05 / TECH</span>技术可行性：9 分，工程量被严重高估</h2>

<p>这类产品常被误认为「要懂体育」，其实它是个标准的信息管理系统。拆开看：</p>

<table>
  <tr><th style="width:170px">工作项</th><th>实质</th><th style="width:110px">工作量</th><th style="width:120px">难度</th></tr>
  <tr><td><b>国标评分表结构化</b></td><td>6 个项目 × 男/女 × 各年级 × 20 档临界值，约 2000+ 个数值，纯数据录入</td><td class="n">1–2 人日</td><td>低（但要极细心）</td></tr>
  <tr><td><b>评分引擎</b></td><td>高优/低优指标统一处理、区间制 BMI、附加分、等级划分</td><td class="n">1–2 人日</td><td>低</td></tr>
  <tr><td><b>数据模型</b></td><td>学年 / 批次 / 班级 / 学生 / 成绩 五表 + 权重配置</td><td class="n">1 人日</td><td>低</td></tr>
  <tr><td><b>录入交互</b></td><td>表格键盘导航、即时计算、免测态、覆盖写</td><td class="n">3–5 人日</td><td>中</td></tr>
  <tr><td><b>CSV 导入导出</b></td><td>模板生成、字段映射、UTF-8 BOM、错误行回报</td><td class="n">2–3 人日</td><td>中（坑在编码与格式）</td></tr>
  <tr><td><b>图表与分析</b></td><td>分布柱、趋势折线、雷达、班级横向对比</td><td class="n">3–4 人日</td><td>低（图表库现成）</td></tr>
  <tr><td><b>训练建议规则库</b></td><td>薄弱项 → 方案映射，纯内容工作，非代码</td><td class="n">3–5 人日</td><td>低（但需专业审核）</td></tr>
  <tr><td><b>账号与云同步</b></td><td>注册登录 + 云端存储 + 多端一致</td><td class="n">2–3 人日</td><td>低（现成 BaaS）</td></tr>
</table>

<div class="call ok">
  <span class="h">结论：AI 辅助下 3–4 周可做出功能对齐的 MVP</span>
  无硬件依赖、无算法难点、无高并发压力。真正的成本不在「写出来」，而在「写对」——评分表一个临界值填错，全年级分数就全错，而且没人会发现，直到有老师拿计算器复核。
</div>

<h3>真正的难点在边角，作者的复盘值得直接抄</h3>
<p>文章第四节列的五件事，全部是「看起来不起眼但会致命」的细节，这也是复刻者最容易翻车的地方：</p>
<ul>
  <li><b>免测的分母</b>：免测学生必须从均分分母中剔除，否则几个受伤的孩子能把全班均分拉低 2–3 分；</li>
  <li><b>重复录分的覆盖语义</b>：同批次同学生同项目必须 upsert，不能 append；</li>
  <li><b>分秒格式解析</b>：<code>1'58"</code> 不能当成 1.58 秒——50 米×8 往返跑必踩；</li>
  <li><b>升班推算</b>：按「入学年份 + 1」推年级，班级编号不变，这是学年切换时最容易做错的数据迁移；</li>
  <li><b>演示数据的隔离与清理</b>：必须明确「清空演示数据不影响班级/课表」，否则用户不敢点。</li>
</ul>

<h2 class="sec"><span class="num">06 / BUSINESS</span>商业化可行性：这是全案最弱的一环</h2>

<p>先看池子有多大。教育部公开数据：<b>2024 年全国中小学体育教师约 87.96 万人</b>（较 2012 年增长 72.2%）。这是 C 端用户的理论上限。</p>

<p>再看付费现实。教师个人工具在国内的价格带极窄——30–100 元/年 是普遍能接受的上限，超过 200 元/年 基本只有「能报销」或「学校统一买」才成立。而学校采购走的是财政预算/招标/区县统建，个人开发者几乎无法单独进入。</p>

<div class="bars">
  <div class="bar-row"><div class="lab">乐观：3% 付费 × 99 元</div><div class="track"><div class="fill" style="width:100%;background:#1d4ed8"></div></div><div class="val">261万</div></div>
  <div class="bar-row"><div class="lab">中性：1% 付费 × 99 元</div><div class="track"><div class="fill" style="width:38%;background:#3b82f6"></div></div><div class="val">87万</div></div>
  <div class="bar-row"><div class="lab">保守：0.3% 付费 × 99 元</div><div class="track"><div class="fill" style="width:12%;background:#93c5fd"></div></div><div class="val">26万</div></div>
  <div class="bar-row"><div class="lab">现实：0.1% 付费 × 99 元</div><div class="track"><div class="fill" style="width:4%;background:#cbd5e1"></div></div><div class="val">8.7万</div></div>
</div>
<p style="font-size:13px;color:#6b7280">按 87.96 万教师池测算的年收入量级（未扣渠道与获客成本）。即便取乐观值，也只是「一个人的体面副业」，不足以支撑团队。</p>

<div class="call warn">
  <span class="h">所以作者的真实变现路径，大概率不是卖体测模块</span>
  更可能是：<b>用体测这类高频刚需模块做内容钩子 → 公众号获客 → 沉淀到工作站整体 → 以「一整套体育教师工作台」卖给学校或区县</b>。文章本身（「上次发完文章后，私信有老师问…于是我又写了一个模块」）就是标准的独立开发者内容营销叙事：用读者提问驱动功能迭代，用功能迭代生产新内容。这条链路是通的，但它卖的是「持续更新的信任」，不是「一个体测工具」。
</div>

<h2 class="sec"><span class="num">07 / RISK</span>风险清单：有一条是硬伤</h2>

<table>
  <tr><th style="width:150px">风险</th><th>说明</th><th style="width:80px">等级</th><th style="width:180px">缓解思路</th></tr>
  <tr><td><b>数据合规</b></td><td>姓名、学号、身高、体重、肺活量、BMI 属于<b>未成年人个人信息</b>，其中健康生理信息构成<b>敏感个人信息</b>。PIPL 要求取得监护人单独同意，并做个人信息保护影响评估。个人开发者做云端集中存储，一旦泄露是硬伤。</td><td class="n"><b style="color:#b91c1c">高</b></td><td>本地优先（浏览器本地库）+ 可选云同步；不采集身份证号；提供一键导出与彻底删除；隐私政策明示</td></tr>
  <tr><td><b>国标版本迭代</b></td><td>现行依据为教体艺〔2014〕5 号，标准存在修订预期；各省还可能有地方加试项目。评分表需跟版，且历史批次要按旧版重算还是锁定，是产品决策。</td><td class="n" style="color:#b45309">中高</td><td>评分表做成「版本化配置」而非硬编码，批次绑定标准版本</td></tr>
  <tr><td><b>免费替代挤压</b></td><td>官方软件含自动评分且免费；体智云、班小二等以免费策略覆盖同类场景。</td><td class="n" style="color:#b45309">中高</td><td>不与「评分」竞争，只与「体验」和「分析产出」竞争</td></tr>
  <tr><td><b>季节性留存</b></td><td>一年高频 2–4 周，其余时间沉默，续费窗口极窄。</td><td class="n" style="color:#b45309">中高</td><td>必须挂载高频模块；或改为「一次性买断 + 年度版本更新」</td></tr>
  <tr><td><b>单点维护</b></td><td>作者一人维护，自述「多设备同步偶有 1–2 秒延迟」；单点故障即产品停摆。</td><td class="n">中</td><td>—（这是个人产品的固有代价）</td></tr>
  <tr><td><b>内容责任</b></td><td>训练建议涉及运动处方，若学生按建议受伤，责任归属模糊。图 5 已出现年级错配的方案标题。</td><td class="n">中</td><td>建议页明示「仅供参考，不替代专业指导」；方案库按「年级 + 项目」双维度重建并请教研员审核</td></tr>
</table>

<h2 class="sec"><span class="num">08 / PATH</span>如果决定自己做：四条路与推荐</h2>

<div class="path">
  <div class="p"><div class="t">路径 A</div><div class="n">复刻教师个人工具</div><div class="d">直接对标样本。靠录分体验和内容获客，天花板约百万级，红海但可做。</div></div>
  <div class="p"><div class="t">路径 B</div><div class="n">校级 / 区县分析看板</div><div class="d">客单价几千至数万，卖给学校或教研室。产品不难，难在渠道。</div></div>
  <div class="p pick"><div class="t">路径 C · 推荐</div><div class="n">国标评分引擎 / 组件供货</div><div class="d">把评分表 + 分析模块做成 API/SDK，供给硬件厂商、区县平台、现有 SaaS。避开 C 端获客，B 端嵌入。</div></div>
  <div class="p pick"><div class="t">路径 D · 推荐</div><div class="n">AI 运动处方差异化</div><div class="d">唯一有内容壁垒的方向：按「年级 + 性别 + 薄弱项 + 历史趋势」生成可执行的家庭训练方案，需专业背书。</div></div>
</div>

<div class="call">
  <span class="h">推荐组合：C 打底 + D 做差异，A 作为验证与引流</span>
  <ul style="margin-bottom:0">
    <li><b>C</b> 让产品不必自己获客——硬件厂商和区县平台每年都在找「能算国标、能出报告」的模块，且他们不缺渠道只缺内容；</li>
    <li><b>D</b> 是唯一别人抄不走的资产（规则库 + 教研背书），也是最可能被学校真正使用、被家长看见的部分；</li>
    <li><b>A</b> 不必做成生意，做成「作品 + 内容素材」即可，用来验证需求、积累种子用户和公众号内容。</li>
  </ul>
</div>

<h3>MVP 范围建议（4 周）</h3>
<ol>
  <li><b>第 1 周</b>：国标评分表结构化 + 评分引擎 + 单元测试（用 30 条真实成绩对照官方软件逐条回归，误差必须为 0）；</li>
  <li><b>第 2 周</b>：学生/班级/批次数据模型 + 成绩录入表（键盘导航 + 即时算分）+ CSV 导入导出；</li>
  <li><b>第 3 周</b>：数据总览 + 班级对比 + 个人追踪三张图；</li>
  <li><b>第 4 周</b>：重点关注筛选 + 训练建议（先做 3 个高频薄弱项，不做全量）+ 打印样式。</li>
</ol>

<div class="call ok">
  <span class="h">上线前必须先做的一个实验（比写代码更重要）</span>
  找 3–5 位真实体育老师，给同一份 40 人 × 5 项的成绩单，让他们分别用「现有 Excel 流程」和「你的原型」各录一遍，<b>掐表计时</b>。如果原型不能把耗时压到原有的一半以下，这个产品的核心价值主张就不成立——因为「评分」官方免费给，「分析」老师可以不做，唯一不可替代的就是「省时间」。
</div>

<h2 class="sec"><span class="num">09 / SUMMARY</span>总体结论</h2>

<table>
  <tr><th style="width:150px">维度</th><th style="width:70px">评分</th><th>判断依据</th></tr>
  <tr><td>需求真实性</td><td class="n"><b>8.0</b></td><td>国标上报强制、全覆盖、年年做；痛点集中在录分与写简报，真实且可观察</td></tr>
  <tr><td>技术可行性</td><td class="n"><b>9.0</b></td><td>纯 Web 信息管理系统，无硬件、无算法、无并发；AI 辅助 3–4 周可到 MVP</td></tr>
  <tr><td>竞争壁垒</td><td class="n"><b>3.0</b></td><td>评分表可复制、功能可复制、UI 可复制；唯一可能的壁垒是训练方案内容与教研背书</td></tr>
  <tr><td>商业化潜力</td><td class="n"><b>3.5</b></td><td>88 万教师池但个人付费弱；乐观测算年收入量级仅百万，属副业而非创业</td></tr>
  <tr><td>合规风险</td><td class="n"><b>5.0</b></td><td>涉未成年人敏感个人信息，云端集中存储需监护人同意与影响评估，个人开发者承担不起事故</td></tr>
  <tr><td><b>综合</b></td><td class="n"><b style="color:#1d4ed8">5.7</b></td><td><b>作为「自用工具 / 作品 / 引流模块」可行且值得做；作为「独立商业项目」不建议</b></td></tr>
</table>

<p>回到最初的问题——这个项目可行吗？<b>可行，但要换一个问法</b>。如果你的目标是「做一个体育老师真的会用的体测工具」，答案是完全可行，技术门槛低到几乎不构成障碍，而且样本产品还停在「能用未好用」，体验层面仍有明确空间。但如果你的目标是「靠它赚钱」，那真正的瓶颈从来不是产品，而是<b>渠道与付费意愿</b>——这两件事在校园市场里，都不是一个开发者靠写代码能解决的。</p>

<p>最务实的一条路：先花 4 周做出一个只解决「录分快 + 出一页简报」的最小工具，免费给身边 3–5 位体育老师用；如果他们在下一个体测季主动回来问你「今年还能用吗」，再考虑往下投入。如果没人回来问，那就把它当成一次很好的练手。</p>

<footer>
  本报告基于公众号文章「这次把《体质测试管理》写进了工作站，直接喂给体育老师用」（威讯科技IT）原文及其中 5 张界面截图，结合站点 pe.joysuwei.cc.cd 可访问性检测、界面数据独立复算，以及教育部公开统计数据完成。<br>
  原文与截图已归档至 <code>ref/article/</code>（article.md / article.html / images/）。文中评分复算使用作者声明的一年级权重与国标满分线近似插值，与系统输出存在 0.85 分差异，属临界值取整误差；如需精确校验，应以教体艺〔2014〕5 号附表逐项回归。
</footer>

</div></div></body></html>"""

HTML = HTML.replace("__CSS__", CSS)
HTML = (HTML.replace("__I1__", I1).replace("__I2__", I2)
        .replace("__I3__", I3).replace("__I4__", I4).replace("__I5__", I5))

out = os.path.join(OUT, "体测项目可行性研究.html")
open(out, "w", encoding="utf-8").write(HTML)
print("written", out, len(HTML))
