"""프리미엄 리포트(베타) 생성: POST /api/report.

- 완전 규칙 기반입니다. 외부 API·AI·비밀키를 쓰지 않고, 디스크에도 쓰지 않습니다.
- 계산은 calc.estimate를 그대로 재사용합니다(브랜드마다 한 번씩).
- 코멘트·질문의 숫자는 모두 같은 응답 안의 값에서 그대로 가져옵니다(새 숫자·예측·평균·순위를 만들지 않음).
- 응답에는 내부 경로(seed_path, regions. 등)와 '개발용' 글자를 넣지 않습니다.
"""
import math

from lib import calc
from lib.store import now_iso

STATUS_DEV = calc.STATUS_DEV
PUBLIC_DEV_STATUS = "시험용 가상 값"
PUBLIC_DEV_SOURCE = "시험용 값 · 아직 근거 자료를 연결하지 않았어요"

ENGINE_LABEL = "자동 분석(규칙 기반)"
LEGAL_NOTE = "계약 전 본사·가맹거래사 확인용이에요. 법률 자문이 아니에요."

SENSITIVITY_STEPS = (-40, -20, 0, 20, 40)  # 월 매출 범위 가운데 값 기준 증감(%)
SENSITIVITY_RULE = ("월 매출 범위의 가운데 값을 기준(0%)으로 -40%, -20%, 0%, +20%, +40% 다섯 지점의 월 순수익 범위를 "
                    "계산했어요. 재료비·가맹 비용 비율과 고정비 범위는 그대로 두고 월 매출만 바꿨어요.")
COST_STRUCTURE_METHOD = ("share_pct는 각 항목 금액의 가운데 값이 전체 가운데 값 합에서 차지하는 비율(정수 %, 합이 100이 되게 "
                         "가장 큰 소수부부터 보정)이에요. share_low_pct·share_high_pct는 낮은 값끼리, 높은 값끼리 계산한 참고용 비율이에요.")
PAYBACK_RULE = ("회수 기간(개월) = 개설 비용 합계 ÷ 월 순수익. 낮은 쪽은 개설 비용 낮은 값 ÷ 월 순수익 높은 값, "
                "높은 쪽은 개설 비용 높은 값 ÷ 월 순수익 낮은 값이고, 둘 다 올림해서 정수 개월로 보여 줘요.")

CHECKLIST_COMMON = [
    "본사에서 최신 정보공개서를 받아 가맹점 수 변동, 계약 해지·종료 현황, 가맹점 평균 매출 정보를 읽어 보세요.",
    "정보공개서를 받은 날부터 계약서에 서명하기까지 충분한 검토 기간이 있었는지 확인해 보세요.",
    "가맹금, 교육비, 보증금 등 계약 전에 내는 돈이 계약이 끝나거나 취소될 때 돌려받는 조건인지 확인해 보세요.",
    "합계에 들어 있지 않은 비용(추가 공사, 간판, 철거, 전기·가스 증설, 선택 장비)이 있는지 서면으로 물어보세요.",
    "로열티와 물품 공급 마진(차액가맹금), 광고·판촉비를 내는 방식과 기준을 계약서에서 찾아보세요.",
    "영업 지역 보호 조항과 같은 브랜드의 근처 출점 기준이 있는지 확인해 보세요.",
    "계약 기간, 갱신 조건, 중도 해지 때 위약금 기준을 확인해 보세요.",
    "운영 중인 가맹점주 몇 분을 직접 만나 실제 매출과 비용 이야기를 들어 보세요.",
    "계약서에 서명하기 전에 가맹거래사나 변호사 같은 전문가와 상담해 보세요.",
]


# ---------------- 숫자 도우미 ----------------
def _r(x):
    """소수 둘째 자리까지 반올림. 정수 값이면 int로."""
    if x is None:
        return None
    x = round(x + 0.0, 2)
    return int(x) if float(x).is_integer() else x


def _n(x):
    x = _r(x)
    if isinstance(x, int):
        return format(x, ",")
    return format(x, ",.2f").rstrip("0")


def _span(low, high):
    return _n(low) if _r(low) == _r(high) else "%s~%s" % (_n(low), _n(high))


def _public_status(status):
    return PUBLIC_DEV_STATUS if status == STATUS_DEV else status


