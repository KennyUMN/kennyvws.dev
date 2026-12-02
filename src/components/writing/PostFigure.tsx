import { ppeTraining } from "@/data/ppeTraining";
import { projects } from "@/data/projects";
import type { PostFigure as Figure } from "@/data/posts";
import { AblationBars } from "@/components/work/AblationBars";
import { TrainingCurve } from "@/components/work/TrainingCurve";

const ppe = projects.find((p) => p.ablation)!;

/** The same figures the case study draws, from the same data, so a post can never quote a stale number. */
export function PostFigure({ figure }: { figure: Figure }) {
  const ablation = ppe.ablation!;
  if (figure === "ablation") return <AblationBars ablation={ablation} />;

  const semi = ablation.rows.find((r) => r.semiSupervised)!;
  const baseline = ablation.rows.find((r) => !r.semiSupervised && r.labeledShare === semi.labeledShare)!;
  return (
    <TrainingCurve
      data={ppeTraining}
      source={ppe.metricsSource ?? ""}
      reference={{
        label: `${baseline.label} only, same ${baseline.labeledShare} of labels: ${baseline.value.toFixed(3)}`,
        value: baseline.value,
      }}
    />
  );
}
