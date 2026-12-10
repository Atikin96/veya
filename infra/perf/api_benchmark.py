#!/usr/bin/env python3
"""Fixed-dataset API benchmark for NFR-01 (CRUD/summary p95 <= 500 ms) and NFR-02 (recovery proposal generation
p95 <= 2 s with up to 100 meal and 100 exercise candidates).

Runs against a local, disposable VEYA stack (never production): it registers its own random account, builds the
UC-01 day (lunch +250 kcal, run skipped, 40 minutes left, no equipment, fish unavailable), then times sequential
requests on the loopback interface, so the result is the server response time without network latency.
Use 127.0.0.1, not localhost: on Windows the IPv6-first lookup of localhost adds ~2 s to every urllib request.
Use infra/perf/benchmark_catalogue.sql first to enlarge the catalogue beyond the 100-candidate bound.

    python3 infra/perf/api_benchmark.py --api http://127.0.0.1:8080 --iterations 200 --json perf.json

Exits with 1 when a p95 exceeds its NFR limit. Only the Python standard library is used.
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

DATE = "2026-11-16"  # fixed past day: results do not depend on the time of the run


class Api:
    def __init__(self, base: str):
        self.base = base.rstrip("/") + "/api/v1"
        self.token: str | None = None

    def call(self, method: str, path: str, body=None, expected: int | None = None):
        data = json.dumps(body).encode() if body is not None else None
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        started = time.perf_counter()
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                status, raw = response.status, response.read()
        except urllib.error.HTTPError as error:
            status, raw = error.code, error.read()
        elapsed_ms = (time.perf_counter() - started) * 1000
        if expected is not None and status != expected:
            raise SystemExit(f"{method} {path}: expected {expected}, got {status}: {raw[:300]!r}")
        return status, (json.loads(raw) if raw else None), elapsed_ms


def percentile(values: list[float], p: float) -> float:
    ordered = sorted(values)
    k = max(0, min(len(ordered) - 1, round(p / 100 * len(ordered) + 0.5) - 1))  # nearest-rank
    return ordered[k]


def stats(values: list[float]) -> dict:
    return {
        "n": len(values),
        "min_ms": round(min(values), 1),
        "median_ms": round(statistics.median(values), 1),
        "p95_ms": round(percentile(values, 95), 1),
        "max_ms": round(max(values), 1),
    }


def setup(api: Api) -> tuple[dict, dict]:
    email = f"bench-{secrets.token_hex(6)}@example.com"
    password = "Bench-" + secrets.token_hex(8) + "9"
    documents = api.call("GET", "/consent-documents", expected=200)[1]
    api.call("POST", "/auth/register", {
        "email": email, "password": password, "adultConfirmed": True,
        "consentDocumentIds": [d["consentDocumentId"] for d in documents],
    }, expected=201)
    api.token = api.call("POST", "/auth/login", {"email": email, "password": password}, expected=200)[1]["accessToken"]
    api.call("PUT", "/me/profile", {
        "goal": "MAINTAIN_WEIGHT", "energyTargetKcal": 1900, "proteinTargetG": 100, "fatTargetG": 65,
        "carbsTargetG": 230, "foodExclusions": [],
    }, expected=200)
    def find(kind: str, key: str, name: str) -> int:
        found = api.call("GET", f"/{kind}?limit=100&q={urllib.parse.quote(name)}", expected=200)[1]
        return next(x[key] for x in found if x["name"] == name)

    meals = {n: find("meals", "mealId", n) for n in ("Oatmeal with banana", "Chicken rice bowl", "Salmon with potatoes")}
    exercises = {"Running, 10 km/h": find("exercises", "exerciseId", "Running, 10 km/h")}
    visible = {"meals": len(api.call("GET", "/meals?limit=100", expected=200)[1]),
               "exercises": len(api.call("GET", "/exercises?limit=100", expected=200)[1])}
    plan = api.call("POST", "/plans", {"date": DATE, "items": [
        {"itemType": "MEAL", "mealSlot": "BREAKFAST", "plannedTime": "08:00", "mealId": meals["Oatmeal with banana"]},
        {"itemType": "MEAL", "mealSlot": "LUNCH", "plannedTime": "13:00", "mealId": meals["Chicken rice bowl"]},
        {"itemType": "MEAL", "mealSlot": "DINNER", "plannedTime": "19:30", "mealId": meals["Salmon with potatoes"]},
        {"itemType": "WORKOUT", "plannedTime": "18:00", "exerciseId": exercises["Running, 10 km/h"], "durationMin": 30},
    ]}, expected=201)[1]
    lunch = next(i for i in plan["items"] if i["mealSlot"] == "LUNCH")
    run = next(i for i in plan["items"] if i["itemType"] == "WORKOUT")
    api.call("POST", "/food-entries", {
        "date": DATE, "mealSlot": "LUNCH", "inputSource": "MANUAL", "foodName": "Office pizza", "portionG": 300,
        "kcal": round(lunch["plannedKcal"] + 250, 1), "proteinG": 32, "fatG": 38, "carbsG": 110,
        "planItemKey": lunch["itemKey"],
    }, expected=201)
    api.call("POST", f"/plans/{plan['planId']}/items/{lunch['itemKey']}/status", {"status": "COMPLETED"},
             expected=200)
    api.call("POST", "/activity-entries", {
        "date": DATE, "exerciseId": exercises["Running, 10 km/h"], "status": "SKIPPED", "durationMin": None,
        "planItemKey": run["itemKey"],
    }, expected=201)
    api.call("PUT", f"/constraints/{DATE}", {
        "availableTimeMin": 40, "availableEquipment": [], "availableIngredients": [], "excludedIngredients": ["FISH"],
    }, expected=200)
    return plan, visible


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--api", default="http://127.0.0.1:8080")
    parser.add_argument("--iterations", type=int, default=200)
    parser.add_argument("--warmup", type=int, default=20)
    parser.add_argument("--json", help="write the results to this file")
    parser.add_argument("--keep-account", action="store_true", help="do not delete the benchmark account")
    args = parser.parse_args()
    if any(host in args.api for host in ("duckdns", "veya.example")):
        raise SystemExit("refusing to benchmark a public environment")

    api = Api(args.api)
    plan, visible = setup(api)
    proposals = f"/plans/{plan['planId']}/recovery-proposals"
    for _ in range(args.warmup):
        api.call("POST", proposals, {"baseVersion": 1}, expected=201)

    timings: dict[str, list[float]] = {name: [] for name in (
        "POST recovery-proposals (NFR-02)", "GET days/{date}/summary", "GET plans/{planId}",
        "GET food-entries?date", "POST food-entries", "PATCH food-entries/{id}", "DELETE food-entries/{id}")}
    changes = set()
    for _ in range(args.iterations):
        _, proposal, ms = api.call("POST", proposals, {"baseVersion": 1}, expected=201)
        timings["POST recovery-proposals (NFR-02)"].append(ms)
        changes.add(json.dumps([(c["changeType"], c.get("targetItemKey")) for c in proposal["changes"]]))
        timings["GET days/{date}/summary"].append(api.call("GET", f"/days/{DATE}/summary", expected=200)[2])
        timings["GET plans/{planId}"].append(api.call("GET", f"/plans/{plan['planId']}", expected=200)[2])
        timings["GET food-entries?date"].append(api.call("GET", f"/food-entries?date={DATE}", expected=200)[2])
        _, entry, ms = api.call("POST", "/food-entries", {
            "date": DATE, "mealSlot": "SNACK", "inputSource": "MANUAL", "foodName": "Benchmark apple",
            "portionG": 150, "kcal": 78, "proteinG": 0.4, "fatG": 0.3, "carbsG": 21}, expected=201)
        timings["POST food-entries"].append(ms)
        timings["PATCH food-entries/{id}"].append(
            api.call("PATCH", f"/food-entries/{entry['entry']['entryId']}", {"portionG": 120}, expected=200)[2])
        timings["DELETE food-entries/{id}"].append(
            api.call("DELETE", f"/food-entries/{entry['entry']['entryId']}", expected=204)[2])

    results = {name: stats(values) for name, values in timings.items()}
    recovery = results["POST recovery-proposals (NFR-02)"]
    crud_p95 = max(v["p95_ms"] for k, v in results.items() if "NFR-02" not in k)
    report = {
        "api": args.api,
        "dataset": {"date": DATE, "scenario": "UC-01", "catalogueListedToClient (limit 100)": visible},
        "deterministic": len(changes) == 1,
        "results": results,
        "nfr02": {"limit_ms": 2000, "p95_ms": recovery["p95_ms"], "passed": recovery["p95_ms"] <= 2000},
        "nfr01": {"limit_ms": 500, "worst_p95_ms": crud_p95, "passed": crud_p95 <= 500},
    }
    if not args.keep_account:
        api.call("DELETE", "/me?confirm=true", expected=204)

    lines = ["### API benchmark (fixed dataset, loopback, sequential)", "",
             f"Iterations: {args.iterations} (+{args.warmup} warm-up); identical proposal every run: "
             f"{report['deterministic']}", "",
             "| Request | n | median ms | p95 ms | max ms |", "|---|---|---|---|---|"]
    lines += [f"| {k} | {v['n']} | {v['median_ms']} | {v['p95_ms']} | {v['max_ms']} |" for k, v in results.items()]
    lines += ["", f"NFR-02 recovery p95 {recovery['p95_ms']} ms (limit 2000 ms): "
                  f"{'PASS' if report['nfr02']['passed'] else 'FAIL'}",
              f"NFR-01 worst CRUD/summary p95 {crud_p95} ms (limit 500 ms): "
              f"{'PASS' if report['nfr01']['passed'] else 'FAIL'}"]
    text = "\n".join(lines)
    print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            summary.write(text + "\n")
    if args.json:
        with open(args.json, "w", encoding="utf-8") as out:
            json.dump(report, out, indent=2)
    return 0 if report["nfr02"]["passed"] and report["nfr01"]["passed"] and report["deterministic"] else 1


if __name__ == "__main__":
    sys.exit(main())
