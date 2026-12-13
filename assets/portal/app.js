/* SkillBuilder Portal — SPA tĩnh, không bundler. */
(() => {
  "use strict";

  const params = new URLSearchParams(window.location.search);
  const token = params.get("token") ?? sessionStorage.getItem("sba-portal-token") ?? "";
  if (token) sessionStorage.setItem("sba-portal-token", token);

  const $ = (id) => document.getElementById(id);
  const state = {
    skills: [],
    current: null,
    runId: null,
    docs: {},
    activeDoc: "USAGE.md",
    log: [],
  };

  function showTab(name) {
    for (const tab of document.querySelectorAll("[data-tab]")) {
      tab.classList.toggle("on", tab.dataset.tab === name);
    }
    for (const panel of document.querySelectorAll("[data-panel]")) {
      panel.classList.toggle("hidden", panel.dataset.panel !== name);
    }
  }

  for (const tab of document.querySelectorAll("[data-tab]")) {
    tab.addEventListener("click", () => showTab(tab.dataset.tab));
  }

  function api(path, options = {}) {
    const headers = { ...(options.headers ?? {}) };
    if (token) headers["authorization"] = `Bearer ${token}`;
    if (options.body !== undefined) headers["content-type"] = "application/json";
    return fetch(path, { ...options, headers }).then(async (res) => {
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) {
        const message = data?.error?.message ?? `HTTP ${res.status}`;
        throw new Error(message);
      }
      return data;
    });
  }

  function toast(message, kind = "ok") {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[ch]);
  }

  function setStatus(id, text, kind = "") {
    const el = $(id);
    el.textContent = text;
    el.className = `status ${kind}`;
  }

  function pushLog(line) {
    state.log.push(line);
    if (state.log.length > 200) state.log.splice(0, state.log.length - 200);
    $("log").textContent = state.log.join("\n");
    $("log").scrollTop = $("log").scrollHeight;
  }

  async function loadHealth() {
    try {
      const health = await api("/api/health");
      $("health").textContent = `sẵn sàng · ${health.version}`;
      $("health").className = "pill pill-ok";
    } catch {
      $("health").textContent = "mất kết nối";
      $("health").className = "pill pill-bad";
    }
  }

  async function loadSkills() {
    const data = await api("/api/skills");
    state.skills = data.skills ?? [];
    renderSkills();
  }

  function renderSkills() {
    const list = $("skill-list");
    list.innerHTML = "";
    $("skill-empty").classList.toggle("hidden", state.skills.length > 0);

    for (const item of state.skills) {
      const li = document.createElement("li");
      li.className = `skill-item${state.current === item.metadata.name ? " active" : ""}`;
      li.innerHTML = `
        <div class="name">${escapeHtml(item.metadata.name)}</div>
        <div class="desc">${escapeHtml(item.metadata.description)}</div>
        <div class="meta">cập nhật ${escapeHtml(item.metadata.updatedAt.slice(0, 16).replace("T", " "))}${item.installed ? " · đã cài" : ""}</div>`;
      li.addEventListener("click", () => selectSkill(item.metadata.name));
      list.appendChild(li);
    }
  }

  async function selectSkill(name) {
    try {
      const data = await api(`/api/skills/${encodeURIComponent(name)}`);
      state.current = name;
      state.docs = data.docs ?? {};
      fillForm(data.metadata);
      renderDocs();
      $("detail-title").textContent = name;
      $("detail-sub").textContent = [data.metadata?.description, data.metadata?.audience]
        .filter(Boolean)
        .join(" · ") || "Hồ sơ nghiệp vụ của skill.";
      $("detail-badge").textContent = data.installed ? "đã cài trong .claude/skills" : "chưa cài";
      $("detail-badge").className = `pill ${data.installed ? "pill-ok" : "pill-muted"}`;
      showTab("profile");
      await loadSkills();
    } catch (error) {
      toast(error.message, "bad");
    }
  }

  function fillForm(metadata) {
    $("f-name").value = metadata.name ?? "";
    $("f-name").readOnly = Boolean(metadata.name);
    $("f-description").value = metadata.description ?? "";
    $("f-audience").value = metadata.audience ?? "";
    $("f-functions").value = (metadata.functions ?? []).join("\n");
    $("f-structure").value = metadata.structure ?? "";
    $("f-usage").value = metadata.usage ?? "";
  }

  function resetForm() {
    state.current = null;
    state.docs = {};
    $("f-name").readOnly = false;
    fillForm({ name: "", description: "", audience: "", functions: [], structure: "", usage: "" });
    $("detail-title").textContent = "Skill mới";
    $("detail-sub").textContent = "Điền mô tả nghiệp vụ, sau đó lưu để tạo hồ sơ.";
    $("detail-badge").textContent = "chưa lưu";
    $("detail-badge").className = "pill pill-muted";
    $("docs-preview").classList.add("hidden");
    setStatus("form-status", "");
    showTab("profile");
  }

  function readForm() {
    return {
      name: $("f-name").value.trim(),
      description: $("f-description").value.trim(),
      audience: $("f-audience").value.trim(),
      functions: $("f-functions").value.split("\n").map((line) => line.trim()).filter(Boolean),
      structure: $("f-structure").value,
      usage: $("f-usage").value,
    };
  }

  async function saveMetadata(event) {
    event?.preventDefault();
    const payload = readForm();
    if (!payload.name) {
      setStatus("form-status", "Cần nhập tên skill", "bad");
      return;
    }
    try {
      setStatus("form-status", "đang lưu…");
      const saved = await api(`/api/skills/${encodeURIComponent(payload.name)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setStatus("form-status", "đã lưu", "ok");
      toast(`Đã lưu metadata cho ${saved.metadata.name}`);
      await loadSkills();
      await selectSkill(saved.metadata.name);
    } catch (error) {
      setStatus("form-status", error.message, "bad");
    }
  }

  function renderDocs() {
    const files = Object.keys(state.docs);
    $("docs-preview").classList.toggle("hidden", files.length === 0);
    const tabs = $("docs-tabs");
    tabs.innerHTML = "";
    for (const file of files) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `tab${state.activeDoc === file ? " active" : ""}`;
      button.textContent = file;
      button.addEventListener("click", () => {
        state.activeDoc = file;
        renderDocs();
      });
      tabs.appendChild(button);
    }
    $("docs-body").textContent = state.docs[state.activeDoc] ?? files[0] ?? "";
  }

  async function previewDocs() {
    const payload = readForm();
    if (!payload.name) {
      setStatus("form-status", "Cần nhập tên skill trước khi xem trước", "bad");
      return;
    }
    try {
      await api(`/api/skills/${encodeURIComponent(payload.name)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      const data = await api(`/api/skills/${encodeURIComponent(payload.name)}/docs`);
      state.docs = data.files ?? {};
      state.current = payload.name;
      renderDocs();
      setStatus("form-status", "đã tạo bản xem trước", "ok");
      showTab("docs");
    } catch (error) {
      setStatus("form-status", error.message, "bad");
    }
  }

  function readSources() {
    return $("f-sources").value.split("\n").map((line) => line.trim()).filter(Boolean);
  }

  async function doPlan() {
    const sources = readSources();
    if (sources.length === 0) {
      $("plan-output").classList.remove("hidden");
      $("plan-output").textContent = "Cần ít nhất một nguồn (mỗi dòng một đường dẫn).";
      return;
    }
    try {
      const data = await api("/api/plan", {
        method: "POST",
        body: JSON.stringify({
          sources,
          skillName: readForm().name || undefined,
          hitlReview: $("f-hitl").checked,
        }),
      });
      const plan = data.plan;
      $("plan-output").classList.remove("hidden");
      $("plan-output").textContent = [
        `Kế hoạch ${plan.planId.slice(0, 8)} · ${plan.ok ? "ổn" : "cần điều chỉnh"}`,
        `skill: ${plan.skillName}`,
        `ước tính: ${plan.impact.estimatedAgentCalls} lượt gọi agent`,
        "nguồn:",
        ...plan.sources.map((s) => `  - ${s.uri} [${s.kind}] ${s.exists ? "ok" : "KHÔNG DÙNG ĐƯỢC"}${s.warnings.length ? " — " + s.warnings.join("; ") : ""}`),
        ...(plan.questions.length ? ["cần chốt:", ...plan.questions.map((q) => `  ? ${q}`)] : []),
      ].join("\n");
    } catch (error) {
      $("plan-output").classList.remove("hidden");
      $("plan-output").textContent = error.message;
    }
  }

  async function startBuild() {
    const sources = readSources();
    if (sources.length === 0) {
      toast("Cần ít nhất một nguồn", "bad");
      return;
    }
    try {
      pushLog("→ bắt đầu build");
      const data = await api("/api/builds", {
        method: "POST",
        body: JSON.stringify({
          sources,
          skillName: readForm().name || undefined,
          hitlReview: $("f-hitl").checked,
          autoApprove: $("f-approve").checked,
        }),
      });
      state.runId = data.runId;
      showTab("progress");
      pushLog(`run ${data.runId} đã tạo`);
      $("run-badge").textContent = data.runId;
      $("run-badge").className = "pill pill-warn";
      connectEvents(data.runId);
      await pollRun();
    } catch (error) {
      toast(error.message, "bad");
      pushLog(`✗ ${error.message}`);
    }
  }

  function connectEvents(runId) {
    if (!window.EventSource) return;
    const source = new EventSource(`/api/events?runId=${encodeURIComponent(runId)}&token=${encodeURIComponent(token)}`);
    source.addEventListener("pipeline", (event) => {
      try {
        const payload = JSON.parse(event.data);
        const suffix = payload.stage ? ` · ${payload.stage}` : "";
        const score = typeof payload.score === "number" ? ` (score ${payload.score.toFixed(3)})` : "";
        pushLog(`${payload.type}${suffix}${score}`);
      } catch {
        /* bỏ qua event hỏng */
      }
      void pollRun();
    });
    source.onerror = () => {
      source.close();
    };
  }

  async function pollRun() {
    if (!state.runId) return;
    try {
      const detail = await api(`/api/builds/${encodeURIComponent(state.runId)}`);
      renderRun(detail);
      if (detail.state !== "RUNNING") {
        $("run-badge").className = {
          PASSED: "pill pill-ok",
          FAILED: "pill pill-bad",
          PAUSED_HITL: "pill pill-warn",
          BUDGET_EXCEEDED: "pill pill-warn",
        }[detail.state] ?? "pill pill-muted";
      }
    } catch (error) {
      pushLog(`✗ ${error.message}`);
    }
  }

  function renderRun(detail) {
    const latest = Array.isArray(detail.evaluations) && detail.evaluations.length > 0
      ? detail.evaluations[detail.evaluations.length - 1]
      : null;
    const holdout = detail.optimize?.holdoutScores?.[detail.optimize.holdoutScores.length - 1] ?? null;
    $("m-score").textContent = latest ? latest.score.toFixed(3) : "—";
    $("m-f1").textContent = latest ? latest.triggerF1.toFixed(3) : "—";
    $("m-quality").textContent = latest ? latest.qualityWinRate.toFixed(3) : "—";
    $("m-holdout").textContent = holdout ? holdout.score.toFixed(3) : "—";

    $("run-badge").textContent = `${detail.runId} · ${detail.state}`;
    $("stages").innerHTML = "";
    for (const stage of detail.stages) {
      const row = document.createElement("div");
      row.className = `stage ${stage.status}`;
      row.innerHTML = `<span><span class="dot"></span> ${escapeHtml(stage.id)}</span><span>${stage.status === "done" ? "xong" : stage.status === "active" ? "đang chạy" : "chờ"}</span>`;
      $("stages").appendChild(row);
    }
    const report = detail.report;
    $("run-summary").innerHTML = [
      `<div>trạng thái: <b>${escapeHtml(detail.state)}</b> · giai đoạn: <b>${escapeHtml(detail.currentStage)}</b></div>`,
      report
        ? `<div>score: <b>${report.score.toFixed(3)}</b> · triggerF1 ${report.triggerF1.toFixed(3)} · quality ${report.qualityWinRate.toFixed(3)}</div>`
        : "<div>chưa có điểm</div>",
      `<div>cập nhật: ${escapeHtml(detail.updatedAt.slice(0, 19).replace("T", " "))}</div>`,
    ].join("");

    renderEvaluations(detail);
    renderOptimizeChart(detail);

    const canResume = ["PAUSED_HITL", "FAILED", "BUDGET_EXCEEDED", "ABORTED"].includes(detail.state);
    $("resume").disabled = !canResume;
    $("decide-approve").disabled = state.runId === null;
    $("publish").disabled = detail.state !== "PASSED";

    if (detail.state === "PAUSED_HITL" && !state.hitlLogged) {
      state.hitlLogged = true;
      pushLog("⏸ dừng để duyệt bộ test — thêm case trong 04-eval.suite.yaml rồi bấm Resume");
    }
  }

  function metric(value, digits = 3) {
    return typeof value === "number" ? value.toFixed(digits) : "n/a";
  }

  function renderEvaluations(detail) {
    const container = $("evals");
    container.innerHTML = "";
    const evaluations = Array.isArray(detail.evaluations) ? detail.evaluations : [];

    if (evaluations.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "Chưa có lượt chấm điểm nào. Điểm xuất hiện sau khi giai đoạn eval chạy xong (promptfoo matrix + judge).";
      container.appendChild(empty);
    }

    for (const evaluation of evaluations) {
      const card = document.createElement("div");
      card.className = "eval-card";
      const label = evaluation.iteration === null ? "holdout" : `vòng ${evaluation.iteration}`;
      const passedClass = evaluation.passed ? "pill pill-ok" : "pill pill-bad";
      card.innerHTML = `
        <div class="eval-head">
          <span class="eval-title">${escapeHtml(label)} · tập ${escapeHtml(evaluation.set)} · ${escapeHtml(evaluation.source)}</span>
          <span class="${passedClass}">${evaluation.passed ? "đạt" : "không đạt"}</span>
        </div>
        <div class="eval-metrics">
          <span>score <b>${metric(evaluation.score)}</b></span>
          <span>triggerF1 <b>${metric(evaluation.triggerF1)}</b> (P ${metric(evaluation.triggerPrecision)}, R ${metric(evaluation.triggerRecall)})</span>
          <span>quality <b>${metric(evaluation.qualityWinRate)}</b></span>
          <span>repeats ${evaluation.repeats}</span>
          <span>case ${evaluation.cases.length}</span>
          ${evaluation.onlyGeneratedTests ? "<span>chỉ test tự sinh</span>" : ""}
        </div>`;

      const table = document.createElement("table");
      table.className = "eval-table";
      table.innerHTML = "<thead><tr><th>case</th><th>loại</th><th>kích hoạt</th><th>chất lượng</th><th>ghi chú</th></tr></thead>";
      const body = document.createElement("tbody");
      for (const item of evaluation.cases.slice(0, 25)) {
        const row = document.createElement("tr");
        const activation =
          item.kind === "quality"
            ? '<span class="muted-mark">—</span>'
            : item.activated
              ? '<span class="ok-mark">có</span>'
              : '<span class="bad-mark">không</span>';
        const quality = typeof item.qualityScore === "number" ? item.qualityScore.toFixed(2) : "—";
        row.innerHTML = `
          <td>${escapeHtml(item.caseId)}</td>
          <td>${escapeHtml(item.kind)}</td>
          <td>${activation}</td>
          <td>${quality}</td>
          <td>${escapeHtml(item.judgeReason ?? (item.timedOut ? "quá giờ" : ""))}</td>`;
        body.appendChild(row);
      }
      if (evaluation.cases.length > 25) {
        const more = document.createElement("tr");
        more.innerHTML = `<td colspan="5" class="muted-mark">… và ${evaluation.cases.length - 25} case nữa</td>`;
        body.appendChild(more);
      }
      table.appendChild(body);
      card.appendChild(table);
      container.appendChild(card);
    }

    const metrics = detail.metrics;
    const baseline = detail.baseline;
    $("baseline").innerHTML = [
      metrics
        ? `<div>agent calls: <b>${metrics.agentCalls}</b> · llm calls: <b>${metrics.llmCalls}</b> · tokens: ${metrics.inputTokens + metrics.outputTokens}</div>`
        : "",
      baseline
        ? `<div>baseline cache: <b>${baseline.entries}</b> entry (model ${escapeHtml(baseline.modelId ?? "n/a")})</div>`
        : "",
    ].join("");
  }

  const SVG_NS = "http://www.w3.org/2000/svg";

  function svgEl(name, attrs = {}) {
    const el = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) {
      el.setAttribute(key, String(value));
    }
    return el;
  }

  function renderOptimizeChart(detail) {
    const container = $("optimize-chart");
    container.innerHTML = "";
    const optimize = detail.optimize;

    if (!optimize || !Array.isArray(optimize.iterations) || optimize.iterations.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "Chưa có dữ liệu vòng tối ưu (chỉ xuất hiện khi giai đoạn optimize đã chạy).";
      container.appendChild(empty);
      return;
    }

    const width = 620;
    const height = 190;
    const pad = { left: 34, right: 18, top: 16, bottom: 30 };
    const iterations = optimize.iterations;
    const xMax = Math.max(iterations.length - 1, 1);
    const x = (iteration) => pad.left + (iteration / xMax) * (width - pad.left - pad.right);
    const y = (score) => pad.top + (1 - Math.min(Math.max(score, 0), 1)) * (height - pad.top - pad.bottom);

    const svg = svgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      role: "img",
      "aria-label": "Biểu đồ điểm theo vòng tối ưu",
    });

    for (const value of [0, 0.5, 1]) {
      svg.appendChild(svgEl("line", {
        class: "grid", x1: pad.left, y1: y(value), x2: width - pad.right, y2: y(value),
      }));
      const label = svgEl("text", { x: pad.left - 6, y: y(value) + 3, "text-anchor": "end" });
      label.textContent = value.toFixed(1);
      svg.appendChild(label);
    }

    svg.appendChild(svgEl("line", {
      class: "axis", x1: pad.left, y1: height - pad.bottom, x2: width - pad.right, y2: height - pad.bottom,
    }));

    const points = iterations.map((item) => `${x(item.iteration)},${y(item.score)}`).join(" ");
    svg.appendChild(svgEl("polyline", { class: "line", points }));

    for (const item of iterations) {
      const isBest = item.iteration === optimize.bestIteration;
      svg.appendChild(svgEl("circle", {
        class: isBest ? "pt best" : "pt",
        cx: x(item.iteration),
        cy: y(item.score),
        r: isBest ? 5 : 3.5,
      }));
      const label = svgEl("text", {
        x: x(item.iteration),
        y: height - pad.bottom + 13,
        "text-anchor": "middle",
      });
      label.textContent = `v${item.iteration}`;
      svg.appendChild(label);
    }

    for (const holdout of optimize.holdoutScores) {
      const cx = x(holdout.iteration);
      const cy = y(holdout.score);
      svg.appendChild(svgEl("polygon", {
        class: "holdout",
        points: `${cx},${cy - 6} ${cx + 6},${cy} ${cx},${cy + 6} ${cx - 6},${cy}`,
      }));
      const label = svgEl("text", { x: cx + 9, y: cy - 6 });
      label.textContent = `holdout ${holdout.score.toFixed(3)}${holdout.passed ? " · đạt" : " · không đạt"}`;
      svg.appendChild(label);
    }

    const note = svgEl("text", { class: "chart-note", x: pad.left, y: height - 4 });
    note.textContent = `dừng: ${optimize.stoppedReason} · vòng tốt nhất: v${optimize.bestIteration} · ${iterations.length} vòng`;
    svg.appendChild(note);

    container.appendChild(svg);
  }

  async function resumeBuild() {
    if (!state.runId) return;
    try {
      pushLog("→ resume");
      await api(`/api/builds/${encodeURIComponent(state.runId)}/resume`, { method: "POST", body: "{}" });
      await pollRun();
    } catch (error) {
      toast(error.message, "bad");
    }
  }

  async function decide(decision) {
    if (!state.runId) return;
    try {
      await api(`/api/builds/${encodeURIComponent(state.runId)}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, note: "thao tác từ portal" }),
      });
      pushLog(`✓ quyết định: ${decision}`);
      await pollRun();
    } catch (error) {
      toast(error.message, "bad");
    }
  }

  async function publish() {
    if (!state.runId) return;
    try {
      const data = await api(`/api/builds/${encodeURIComponent(state.runId)}/publish`, {
        method: "POST",
        body: JSON.stringify({ bump: "patch" }),
      });
      pushLog(`✓ đã mở PR: ${data.prUrl}`);
      toast(`Đã mở PR phiên bản ${data.version}`);
    } catch (error) {
      toast(error.message, "bad");
      pushLog(`✗ ${error.message}`);
    }
  }

  $("save").addEventListener("click", saveMetadata);
  $("metadata-form").addEventListener("submit", saveMetadata);
  $("preview").addEventListener("click", previewDocs);
  $("plan").addEventListener("click", doPlan);
  $("build").addEventListener("click", startBuild);
  $("resume").addEventListener("click", resumeBuild);
  $("decide-approve").addEventListener("click", () => decide("approve"));
  $("publish").addEventListener("click", publish);
  $("new-skill").addEventListener("click", resetForm);
  $("refresh").addEventListener("click", () => {
    void loadHealth();
    void loadSkills();
    void pollRun();
  });

  void loadHealth();
  void loadSkills().catch((error) => toast(error.message, "bad"));
})();
