Status: resolved

> **Kết quả (2026-12-11):** Tác giả xác nhận giả định A1 và A2, chọn "auto accept". Cả 7 mục đã được áp dụng vào `docs/designs/skill-builder-agent.md`; không có mục nào bị contest, escalate hay decline. Bản gốc trước khi sửa: `docs/designs/skill-builder-agent.before-resolve.md`. `design_draft.md` chưa được cập nhật theo.

# Goldfish Annotated Review Report

**Target:** `docs/designs/skill-builder-agent.md` (`full file`)

**Vòng xử lý này:** chỉ các việc chịu ảnh hưởng của quyết định tác giả ngày 2026-12-11:

1.  **Agent chạy ngay trên máy local**, dùng CLI thật để test, và **xác nhận trước với người dùng về tác động**.
2.  **V1 không thiết kế CI.** Thiết kế CI để sau.

Nguồn phát hiện: `consolidated_review_report.md` (mã T1–T40). Các việc khác chưa được xử lý; xem mục cuối.

## Hai giả định tôi đã dùng — cần bạn xác nhận

Quyết định 1 chưa nói rõ hai điểm. Tôi chọn một cách cho mỗi điểm để viết được đề xuất sửa. Nếu bạn muốn cách khác, các đoạn sửa liên quan sẽ đổi theo.

*   **Giả định A1 — "Xác nhận tác động" nghĩa là gì.** Lệnh mà agent chạy do agent tự quyết lúc đang chạy, nên không thể liệt kê trước. Hỏi từng lệnh cũng không khả thi: một lần eval gọi agent hàng trăm lượt (số test × 2 nhánh × số vòng).
    *   **Tôi chọn:** xác nhận **một lần cho mỗi lần chạy**, dựa trên một bảng tác động gồm:
        *   danh sách tool truyền cho CLI;
        *   các file `scripts/` có thể bị chạy;
        *   thư mục làm việc;
        *   số lượt gọi agent và chi phí ước tính.
    *   CLI chạy với **danh sách tool cho phép**, không dùng `--allow-all-tools`.
    *   Không có TTY thì dừng với mã `2`, trừ khi người dùng truyền `--yes`.
    *   Hỏi lại nếu `scripts/` thay đổi giữa các vòng.
*   **Giả định A2 — Có đổi `HOME` khi eval không.** Đổi `HOME` thì CLI mất phiên đăng nhập. Giữ `HOME` thì CLI vẫn nạp skill, `CLAUDE.md` và MCP cấp user, làm lệch số đo trigger.
    *   **Tôi chọn:** giữ `HOME`, để CLI dùng phiên đăng nhập sẵn có. Tắt cấu hình cấp user bằng tùy chọn của CLI nếu có (cần xác minh), và cho `doctor` cảnh báo khi máy có skill cấp user. Ghi thành câu hỏi mở OQ4.
    *   **Cách khác:** đổi `HOME` và đưa token qua biến môi trường. Số đo sạch hơn, nhưng mỗi CLI cần một cách lấy token riêng (cần xác minh).

