import { projectSlug, type Project } from "@/data/projects";
import { postForProject } from "@/data/posts";
import { ppeDemo } from "@/data/ppeDemo";
import { ppeTraining } from "@/data/ppeTraining";
import { Reveal } from "@/components/ui/Reveal";
import { TextLink } from "@/components/ui/TextLink";
import { AblationBars } from "./AblationBars";
import { ApproachSteps } from "./ApproachSteps";
import { PpeDemo } from "./PpeDemo";
import { ProjectMeta } from "./ProjectMeta";
import { TrainingCurve } from "./TrainingCurve";

export function CaseStudy({ project }: { project: Project }) {
  const { ablation, approach = [] } = project;
  const semi = ablation?.rows.find((r) => r.semiSupervised);
  const baseline = ablation?.rows.find((r) => !r.semiSupervised && r.labeledShare === semi?.labeledShare);
  const gain = semi && baseline ? (semi.value - baseline.value).toFixed(3) : null;
  const post = postForProject(project.title);

  return (
    <article id={projectSlug(project.title)} className="scroll-mt-24 border-t border-rule pt-8 sm:pt-10">
      <div className="grid gap-y-8 lg:grid-cols-12 lg:gap-x-12">
        <Reveal variant="heading" className="lg:col-span-6">
          <ProjectMeta project={project} />
          <h3 className="mt-5 text-balance text-[clamp(1.8rem,1.2rem+3.2vw,4.25rem)] font-semibold leading-[0.98] tracking-[-0.03em]">
            {project.title}
          </h3>
          <p className="mt-5 max-w-[34ch] text-xl leading-snug text-ink-2 sm:text-2xl">{project.blurb}</p>
        </Reveal>
        <Reveal delay={0.1} className="flex flex-col justify-end gap-5 lg:col-span-6 lg:col-start-7">
          <p className="max-w-[56ch] leading-relaxed text-ink-2">{project.description}</p>
          <div className="flex flex-wrap gap-x-6 font-medium">
            {post && (
              <TextLink href={post.href} resting>
                Read the write-up
              </TextLink>
            )}
            {project.github && (
              <TextLink href={project.github} external resting>
                Code and training log
              </TextLink>
            )}
            {project.paper && (
              <TextLink href={project.paper} external resting>
                Manuscript
              </TextLink>
            )}
          </div>
        </Reveal>
      </div>

      <Reveal variant="artifact" className="mt-14 sm:mt-20">
        <TrainingCurve
          data={ppeTraining}
          source={project.metricsSource ?? ""}
          reference={
            baseline && { label: `${baseline.label} only, same ${baseline.labeledShare} of labels: ${baseline.value.toFixed(3)}`, value: baseline.value }
          }
        />
      </Reveal>

      <div className="mt-16 grid gap-y-14 sm:mt-20 lg:grid-cols-12 lg:gap-x-12">
        {ablation && gain && (
          <Reveal className="lg:col-span-6">
            <p className="text-[clamp(3.5rem,2.4rem+3.6vw,6rem)] font-semibold leading-none tracking-[-0.04em]">
              +{gain}
            </p>
            <p className="mt-3 max-w-[36ch] text-lg leading-snug text-ink-2">
              {ablation.gainCaption}
            </p>
            <div className="mt-10">
              <AblationBars ablation={ablation} />
            </div>
          </Reveal>
        )}
        {approach.length > 0 && (
          <Reveal delay={0.1} className="lg:col-span-6 lg:col-start-7">
            <h4 className="font-mono text-[12px] text-ink-2">How it works</h4>
            <ApproachSteps steps={approach} />
          </Reveal>
        )}
      </div>

      {ppeDemo.published && project.ablation && (
        <Reveal className="mt-16 border-t border-rule pt-8 sm:mt-20">
          <PpeDemo />
        </Reveal>
      )}
    </article>
  );
}
