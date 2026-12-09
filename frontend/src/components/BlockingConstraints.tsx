import type { BlockingConstraint } from "../api/errors";

const LABELS: Record<BlockingConstraint["type"], string> = {
  TIME: "Time",
  EQUIPMENT: "Equipment",
  INGREDIENT: "Ingredients",
  FOOD_EXCLUSION: "Food exclusion",
  NUTRITION_TARGET: "Nutrition target",
};

/** The constraints the server reported with a 422 (US-19): shown as-is so the user can change them. */
function BlockingConstraints({
  constraints,
  title = "What prevents a solution",
}: {
  constraints: BlockingConstraint[];
  title?: string;
}) {
  if (constraints.length === 0) return null;
  return (
    <div className="blocking-constraints" role="alert">
      <strong>{title}</strong>
      <ul>
        {constraints.map((c, i) => (
          <li key={`${c.type}-${c.itemKey ?? ""}-${i}`}>
            <span className="blocking-type">{LABELS[c.type]}:</span> {c.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default BlockingConstraints;
