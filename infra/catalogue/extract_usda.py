#!/usr/bin/env python3
"""Extracts the foods listed in foods.csv from the official USDA FoodData Central SR Legacy CSV export.

Source: https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip
        (SHA-256 b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0, CC0 1.0 / public domain)

    python3 infra/catalogue/extract_usda.py <unzipped FoodData_Central_sr_legacy_food_csv_2018-04 directory>

Writes usda_sr_legacy_extract.csv next to this script: the published description, NDB number and the four values per
100 g edible portion exactly as published (nutrient ids 1008 Energy kcal, 1003 Protein g, 1004 Total lipid (fat) g,
1005 Carbohydrate by difference g). A food without one of the four values is an error - nothing is replaced by zero.
Only needed to refresh the extract; the build (build_catalogue.py) works from the committed extract, offline.
"""
import csv
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
NUTRIENTS = {"1008": "energy_kcal", "1003": "protein_g", "1004": "fat_g", "1005": "carbohydrate_g"}


def main() -> int:
    data = Path(sys.argv[1])
    wanted = {row["fdc_id"] for row in csv.DictReader(open(HERE / "foods.csv", encoding="utf-8"))}
    foods = {r["fdc_id"]: r for r in csv.DictReader(open(data / "food.csv", encoding="utf-8")) if r["fdc_id"] in wanted}
    ndb = {r["fdc_id"]: r["NDB_number"] for r in csv.DictReader(open(data / "sr_legacy_food.csv", encoding="utf-8"))}
    values: dict[str, dict[str, str]] = {i: {} for i in wanted}
    with open(data / "food_nutrient.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["fdc_id"] in wanted and r["nutrient_id"] in NUTRIENTS:
                values[r["fdc_id"]][NUTRIENTS[r["nutrient_id"]]] = r["amount"]
    missing = sorted(i for i in wanted if i not in foods or len(values[i]) < 4)
    if missing:
        print("missing food or nutrient values for fdc_id:", ", ".join(missing), file=sys.stderr)
        return 1
    with open(HERE / "usda_sr_legacy_extract.csv", "w", encoding="utf-8", newline="") as out:
        w = csv.writer(out, lineterminator="\n")
        w.writerow(["fdc_id", "ndb_number", "description", *NUTRIENTS.values()])
        for i in sorted(wanted, key=int):
            w.writerow([i, ndb[i], foods[i]["description"], *(values[i][k] for k in NUTRIENTS.values())])
    print(f"{len(wanted)} foods extracted")
    return 0


if __name__ == "__main__":
    sys.exit(main())
