# -*- coding: utf-8 -*-
import base64, os, re

BASE = r"E:/Project/体测/ref/article"
IMG = os.path.join(BASE, "images")


def b64(name):
    p = os.path.join(IMG, name)
    ext = name.split(".")[-1]
    mime = "image/png" if ext == "png" else "image/jpeg"
    d = base64.b64encode(open(p, "rb").read()).decode()
    return f"data:{mime};base64,{d}"


imgs = {n: b64(n) for n in ["01.jpeg", "02.png", "03.png", "04.png", "05.png"]}

md = open(os.path.join(BASE, "article.md"), encoding="utf-8").read()

# ---------------- 1. 离线文章归档 ----------------
def md2html(text):
    out = []
    lines = text.split("\n")
    i = 0
    while i < len(lines):
        ln = lines[i].rstrip()
        if not ln.strip():
            i += 1
            continue
        if ln.startswith("> "):
            buf = []
            while i < len(lines) and lines[i].startswith(">"):
                buf.append(lines[i].lstrip("> ").strip())
                i += 1
            out.append('<div class="meta">' + "<br>".join(buf) + "</div>")
            continue
        m = re.match(r"^(#{1,6})\s+(.*)$", ln)
        if m:
            lvl = len(m.group(1))
            out.append(f"<h{lvl}>{m.group(2)}</h{lvl}>")
            i += 1
            continue
        if ln.strip() == "---":
            out.append("<hr>")
            i += 1
            continue
        m = re.match(r"^!\[(.*?)\]\((.*?)\)$", ln.strip())
        if m:
            src = m.group(2).split("/")[-1]
            out.append(f'<figure><img src="{imgs.get(src,"")}" alt="{m.group(1)}"><figcaption>{m.group(1)}</figcaption></figure>')
            i += 1
            continue
        out.append(f"<p>{ln}</p>")
        i += 1
    return "\n".join(out)


ART_CSS = """
:root{--ink:#1a1a1a;--sub:#6b7280;--line:#e5e7eb;--accent:#2B77BF;--bg:#fff}
*{box-sizing:border-box}
body{margin:0;background:#f5f6f8;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);line-height:1.85}
.page{max-width:820px;margin:0 auto;background:var(--bg);padding:56px 64px 72px;min-height:100vh}
h1{font-size:26px;line-height:1.45;margin:0 0 18px;letter-spacing:-.2px}
h2{font-size:20px;margin:38px 0 14px;padding-left:12px;border-left:3px solid var(--accent)}
h3{font-size:17px;margin:30px 0 10px;color:var(--accent)}
h4{font-size:16px;margin:24px 0 8px}
p{margin:0 0 16px;font-size:16px}
.meta{font-size:13px;color:var(--sub);border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:28px}
hr{border:0;border-top:1px solid var(--line);margin:32px 0}
figure{margin:26px 0}
figure img{width:100%;border:1px solid var(--line);border-radius:8px;display:block}
figcaption{font-size:12px;color:var(--sub);text-align:center;margin-top:8px}
@media(max-width:720px){.page{padding:28px 20px}h1{font-size:21px}}
"""

art_html = f"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>这次把《体质测试管理》写进了工作站，直接喂给体育老师用</title>
<style>{ART_CSS}</style></head><body><div class="page">
{md2html(md)}
</div></body></html>"""

open(os.path.join(BASE, "article.html"), "w", encoding="utf-8").write(art_html)
print("article.html", len(art_html))
