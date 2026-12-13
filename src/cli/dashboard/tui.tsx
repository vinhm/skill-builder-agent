import React, { useState } from "react";
import { Box, Text, render, useInput } from "ink";
import { EXIT_CODES, type ExitCode } from "../exit-codes.js";
import type { DashboardSkillRow, RunDashboardOptions } from "./render-plain.js";

interface DashboardAppProps {
  readonly rows: readonly DashboardSkillRow[];
  readonly onExit: () => void;
}

/** Interactive dashboard: arrow keys move, Enter toggles history, r reloads, q quits. */
export function DashboardApp({ rows, onExit }: DashboardAppProps): React.ReactElement {
  const [selected, setSelected] = useState(0);
  const [showHistory, setShowHistory] = useState(false);

  useInput((input, key) => {
    if (input === "q" || (key.ctrl && input === "c")) {
      onExit();
      return;
    }
    if (input === "r") {
      setShowHistory(false);
      return;
    }
    if (key.return) {
      setShowHistory((value) => !value);
      return;
    }
    if (rows.length === 0) {
      return;
    }
    if (key.upArrow) {
      setSelected((value) => (value > 0 ? value - 1 : rows.length - 1));
    }
    if (key.downArrow) {
      setSelected((value) => (value + 1) % rows.length);
    }
  });

  const current = rows[selected];

  return React.createElement(
    Box,
    { flexDirection: "column" },
    React.createElement(Text, { bold: true }, "Skill registry dashboard"),
    React.createElement(Text, { dimColor: true }, "↑/↓ select · Enter history · q quit"),
    React.createElement(Text, null, ""),
    ...rows.map((row, index) =>
      React.createElement(
        Text,
        { key: row.name, color: index === selected ? "cyan" : undefined },
        `${index === selected ? ">" : " "} ${row.name} v${row.version} score ${row.score === null ? "n/a" : row.score.toFixed(3)}${row.onlyGeneratedTests ? " [onlyGeneratedTests]" : ""}`,
      ),
    ),
    showHistory && current !== undefined
      ? React.createElement(
          Box,
          { flexDirection: "column", marginTop: 1 },
          React.createElement(Text, { bold: true }, `History for ${current.name}`),
          ...current.manifest.history.map((entry) =>
            React.createElement(
              Text,
              { key: `${current.name}-${entry.version}` },
              `v${entry.version} ${entry.date} score ${entry.score ?? "n/a"}`,
            ),
          ),
        )
      : null,
  );
}

/** Mounts the Ink dashboard and resolves with the process exit code once the user quits. */
export function renderInkDashboard(
  rows: readonly DashboardSkillRow[],
  options: RunDashboardOptions,
): Promise<ExitCode> {
  return new Promise((resolve) => {
    const instance = render(
      React.createElement(DashboardApp, {
        rows,
        onExit: () => {
          instance.unmount();
          resolve(EXIT_CODES.PASSED);
        },
      }),
      { stdout: options.stdout, stdin: options.stdin },
    );
  });
}