def _range_value(rng):
    """(low, high) -> {"value", "range"} (같으면 value, 다르면 range)."""
    if rng is None:
        return {"value": None, "range": None}
    lo, hi = _r(rng[0]), _r(rng[1])
    if lo == hi:
        return {"value": lo, "range": None}
    return {"value": None, "range": {"low": lo, "high": hi}}


# ---------------- 브랜드별 조각 ----------------
def _shares(items):
    """개설비 항목별 비중. share_pct는 가운데 값 기준, 합이 정확히 100(최대 잔여 보정)."""
    mids = [(it["low"] + it["high"]) / 2.0 for it in items]
    lows = [it["low"] for it in items]
    highs = [it["high"] for it in items]
    total = sum(mids)
    n = len(items)
    pct = [0] * n
    if total > 0:
        raw = [m / total * 100 for m in mids]
        pct = [int(math.floor(v + 1e-9)) for v in raw]
        order = sorted(range(n), key=lambda i: (-(raw[i] - pct[i]), i))
        for i in order[:100 - sum(pct)]:
            pct[i] += 1

    def share(vals, i):
        t = sum(vals)
        return int(math.floor(vals[i] / t * 100 + 0.5)) if t > 0 else 0

    return [{"name": it["label"], "low": _r(it["low"]), "high": _r(it["high"]), "share_pct": pct[i],
             "share_low_pct": share(lows, i), "share_high_pct": share(highs, i)} for i, it in enumerate(items)]


def _origin(key, t):
    if t["range"] is None:
        return "자료 없음"
    if t["overridden"]:
        return "내 입력"
    if t["obj"] is not None and t["obj"].get("status") == STATUS_DEV:
        return PUBLIC_DEV_STATUS
    if key in ("f", "F"):
        return "본사 공개"
    if key == "L":
        return "고시 기준"
    return "공개 자료"


ASSUMPTION_ITEMS = (("S", "월 매출", "만 원"), ("R", "월 임대료", "만 원"), ("c", "재료비 비율", "%"),
                    ("f", "가맹 비용 비율", "%"), ("F", "고정 가맹 비용", "만 원"), ("L", "인건비(사장님 포함)", "만 원"))


def _assumptions_used(est, detail):
    taken = detail["taken"]
    out = []
    for key, name, unit in ASSUMPTION_ITEMS:
        t = taken.get(key) or {"range": None, "obj": None, "overridden": False}
        if key == "L":
            rng = (est["labor"]["low"], est["labor"]["high"])
        else:
            rng = t["range"]
        entry = {"item": name, "unit": unit}
        entry.update(_range_value(rng))
        entry["origin"] = _origin(key, t)
        out.append(entry)
    return out


def _sensitivity(est, detail):
    if est["profit"] is None or "sales" not in detail:
        return None
    s_lo, s_hi = detail["sales"]
    base = (s_lo + s_hi) / 2.0
    v_lo, v_hi, k_lo, k_hi = detail["v_lo"], detail["v_hi"], detail["K_lo"], detail["K_hi"]
    points = []
    for step in SENSITIVITY_STEPS:
        sales = int(round(base * (1 + step / 100.0)))
        points.append({"change_pct": step, "sales": sales,
                       "profit": {"low": calc._floor(sales * (1 - v_hi) - k_hi),
                                  "high": calc._ceil(sales * (1 - v_lo) - k_lo)}})
    return points


def _ceil_months(cost, monthly_profit):
    """개월 수는 실제보다 짧게 보이지 않도록 올림(부동소수점 잡음은 소수 9째 자리에서 정리)."""
    return int(math.ceil(round(cost / float(monthly_profit), 9)))


def _payback(needed, profit):
    if needed is None or profit is None:
        return None
    if profit["high"] <= 0:
        return {"low": None, "high": None, "reason": "월 순수익이 모두 손실 구간이라 회수 기간을 정할 수 없어요"}
    low = _ceil_months(needed["low"], profit["high"])
    if profit["low"] <= 0:
        return {"low": low, "high": None, "reason": "손실 구간이 겹쳐 회수 기간을 정할 수 없어요"}
    return {"low": low, "high": _ceil_months(needed["high"], profit["low"]), "reason": None}


