#!/usr/bin/env python3
"""오토프레시 3사 발주칸 — EUC-KR 업로드 파일 테스트 픽스처 생성기.

assets/orderdesk.js 의 양식을 그대로 읽어(중복 정의 방지) EUC-KR로 인코딩한 CSV를 만듭니다.
사용: python3 tests/make-fixtures.py
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FIX = os.path.join(HERE, "fixtures")
NODE = os.environ.get("NODE_BIN") or "node"

def dump(kind):
    js = (
        "const A=require(%r);"
        "const out={};"
        "['coupang','naver','toss'].forEach(function(p){"
        "  out[p+'|order']=A.csv(A.orderTemplate(p),false);"
        "  out[p+'|product']=A.csv(A.productTemplate(p),false);"
        "});"
        "process.stdout.write(JSON.stringify(out));"
    ) % os.path.join(ROOT, "assets", "orderdesk.js")
    raw = subprocess.check_output([NODE, "-e", js])
    return json.loads(raw.decode("utf-8"))

def main():
    os.makedirs(FIX, exist_ok=True)
    data = dump("all")
    for key, text in data.items():
        platform, mode = key.split("|")
        try:
            raw = text.encode("euc-kr")
        except UnicodeEncodeError as e:
            print("EUC-KR 인코딩 불가:", key, e)
            return 1
        name = "%s-%s-euckr.csv" % (platform, mode)
        with open(os.path.join(FIX, name), "wb") as f:
            f.write(raw)
        print("wrote", name, len(raw), "bytes")
    return 0

if __name__ == "__main__":
    sys.exit(main())
