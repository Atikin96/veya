#!/usr/bin/env python3
"""Builds the VEYA baseline catalogue migration from the versioned fixtures in this directory (offline, deterministic).

Inputs (all committed):
  foods.csv                     VEYA food name, USDA FDC id, preparation state, exclusion ingredient codes
  usda_sr_legacy_extract.csv    published USDA values per 100 g edible portion (see extract_usda.py)
  meals.csv                     recipes: slot, preparation time, components in grams of the named food's state
  exercises.csv                 VEYA exercise name, 2024 Adult Compendium activity code, required equipment
  compendium_2024_extract.csv   the compendium rows used (code, heading, MET, description), copied verbatim

Outputs:
  backend/src/main/resources/db/migration/V12__catalogue_usda_and_compendium.sql
  infra/catalogue/CATALOGUE.md  (human-readable catalogue with the derived meal nutrition)

    python3 infra/catalogue/build_catalogue.py           # write both files
    python3 infra/catalogue/build_catalogue.py --check   # fail if they are not up to date (CI)

Rules (validated here; violations stop the build):
  * every food has all four published values; nothing is replaced by zero; stored values are the published values
    rounded half-up to 0.1 (the precision of food_item), and must fit the food_item constraints;
  * a recipe uses each food at most once, grams in (0, 3000], and only foods of this catalogue; its nutrition is
    never stored - the database derives it from the components (view v_meal_nutrition), exactly as computed below;
  * MET values are the compendium's values, unchanged.
Once V12 is applied anywhere it must never change (Flyway). Later catalogue changes need a new migration version.
"""
from __future__ import annotations

import csv
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
MIGRATION = ROOT / "backend/src/main/resources/db/migration/V12__catalogue_usda_and_compendium.sql"
REPORT = HERE / "CATALOGUE.md"

USDA_RELEASE = "2018-04"
USDA_LICENCE = "CC0 1.0 Universal (public domain); U.S. Department of Agriculture, Agricultural Research Service, FoodData Central"
USDA_TRANSFORMATION = "Published value per 100 g edible portion rounded half-up to 0.1"
COMPENDIUM_CITATION = ("Herrmann SD, Willis EA, Ainsworth BE, et al. 2024 Adult Compendium of Physical Activities. "
                       "J Sport Health Sci. 2024;13(1):6-12. https://pacompendium.com")

# V10 created these rows under another name; V12 renames them to match their source (history keeps copied names).
RENAMES = {"Milk, 2% fat": "Milk 2.5%"}

# Exclusion vocabulary (ingredient codes) and equipment added by V12; V10 codes stay unchanged.
NEW_INGREDIENTS = {
    "TURKEY": "Turkey",
    "SHELLFISH": "Shellfish / crustaceans",
    "CHICKPEA": "Chickpeas",
    "BEANS": "Beans (kidney, black, white)",
    "CORN": "Corn",
    "SESAME": "Sesame",
    "MUSHROOM": "Mushrooms",
}
V10_INGREDIENTS = {"OAT", "GLUTEN", "WHEAT", "BANANA", "APPLE", "MILK", "EGG", "CHICKEN", "BEEF", "PORK", "FISH", "RICE",
                   "BUCKWHEAT", "POTATO", "BROCCOLI", "VEGETABLES", "TOMATO", "LENTIL", "SOY", "PEANUT", "TREE_NUT"}
NEW_EQUIPMENT = {"TREADMILL": "Treadmill", "ELLIPTICAL_TRAINER": "Elliptical trainer", "BICYCLE": "Bicycle"}
V10_EQUIPMENT = {"DUMBBELLS", "KETTLEBELL", "RESISTANCE_BAND", "YOGA_MAT", "STATIONARY_BIKE", "JUMP_ROPE",
                 "ROWING_MACHINE", "POOL"}
SLOTS = {"BREAKFAST", "LUNCH", "DINNER", "SNACK"}
STATES = {"RAW", "COOKED", "DRY", "READY_TO_EAT"}
TENTH = Decimal("0.1")
# Plausible energy of one serving per slot - outside it the build fails (catches gram typos).
SERVING_KCAL = {"BREAKFAST": (250, 750), "LUNCH": (350, 950), "DINNER": (350, 950), "SNACK": (80, 450), None: (250, 950)}


class BuildError(Exception):
    pass


