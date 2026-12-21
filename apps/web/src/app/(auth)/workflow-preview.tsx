import { BracesIcon, GitBranchIcon, NotebookPenIcon, PlayIcon, SendIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type PreviewNode = {
  x: number;
  y: number;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  tone: "trigger" | "data" | "logic" | "action";
  status?: "done" | "skipped";
};

const NODES: PreviewNode[] = [
  { x: 40, y: 190, title: "Заявка с сайта", subtitle: "Webhook", icon: PlayIcon, tone: "trigger", status: "done" },
  { x: 250, y: 190, title: "Выбрать поля", subtitle: "id, name, budget", icon: BracesIcon, tone: "data", status: "done" },
  { x: 460, y: 190, title: "Бюджет ≥ 100 000 ₸", subtitle: "Условие", icon: GitBranchIcon, tone: "logic", status: "done" },
  { x: 670, y: 90, title: "Срочная заявка", subtitle: "Telegram", icon: SendIcon, tone: "action", status: "done" },
  { x: 670, y: 290, title: "Записать в журнал", subtitle: "Журнал", icon: NotebookPenIcon, tone: "action", status: "skipped" },
];

const TONES = {
  trigger: "text-node-trigger bg-node-trigger/12",
  data: "text-node-data bg-node-data/12",
  logic: "text-node-logic bg-node-logic/12",
  action: "text-node-action bg-node-action/12",
} as const;

/** Статичная иллюстрация главного сценария ТЗ: заявка проходит по ветке «Да». */
export function WorkflowPreview() {
  return (
    <div className="absolute inset-0 flex flex-col justify-center">
      <div
        className="absolute inset-0 [background-image:radial-gradient(var(--canvas-dot)_1px,transparent_1px)] [background-size:20px_20px] opacity-70"
      />
      <div className="relative mx-auto origin-center scale-[0.72] xl:scale-[0.85] 2xl:scale-100">
        <div className="relative h-[400px] w-[870px]">
          <svg className="absolute inset-0 size-full overflow-visible" fill="none">
            <Edge d="M 200 222 L 250 222" active />
            <Edge d="M 410 222 L 460 222" active />
            <Edge d="M 620 222 C 645 222 645 122 670 122" active />
            <Edge d="M 620 222 C 645 222 645 322 670 322" />
            <text x="628" y="160" className="fill-success text-[11px] font-medium">да</text>
            <text x="628" y="292" className="fill-muted-foreground text-[11px] font-medium">нет</text>
          </svg>
          {NODES.map((node) => (
            <div
              key={node.title}
              style={{ left: node.x, top: node.y }}
              className={cn(
                "absolute flex h-16 w-40 items-center gap-2.5 rounded-xl border bg-card px-3 shadow-elevated",
                node.status === "skipped" && "opacity-50",
              )}
            >
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", TONES[node.tone])}>
                <node.icon className="size-4" />
              </span>
              <span className="grid min-w-0 leading-tight">
                <span className="truncate text-[13px] font-medium">{node.title}</span>
                <span className="truncate text-[11.5px] text-muted-foreground">{node.subtitle}</span>
              </span>
              {node.status === "done" ? (
                <span className="absolute -top-1.5 -right-1.5 size-3 rounded-full border-2 border-card bg-success" />
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <div className="relative mx-auto mt-6 max-w-md px-8 text-center">
        <p className="text-lg font-semibold tracking-tight text-balance">Каждая заявка — по своей ветке</p>
        <p className="mt-2 text-sm text-balance text-muted-foreground">
          Соберите процесс из блоков, запустите его и посмотрите, какие данные прошли через каждый шаг.
        </p>
      </div>
    </div>
  );
}

function Edge({ d, active }: { d: string; active?: boolean }) {
  return (
    <path
      d={d}
      strokeWidth={active ? 2 : 1.5}
      strokeDasharray={active ? undefined : "4 4"}
      className={active ? "stroke-primary/70" : "stroke-muted-foreground/40"}
    />
  );
}
