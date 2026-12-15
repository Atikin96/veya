# VEYA reference catalogue (foods, recipes, exercises)

The baseline catalogue used for food search (US-05), meal planning (US-09/US-10), workout scheduling (US-12) and
Dynamic Plan Recovery (US-15–US-19) is loaded by the Flyway migration
`backend/src/main/resources/db/migration/V12__catalogue_usda_and_compendium.sql`. That migration is **generated**
from the versioned fixtures in this directory by `build_catalogue.py`; do not edit it by hand.

| | Before (V10) | After (V10 + V12) |
|---|---|---|
| Foods (`food_item`, source `LOCAL`) | 24, approximate estimates | 141, each traceable to USDA FoodData Central |
| Recipes (`meal`) | 12 | 56 (14 breakfast, 12 lunch, 18 dinner, 9 snack, 3 any slot) |
| Exercises (`exercise`) | 12, MET values from the 2011 compendium | 44, MET values from the 2024 Adult Compendium |

`CATALOGUE.md` lists every food, recipe (with derived nutrition) and exercise.

## Sources and licences

| Data | Source | Licence / terms | How VEYA complies |
|---|---|---|---|
| Food energy and macronutrients | USDA FoodData Central, **SR Legacy** (April 2018), `FoodData_Central_sr_legacy_food_csv_2018-04.zip`, SHA-256 `b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0` | CC0 1.0 (public domain); USDA asks for citation | Credit stored per row (`food_item_source.licence`) and shown in this file; FDC id and NDB number kept per food |
| Exercise MET values | Herrmann SD et al. *2024 Adult Compendium of Physical Activities.* J Sport Health Sci 2024;13(1):6-12. PDF `2024-adult-compendium_1_2024.pdf`, SHA-256 `5319ed1ff07a1e005173b7fa0f9c5c32ae6369d70e788ac8ff99f475b81bffa8` | Free use; MET values must not be altered; cite the paper | MET copied unchanged (a test asserts `exercise.met_value = exercise_source.source_met_value`); citation stored per row |
| Recipes | Composed for VEYA from the foods above | Project data | Nutrition is never typed in: the database derives it from the components |

Open Food Facts products (ODbL) are **not** part of this catalogue. They are cached at runtime as
`food_item.source = 'PROVIDER'` rows, are used only for diary logging, and are never recipe components (see
`docs/backend/README.md`, Open Food Facts).

## Values and transformations

USDA nutrient ids used (per 100 g edible portion): 1008 energy (kcal), 1003 protein, 1004 total fat,
1005 carbohydrate by difference. `extract_usda.py` copies these values **as published** into
`usda_sr_legacy_extract.csv`; a food that lacks any of them stops the extraction. Missing values are never replaced
by zero.

The only transformation is rounding the published value half-up to 0.1 (the precision of `food_item`). The
original value is kept in `food_item_source.source_*` together with the dataset, release, FDC id, NDB number, the
USDA description, the preparation state and the basis (`PER_100G_EDIBLE_PORTION`).

**Raw vs. cooked.** Each food records its preparation state (`RAW`, `COOKED`, `DRY`, `READY_TO_EAT`), and the
VEYA name says it when it matters ("Chicken breast, cooked", "Rolled oats" = dry, "Lentils, cooked"). Recipe grams
always refer to the food in that state (e.g. 150 g of cooked rice, not raw rice), so no yield factor is applied.

**Recipes.** `v_meal_nutrition` computes kcal and macros as `round(Σ per100g × grams / 100, 1)` and the exclusion
tags as the union of the ingredients' codes. `build_catalogue.py` repeats that computation to guard plausibility
per slot; a test recomputes it independently. Vegetarian, fish-free and nut-free recipes exist for every main
slot (tested).

**Exercises.** Only the existing model is used: MET plus required equipment. Durations stay on plan items.
New equipment codes: `TREADMILL`, `ELLIPTICAL_TRAINER`, `BICYCLE`. New ingredient codes: `TURKEY`, `SHELLFISH`,
`CHICKPEA`, `BEANS`, `CORN`, `SESAME`, `MUSHROOM`.

## Why a migration, and what it does to an existing database

Reference data is part of the schema contract (the planner, recovery and tests depend on it), so it is loaded by
Flyway on every fresh database with no network access. Demo users and diaries stay in
`infra/postgres/seed/demo_data.sql`, which is never a migration.

V1–V11 are unchanged. V12 is idempotent (every statement is `ON CONFLICT ... DO NOTHING/UPDATE`):

- the 24 V10 foods keep their ids; their values are replaced by the USDA values (one rename:
  "Milk 2.5%" → "Milk, 2% fat", which has a USDA match);
- the 12 V10 recipes keep their ids and compositions (one recipe gains 30 g granola and is renamed
  "Cottage cheese with peach and granola", because 220 kcal was implausible for breakfast);
- the 12 V10 exercises keep their ids; their MET values become the 2024 values.

History is not rewritten: diary entries and plan items store their own kcal/macros at the time they were created,
so existing records and plan versions keep their values.

The catalogue stays within the recovery candidate bound (≤ 100 meals and ≤ 100 exercises, NFR-02); the build
script refuses more.

## Reproduce

```bash
# 1. (optional, only to re-derive the extract) download and verify the official dataset
curl -LO https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip
sha256sum FoodData_Central_sr_legacy_food_csv_2018-04.zip     # b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0
unzip FoodData_Central_sr_legacy_food_csv_2018-04.zip -d usda
python3 infra/catalogue/extract_usda.py usda/FoodData_Central_sr_legacy_food_csv_2018-04

# 2. generate (or check) the migration and CATALOGUE.md from the committed fixtures - offline
python3 infra/catalogue/build_catalogue.py
python3 infra/catalogue/build_catalogue.py --check          # CI runs this in the contract job
```

To change the catalogue after V12 has been applied anywhere, edit the fixtures and generate a **new** migration
version; Flyway rejects a changed V12 checksum.