def _sources(seed, brand, labor_overridden, dev_used):
    out, seen = [], set()

    def add_id(sid):
        if not sid or sid in seen:
            return
        seen.add(sid)
        rec = next((s for s in seed["sources"] if s.get("id") == sid), None)
        if rec:
            out.append({"name": rec.get("name"), "url": rec.get("url"), "year": rec.get("year"),
                        "status": _public_status(rec.get("status"))})

    op = (brand or {}).get("opening")
    if op:
        add_id(op["total"].get("source_id"))
        for it in op.get("items", []):
            add_id(it.get("source_id"))
        if op.get("monthly_royalty"):
            add_id(op["monthly_royalty"].get("source_id"))
        add_id(op.get("disclosure_source_id"))
    if not labor_overridden:
        add_id(seed["constants"]["min_wage"].get("source_id"))
    if dev_used:
        out.append({"name": PUBLIC_DEV_SOURCE, "url": None, "year": None, "status": PUBLIC_DEV_STATUS})
    return out


def _questions(opening):
    qs = []
    if opening:
        if opening.get("area"):
            qs.append("개설 비용 표의 기준 면적이 '%s'인데, 제가 생각하는 매장 면적에서는 비용이 어떻게 달라지나요?" % opening["area"])
        if opening.get("tax"):
            qs.append("개설 비용 표가 '%s'로 적혀 있는데, 부가세까지 더하면 실제로 내야 하는 총액은 얼마인가요?" % opening["tax"])
        names = [it["label"] for it in opening.get("items", [])][:6]
        if names:
            qs.append("합계에 포함된 항목(%s 등) 말고 따로 드는 비용이 있나요?" % ", ".join(names))
        if opening.get("note"):
            qs.append("'%s'라고 안내돼 있는데, 합계에서 빠진 항목은 각각 얼마가 드나요?" % opening["note"].rstrip("."))
        if any(("보증" in it["label"]) or ("이행" in it["label"]) for it in opening.get("items", [])):
            qs.append("보증금·계약이행금은 계약이 끝나거나 취소될 때 돌려받나요? 돌려받는 조건이 따로 있나요?")
        roy = opening.get("monthly_royalty")
        if roy:
            qs.append("월 로열티 정액(%s만 원, %s) 말고 물품 공급 마진(차액가맹금)이나 광고·판촉비가 따로 있나요?"
                      % (_span(roy["low"], roy["high"]), roy.get("tax") or "부가세 기준 미표기"))
        else:
            qs.append("로열티와 물품 공급 마진(차액가맹금)은 어떤 방식으로, 얼마를 내나요?")
        if opening.get("disclosure"):
            qs.append("정보공개서에 적힌 가맹점 수 변동과 평균 매출 정보를 같이 설명해 주실 수 있나요?")
    else:
        qs.append("개설 비용 항목별 금액과 기준 면적, 부가세 기준을 서면으로 받을 수 있나요?")
        qs.append("로열티와 물품 공급 마진(차액가맹금)은 어떤 방식으로, 얼마를 내나요?")
        qs.append("최신 정보공개서를 받아서 가맹점 수 변동과 평균 매출 정보를 확인해도 될까요?")
    qs.append("계약 기간, 갱신 조건, 중도 해지 때 위약금 기준을 알려 주세요.")
    qs.append("같은 브랜드 매장이 가까이에 생기지 않도록 지켜 주는 영업 지역 조항이 있나요?")
    return qs[:10]


