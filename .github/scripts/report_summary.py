"""Writes a Markdown summary of the test and coverage reports (used in the GitHub Actions job summary).

Usage: python3 .github/scripts/report_summary.py <surefire-reports-dir> [<jacoco.csv>] [--min-tests N]
Exits 1 if no test report is found or fewer than N tests ran (protects against a silently empty test stage).
"""
import csv
import glob
import os
import sys
import xml.etree.ElementTree as ET


def tests(report_dir):
    totals = {"tests": 0, "failures": 0, "errors": 0, "skipped": 0}
    files = glob.glob(os.path.join(report_dir, "TEST-*.xml"))
    for path in files:
        suite = ET.parse(path).getroot()
        for key in totals:
            totals[key] += int(suite.get(key, 0))
    return len(files), totals


def coverage(path):
    rows = list(csv.DictReader(open(path, encoding="utf-8")))

    def total(keep):
        m = {k: sum(int(r[k]) for r in rows if keep(r["PACKAGE"]))
             for k in ("LINE_MISSED", "LINE_COVERED", "BRANCH_MISSED", "BRANCH_COVERED")}
        pct = lambda c, mm: f"{100 * c / (c + mm):.1f} %" if c + mm else "n/a"
        return pct(m["LINE_COVERED"], m["LINE_MISSED"]), pct(m["BRANCH_COVERED"], m["BRANCH_MISSED"])

    business = lambda p: p.endswith(".domain") or p.endswith(".application") or p == "com.veya.planning.api"
    return total(lambda p: True), total(business)


def main(argv):
    min_tests = 1
    if "--min-tests" in argv:
        i = argv.index("--min-tests")
        min_tests = int(argv[i + 1])
        argv = argv[:i] + argv[i + 2:]
    classes, t = tests(argv[0])
    passed = t["tests"] - t["failures"] - t["errors"] - t["skipped"]
    print("### Tests\n\n| Test classes | Tests | Passed | Failures | Errors | Skipped |\n|---|---|---|---|---|---|")
    print(f"| {classes} | {t['tests']} | {passed} | {t['failures']} | {t['errors']} | {t['skipped']} |\n")
    if len(argv) > 1 and os.path.exists(argv[1]):
        (ol, ob), (bl, bb) = coverage(argv[1])
        print("### JaCoCo coverage (gate: overall lines >= 70 %, business logic lines >= 80 % / branches >= 70 %)\n")
        print("| Scope | Line coverage | Branch coverage |\n|---|---|---|")
        print(f"| Overall | {ol} | {ob} |\n| Business logic (domain, application, planning.api) | {bl} | {bb} |\n")
    if t["tests"] < min_tests:
        print(f"**ERROR: only {t['tests']} tests ran (expected at least {min_tests}).**")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
