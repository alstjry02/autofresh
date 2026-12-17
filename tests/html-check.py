#!/usr/bin/env python3
"""index.html 구조 점검 — 태그 짝, 중복 id, 잠금 섹션 구조.
사용: python3 tests/html-check.py
"""
import os
import sys
from html.parser import HTMLParser

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
        "meta", "param", "source", "track", "wbr", "path", "circle", "rect", "use"}


class Checker(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.errors = []
        self.ids = {}
        self.dup = []
        self.sections = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids[a["id"]] = self.ids.get(a["id"], 0) + 1
            if self.ids[a["id"]] == 2:
                self.dup.append(a["id"])
        if tag == "section":
            self.sections.append((a.get("id", ""), "data-gate" in a))
        if tag not in VOID:
            self.stack.append((tag, self.getpos()))

    def handle_startendtag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids[a["id"]] = self.ids.get(a["id"], 0) + 1
            if self.ids[a["id"]] == 2:
                self.dup.append(a["id"])

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if not self.stack:
            self.errors.append("닫는 태그만 있음: </%s> line %s" % (tag, self.getpos()[0]))
            return
        if self.stack[-1][0] == tag:
            self.stack.pop()
            return
        # 중간에 열린 태그가 닫히지 않은 경우
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                unmatched = [s[0] for s in self.stack[i + 1:]]
                self.errors.append(
                    "</%s> line %s 앞에 닫히지 않은 태그: %s" % (tag, self.getpos()[0], ", ".join(unmatched))
                )
                del self.stack[i:]
                return
        self.errors.append("짝이 없는 닫는 태그: </%s> line %s" % (tag, self.getpos()[0]))


def main():
    path = os.path.join(ROOT, "index.html")
    html = open(path, encoding="utf-8").read()
    c = Checker()
    c.feed(html)
    c.close()

    ok = True
    if c.errors:
        ok = False
        print("✗ 태그 짝 오류 %d건" % len(c.errors))
        for e in c.errors[:20]:
            print("   -", e)
    else:
        print("✓ 태그 짝 정상")

    if c.stack:
        ok = False
        print("✗ 닫히지 않은 태그:", [s[0] for s in c.stack][:10])
    if c.dup:
        ok = False
        print("✗ 중복 id:", sorted(set(c.dup)))
    else:
        print("✓ 중복 id 없음")

    gated = [s for s in c.sections if s[1]]
    print("✓ 잠금(data-gate) 섹션:", ", ".join(s[0] or "(id없음)" for s in gated))
    if len(gated) < 7:
        ok = False
        print("✗ 잠금 섹션이 7개 미만입니다 (도구 6개 + 발주칸)")

    for name in ["pfPlat", "pfMode", "pfWork", "pfApiPane", "pfHead", "pfBody", "desk"]:
        if name not in c.ids:
            ok = False
            print("✗ 발주칸 요소 없음:", name)

    # 셀러 3대 기능(상품 등록 · 순수익 정산판 · 출고 지각 알람)
    for name in ["listing", "settle", "alarm"]:
        if name not in c.ids:
            ok = False
            print("✗ 새 도구 섹션 없음:", name)
    for name in ["lgPick", "lgName", "lgCost", "lgMargin", "lgQuote", "lgItems", "lgCsvAll", "lgPayload",
                 "stInput", "stKpi", "stByMarket", "stByProduct", "stBody", "stFromDesk", "stFeeCoupang",
                 "alInput", "alBadge", "alBar", "alBody", "alUrgeKakao", "alCutoff"]:
        if name not in c.ids:
            ok = False
            print("✗ 새 도구 요소 없음:", name)

    # 화면에 보이지 않아도 되는 안내용 요소가 비어 있으면 안 되는 곳
    if "navAlarmBadge" not in c.ids:
        ok = False
        print("✗ 상단 지각 배지 없음: navAlarmBadge")

    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