def _comments(brand_name, cap, monthly, cost, opening, goal_gap, payback, missing_user, dev_used):
    cm = []

    def add(cid, tone, text, basis):
        cm.append({"id": cid, "tone": tone, "text": text, "basis": basis})

    need = cap["needed_total"]
    if need is None:
        add("capital", "info", "이 브랜드는 개설 비용 자료가 없어서 필요 자금을 계산하지 못했어요. 본사에 직접 확인해 보세요.",
            ["필요 자금"])
    elif cap["fit"] == "ok":
        rem = cap["remaining_after"]
        add("capital", "good",
            "필요 자금 %s만 원을 모두 쓴 뒤에도 내 자본 %s만 원 중 %s만 원이 남아요. 운영 자금과 예비비로 충분한지 따져 보세요."
            % (_span(need["low"], need["high"]), _n(cap["my"]), _span(rem["low"], rem["high"])),
            ["내 보유 자본", "필요 자금", "남는 자금"])
    elif cap["fit"] == "tight":
        add("capital", "warn",
            "내 자본 %s만 원이 필요 자금 범위 %s만 원 안에 들어 있어요. 필요 자금이 높은 쪽이면 최대 %s만 원이 모자라요."
            % (_n(cap["my"]), _span(need["low"], need["high"]), _n(cap["gap"]["shortfall_high"])),
            ["내 보유 자본", "필요 자금", "부족액"])
    else:
        g = cap["gap"]
        add("capital", "warn",
            "내 자본 %s만 원으로는 필요 자금 %s만 원에 %s만 원이 모자라요. 자본을 늘리거나 다른 브랜드와 비교해 보세요."
            % (_n(cap["my"]), _span(need["low"], need["high"]), _span(g["shortfall_low"], g["shortfall_high"])),
            ["내 보유 자본", "필요 자금", "부족액"])

    profit = monthly["profit"]
    if profit is None:
        names = ", ".join(monthly["missing"])
        franchise = ("가맹 비용 비율", "고정 가맹 비용")
        others = [m for m in monthly["missing"] if m not in franchise]
        tail = []
        if len(others) < len(monthly["missing"]):
            tail.append("본사에 확인한 가맹 비용 비율과 고정비를 입력하면 월 손익을 계산해 보여 드려요.")
        if others:
            tail.append("%s도 직접 넣어야 계산할 수 있어요." % ", ".join(others))
        add("profit", "warn", "월 순수익을 계산하지 못했어요. 자료가 없는 항목은 %s이에요. %s" % (names, " ".join(tail)),
            ["월 순수익", "자료 없는 항목"])
    elif profit["low"] > 0:
        add("profit", "good", "월 순수익이 %s만 원 범위로 나왔어요. 범위 전체가 이익이지만 입력한 가정이 실제와 같은지 확인해 보세요."
            % _span(profit["low"], profit["high"]), ["월 순수익"])
    elif profit["high"] > 0:
        add("profit", "warn", "월 순수익 범위가 %s만 원으로 손실과 이익에 걸쳐 있어요. 월 매출과 비용 수준에 따라 결과가 크게 달라져요."
            % _span(profit["low"], profit["high"]), ["월 순수익"])
    else:
        add("profit", "warn", "월 순수익이 %s만 원으로 범위 전체가 손실이에요. 월 매출과 비용 가정을 다시 확인해 보세요."
            % _span(profit["low"], profit["high"]), ["월 순수익"])

    share = monthly.get("labor_share_of_sales_pct")
    if share is not None:
        add("labor_share", "info", "월 인건비 %s만 원(사장님 몫 포함)은 월 매출의 %s%% 수준이에요."
            % (_span(monthly["labor"]["low"], monthly["labor"]["high"]), _span(share["low"], share["high"])),
            ["월 인건비", "월 매출"])

    if cost is not None and cost["items"]:
        top = max(cost["items"], key=lambda i: (i["share_pct"], -cost["items"].index(i)))
        add("biggest_item", "info", "개설 비용 중 가장 큰 항목은 %s이고 전체의 %s%%예요." % (top["name"], _n(top["share_pct"])),
            ["개설 비용 항목", "비중"])

    if opening and opening.get("monthly_royalty"):
        roy = opening["monthly_royalty"]
        add("royalty_fixed", "info",
            "본사 공개 월 로열티 정액 %s만 원(%s)을 고정 가맹 비용 칸에 참고할 수 있어요. 이 리포트의 월 순수익 계산에는 자동으로 넣지 않아요. 본사 안내와 함께 확인해 보세요."
            % (_span(roy["low"], roy["high"]), roy.get("tax") or "부가세 기준 미표기"), ["월 로열티 정액"])

    if payback is not None:
        if payback["high"] is not None:
            add("payback", "info", "개설 비용을 월 순수익으로 나눈 회수 기간은 %s개월 범위예요. 매출과 비용 가정에 따라 크게 달라져요."
                % _span(payback["low"], payback["high"]), ["회수 기간"])
        elif payback["low"] is not None:
            add("payback", "warn", "손실 구간이 겹쳐서 회수 기간의 높은 쪽은 정할 수 없어요. 가장 빠른 경우만 %s개월이에요."
                % _n(payback["low"]), ["회수 기간"])
        else:
            add("payback", "warn", "월 순수익이 모두 손실 구간이라 회수 기간을 정할 수 없어요.", ["회수 기간"])

    if goal_gap is not None:
        t = goal_gap["target"]
        if goal_gap["gap_high"] <= 0:
            add("goal", "good", "목표 월 순수익 %s만 원을 월 순수익 범위 전체가 넘어요." % _n(t), ["목표 월 순수익", "월 순수익"])
        elif goal_gap["gap_low"] <= 0:
            add("goal", "info", "목표 월 순수익 %s만 원이 월 순수익 범위 안에 들어 있어요. 높은 쪽에서만 달성돼요." % _n(t),
                ["목표 월 순수익", "월 순수익"])
        else:
            add("goal", "warn", "목표 월 순수익 %s만 원에 %s만 원이 모자라요."
                % (_n(t), _span(goal_gap["gap_low"], goal_gap["gap_high"])), ["목표 월 순수익", "월 순수익"])

    if missing_user:
        if monthly["profit"] is None:
            add("inputs_user", "info", "직접 입력한 값(%s)은 반영했지만, 다른 항목의 자료가 없어서 월 순수익은 계산하지 못했어요."
                % ", ".join(missing_user), missing_user)
        else:
            add("inputs_user", "info", "직접 입력한 값(%s)으로 계산한 결과예요." % ", ".join(missing_user), missing_user)
    if dev_used:
        add("dev_values", "warn", "월 매출·임대료 등 일부 값은 시험용 가상 값이에요. 실제 창업 판단에는 쓰지 마세요.", ["시험용 가상 값"])
    if opening and opening.get("area"):
        add("opening_basis", "info", "개설 비용은 '%s' 기준이고 '%s'이에요." % (opening["area"], opening.get("tax") or "부가세 기준 미표기"),
            ["기준 면적", "부가세 기준"])
    return cm


