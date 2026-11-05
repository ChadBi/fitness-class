import re, os, sys, json
from bs4 import BeautifulSoup
import requests

SRC = r"C:/Users/19786/AppData/Local/Temp/wx_article.html"
OUT = r"E:/Project/体测/ref/article"
IMG = os.path.join(OUT, "images")
os.makedirs(IMG, exist_ok=True)

html = open(SRC, encoding="utf-8", errors="ignore").read()
soup = BeautifulSoup(html, "lxml")

# title
title = ""
t = soup.find(id="activity-name")
if t:
    title = t.get_text(strip=True)
print("TITLE:", title)

content = soup.find(id="js_content")
print("content found:", bool(content))

# author / meta
meta = {}
for k in ["js_author_name", "publish_time"]:
    el = soup.find(id=k)
    if el:
        meta[k] = el.get_text(strip=True)
nick = soup.find(id="js_name")
if nick:
    meta["account"] = nick.get_text(strip=True)
print("META:", meta)

lines = []
img_index = [0]
img_map = []


def handle_img(img):
    src = img.get("data-src") or img.get("src") or ""
    if not src or src.startswith("data:"):
        return None
    img_index[0] += 1
    ext = "png"
    m = re.search(r"wx_fmt=(\w+)", src)
    if m:
        ext = m.group(1)
    else:
        m2 = re.search(r"\.(png|jpg|jpeg|gif|webp)", src)
        if m2:
            ext = m2.group(1)
    name = f"{img_index[0]:02d}.{ext}"
    path = os.path.join(IMG, name)
    try:
        r = requests.get(src, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://mp.weixin.qq.com/"}, timeout=30)
        if r.status_code == 200 and len(r.content) > 500:
            open(path, "wb").write(r.content)
            img_map.append({"file": name, "url": src, "size": len(r.content)})
            print("img ok", name, len(r.content))
            return name
    except Exception as e:
        print("img fail", src, e)
    return None


def walk(node, depth=0):
    from bs4 import NavigableString, Tag
    for child in node.children:
        if isinstance(child, NavigableString):
            txt = str(child).replace("\u200b", "").strip()
            if txt:
                lines.append(("text", txt))
        elif isinstance(child, Tag):
            name = child.name
            if name == "img":
                n = handle_img(child)
                if n:
                    lines.append(("img", n))
            elif name in ("h1", "h2", "h3", "h4", "h5", "h6"):
                txt = child.get_text(" ", strip=True).replace("\u200b", "")
                if txt:
                    lvl = int(name[1])
                    lines.append(("h", (lvl, txt)))
            elif name == "hr":
                lines.append(("hr", None))
            elif name == "br":
                pass
            elif name in ("p", "section", "div", "blockquote", "li", "figure"):
                before = len(lines)
                walk(child, depth + 1)
                if len(lines) > before and name in ("p", "li", "blockquote"):
                    lines.append(("br", None))
            elif name == "table":
                rows = []
                for tr in child.find_all("tr"):
                    cells = [td.get_text(" ", strip=True).replace("\u200b", "") for td in tr.find_all(["td", "th"])]
                    if cells:
                        rows.append(cells)
                if rows:
                    lines.append(("table", rows))
            elif name in ("span", "strong", "em", "b", "a", "code", "font"):
                before = len(lines)
                walk(child, depth + 1)
            else:
                walk(child, depth + 1)


walk(content)

# build markdown
md = []
md.append(f"# {title}\n")
if meta:
    md.append("> 来源：微信公众号 · " + meta.get("account", "") + "  \n> 原文：https://mp.weixin.qq.com/s/i25ApIaQpKbhbB2Ig9NmNQ\n")
buf = []
for kind, val in lines:
    if kind == "text":
        buf.append(val)
    elif kind == "h":
        if buf:
            md.append("".join(buf) + "\n")
            buf = []
        lvl, txt = val
        md.append("#" * min(lvl + 1, 6) + " " + txt + "\n")
    elif kind == "img":
        if buf:
            md.append("".join(buf) + "\n")
            buf = []
        md.append(f"![图{val}](images/{val})\n")
    elif kind == "hr":
        if buf:
            md.append("".join(buf) + "\n")
            buf = []
        md.append("---\n")
    elif kind == "br":
        if buf:
            md.append("".join(buf) + "\n")
            buf = []
    elif kind == "table":
        if buf:
            md.append("".join(buf) + "\n")
            buf = []
        hdr = val[0]
        md.append("| " + " | ".join(hdr) + " |")
        md.append("|" + "|".join(["---"] * len(hdr)) + "|")
        for r in val[1:]:
            r = r + [""] * (len(hdr) - len(r))
            md.append("| " + " | ".join(r[: len(hdr)]) + " |")
        md.append("")
if buf:
    md.append("".join(buf) + "\n")

text = "\n".join(md)
open(os.path.join(OUT, "article.md"), "w", encoding="utf-8").write(text)
json.dump(img_map, open(os.path.join(OUT, "images.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("chars:", len(text), "images:", len(img_map))
