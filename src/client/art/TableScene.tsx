import { useText } from "../i18n";
import { Card } from "./Card";
import { Chip } from "./Chip";

/** The welcome picture: a table from above, a full board and pocket aces. */
export function TableScene() {
  const t = useText();
  return (
    <svg className="table-scene" viewBox="0 0 720 560" role="img" aria-label={t("welcome.table")}>
      <rect className="rail" x="10" y="40" width="700" height="430" rx="215" />
      <rect className="rail-edge" x="36" y="66" width="648" height="378" rx="189" />
      <rect className="felt" x="42" y="72" width="636" height="366" rx="183" />
      <rect className="felt-line" x="84" y="114" width="552" height="282" rx="141" />

      <Card rank="A" suit="hearts" x={166} y={160} width={70} />
      <Card rank="10" suit="spades" x={245} y={160} width={70} />
      <Card rank="7" suit="diamonds" x={324} y={160} width={70} />
      <Card rank="K" suit="clubs" x={403} y={160} width={70} />
      <Card rank="3" suit="hearts" x={482} y={160} width={70} />

      <Chip x={510} y={330} r={25} tone="text" />
      <Chip x={552} y={306} r={25} />
      <Chip x={546} y={351} r={25} tone="bg" />
      <Chip x={186} y={318} r={25} />
      <Chip x={222} y={344} r={25} tone="text" />

      <Card rank="A" suit="spades" x={236} y={346} width={118} rotate={-9} />
      <Card rank="A" suit="clubs" x={372} y={326} width={118} rotate={8} />
    </svg>
  );
}