# ---------------- 메인 ----------------
def _brand_report(seed, brand_id, inp):
    detail = {}
    est = calc.estimate(seed, {"region": inp["region"], "district": inp.get("district"), "staff": inp["staff"],
                               "brand_id": brand_id, "capital": inp["capital"],
                               "overrides": inp["assumptions"]}, detail)
    brand = detail["brand"]
    opening = est["opening_cost"]
    startup = est["startup_cost"]
    src = opening["total"] if opening else startup
    needed = {"low": _r(src["low"]), "high": _r(src["high"])} if src else None

    capital_info = {"my": inp["capital"], "fit": est["fit"], "gap": None, "needed_total": needed,
                    "remaining_after": None}
    if est["gap"]:
        capital_info["gap"] = dict((k, _r(v)) for k, v in est["gap"].items())
    if needed:
        capital_info["remaining_after"] = {"low": _r(inp["capital"] - needed["high"]),
                                           "high": _r(inp["capital"] - needed["low"])}

    cost = None
    if opening and opening["items"]:
        cost = {"items": _shares(opening["items"]), "method": COST_STRUCTURE_METHOD}

    profit = {"low": est["profit"]["low"], "high": est["profit"]["high"]} if est["profit"] else None
    breakeven = None
    if est["breakeven"]:
        be = est["breakeven"]
        breakeven = {"low": be["low"], "high": be["high"], "reason": be["reason"]}
    labor = {"low": est["labor"]["low"], "high": est["labor"]["high"]}
    used = _assumptions_used(est, detail)
    sens = _sensitivity(est, detail)
    share = None
    if sens is not None and detail["sales"][0] > 0:
        share = {"low": calc._floor(labor["low"] / float(detail["sales"][1]) * 100),
                 "high": calc._ceil(labor["high"] / float(detail["sales"][0]) * 100)}
    payback = _payback(needed, profit)

    goal_gap = None
    if inp.get("goal") and profit is not None:
        t = inp["goal"]["monthly_profit"]
        goal_gap = {"target": t, "gap_low": _r(t - profit["high"]), "gap_high": _r(t - profit["low"])}

    reason = None
    if est["status"] == "insufficient":
        reason = "월 손익 계산에 필요한 자료가 부족해서 계산하지 않았어요."
    monthly = {"status": est["status"], "reason": reason, "profit": profit, "breakeven": breakeven, "labor": labor,
               "labor_share_of_sales_pct": share, "missing": list(est["missing"]), "assumptions_used": used,
               "sensitivity": sens, "sensitivity_rule": SENSITIVITY_RULE if sens else None,
               "payback_months": payback, "payback_rule": PAYBACK_RULE if payback else None, "goal_gap": goal_gap}

    labor_overridden = "wage_per_staff" in inp["assumptions"]
    dev_used = any(u["origin"] == PUBLIC_DEV_STATUS for u in used) or (opening is None and needed is not None)
    user_items = [u["item"] for u in used if u["origin"] == "내 입력"]
    return {
        "id": brand["id"], "name": brand["name"], "industry": brand.get("industry"),
        "logo_hint": dict(brand["logo_hint"]),
        "opening_cost": opening,
        "capital": capital_info,
        "cost_structure": cost,
        "monthly": monthly,
        "comments": _comments(brand["name"], capital_info, monthly, cost, opening, goal_gap, payback, user_items, dev_used),
        "questions_for_hq": _questions(opening),
        "sources": _sources(seed, brand, labor_overridden, dev_used),
    }, est, dev_used