**Điểm yếu của quyết định 1 cần biết:** bước xác nhận là *đồng ý có hiểu biết*, không phải *bảo vệ*. Nội dung từ Notion/Confluence có thể đi vào `SKILL.md`, và agent vẫn đọc được mọi file mà bạn đọc được. Người dùng cũng dễ quen tay bấm "yes" mỗi lần chạy. Vì vậy danh sách tool mặc định phải hẹp: không có tool mạng, và Bash chỉ được chạy theo mẫu lệnh gọi `scripts/`. Các đề xuất bên dưới ghi rõ điều này trong tài liệu, thay vì giữ lời hứa "sandbox" cũ.

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-zoom-out`, `egm-inventive-catalyst`, `egm-comprehension`, `egm-design`, `egm-style`, `egm-implementation-readiness`, `egm-codebase-details`] - Severity: Blocker

*   **Affected Scope:** [Lines 30-30](docs/designs/skill-builder-agent.md#L30-L30), [38-38](docs/designs/skill-builder-agent.md#L38-L38), [46-46](docs/designs/skill-builder-agent.md#L46-L46), [62-62](docs/designs/skill-builder-agent.md#L62-L62), [73-73](docs/designs/skill-builder-agent.md#L73-L73), [120-127](docs/designs/skill-builder-agent.md#L120-L127), [185-193](docs/designs/skill-builder-agent.md#L185-L193), [222-222](docs/designs/skill-builder-agent.md#L222-L222), [316-405](docs/designs/skill-builder-agent.md#L316-L405), [422-456](docs/designs/skill-builder-agent.md#L422-L456) (T1 — Ranh giới cách ly khi eval)
*   **Discrepancy Description:** Docker chỉ bọc lệnh do SkillBuilder tự chạy, còn chính `claude`/`copilot` tự chạy `scripts/` trên máy host với `--allow-all-tools` / `dontAsk`. Đưa agent vào container thì `--network=none` chặn lời gọi model. Đổi `HOME` làm CLI mất đăng nhập, và không có tác dụng trên Windows.
*   **Rationale:** NG4 và Security hứa "không chạy mã AI sinh trên host", nhưng thiết kế không giữ được lời hứa đó. (A-B1, B-1, C-5, C-7, K7-1, K7-26, Z8-1, H9-6, H9-7)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Phát hiện đúng. Tác giả quyết định V1 bỏ Docker, chạy agent trên máy local và xác nhận tác động trước. Các sửa đổi dưới đây viết lại mọi chỗ hứa sandbox cho khớp quyết định này, theo giả định A1 và A2. Phần không dùng Docker kéo theo T25 (đặc tả Docker) tự hết.
*   ***Proposed Edit:***
    *   **Location:** "## The Problem" → "**Giải pháp đề xuất:**" (dòng 30)
        *   **Change:** "với cơ chế bảo vệ chống overfit và phân tầng sandbox" → "với cơ chế bảo vệ chống overfit và bước xác nhận tác động trước khi agent chạy trên máy local"
    *   **Location:** "## Goals" → G5 (dòng 38). Thay cả dòng bằng:
        > *   **G5 — Chạy kiểm thử bằng CLI thật trên máy local, có xác nhận trước:** Eval chạy chính `claude` / `copilot` CLI trên máy dev, dùng phiên đăng nhập sẵn có của người dùng; mỗi test case chạy trong một thư mục làm việc tạm chỉ chứa skill đang kiểm thử. Trước mỗi lần chạy, CLI in bảng tác động (tool agent được dùng, các file `scripts/` có thể bị chạy, thư mục làm việc, số lượt gọi agent và chi phí ước tính) và chỉ chạy khi người dùng xác nhận. V1 không chạy trên CI (xem NG7).
    *   **Location:** "## Non-Goals" → NG4 (dòng 46). Tách thành hai mục. NG4 chỉ giữ ý vòng lặp không giới hạn; thêm NG6 ngay sau NG5:
        > *   **NG4 — Chạy vòng lặp tối ưu không giới hạn theo mặc định:** Chế độ không giới hạn chỉ được bật tường minh qua config hoặc cờ dòng lệnh.
        >
        > *   **NG6 — Cách ly mã do AI sinh khỏi máy local trong V1:** V1 không dùng Docker hay sandbox. Agent CLI và `scripts/` chạy trực tiếp trên máy dev với quyền của người dùng, giới hạn bằng danh sách tool cho phép và bước xác nhận tác động (G5). Đây là đồng ý có hiểu biết, không phải bảo vệ: agent vẫn đọc được mọi file mà người dùng đọc được.
    *   **Location:** "## Open Questions" (sau OQ3). Thêm:
        > *   **OQ4 — Tắt skill và cấu hình cấp user khi eval:** V1 giữ nguyên `HOME` để CLI dùng phiên đăng nhập sẵn có, nên CLI vẫn có thể nạp skill, `CLAUDE.md` và MCP cấp user, làm lệch số đo trigger. Cần xác minh tùy chọn tắt các nguồn này của `claude` và `copilot`. Nếu không có, chọn giữa: (a) cảnh báo và chấp nhận sai lệch; (b) đổi `HOME` và đưa token qua biến môi trường.
    *   **Location:** "### CUJ 1" → Then 2 (dòng 62)
        *   **Change:** "chạy `eval` trong thư mục tạm + `HOME` cô lập (tự động cache baseline `no-skill`)" → "in bảng tác động và chờ người dùng xác nhận, rồi chạy `eval` bằng CLI thật trong thư mục làm việc tạm (tự động cache baseline `no-skill`)"
    *   **Location:** "### CUJ 2" → Then 3 (dòng 73)
        *   **Change:** "thực thi `scripts/` và test code trong Docker sandbox (hoặc chỉ chạy trên host nếu người dùng truyền `--allow-host-exec` và xác nhận danh sách lệnh)." → "Trước khi chạy, CLI in lại bảng tác động (vì bộ test, và có thể cả `scripts/`, đã đổi) và chỉ chạy `scripts/` và test code trên máy local sau khi người dùng xác nhận."
    *   **Location:** "### 1. Kiến trúc tổng thể & Ranh giới Module" → sơ đồ (dòng 125–126). Giữ độ rộng 79 ký tự:
        ```text
        |  | - McpClientAdapter   |  | - HostExecGuard    |  |   (@octokit/rest +  |  |
        |  | - LocalCliAdapter    |  |                    |  |    gh skill compat) |  |
        ```
    *   **Location:** "### 5. …" (dòng 185–193). Thay bốn khối bằng:
        > *   **`AgentRunnerAdapter` (chạy CLI thật trên máy local):**
        >     *   `ClaudeCliAdapter`: gọi `claude -p "<prompt>" --output-format stream-json --verbose --permission-mode dontAsk --allowedTools "<danh sách tool đã xác nhận>"` (tool ngoài danh sách bị từ chối, không hỏi — cần xác minh), phân tích sự kiện JSONL để ghi nhận skill nào được kích hoạt và file `references/` nào được đọc.
        >     *   `CopilotCliAdapter`: gọi `copilot -p "<prompt>" --output-format=json --allow-tool <từng tool đã xác nhận>` (không dùng `--allow-all-tools`; cần xác minh hành vi khi tool không nằm trong danh sách), ánh xạ sự kiện JSON về cùng schema `TriggerTrace`.
        > *   **Thư mục làm việc tạm cho từng test case:** Mỗi test case chạy trong `os.tmpdir()/sba-eval-<id>`, chỉ chứa skill đang kiểm thử, đặt ở thư mục skill cấp project của target (`.claude/skills/<name>/` hoặc `.github/skills/<name>/`). Không đổi `HOME`, để CLI dùng phiên đăng nhập sẵn có. Skill, `CLAUDE.md` và MCP cấp user được tắt bằng tùy chọn của CLI nếu có; `skillbuilder doctor` cảnh báo khi máy có skill cấp user, vì chúng làm lệch số đo trigger (xem OQ4).
        > *   **Xác nhận tác động trước khi chạy (`HostExecGuard`, hiện thực `ExecutionRuntime`):** V1 không dùng Docker. Agent CLI, `scripts/` và test code chạy trên máy local với quyền của người dùng. Trước mỗi lần `eval`, `optimize` hoặc `resume`, CLI in bảng tác động và chờ xác nhận:
        >     *   danh sách tool truyền cho CLI (mặc định: đọc file, tìm kiếm, và lệnh shell chỉ theo mẫu gọi `scripts/` của skill; không có tool mạng; cấu hình qua `execution.toolAllowlist`);
        >     *   danh sách file trong `scripts/`, đánh dấu file do AI sinh trong lần chạy này;
        >     *   thư mục làm việc tạm, kèm cảnh báo rằng agent vẫn đọc được mọi file người dùng đọc được bằng đường dẫn tuyệt đối;
        >     *   số lượt gọi agent (số test case × 2 nhánh có/không skill × số vòng tối đa) và chi phí ước tính.
        >
        >     Không có TTY thì dừng với mã `2`, trừ khi người dùng truyền `--yes`. Nếu `optimize` sửa `scripts/` giữa các vòng, CLI dừng và hỏi lại.
    *   **Location:** "## Non-Functional Requirements" → Security, gạch đầu dòng thứ nhất (dòng 222). Thay bằng:
        > *   Giảm thiểu prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống. V1 không chặn được hoàn toàn: nội dung nguồn có thể đi vào `SKILL.md` hoặc `scripts/`. Các lớp kiểm soát còn lại là danh sách tool cho phép, bước xác nhận tác động trước khi chạy (G5), và người duyệt PR khi phát hành.
    *   **Location:** "## Alternatives Considered" (sau Alternative F). Thêm:
        > ### Alternative G: Chạy mã do AI sinh trong Docker sandbox ngay từ V1
        >
        > *   **Pros:** Cách ly máy dev khỏi `scripts/` do AI sinh và khỏi lệnh mà agent tự quyết; dùng lại được cùng môi trường khi có CI.
        > *   **Cons:** Agent CLI tự chạy `scripts/` bằng tool shell của nó, nên chỉ bọc `scripts/` trong Docker là không đủ. Muốn cách ly thật phải đưa cả agent CLI vào container, kèm credential và mở mạng tới endpoint model; phải dựng image và xử lý Docker Desktop/WSL2 trên Windows.
        > *   **Reason for Rejection:** V1 chạy trên máy local với danh sách tool cho phép và bước xác nhận tác động (G5, NG6). Đánh giá lại khi thiết kế CI.
    *   **Location:** "#### 2." (dòng 316)
        *   **Change:** "`sandbox` (`proceduralIsolation`, `scriptedDocker` mặc định `true`, `dockerImage`, `timeoutMs`, `memoryMb`), `runner` (`localDefault`, `ciDefault`, `model`)" → "`execution` (`toolAllowlist`, `requireConfirm` mặc định `true`, `timeoutMs`), `runner` (`default`, `model`)"
    *   **Location:** "#### 4." (dòng 341)
        *   **Change:** "`policy: SandboxPolicy`" → "`policy: ExecPolicy`". Thêm dòng sau `ExecutionRuntime`:
            > *   `ImpactConfirmer`: `confirm(summary: ImpactSummary): Promise<boolean>` (CLI hiện thực bằng prompt trên TTY, hoặc tự đồng ý khi có `--yes`; core không tự hỏi người dùng).
    *   **Location:** "#### 6." → `orchestrator.ts` (dòng 358)
        *   **Change:** sau "dừng sạch tại checkpoint HITL (trả mã `4`)" thêm ", gọi `ImpactConfirmer` trước `eval`/`optimize` (người dùng từ chối → mã `2`)"
    *   **Location:** "#### 12." (dòng 392–398)
        *   **Change:** Tiêu đề bỏ `headless-api-adapter.ts` (xem Issue 2). Thay các dòng sau:
            *   `clean-room.ts` → "Tạo thư mục làm việc tạm `os.tmpdir()/sba-eval-<id>`, chép skill đang kiểm thử vào thư mục skill cấp project của target, không đổi `HOME`, lọc biến môi trường nhạy cảm, dọn dẹp sau khi chạy."
            *   `claude-cli-adapter.ts` → thêm `--allowedTools "<danh sách tool đã xác nhận>"` sau `--permission-mode dontAsk`.
            *   `copilot-cli-adapter.ts` → thay `--allow-all-tools` bằng `--allow-tool <từng tool đã xác nhận>`.
    *   **Location:** "#### 13." (dòng 401–405)
        *   **Change:** Tiêu đề → "`src/adapters/runtime/host-exec-guard.ts` & `src/adapters/eval/promptfoo-adapter.ts` (Create)". Scope → "Host Execution Guard & Promptfoo Eval Engine Adapter". Thay dòng `tiered-sandbox.ts` bằng:
            > *   `host-exec-guard.ts`: Hiện thực `ExecutionRuntime` chạy lệnh trên máy local trong thư mục tạm, với biến môi trường đã lọc và timeout. Tạo `ImpactSummary` (tool allowlist, file `scripts/`, thư mục làm việc, số lượt gọi agent, chi phí ước tính) cho bước xác nhận; không chạy lệnh nào khi chưa có xác nhận.
    *   **Location:** "#### 16." (dòng 426–428)
        *   `index.ts`: thêm "hiện thực `ImpactConfirmer` (prompt trên TTY; không có TTY thì cần `--yes`)".
        *   `doctor.ts`: bỏ "Docker"; thêm "cảnh báo khi có skill cấp user".
        *   Danh sách cờ: bỏ `--allow-host-exec`; thêm `--yes`.
    *   **Location:** "#### 18." (sau dòng 445). Thêm:
        > *   `tests/unit/host-exec-guard.test.ts`: Kiểm tra không chạy lệnh nào khi chưa xác nhận; dừng mã `2` khi không có TTY và không có `--yes`; bảng tác động liệt kê đủ tool và file `scripts/`; hỏi lại khi `scripts/` đổi giữa các vòng.

### [Issue 2] [`egm-zoom-out`, `egm-inventive-catalyst`, `egm-comprehension`, `egm-design`, `egm-style`, `egm-implementation-readiness`, `egm-codebase-details`] - Severity: Blocker

*   **Affected Scope:** [Lines 38-38](docs/designs/skill-builder-agent.md#L38-L38), [75-82](docs/designs/skill-builder-agent.md#L75-L82), [169-169](docs/designs/skill-builder-agent.md#L169-L169), [188-188](docs/designs/skill-builder-agent.md#L188-L188), [229-231](docs/designs/skill-builder-agent.md#L229-L231), [275-275](docs/designs/skill-builder-agent.md#L275-L275), [288-292](docs/designs/skill-builder-agent.md#L288-L292), [298-298](docs/designs/skill-builder-agent.md#L298-L298), [389-399](docs/designs/skill-builder-agent.md#L389-L399), [426-437](docs/designs/skill-builder-agent.md#L426-L437), [456-456](docs/designs/skill-builder-agent.md#L456-L456) (T2 — Harness trên CI)
*   **Discrepancy Description:** CI gọi API thẳng qua `HeadlessApiAdapter`, nên không có bước nạp skill và không đo được trigger. Cổng chặn merge ở CUJ 3 vì vậy đo một hệ khác với hệ người dùng chạy.
*   **Rationale:** Chữ "nhất quán" ở G5 không có cơ sở. (A-B2, B-4, C-4, K7-2, Z8-2, H9-5)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Phát hiện đúng. Tác giả quyết định V1 không có CI. Cách sửa là đưa mọi phần CI ra khỏi V1, ghi thành Non-Goal, và chuyển các điều kiện mà review đã tìm ra sang Future Improvements, để lần thiết kế CI sau không mắc lại.
*   ***Proposed Edit:***
    *   **Location:** "## Non-Goals" (sau NG6 mới). Thêm:
        > *   **NG7 — Cổng eval trên CI trong V1:** V1 không có workflow GitHub Actions, không có runner gọi API cho CI và không chặn merge tự động. Thiết kế CI để sau V1 (xem Future Improvements).
    *   **Location:** "### CUJ 3" (dòng 75–82). Thay bằng:
        > ### CUJ 3: Phát hành skill qua PR lên GitHub Enterprise
        >
        > *   **Given:** Tổ chức dùng GitHub Enterprise Server (GHES) private repo làm kho skill chung; máy dev có `gh` đã đăng nhập (hoặc `GITHUB_TOKEN`) với quyền mở PR trên repo đó; skill đã có kết quả `eval` đạt ngưỡng ở local.
        > *   **When:** Developer chạy `skillbuilder publish --repo org/skills-registry`.
        > *   **Then:**
        >     1.  Hệ thống mở Pull Request chứa gói skill và bản tóm tắt `eval.report.json` của lần chạy local. V1 không chạy lại eval trên CI; người duyệt PR dựa vào bản tóm tắt này.
        >     2.  Khi PR được duyệt và merge, hệ thống tạo SemVer tag, cập nhật `skills-registry.json`, và đảm bảo các thành viên khác có thể cài đặt ngay bằng `gh skill` hoặc đồng bộ vào `.claude/skills/` và `.github/skills/`.

        Dòng 2 giữ nguyên văn cũ; phần "ai tạo tag" thuộc T10, chưa xử lý trong vòng này.
    *   **Location:** "### 3. …" → mục 4 trong danh sách quét (dòng 169)
        *   **Change:** xóa dòng "4.  Biến môi trường bổ sung cho CI: `SKILLBUILDER_MCP_CONFIG` (nếu chạy trên GitHub Actions không có IDE host)."
    *   **Location:** "### 5. …" (dòng 188)
        *   **Change:** xóa dòng `HeadlessApiAdapter` (đã có trong khối thay thế ở Issue 1).
    *   **Location:** "## Non-Functional Requirements" → Observability (dòng 229–231)
        *   Tiêu đề "**Observability & Deterministic CI Exit Codes:**" → "**Observability & Mã thoát cố định:**".
        *   Dòng 230: xóa "và hỗ trợ xuất tóm tắt Markdown vào `$GITHUB_STEP_SUMMARY` trên GitHub Actions".
        *   Dòng 231: "Mã thoát cố định cho CI:" → "Mã thoát cố định:"; "`2` (lỗi cấu hình/auth/preflight)" → "`2` (lỗi cấu hình/auth/preflight, hoặc người dùng không xác nhận bảng tác động)".
    *   **Location:** "### Alternative F" → Reason (dòng 275)
        *   **Change:** xóa ", kèm biến môi trường `SKILLBUILDER_MCP_CONFIG` dự phòng cho môi trường CI không có IDE host".
    *   **Location:** "### Future Improvements" (sau dòng 292). Thêm:
        > *   **Cổng eval trên CI (GitHub Actions / GHES):** Để sau V1. Khi thiết kế cần giải quyết các điểm review đã nêu: (1) CI chạy cùng harness với local (chính CLI hoặc Claude Agent SDK), không gọi API thẳng; (2) bộ test, kể cả holdout, phải được commit ở nơi CI đọc được, vì `.skillbuilder/` bị gitignore; (3) cấu hình cổng và bộ test cần CODEOWNERS để chính PR không hạ chuẩn được; (4) mã do AI sinh trên runner cần cách ly (xem Alternative G); (5) token cho CI phải mở được PR ở repo khác và kích hoạt được workflow.
    *   **Location:** "## Detailed Implementation Plan" (dòng 298)
        *   **Change:** "→ CI & kiểm thử (`tests/`, `.github/`)" → "→ tài liệu & kiểm thử (`tests/`, `README.md`)".
    *   **Location:** "#### 2." (dòng 317)
        *   **Change:** xóa `SKILLBUILDER_MCP_CONFIG` khỏi danh sách biến môi trường.
    *   **Location:** "#### 11." (dòng 389)
        *   **Change:** "→ `SKILLBUILDER_MCP_CONFIG` (CI)" → xóa.
    *   **Location:** "#### 12." (dòng 392, 399)
        *   **Change:** Tiêu đề → "`src/adapters/runners/clean-room.ts`, `claude-cli-adapter.ts`, `copilot-cli-adapter.ts` (Create)". Xóa dòng `headless-api-adapter.ts`.
    *   **Location:** "#### 16." (dòng 426, 428)
        *   **Change:** xóa "và ghi tóm tắt Markdown vào `$GITHUB_STEP_SUMMARY` khi chạy trong CI"; bỏ `--ci` khỏi danh sách cờ.
    *   **Location:** "#### 17." (dòng 432–437)
        *   **Change:** Tiêu đề → "`README.md` (Create)"; Scope → "Developer Documentation". Xóa dòng `skill-eval-ci.yml`. Dòng `README.md`: "hướng dẫn cấu hình MCP local/CI và luồng HITL" → "hướng dẫn cấu hình MCP local, luồng HITL, và giải thích bảng tác động cùng rủi ro khi chạy trên máy local".
    *   **Location:** "### Verification Plan" → E2E (dòng 456)
        *   **Change:** "kiểm tra `skillbuilder doctor` trên Windows và Linux (GitHub Actions), và chạy thử 1 bài kiểm chứng thực tế trên 1 skill mẫu bằng cả `ClaudeCliAdapter` (local) và `HeadlessApiAdapter` (CI)." → "kiểm tra `skillbuilder doctor` trên máy Windows và Linux, và chạy thử 1 bài kiểm chứng thực tế trên 1 skill mẫu bằng `ClaudeCliAdapter` và `CopilotCliAdapter` trên máy local."

### [Issue 3] [`egm-design`, `egm-comprehension`, `egm-zoom-out`, `egm-implementation-readiness`] - Severity: Blocker

*   **Affected Scope:** [Lines 133-133](docs/designs/skill-builder-agent.md#L133-L133) (T3 — Bộ test để CI chạy)
*   **Discrepancy Description:** `04-eval.suite.yaml` chỉ nằm trong `.skillbuilder/runs/<run-id>/`, bị gitignore, nên CI không có bộ test.
*   **Rationale:** (C-10, K7-3, Z8-3, H9-9)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Khi không có CI, phát hiện này không còn chặn V1. Đề xuất sửa nằm sẵn trong mục Future Improvements mới ở Issue 2 (điểm 2), nên không cần thêm sửa đổi.
    *   **Rủi ro còn lại, chưa xử lý:** test thật do QC viết ở CUJ 2 chỉ nằm trong thư mục run bị gitignore. Xóa `.skillbuilder/` là mất công QC, và đồng đội không dùng lại được bộ test. Nếu muốn giữ, có thể cho `build --hitl-review` chép bộ test ra cạnh skill. Việc này chưa có trong đề xuất.
*   ***Proposed Edit:***
    *   **Location:** —
    *   **Change:** Không thêm; xem Issue 2, Future Improvements điểm 2.

### [Issue 4] [`egm-design`, `egm-zoom-out`, `egm-implementation-readiness`, `egm-codebase-details`] - Severity: Major

*   **Affected Scope:** [Lines 193-193](docs/designs/skill-builder-agent.md#L193-L193), [401-405](docs/designs/skill-builder-agent.md#L401-L405) (T25 — Đặc tả Docker)
*   **Discrepancy Description:** Docker thiếu image, `--tmpfs`, giá trị giới hạn, và yêu cầu đối với runner.
*   **Rationale:** (K7-15, Z8-16, H9-22)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Issue 1 bỏ Docker khỏi V1, nên phát hiện này tự hết. Docker được ghi lại thành Alternative G.
*   ***Proposed Edit:***
    *   **Location:** —
    *   **Change:** Không thêm; xem Issue 1.

### [Issue 5] [`egm-design`] - Severity: Major

*   **Affected Scope:** [Lines 52-52](docs/designs/skill-builder-agent.md#L52-L52) (T22 — PR hạ chuẩn cổng CI)
*   **Discrepancy Description:** Nếu CI đọc config và bộ test từ nhánh PR, người mở PR có thể hạ ngưỡng hoặc xóa test khó.
*   **Rationale:** (K7-17, Z8-18)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Không có cổng CI ở V1 thì không có gì để hạ chuẩn. Điều kiện này đã được ghi vào mục Future Improvements mới ở Issue 2 (điểm 3).
*   ***Proposed Edit:***
    *   **Location:** —
    *   **Change:** Không thêm; xem Issue 2.

### [Issue 6] [`egm-design`, `egm-style`, `egm-comprehension`] - Severity: Major

*   **Affected Scope:** [Lines 222-222](docs/designs/skill-builder-agent.md#L222-L222) (T17 — "Chặn prompt injection")
*   **Discrepancy Description:** "Chặn" là khẳng định không có căn cứ; tách tầng chỉ giảm rủi ro.
*   **Rationale:** (C-12, K7-18, Z8-9)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Cùng một dòng với sửa đổi Security ở Issue 1. Dòng thay thế đã đổi "Chặn" thành "Giảm thiểu" và nêu lớp kiểm soát còn lại. CODEOWNERS cho `scripts/` chưa thêm, vì nó phụ thuộc luồng phát hành (T10).
*   ***Proposed Edit:***
    *   **Location:** —
    *   **Change:** Không thêm; xem Issue 1, sửa đổi Security.

### [Issue 7] [`egm-style`] - Severity: Major

*   **Affected Scope:** [Lines 46-46](docs/designs/skill-builder-agent.md#L46-L46) (T36, phần NG4 — K7-27)
*   **Discrepancy Description:** NG4 vừa nói "theo mặc định" vừa nói "Cấm", và trộn hai ý: vòng lặp không giới hạn và chạy không sandbox.
*   **Rationale:** (K7-27)
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Issue 1 đã tách NG4 thành NG4 (vòng lặp) và NG6 (không sandbox). Phần OCR của T36 (K7-28) chưa xử lý.
*   ***Proposed Edit:***
    *   **Location:** —
    *   **Change:** Không thêm; xem Issue 1, sửa đổi NG4/NG6.

## Chưa xử lý trong vòng này

Các việc sau giữ nguyên trạng thái trong `consolidated_review_report.md`:

*   **Còn chặn:** T4 (đường gọi LLM), T5 (điểm số), T6 (sự kiện kích hoạt và thử nghiệm nhỏ), T7 (MCP), T8 (bước pipeline và danh sách file), T9 (schema), T10 (ai tạo tag), T11 (sinh bộ test).
*   **Lớn:** T12–T16, T18–T21, T23, T24, T26–T35, T37.
*   **Nhỏ:** T38–T40.
*   **Đã nhỏ đi nhờ quyết định này:**
    *   T15: nhãn `procedural`/`scripted` không còn quyết định có dùng sandbox; chỉ còn quyết định có sinh `scripts/` hay không.
    *   T29: quy tắc nhận biết CI không còn cần.
    *   T31: phần workflow CI đã bỏ.
    *   T10: phần token cho CI đã chuyển sang Future Improvements.

Việc có tác động lớn nhất tiếp theo là **T12 (chốt phạm vi V1)**. Nhiều việc chặn còn lại (T7, T8, T9, T10) nhỏ đi đáng kể sau khi cắt phạm vi.
