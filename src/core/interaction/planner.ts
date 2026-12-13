import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import type { SkillBuilderConfig } from "../config/schema.js";
import {
  INTERACTION_SCHEMA_VERSION,
  type InteractionPlan,
  type PlanFlags,
  type PlanSource,
  type PlanSourceKind,
  type PlanStage,
} from "./types.js";

const DEFAULT_SKILL_NAME = "generated-skill";

export interface PlanInput {
  readonly cwd: string;
  readonly sources: readonly string[];
  readonly skillName?: string;
  readonly hitlReview: boolean;
  readonly autoApprove: boolean;
  readonly forceOverwrite: boolean;
  readonly allowScripts: boolean;
  readonly config: SkillBuilderConfig;
  readonly mcpGateEnabled: boolean;
  readonly now?: () => Date;
}

function classifyExtension(extension: string): PlanSourceKind {
  switch (extension.toLowerCase()) {
    case ".md":
    case ".markdown":
      return "markdown";
    case ".docx":
      return "docx";
    case ".pdf":
      return "pdf";
    default:
      return "code";
  }
}

async function resolveLocalSource(uri: string, cwd: string): Promise<PlanSource> {
  const resolved = path.resolve(cwd, uri);
  const stats = await stat(resolved).catch(() => null);
  if (stats === null) {
    return {
      uri,
      kind: "file",
      exists: false,
      warnings: [`Đường dẫn không tồn tại: ${resolved}`],
    };
  }
  if (stats.isDirectory()) {
    return { uri, kind: "directory", exists: true, warnings: [] };
  }
  if (!stats.isFile()) {
    return {
      uri,
      kind: "file",
      exists: false,
      warnings: [`Không phải tệp hay thư mục thường: ${resolved}`],
    };
  }
  return { uri, kind: classifyExtension(path.extname(resolved)), exists: true, warnings: [] };
}

function resolveMcpSource(uri: string, input: PlanInput): PlanSource {
  const warnings: string[] = [];
  if (!input.mcpGateEnabled) {
    warnings.push(
      "Cổng Phase 0 đang đóng: nguồn MCP chưa dùng được. Xuất trang ra Markdown và truyền như --source cục bộ.",
    );
  }
  const separator = uri.indexOf(":", 4);
  const server = separator > 4 ? uri.slice(4, separator) : "";
  if (server.length > 0) {
    const tools = input.config.mcp.allowedReadTools[server] ?? [];
    if (tools.length === 0) {
      warnings.push(
        `Chưa khai báo mcp.allowedReadTools["${server}"] (bắt buộc, không dùng wildcard).`,
      );
    }
  } else {
    warnings.push('URI MCP phải có dạng "mcp:<server>:<url-hoặc-id>".');
  }
  return { uri, kind: "mcp", exists: false, warnings };
}

function buildStages(): readonly PlanStage[] {
  return [
    { id: "ingest", artifacts: ["01-sources/*.md", "01-sources.bundle.json"] },
    { id: "design", artifacts: ["skill/ (bản khởi đầu)"] },
    { id: "test-gen", artifacts: ["04-eval.suite.yaml"] },
    { id: "eval", artifacts: ["iterations/iter-00/eval.report.json", "trigger-trace.json"] },
    { id: "optimize", artifacts: ["holdout.report.json", "optimize.history.json"] },
    { id: "package", artifacts: ["SKILL_DESIGN.md", ".claude/skills/<name>/"] },
  ];
}

function computePlanId(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
}

/**
 * Builds a read-only run plan: it only touches the filesystem to classify sources and
 * never creates a run, a lock, or an agent call.
 */
export async function buildInteractionPlan(input: PlanInput): Promise<InteractionPlan> {
  const skillName = input.skillName?.trim().length ? input.skillName.trim() : DEFAULT_SKILL_NAME;

  const sources: PlanSource[] = [];
  for (const uri of input.sources) {
    sources.push(
      uri.startsWith("mcp:")
        ? resolveMcpSource(uri, input)
        : await resolveLocalSource(uri, input.cwd),
    );
  }

  const flags: PlanFlags = {
    hitlReview: input.hitlReview,
    autoApprove: input.autoApprove,
    forceOverwrite: input.forceOverwrite,
    allowScripts: input.allowScripts,
  };

  const usesMcp = sources.some((source) => source.kind === "mcp");
  const mcpTools = Object.values(input.config.mcp.allowedReadTools).flat();
  const allowedTools = [
    ...input.config.execution.toolAllowlist,
    ...(usesMcp ? mcpTools : []),
  ];
  const perPass =
    input.config.eval.positiveCases +
    input.config.eval.negativeCases +
    input.config.eval.qualityCases * 2;
  const estimatedAgentCalls = perPass * (input.config.optimize.maxIterations + 2);

  const questions: string[] = [];
  for (const source of sources) {
    for (const warning of source.warnings) {
      questions.push(warning);
    }
  }
  if (input.skillName === undefined) {
    questions.push(
      `Tên skill sẽ là "${DEFAULT_SKILL_NAME}" nếu không đặt --name. Xác nhận hoặc chọn tên khác.`,
    );
  }
  if (sources.some((source) => source.kind === "pdf")) {
    questions.push("PDF ảnh scan không có lớp chữ sẽ bị bỏ vào droppedItems (không OCR).");
  }
  if (!input.hitlReview) {
    questions.push(
      "Bạn có muốn duyệt bộ test trước khi chấm điểm không? Thêm --hitl-review để dừng sau test-gen.",
    );
  }
  if (input.allowScripts) {
    questions.push(
      "Script do AI sinh sẽ luôn cần xác nhận TTY riêng; --yes không bỏ qua bước này.",
    );
  }

  const impact = {
    allowedTools,
    estimatedAgentCalls,
    estimatedCostUsd: null,
    workspaceRoot: path.resolve(input.cwd),
  };

  const ok = sources.every((source) =>
    source.kind === "mcp" ? source.warnings.length === 0 : source.exists,
  );

  const planId = computePlanId({
    skillName,
    flags,
    sources: sources.map((source) => ({ uri: source.uri, kind: source.kind })),
    impact,
  });

  return {
    schema_version: INTERACTION_SCHEMA_VERSION,
    planId,
    createdAt: (input.now?.() ?? new Date()).toISOString(),
    ok,
    skillName,
    flags,
    sources,
    impact,
    stages: [...buildStages()],
    questions,
  };
}