def build_report(seed, inp):
    """inp: validate_report를 통과한 입력."""
    brands, ests, any_dev = [], [], False
    for bid in inp["brand_ids"]:
        card, est, dev = _brand_report(seed, bid, inp)
        brands.append(card)
        ests.append(est)
        any_dev = any_dev or dev
    geo = ests[0]["geo"]

    counts = {"ok": 0, "tight": 0, "short": 0, "unknown": 0}
    for b in brands:
        counts[b["capital"]["fit"] or "unknown"] += 1
    n = len(brands)
    if counts["ok"]:
        headline = "보유 자본 %s만 원으로 비교한 %d개 브랜드 중 %d개는 필요 자금이 내 자본 안에 들어와요." % (
            _n(inp["capital"]), n, counts["ok"])
    else:
        headline = "보유 자본 %s만 원으로 비교한 %d개 브랜드 중 필요 자금이 내 자본 안에 모두 들어오는 곳은 없어요." % (
            _n(inp["capital"]), n)

    def pair(b, section):
        v = b["monthly"].get(section)
        return None if v is None or v.get("low") is None and v.get("high") is None else \
            {"brand_id": b["id"], "low": v["low"], "high": v["high"]}

    compare = {
        "opening_total": [{"brand_id": b["id"], "low": (b["capital"]["needed_total"] or {}).get("low"),
                           "high": (b["capital"]["needed_total"] or {}).get("high")} for b in brands],
        "profit": [pair(b, "profit") for b in brands],
        "payback": [pair(b, "payback_months") for b in brands],
        "notes": [],
    }
    if n > 1:
        openings = [b["opening_cost"] for b in brands if b["opening_cost"]]
        if len(set(o.get("tax") for o in openings)) > 1:
            compare["notes"].append("브랜드마다 개설 비용의 부가세 기준이 달라요(별도·포함·미표기). 합계를 단순 비교하기 전에 기준을 맞춰 보세요.")
        if len(set(o.get("area") for o in openings)) > 1:
            compare["notes"].append("브랜드마다 개설 비용의 기준 면적이 달라요. 같은 면적으로 맞춘 비교가 아니에요.")
        if any(x is None for x in compare["profit"]):
            compare["notes"].append("월 순수익 자료가 부족한 브랜드는 비교 그래프에서 비워 뒀어요(0이 아니라 자료 없음이에요).")
        if any(b["opening_cost"] is None and b["capital"]["needed_total"] for b in brands):
            compare["notes"].append("일부 브랜드는 본사 공개 개설 비용이 아니라 시험용 추정치로 필요 자금을 계산했어요.")

    notices = ["베타 버전이에요. 결제 없이 시험으로 만들어 본 리포트예요.",
               "외부 AI를 쓰지 않고 정해진 규칙으로 계산하고 문장을 만들었어요.", LEGAL_NOTE]
    if any_dev:
        notices.append(seed["meta"].get("dev_notice") or "시험용 가상 데이터가 일부 쓰였어요. 실제 창업 판단에 쓰지 마세요.")
    if geo.get("note"):
        notices.append(geo["note"])

    explain = [
        {"topic": "필요 자금", "text": "본사가 공개한 개설 비용 항목을 더한 합계예요. 합계에 들어 있지 않은 공사·장비는 따로 들 수 있어요. 값이 하나로 적힌 항목은 범위 없이 그 금액이에요."},
        {"topic": "월 순수익", "text": "월 순수익 = 월 매출 × (1 − 재료비 비율 − 가맹 비용 비율) − (월 임대료 + 인건비 + 고정 가맹 비용)이에요. 낮은 값은 가장 나쁜 조건끼리, 높은 값은 가장 좋은 조건끼리 묶어서 범위가 넓어요. 세전·감가상각 전 금액이에요."},
        {"topic": "인건비", "text": "일하는 사람 수(사장님 포함) × 최저임금 월 환산액을 하한으로 하고, 상한은 하한에 시뮬레이션 계수를 곱해요. 사장님 본인 몫도 최저임금 기준으로 넣었고 실제로 가져가는 돈과는 다를 수 있어요. 사업주 부담 4대보험·퇴직금은 빠져 있어요."},
        {"topic": "자료가 없을 때", "text": "자료가 없는 항목이 있으면 0으로 채우지 않고 월 순수익을 계산하지 않아요. 내가 직접 넣을 수 있는 값은 입력하면 그 값으로 계산해요."},
        {"topic": "가맹 비용 직접 입력", "text": "본사에서 안내받은 가맹 비용 비율(%, 로열티·차액가맹금 등 월 매출 대비 합계)과 월 고정 가맹 비용(만 원)을 둘 다 입력하면 그 값으로 월 손익을 계산해요. 하나만 입력하면 나머지는 자료 없음으로 남고, 0을 직접 입력했을 때만 0으로 계산해요."},
        {"topic": "손익분기점", "text": "손해도 이익도 없는 월 매출이에요. 비용 비율이 너무 높으면 매출이 늘어도 비용을 넘지 못해 계산하지 않아요."},
        {"topic": "회수 기간", "text": PAYBACK_RULE + " 월 순수익이 손실 구간에 걸치면 높은 쪽은 정하지 않아요."},
        {"topic": "민감도", "text": SENSITIVITY_RULE},
        {"topic": "개설 비용 비중", "text": COST_STRUCTURE_METHOD},
        {"topic": "값의 출처", "text": "'내 입력'은 내가 넣은 값, '본사 공개'는 본사 공개 자료, '고시 기준'은 최저임금, '시험용 가상 값'은 아직 근거 자료를 연결하지 않은 임시 값이에요. 시험용 가상 값이 쓰인 결과는 실제 판단에 쓰지 마세요."},
    ]
    disclaimers = [LEGAL_NOTE, "추정 범위이며 실제 결과는 달라질 수 있어요.",
                   "포함하지 않은 비용: " + ", ".join(seed.get("excluded_costs", [])) + ".",
                   "투자나 계약을 권유하는 내용이 아니에요."]

    inp_echo = {
        "capital": inp["capital"], "staff": inp["staff"], "brand_ids": list(inp["brand_ids"]),
        "region": {"code": geo["region_code"], "label": geo["region_label"]},
        "district": {"code": geo["district_code"], "label": geo["district_label"]},
        "assumptions": dict(inp["assumptions"]),
        "goal": inp.get("goal"),
        "geo": geo,
    }
    return {
        "meta": {"beta": True, "generated_at": now_iso(), "is_dev_data": any_dev,
                 "data_notice": (seed["meta"].get("dev_notice") if any_dev else None),
                 "engine": "rules", "engine_label": ENGINE_LABEL, "notices": notices},
        "input": inp_echo,
        "summary": {"headline": headline, "brand_count": n, "counts": counts,
                    "within_capital": [b["id"] for b in brands if b["capital"]["fit"] == "ok"]},
        "brands": brands,
        "compare": compare,
        "checklist_common": list(CHECKLIST_COMMON),
        "explain": explain,
        "disclaimers": disclaimers,
    }