def r1(value: Decimal) -> Decimal:
    return value.quantize(TENTH, rounding=ROUND_HALF_UP)


def read(name: str) -> list[dict[str, str]]:
    with open(HERE / name, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def q(text: str) -> str:
    return "'" + text.replace("'", "''") + "'"


def load():
    usda = {r["fdc_id"]: r for r in read("usda_sr_legacy_extract.csv")}
    foods = []
    seen_names, seen_ids = set(), set()
    for row in read("foods.csv"):
        name, fdc = row["name"].strip(), row["fdc_id"].strip()
        if name.lower() in seen_names or fdc in seen_ids:
            raise BuildError(f"duplicate food name or FDC id: {name} / {fdc}")
        seen_names.add(name.lower())
        seen_ids.add(fdc)
        if fdc not in usda:
            raise BuildError(f"{name}: FDC id {fdc} is not in the USDA extract")
        if row["state"] not in STATES:
            raise BuildError(f"{name}: unknown state {row['state']}")
        src = usda[fdc]
        original = {k: Decimal(src[k]) for k in ("energy_kcal", "protein_g", "fat_g", "carbohydrate_g")}
        stored = {k: r1(v) for k, v in original.items()}
        if not (0 <= stored["energy_kcal"] <= 900) or any(not (0 <= stored[k] <= 100)
                                                           for k in ("protein_g", "fat_g", "carbohydrate_g")):
            raise BuildError(f"{name}: values out of the food_item ranges")
        if stored["protein_g"] + stored["fat_g"] + stored["carbohydrate_g"] > 100:
            raise BuildError(f"{name}: macros exceed 100 g per 100 g")
        codes = [c for c in row["ingredients"].split(";") if c]
        unknown = set(codes) - V10_INGREDIENTS - NEW_INGREDIENTS.keys()
        if unknown:
            raise BuildError(f"{name}: unknown ingredient codes {unknown}")
        foods.append({"name": name, "fdc": fdc, "ndb": src["ndb_number"], "description": src["description"],
                      "state": row["state"], "codes": codes, "original": original, "stored": stored})
    by_name = {f["name"]: f for f in foods}

    meals = []
    for row in read("meals.csv"):
        name = row["name"].strip()
        slot = row["slot"].strip() or None
        if slot is not None and slot not in SLOTS:
            raise BuildError(f"{name}: unknown slot {slot}")
        prep = int(row["prep_time_min"])
        if not 0 <= prep <= 600:
            raise BuildError(f"{name}: preparation time out of range")
        components = []
        for part in row["components"].split("|"):
            food, grams = part.rsplit("=", 1)
            food = food.strip()
            if food not in by_name:
                raise BuildError(f"{name}: unknown food {food}")
            g = Decimal(grams)
            if not Decimal(0) < g <= 3000:
                raise BuildError(f"{name}: {food} grams out of range")
            if any(c[0] == food for c in components):
                raise BuildError(f"{name}: {food} listed twice")
            components.append((food, g))
        # Same arithmetic as view v_meal_nutrition: sum(stored per-100 g value * grams / 100), rounded to 0.1.
        totals = {k: r1(sum(by_name[f]["stored"][k] * g / 100 for f, g in components))
                  for k in ("energy_kcal", "protein_g", "fat_g", "carbohydrate_g")}
        low, high = SERVING_KCAL[slot]
        if not low <= totals["energy_kcal"] <= high:
            raise BuildError(f"{name}: {totals['energy_kcal']} kcal is implausible for one {slot or 'any-slot'} serving")
        codes = sorted({c for f, _ in components for c in by_name[f]["codes"]})
        meals.append({"name": name, "slot": slot, "prep": prep, "components": components, "totals": totals,
                      "grams": sum(g for _, g in components), "codes": codes})
    if len({m["name"].lower() for m in meals}) != len(meals):
        raise BuildError("duplicate meal names")

    compendium = {r["activity_code"]: r for r in read("compendium_2024_extract.csv")}
    exercises = []
    for row in read("exercises.csv"):
        code = row["compendium_code"].strip()
        if code not in compendium:
            raise BuildError(f"{row['name']}: compendium code {code} is not in the extract")
        met = Decimal(compendium[code]["met_value"])
        if not Decimal("1.0") <= met <= Decimal("25.0"):
            raise BuildError(f"{row['name']}: MET {met} out of range")
        equipment = [e for e in row["equipment"].split(";") if e]
        unknown = set(equipment) - V10_EQUIPMENT - NEW_EQUIPMENT.keys()
        if unknown:
            raise BuildError(f"{row['name']}: unknown equipment {unknown}")
        exercises.append({"name": row["name"].strip(), "code": code, "met": met, "equipment": equipment,
                          "heading": compendium[code]["major_heading"],
                          "description": compendium[code]["description"]})
    if len({e["name"].lower() for e in exercises}) != len(exercises):
        raise BuildError("duplicate exercise names")
    if len(meals) > 100 or len(exercises) > 100:
        raise BuildError("the planners read at most 100 meals and 100 exercises (NFR-02 candidate bound)")
    return foods, meals, exercises


def values(rows: list[str], indent: str = "    ") -> str:
    return (",\n").join(indent + r for r in rows)


def migration(foods, meals, exercises) -> str:
    out = [f"""-- V12: realistic baseline catalogue with documented provenance. GENERATED by infra/catalogue/build_catalogue.py from the
-- versioned fixtures in infra/catalogue/ - do not edit by hand; never change this file once applied (Flyway).
--
-- Foods: {len(foods)} items with per-100 g values from USDA FoodData Central, SR Legacy (release {USDA_RELEASE}, CC0 1.0 / public
--   domain), nutrients 1008 (Energy, kcal), 1003 (Protein), 1004 (Total lipid), 1005 (Carbohydrate, by difference),
--   rounded half-up to 0.1. The original values, FDC id, description and preparation state are kept in
--   food_item_source. The 24 V10 items are updated in place to their USDA values (one renamed to match its source);
--   recorded diary entries and plan versions are not affected (they store their own copies of names and values).
-- Meals: {len(meals)} recipes (one serving each) built only from these foods, in grams of the food's stated state (cooked
--   weight for cooked items, dry weight for oats and seeds). Meal nutrition is never stored: v_meal_nutrition derives
--   it from the components, so it cannot contradict the ingredient values. Exclusion codes come from the foods.
-- Exercises: {len(exercises)} activities with MET values copied unchanged from the 2024 Adult Compendium of Physical
--   Activities (exercise_source keeps the activity code and description). Durations stay on plan items.
-- Idempotent statements (ON CONFLICT): applying the same data again cannot create duplicates.
-- Values are estimates for planning, not medical advice (LEG-6).

-- Vocabularies -------------------------------------------------------------------------------------------------------
INSERT INTO ingredient (code, name) VALUES
{values([f"({q(c)}, {q(n)})" for c, n in NEW_INGREDIENTS.items()])}
ON CONFLICT (code) DO NOTHING;

INSERT INTO equipment (code, name) VALUES
{values([f"({q(c)}, {q(n)})" for c, n in NEW_EQUIPMENT.items()])}
ON CONFLICT (code) DO NOTHING;

-- Provenance tables --------------------------------------------------------------------------------------------------
CREATE TABLE food_item_source (
    food_item_id       bigint        NOT NULL,
    dataset            varchar(40)   NOT NULL,
    dataset_release    varchar(20)   NOT NULL,
    fdc_id             integer       NOT NULL,
    ndb_number         integer,
    source_description varchar(300)  NOT NULL,
    preparation_state  varchar(15)   NOT NULL,
    basis              varchar(30)   NOT NULL DEFAULT 'PER_100G_EDIBLE_PORTION',
    source_kcal        numeric(8, 3) NOT NULL,
    source_protein_g   numeric(8, 3) NOT NULL,
    source_fat_g       numeric(8, 3) NOT NULL,
    source_carbs_g     numeric(8, 3) NOT NULL,
    transformation     varchar(300)  NOT NULL,
    licence            varchar(200)  NOT NULL,
    CONSTRAINT food_item_source_pk PRIMARY KEY (food_item_id),
    CONSTRAINT food_item_source_food_fk FOREIGN KEY (food_item_id) REFERENCES food_item (id) ON DELETE CASCADE,
    CONSTRAINT food_item_source_dataset_check CHECK (dataset IN ('USDA_FDC_SR_LEGACY')),
    CONSTRAINT food_item_source_state_check CHECK (preparation_state IN ('RAW', 'COOKED', 'DRY', 'READY_TO_EAT')),
    CONSTRAINT food_item_source_basis_check CHECK (basis = 'PER_100G_EDIBLE_PORTION'),
    CONSTRAINT food_item_source_values_check CHECK (source_kcal >= 0 AND source_protein_g >= 0 AND source_fat_g >= 0
                                                    AND source_carbs_g >= 0),
    CONSTRAINT food_item_source_fdc_uq UNIQUE (dataset, fdc_id)
);
COMMENT ON TABLE food_item_source IS 'Provenance of a LOCAL catalogue food: the published source record its per-100 g values come from.';
COMMENT ON COLUMN food_item_source.food_item_id IS 'The catalogue food (food_item.id).';
COMMENT ON COLUMN food_item_source.dataset IS 'Source dataset: USDA_FDC_SR_LEGACY (USDA FoodData Central, SR Legacy).';
COMMENT ON COLUMN food_item_source.dataset_release IS 'Release of the source dataset, e.g. 2018-04.';
COMMENT ON COLUMN food_item_source.fdc_id IS 'FoodData Central identifier of the source food.';
COMMENT ON COLUMN food_item_source.ndb_number IS 'Legacy NDB number of the source food.';
COMMENT ON COLUMN food_item_source.source_description IS 'Description of the source food as published.';
COMMENT ON COLUMN food_item_source.preparation_state IS 'State the values refer to: RAW, COOKED, DRY (uncooked dry product) or READY_TO_EAT.';
COMMENT ON COLUMN food_item_source.basis IS 'Serving basis of the source values: per 100 g edible portion.';
COMMENT ON COLUMN food_item_source.source_kcal IS 'Published energy per 100 g, kcal (nutrient 1008), before rounding.';
COMMENT ON COLUMN food_item_source.source_protein_g IS 'Published protein per 100 g, g (nutrient 1003), before rounding.';
COMMENT ON COLUMN food_item_source.source_fat_g IS 'Published total lipid per 100 g, g (nutrient 1004), before rounding.';
COMMENT ON COLUMN food_item_source.source_carbs_g IS 'Published carbohydrate by difference per 100 g, g (nutrient 1005), before rounding.';
COMMENT ON COLUMN food_item_source.transformation IS 'How the stored food_item values were derived from the source values.';
COMMENT ON COLUMN food_item_source.licence IS 'Licence and attribution of the source data.';

CREATE TABLE exercise_source (
    exercise_id          bigint       NOT NULL,
    compendium           varchar(40)  NOT NULL,
    activity_code        varchar(5)   NOT NULL,
    major_heading        varchar(60)  NOT NULL,
    activity_description varchar(300) NOT NULL,
    source_met_value     numeric(4, 1) NOT NULL,
    citation             varchar(300) NOT NULL,
    CONSTRAINT exercise_source_pk PRIMARY KEY (exercise_id),
    CONSTRAINT exercise_source_exercise_fk FOREIGN KEY (exercise_id) REFERENCES exercise (id) ON DELETE CASCADE,
    CONSTRAINT exercise_source_compendium_check CHECK (compendium IN ('ADULT_COMPENDIUM_2024')),
    CONSTRAINT exercise_source_code_format CHECK (activity_code ~ '^[0-9]{{5}}$'),
    CONSTRAINT exercise_source_met_range CHECK (source_met_value BETWEEN 1.0 AND 25.0)
);
COMMENT ON TABLE exercise_source IS 'Provenance of a LOCAL exercise: the Compendium of Physical Activities entry its MET value comes from.';
COMMENT ON COLUMN exercise_source.exercise_id IS 'The catalogue exercise (exercise.id).';
COMMENT ON COLUMN exercise_source.compendium IS 'Source: ADULT_COMPENDIUM_2024 (2024 Adult Compendium of Physical Activities).';
COMMENT ON COLUMN exercise_source.activity_code IS 'Five-digit compendium activity code.';
COMMENT ON COLUMN exercise_source.major_heading IS 'Compendium major heading of the activity.';
COMMENT ON COLUMN exercise_source.activity_description IS 'Compendium activity description as published.';
COMMENT ON COLUMN exercise_source.source_met_value IS 'Published MET value (equals exercise.met_value).';
COMMENT ON COLUMN exercise_source.citation IS 'Citation of the source.';

GRANT SELECT ON food_item_source, exercise_source TO veya_app, veya_readonly;

-- Foods ----------------------------------------------------------------------------------------------------------------
"""]
    for new, old in RENAMES.items():
        out.append(f"UPDATE food_item SET name = {q(new)} WHERE source = 'LOCAL' AND name = {q(old)};\n\n")
    out.append("INSERT INTO food_item (name, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g) VALUES\n")
    out.append(values([f"({q(f['name'])}, 'LOCAL', {f['stored']['energy_kcal']}, {f['stored']['protein_g']}, "
                       f"{f['stored']['fat_g']}, {f['stored']['carbohydrate_g']})" for f in foods]))
    out.append("""
ON CONFLICT (lower(name)) WHERE source = 'LOCAL' DO UPDATE SET
    kcal_per_100g = EXCLUDED.kcal_per_100g, protein_per_100g = EXCLUDED.protein_per_100g,
    fat_per_100g = EXCLUDED.fat_per_100g, carbs_per_100g = EXCLUDED.carbs_per_100g;

INSERT INTO food_item_ingredient (food_item_id, ingredient_code)
SELECT f.id, x.code
FROM (VALUES
""")
    out.append(values([f"({q(f['name'])}, {q(c)})" for f in foods for c in f["codes"]]))
    out.append("""
) AS x (name, code)
JOIN food_item f ON lower(f.name) = lower(x.name) AND f.source = 'LOCAL'
ON CONFLICT DO NOTHING;

INSERT INTO food_item_source (food_item_id, dataset, dataset_release, fdc_id, ndb_number, source_description,
                              preparation_state, source_kcal, source_protein_g, source_fat_g, source_carbs_g,
                              transformation, licence)
SELECT f.id, 'USDA_FDC_SR_LEGACY', """ + q(USDA_RELEASE) + """, x.fdc_id, x.ndb, x.description, x.state,
       x.kcal, x.protein, x.fat, x.carbs, """ + q(USDA_TRANSFORMATION) + ", " + q(USDA_LICENCE) + """
FROM (VALUES
""")
    out.append(values([f"({q(f['name'])}, {f['fdc']}, {f['ndb']}, {q(f['description'])}, {q(f['state'])}, "
                       f"{f['original']['energy_kcal']}, {f['original']['protein_g']}, {f['original']['fat_g']}, "
                       f"{f['original']['carbohydrate_g']})" for f in foods]))
    out.append("""
) AS x (name, fdc_id, ndb, description, state, kcal, protein, fat, carbs)
JOIN food_item f ON lower(f.name) = lower(x.name) AND f.source = 'LOCAL'
ON CONFLICT (food_item_id) DO NOTHING;

-- Meals ----------------------------------------------------------------------------------------------------------------
INSERT INTO meal (name, meal_slot_code, prep_time_min) VALUES
""")
    out.append(values([f"({q(m['name'])}, {q(m['slot']) if m['slot'] else 'NULL'}, {m['prep']})" for m in meals]))
    out.append("""
ON CONFLICT (lower(name)) DO UPDATE SET meal_slot_code = EXCLUDED.meal_slot_code, prep_time_min = EXCLUDED.prep_time_min;

INSERT INTO meal_component (meal_id, food_item_id, grams)
SELECT m.id, f.id, x.grams
FROM (VALUES
""")
    out.append(values([f"({q(m['name'])}, {q(food)}, {grams})" for m in meals for food, grams in m["components"]]))
    out.append("""
) AS x (meal_name, food_name, grams)
JOIN meal m ON lower(m.name) = lower(x.meal_name)
JOIN food_item f ON lower(f.name) = lower(x.food_name) AND f.source = 'LOCAL'
ON CONFLICT (meal_id, food_item_id) DO UPDATE SET grams = EXCLUDED.grams;

-- Exercises ------------------------------------------------------------------------------------------------------------
INSERT INTO exercise (name, met_value, source) VALUES
""")
    out.append(values([f"({q(e['name'])}, {e['met']}, 'LOCAL')" for e in exercises]))
    out.append("""
ON CONFLICT (lower(name)) WHERE source = 'LOCAL' DO UPDATE SET met_value = EXCLUDED.met_value;

INSERT INTO exercise_equipment (exercise_id, equipment_code)
SELECT e.id, x.code
FROM (VALUES
""")
    out.append(values([f"({q(e['name'])}, {q(c)})" for e in exercises for c in e["equipment"]]))
    out.append("""
) AS x (name, code)
JOIN exercise e ON lower(e.name) = lower(x.name) AND e.source = 'LOCAL'
ON CONFLICT DO NOTHING;

INSERT INTO exercise_source (exercise_id, compendium, activity_code, major_heading, activity_description,
                             source_met_value, citation)
SELECT e.id, 'ADULT_COMPENDIUM_2024', x.code, x.heading, x.description, x.met, """ + q(COMPENDIUM_CITATION) + """
FROM (VALUES
""")
    out.append(values([f"({q(e['name'])}, {q(e['code'])}, {q(e['heading'])}, {q(e['description'])}, {e['met']})"
                       for e in exercises]))
    out.append("""
) AS x (name, code, heading, description, met)
JOIN exercise e ON lower(e.name) = lower(x.name) AND e.source = 'LOCAL'
ON CONFLICT (exercise_id) DO NOTHING;
""")
    return "".join(out)


def report(foods, meals, exercises) -> str:
    lines = [
        "# VEYA baseline catalogue",
        "",
        "Generated by `infra/catalogue/build_catalogue.py` from the fixtures in this directory; applied by Flyway migration",
        "`V12__catalogue_usda_and_compendium.sql`. Do not edit by hand.",
        "",
        f"* **{len(foods)} foods** - USDA FoodData Central, SR Legacy (release {USDA_RELEASE}), CC0 1.0 (public domain).",
        "  Values per 100 g edible portion of the stated state, rounded half-up to 0.1.",
        f"* **{len(meals)} recipes** - one serving each; nutrition derived from the components (as `v_meal_nutrition`).",
        f"* **{len(exercises)} exercises** - MET values from the 2024 Adult Compendium of Physical Activities.",
        "",
        "## Recipes",
        "",
        "| Recipe | Slot | Prep min | Serving g | kcal | Protein g | Fat g | Carbs g | Exclusion codes |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for m in sorted(meals, key=lambda m: (m["slot"] or "ZZ", m["name"])):
        t = m["totals"]
        lines.append(f"| {m['name']} | {m['slot'] or 'any'} | {m['prep']} | {m['grams']} | {t['energy_kcal']} | "
                     f"{t['protein_g']} | {t['fat_g']} | {t['carbohydrate_g']} | {', '.join(m['codes']) or '-'} |")
    lines += ["", "Components:", ""]
    for m in sorted(meals, key=lambda m: m["name"]):
        lines.append(f"* **{m['name']}**: " + ", ".join(f"{f} {g} g" for f, g in m["components"]))
    lines += ["", "## Foods", "", "| Food | State | kcal | P | F | C | FDC id | USDA description | Exclusion codes |",
              "|---|---|---|---|---|---|---|---|---|"]
    for f in sorted(foods, key=lambda f: f["name"].lower()):
        s = f["stored"]
        lines.append(f"| {f['name']} | {f['state']} | {s['energy_kcal']} | {s['protein_g']} | {s['fat_g']} | "
                     f"{s['carbohydrate_g']} | {f['fdc']} | {f['description']} | {', '.join(f['codes']) or '-'} |")
    lines += ["", "## Exercises", "", "| Exercise | MET | Compendium code | Compendium description | Equipment |",
              "|---|---|---|---|---|"]
    for e in exercises:
        lines.append(f"| {e['name']} | {e['met']} | {e['code']} | {e['description']} | {', '.join(e['equipment']) or '-'} |")
    lines += ["", f"MET source: {COMPENDIUM_CITATION}", ""]
    return "\n".join(lines)


def main() -> int:
    check = "--check" in sys.argv[1:]
    try:
        foods, meals, exercises = load()
    except BuildError as error:
        print(f"catalogue error: {error}", file=sys.stderr)
        return 1
    outputs = {MIGRATION: migration(foods, meals, exercises), REPORT: report(foods, meals, exercises)}
    stale = []
    for path, text in outputs.items():
        current = path.read_text(encoding="utf-8").replace("\r\n", "\n") if path.exists() else None
        if current != text:
            stale.append(path)
            if not check:
                path.write_text(text, encoding="utf-8", newline="\n")
    if check and stale:
        print("out of date (run build_catalogue.py): " + ", ".join(str(p.relative_to(ROOT)) for p in stale),
              file=sys.stderr)
        return 1
    print(f"{len(foods)} foods, {len(meals)} recipes, {len(exercises)} exercises"
          + (" - up to date" if check else (" - written" if stale else " - unchanged")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
