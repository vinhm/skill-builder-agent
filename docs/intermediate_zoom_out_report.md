# Stage 8: Xem lại phạm vi lần hai — `SkillBuilderAgent` (review lần 2)

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`, toàn bộ (dòng 1–743). Tài liệu chưa sửa kể từ Stage 5 của lần review này.
*   **Reviewer:** `egm-zoom-out` (một phiên mới), theo chuẩn `zoom-out-standard`.
*   **Đầu vào thêm:** báo cáo Stage 5, 6, 7 của lần review này.
*   **Ngày:** 2026-12-11
*   **Kết luận:** 1 lỗi chặn, 16 lỗi lớn, 6 lỗi nhỏ.
    *   Stage 6 và 7 tìm đúng lỗi, nhưng nhiều đề xuất sửa bằng cách **thêm cơ chế**. Ví dụ: danh sách tool mặc định cho 4 MCP server, kho phê duyệt, cache thêm, git worktree, lệnh `install`/`sync`, khoảng tin cậy, bảng theo dõi khoảng 20 giả định.
    *   Hầu hết các lỗi đó có cách sửa nhỏ hơn: xóa phần thừa, đổi một giá trị mặc định, hoặc thêm một quy tắc một dòng.

**Ba thay đổi gốc làm nhiều yêu cầu tự hết:**

1.  **Tắt mặc định cả hai loại script:** `scripts/` do AI sinh, và script của `skill-creator` (Z-5).
2.  **Baseline cache chỉ dùng trong một lần chạy** (Z-8).
3.  **Bỏ `promptfoo`**, theo phương án (a) của A-M1 (Z-4).

Mức độ: 🔴 Chặn · 🟡 Lớn · 🟢 Nhỏ.

--------------------------------------------------------------------------------

## Các yêu cầu bắt buộc để thiết kế chạy được, ở bản nhỏ nhất

| Item | Việc cần làm | Xem |
| :--- | :--- | :--- |
| K-1 | Người dùng tự khai báo tool **đọc** cho từng MCP server; chưa khai báo thì từ chối nguồn đó. Bảng tác động in tên từng tool. Chỉ nhận URL hoặc ID. | Z-1 |
| C-1 | Xóa phần thừa: schema `design`/`optimize`, `03-design.spec.json`, `SkillDesignSpecSchema` | Z-16 |
| C-2 | Một điểm hỏi xác nhận trong core; bỏ `HostExecGuard` và `ExecutionRuntime` | Z-6 |
| C-3 | Năm quy tắc cho CUJ 5, cộng trường `kind` | Z-9 |
| C-5, K-13, K-19 | Quy tắc `resume`: chạy tiếp từ bản tốt nhất; nhận cả `ABORTED` khi bước 1–4 hợp lệ | Z-10 |
| C-6 | Phase 0 làm bằng script tạm; thứ tự phase theo lát dọc | Z-3 |
| K-4 | Tắt script của `skill-creator`; chỉ dùng một bản đã ghim | Z-5, Z-7 |
| K-5 | Hai quy tắc: skill do `build` soạn không được có `allowed-tools`; `--yes` không đủ khi có `scripts/` do AI sinh | Z-5 |
| K-2, A-M8, K-3, K-27 | Sửa câu cho đúng | Z-12, Z-2, Z-20 |
| K-9, A-M1 | Chỉ một đường chấm | Z-4 |
| K-10, K-12, K-13 | Các quy tắc một dòng: đảo tỉ lệ hai tập, `repeats` lẻ, ít nhất 1 case mỗi loại, chọn sàn chất lượng, chừa ngân sách cho `holdout`, ngưỡng lỗi hạ tầng tối thiểu, quá giờ tính là thua | Z-13 |
| K-8 | Phạm vi MCP `user`; quy tắc giữ kết quả tool | Z-12 |
| K-N12, K-N14 | Mỗi mục một dòng | Z-17, Z-18 |
| C-4 | Quyết định: hoãn `userTestCommand` | Z-11 |

## Các yêu cầu mâu thuẫn nhau

| Mâu thuẫn | Nên chọn |
| :--- | :--- |
| B-3 (cache nhánh có skill) ↔ K-9 (tắt cache nhánh có skill) | K-9 |
| A-M2 (bọc script của `skill-creator`) ↔ K-4, K-21 | Bỏ kết luận "chỉ cần bọc" |
| A-M4 (gộp `resume` vào `eval --suite`) ↔ CUJ 2 cần chạy `optimize` sau bước duyệt | Giữ `resume` |
| K-17 (git worktree) ↔ OQ4 và mục 3 (tránh `./.mcp.json`) | Bỏ worktree |
| K-17 (chỉ tính quy tắc (a)) ↔ bài Anthropic (kích hoạt bằng cách đọc `SKILL.md`) | Để Phase 0 quyết |
| K-15 (`install`/`sync`) ↔ NG2, A-M6 | Chỉ ghi giới hạn |
| K-1 (danh sách tool mặc định) ↔ NG3, A-N2 | Người dùng tự khai báo |
| K-2 (`clean` xóa file trong `~/.claude`) ↔ ranh giới với công cụ khác | Không làm |
| B-8 (kho phê duyệt) ↔ A-M10 | Bỏ B-8 |
| B-4 (trạng thái mới) ↔ K-20 (bảng trạng thái) | Dùng `BUDGET_EXCEEDED` đã có |
| B-5 ↔ K-7 ↔ OQ4(b): ba lời giải cho một vấn đề | Phase 0 chọn một |
| K-10 (khoảng tin cậy) ↔ B-1 (đảo tỉ lệ) | B-1 |
| C-N10, K-18 (thêm file vào cây thư mục) ↔ A-M1, A-M4 (xóa chính các file đó) | Cắt trước |
| K-6 (bảng khoảng 20 dòng) ↔ A-M7 (Phase 0 có mục tiêu) | Gộp; chỉ giữ giả định làm đổi kiến trúc |
| Phần B Stage 5 ("khóa mọi kết quả theo hash") ↔ hướng làm gọn của phần A | Chỉ dùng hash khi nó thay được một cơ chế khác |

--------------------------------------------------------------------------------

## Các phát hiện

### 🔴 Z-1. K-1: phải làm, nhưng chỉ phần lõi

*   **Mục:** "### 3. Tầng ingest bằng TypeScript và nguồn qua MCP của Claude Code"; NG3.
*   **Trích:** "chỉ cho phép tool của server đó (`--allowedTools "mcp__<server>"` — cần xác minh cú pháp)"
*   **Vấn đề:** Cho phép cả server tức là cho phép cả tool ghi, chạy bằng danh tính OAuth của người dùng. Ghi ra hệ thống ngoài là loại tác động khác hẳn rủi ro trên máy local mà NG6 nói tới.
*   **Bản nhỏ nhất:**
    *   Người dùng tự khai báo tên các tool đọc cho từng server trong config. Server chưa khai báo thì từ chối nguồn đó.
    *   Bảng tác động in tên từng tool.
    *   Chỉ nhận URL hoặc ID.
*   **Không nên làm:**
    *   Danh sách tool mặc định cho 4 server. SkillBuilder sẽ phải theo dõi tên tool của MCP server bên thứ ba, trái NG3.
    *   Bộ đếm lượt gọi tool tự viết.
*   **Nếu Phase 0 cho thấy không chọn được từng tool:** cắt nguồn MCP (Z-12).

### 🟡 Z-2. Nhiều yêu cầu chỉ là lớp vá quanh giới hạn của `claude -p`; kiểm cờ CLI có sẵn trước

*   **Mục:** "### 1." (đoạn "Gọi LLM"); OQ4.
*   **Trích:** "gọi LLM qua chính `claude` CLI đã đăng nhập (`claude -p`), không cần API key và không thêm SDK"
*   **Vấn đề:** Nhiều vấn đề có thể chỉ là một cờ của CLI (đều cần xác minh):
    *   chọn từng tool MCP (K-1);
    *   luật chặn theo đường dẫn (K-3, B-6);
    *   chọn nguồn cấu hình, thay cho "hồ sơ eval" (OQ4, B-5);
    *   không lưu phiên (K-2);
    *   tên model trong stream JSON (K-16).
*   **Đề xuất:**
    *   Gom thành một mục Phase 0: "CLI có những cờ nào".
    *   Có cờ: mỗi vấn đề chỉ còn một dòng cấu hình.
    *   Không có cờ: ghi giới hạn vào bảng Risks. Không dựng shim, kho phê duyệt hay bộ dọn `~/.claude`.
    *   K-7 (thêm Alternative "Agent SDK") nên làm. V1 vẫn chỉ có một runner.

### 🟡 Z-3. Phase 0 đang phình to; thứ tự phase nên theo lát dọc

*   **Mục:** "### Phase 0"; "### Thứ tự thực hiện theo phase".
*   **Trích:** "Kiểm chứng các giả định mà cả thiết kế dựa vào, trước khi dựng kiến trúc."
*   **Vấn đề:** Các báo cáo muốn thêm vào Phase 0 khoảng 10 kiểm chứng, cộng một bảng theo dõi khoảng 20 giả định. Phase 0 thành một dự án riêng.
*   **Đề xuất:**
    *   Phase 0 chỉ giữ 5 giả định mà nếu sai thì phải đổi kiến trúc:
        1.  quy tắc nhận biết kích hoạt;
        2.  `dontAsk` cùng `--allowedTools` chặn được thật, kể cả khi chọn từng tool MCP;
        3.  cách tắt cấu hình cấp user (OQ4);
        4.  `skill-creator` chạy được ở chế độ `-p`;
        5.  stream JSON chứa kết quả tool.
    *   Kiểm chứng `skills-ref-ts` và bố cục `gh skill` chuyển xuống lát đóng gói.
    *   Ghi rõ Phase 0 làm bằng script tạm.
    *   Đổi thứ tự phase theo lát dọc (A-M3).

### 🟡 Z-4. K-9 càng cho thấy nên bỏ `promptfoo`

*   **Mục:** "### 5." → "Dùng `promptfoo` cho phần nào"; Alternative D2; NG2.
*   **Trích:** "*`promptfoo` làm:* chạy ma trận case × provider"; "V1 chỉ có một cổng chấm (`promptfoo`)"
*   **Vấn đề:**
    *   Sau K-9, `promptfoo` chỉ còn chạy vòng lặp "case × 2 nhánh".
    *   Phải tắt telemetry, đổi nơi lưu kết quả, tắt cache và ghim phiên bản.
    *   B-3 và K-9 mâu thuẫn nhau.
*   **Đề xuất:**
    *   `EvalEngine` thành một vòng lặp nhỏ dùng `ClaudeCliAdapter` và `LlmProvider`.
    *   Sửa NG2 và Alternative D2; ghi rõ đây là điểm đổi so với brief.
    *   Nếu vẫn giữ `promptfoo`: bộ chấm nằm ngoài nó, tắt cache, không thêm lớp canh nhà cung cấp.

### 🟡 Z-5. Hai mặc định "bật script" là gốc của phần lớn các yêu cầu an toàn (Stage 5 bỏ sót)

*   **Mục:** "#### 2."; "### 6.".
*   **Trích:** "`design.allowScriptGeneration` | boolean | `true`"; "`skillCreator.allowScripts` | boolean | `true` nếu máy có Python"
*   **Vấn đề:** Các yêu cầu K-4, K-5, B-6, B-8, A-M10 đều xuất phát từ việc mặc định cho chạy script. Nút thắt 1 và 2 không cần skill có `scripts/`.
*   **Đề xuất:**
    *   Đổi cả hai mặc định thành `false`. Khi đó:
        *   phần "lách ngân sách" của K-4 được đóng;
        *   câu "không cần Python" thành đúng cho đường mặc định (K-21);
        *   B-6 và B-8 không cần cho V1.
    *   K-5 chỉ còn hai quy tắc:
        *   skill do `build` soạn không được có `allowed-tools`: validator báo lỗi, bộ sửa không được thêm trường này;
        *   `--yes` không đủ khi lần chạy có `scripts/` do AI sinh.
    *   Skill viết tay có `allowed-tools`: chỉ cần in trường này trong mô tả PR.

### 🟡 Z-6. Đặt việc xác nhận ở một chỗ trong core; bỏ `HostExecGuard` và `ExecutionRuntime`

*   **Mục:** "### 5."; "#### 6.".
*   **Trích:** "Xác nhận tác động trước khi chạy (`HostExecGuard`, hiện thực `ExecutionRuntime`)"; "gọi `ImpactConfirmer` trước `eval`/`optimize`"
*   **Đề xuất:**
    *   Mọi lượt gọi agent đều đi qua một port do orchestrator gọi. Vì vậy orchestrator dựng `ImpactSummary` và hỏi một lần, ngay đầu mỗi lần `build`, `eval` hay `resume`.
    *   Chỉ hỏi lại trước `eval` khi skill có `scripts/`.
    *   `ExecutionRuntime` chỉ còn phục vụ `userTestCommand`; hoãn lệnh này (Z-11) thì bỏ được cả port lẫn adapter.

### 🟡 Z-7. K-4: chỉ giữ một nguồn `skill-creator` là bản đã ghim

*   **Mục:** "### 4."
*   **Trích:** "Nguồn `skill-creator`: mặc định là bản người dùng đã cài vào Claude Code; `skillCreator.path` cho phép chỉ tới một bản đã ghim."
*   **Đề xuất:**
    *   Chỉ một đường: chép bản ghim vào `<workspaceDir>/.claude/skills/skill-creator/`, chỉ cho bước `design` và bộ sửa. Không cần cài ở cấp user nữa, nên số đo trigger không bị lệch.
    *   Phương án dự phòng khi `skill-creator` không chạy được với `-p`: dùng prompt thường trong `design.md`.

### 🟡 Z-8. Cache baseline dùng chung giữa các lần chạy là tối ưu sớm; K-16 tự hết (Stage 5 bỏ sót)

*   **Mục:** "### 2."; "### 5."
*   **Trích:** "Baseline cache dùng chung giữa các lần chạy cũng ghi bằng file tạm rồi đổi tên."
*   **Vấn đề:** Mỗi lần `build` sinh bộ test mới, nên cache dùng chung hầu như không trúng. Đổi lại phải xử lý model, tool, cấu hình, hạn dùng, và hai tiến trình ghi cùng lúc.
*   **Đề xuất:**
    *   Đặt cache trong `runs/<run-id>/`.
    *   Bỏ `.skillbuilder/cache/`.
    *   Ghi model thật vào `manifest.json`; nếu `resume` thấy model khác thì chạy lại baseline.

### 🟡 Z-9. CUJ 5 chỉ cần năm quy tắc

*   **Mục:** "### CUJ 5"; bảng trạng thái.
*   **Đề xuất:**
    1.  `RunManifestSchema` thêm trường `kind: "build" | "eval"`.
    2.  `eval` chép thư mục skill vào `runs/<run-id>/skill/`; `test-gen` đọc bản chép đó. Không có bước ingest.
    3.  `eval` không chia tập: chấm mọi case một lần.
    4.  `eval` không bao giờ chạy `optimize` hay đóng gói, kể cả khi `resume`. Cột "Đóng gói?" ghi "chỉ `build`".
    5.  `publish` từ một run `eval` lấy `runs/<run-id>/skill/`.

### 🟡 Z-10. `resume`: A-M4 sai một phần; C-5, K-11, K-13 đều có bản nhỏ

*   **Mục:** "### 2."; "### CUJ 2".
*   **Trích:** "Resume luôn chạy lại `eval` từ vòng 0"; "File khóa `.lock` (PID, tên máy, thời điểm)"
*   **Vấn đề:** Sau bước duyệt bộ test ở CUJ 2, `resume` phải chạy cả `optimize`, nên không gộp được vào `eval`. Phần A-M4 nói về `.lock` thì đúng.
*   **Đề xuất:**
    *   Ghi rõ `resume` bắt đầu từ `runs/<run-id>/skill/`, tức bản tốt nhất đến lúc đó.
    *   `resume` nhận thêm `ABORTED` khi bước 1–4 hợp lệ.
    *   Sửa G1 thành "chạy tiếp từ `eval`".
    *   K-11: ghi số lần chấm `holdout` và các điểm trước đó vào `optimize.history.json` và mô tả PR. `publish` chỉ lấy bản chép trong run và so với `checksums`; không cần digest mới.
    *   `.lock`: bỏ, hoặc chỉ tạo file độc quyền.

### 🟡 Z-11. Hoãn `userTestCommand`; K-17 (git worktree) kéo eval ra xa môi trường sạch

*   **Mục:** "### 5."; "### 3."; "## The Problem".
*   **Trích:** "bao gồm cả việc chạy unit/integration test trên code do agent sinh ra"; "(b) agent đọc `<skillDir>/SKILL.md` bằng tool đọc file hoặc lệnh shell"
*   **Vấn đề:**
    *   Worktree đưa `CLAUDE.md`, `.mcp.json` và skill cấp dự án vào eval, và agent có thể sửa mã của dự án.
    *   "Chỉ tính quy tắc (a)" có thể bỏ sót kích hoạt thật. Bài Anthropic tả việc kích hoạt bằng cách đọc `SKILL.md` qua Bash.
*   **Đề xuất:**
    *   Hoãn `userTestCommand`; chuyển ý "chạy unit/integration test" sang Future hoặc NG.
    *   Fixture: hoặc hoãn cùng, hoặc một câu định nghĩa ("đường dẫn tương đối, được chép vào thư mục tạm; hash theo nội dung").
    *   Để Phase 0 quyết về quy tắc (b).

### 🟡 Z-12. Chi phí của nguồn MCP đã tăng: làm ở lát cuối, và có thể cắt

*   **Mục:** "### 3."; NFR.
*   **Vấn đề:** Đã có thêm yêu cầu K-1, K-2, K-8 và ngoại lệ khi che secret, trong khi nguồn MCP chỉ phục vụ nút thắt 1. CUJ 5 không cần nó.
*   **Đề xuất:**
    *   Làm ở lát cuối của `build`, và ghi rõ có thể cắt khỏi V1. Đường thay thế: người dùng xuất trang ra Markdown rồi dùng `--source` local.
    *   K-2 bản nhỏ:
        *   sửa câu về `SecretRedactor`;
        *   Phase 0 kiểm cờ không lưu phiên;
        *   không xóa file trong `~/.claude`;
        *   ghi loại tài khoản vào README hoặc NFR.
    *   K-8 bản nhỏ:
        *   README hướng dẫn thêm server ở phạm vi `user`;
        *   `doctor` chạy `claude mcp list` từ một thư mục tạm;
        *   giữ mọi kết quả tool thành công, mỗi kết quả một dòng provenance.

### 🟡 Z-13. Cổng đạt/không đạt: nhận các quy tắc một dòng, bỏ phần thêm cơ chế

*   **Mục:** "### 5."; NFR; "#### 7."
*   **Nên nhận:**
    *   Đảo tỉ lệ hai tập (B-1).
    *   Không có lần kích hoạt nào thì precision bằng 0.
    *   `repeats` chỉ nhận số lẻ.
    *   Mỗi tập có ít nhất 1 case cho mỗi loại.
    *   Chọn một sàn chất lượng và ghi lý do.
    *   Chừa ngân sách cho lần chấm `holdout`.
    *   Ngưỡng lỗi hạ tầng có số tuyệt đối tối thiểu.
    *   Lượt quá giờ ở nhánh có skill tính là thua.
    *   Hết hạn mức gói thuê bao dùng `BUDGET_EXCEEDED` đã có.
*   **Bỏ cho V1:**
    *   khoảng tin cậy;
    *   chấm `holdout` theo đợt;
    *   chỉ so điểm trên những case chạy xong ở cả hai vòng.
*   **K-10 có một ý sai:** "#### 7." đã chia tập theo từng loại case. Stage 7 chỉ đọc dòng 1–421 nên không thấy.

### 🟡 Z-14. Nếu nhận B-2, `analyze` chỉ còn một nơi dùng; cân nhắc gộp vào `design` (Stage 5 bỏ sót)

*   **Mục:** "#### 7."; "### 4."
*   **Đề xuất:**
    *   Nếu `test-gen` đọc thẳng `01-sources/*.md` (B-2), thì gộp `analyze` vào `design` (pipeline còn 6 giai đoạn), hoặc ghi rõ lý do giữ.
    *   Bỏ hai phần thêm của B-2: model riêng cho `test-gen`, và tín hiệu "`analyze` có thể đã bỏ sót".

### 🟡 Z-15. A-M2 (Stage 5) đi ngược K-4 và K-21

*   **Mục:** "### Alternative A"
*   **Vấn đề:** Các script eval của `skill-creator` tự gọi `claude`, nằm ngoài ngân sách, ngoài danh sách tool và ngoài bảng tác động. Bọc chúng làm mất đúng những gì G4 và G5 hứa.
*   **Đề xuất:** Giữ việc viết lại lý do loại và phép so ở Phase 0. Bỏ kết luận "chỉ cần bọc script".

### 🟡 Z-16. C-1: sửa bằng cách xóa

*   **Đề xuất:** Mục 1 chỉ kể `analyze`, `test-gen` và bộ chấm. Bỏ schema `design`/`optimize`, `03-design.spec.json` và `SkillDesignSpecSchema`.

### 🟡 Z-17. K-15 (`install`/`sync`) là một trình quản lý gói mới; chỉ nên ghi giới hạn

*   **Đề xuất:**
    *   Ghi vào NG và CUJ 4: "`rollback` chỉ đổi kho; dự án đã chép phải tự chép lại".
    *   Ưu tiên A-M6: chọn bố cục kho sao cho `gh skill` hoặc `/plugin` cập nhật được.
    *   K-N12 (`gh auth token --hostname`) cần làm.

### 🟢 Z-18. Lệnh `package` và file `07-package.manifest.json` thừa (Stage 5 bỏ sót)

*   **Đề xuất:**
    *   Bỏ cả hai. `publish` tự tính phiên bản và checksum.
    *   Không ghi đè `.claude/skills/<name>/` đã có; in đường dẫn của bản trong run.

### 🟢 Z-19. Config: bỏ lớp biến môi trường `SKILLBUILDER_*`

*   **Đề xuất:** Thứ tự ưu tiên còn: cờ CLI > file > mặc định. Biến môi trường chỉ dùng cho secret và `GITHUB_API_URL`. Chỉ thêm một khóa mới: danh sách tool đọc MCP.

### 🟢 Z-20. Sửa tài liệu: cắt trước, bổ sung sau

*   **Đề xuất:**
    *   Cho cây thư mục và bảng trạng thái khớp với phần còn lại sau khi cắt.
    *   Bảng "giai đoạn | đọc | ghi" (K-18) nên thêm nếu ngắn.
    *   K-27: xóa nửa đầu câu về prompt injection.
    *   C-N14: chạy lint trên máy, hoặc thêm workflow lint/test cho chính repo công cụ. Ghi rõ đây không phải cổng eval mà NG7 đã hoãn.

### 🟢 Z-21. Case trigger không cần chạy ở nhánh không skill (Stage 5 bỏ sót)

*   **Đề xuất:** Case trigger chỉ chạy nhánh có skill. Chỉ giữ các lượt nhánh không skill làm đầu dò môi trường bị nhiễm (B-5) nếu Phase 0 không tắt được cấu hình cấp user bằng cờ.

### 🟢 Z-22. Hoãn B-9, bỏ B-10; K-14 làm bản nhỏ

*   **Đề xuất:**
    *   Hoãn B-9, vì nó bắt `eval` phải đọc kho skill.
    *   Bỏ B-10.
    *   K-14: dùng tỉ lệ an toàn cho chữ không phải ASCII, chừa chỗ cho system prompt, và ghi ở mục 5 rằng prompt đi qua stdin.

### 🟢 Z-23. Chỉ số thành công: chỉ thêm chữ, không thêm code đo

*   **Đề xuất:**
    *   Ghi "cận trên; xem OQ4" tại S2.
    *   Báo riêng điểm trên các case do người viết.
    *   Chỉ số thời gian cho nút thắt 1 đo bằng tay trên 2–3 skill.
    *   Thêm một dòng nói rõ V1 giải nút thắt nào (K-24).

--------------------------------------------------------------------------------

## Những gì Stage 5 nói sai hoặc bỏ sót

*   **Nói sai một phần:**
    *   A-M4 (Z-10);
    *   A-M2 (Z-15);
    *   A-M10: chỉ cần một điểm hỏi, không cần hai (Z-6);
    *   "nên giữ nguồn MCP" chưa tính các chi phí mới (Z-12).
*   **Bỏ sót:**
    *   cache baseline dùng chung giữa các lần chạy (Z-8);
    *   hai mặc định bật script (Z-5);
    *   hai nguồn `skill-creator` (Z-7);
    *   lệnh `package` (Z-18);
    *   lớp biến môi trường `SKILLBUILDER_*` (Z-19);
    *   `analyze` chỉ còn một nơi dùng (Z-14);
    *   case trigger chạy ở nhánh không skill (Z-21).
*   **Phần B của Stage 5 tự kéo ngược hướng của phần A:** B-3, B-6, B-8, B-9, và đoạn "điểm chung" về hash.

## Bảng phân loại mọi item

| Item | Phân loại | Xem |
| :--- | :--- | :--- |
| C-1 | Cần (xóa) | Z-16 |
| C-2 | Cần (một điểm hỏi) | Z-6 |
| C-3 | Cần (5 quy tắc, `kind`) | Z-9 |
| C-4 | Cần quyết định (hoãn `userTestCommand`) | Z-11 |
| C-5 | Cần (một dòng) | Z-10 |
| C-6 | Cần (lát dọc) | Z-3 |
| C-N1–C-N17 | Chỉ sửa chữ; C-N10 cắt trước; C-N11, C-N12, C-N13, C-N15 xem Z-18–Z-21 | — |
| K-1 | Cần, thu nhỏ | Z-1 |
| K-2 | Thu nhỏ | Z-12 |
| K-3 | Chỉ sửa chữ (thêm luật đường dẫn nếu CLI có) | Z-2 |
| K-4 | Cần | Z-5, Z-7 |
| K-5 | Thu nhỏ (2 quy tắc) | Z-5 |
| K-6 | Thu nhỏ (gộp vào Phase 0) | Z-3 |
| K-7 | Chỉ thêm chữ | Z-2 |
| K-8 | Thu nhỏ | Z-12 |
| K-9 | Cần quyết định (theo A-M1 (a)) | Z-4 |
| K-10 | Thu nhỏ (có một ý sai) | Z-13 |
| K-11 | Thu nhỏ (publish từ bản chép) | Z-10 |
| K-12, K-13 | Cần (nhỏ) | Z-13, Z-10 |
| K-14 | Thu nhỏ | Z-22 |
| K-15 | Bỏ (chỉ ghi giới hạn) | Z-17 |
| K-16 | Tự hết (cache trong một lần chạy) | Z-8 |
| K-17 | Bỏ phần lớn | Z-11 |
| K-18 | Thu nhỏ | Z-20 |
| K-19–K-25, K-27 | Chỉ sửa chữ | Z-20 |
| K-26 | Chỉ thêm chữ | Z-23 |
| K-N1–K-N15 | Chỉ sửa chữ; K-N12, K-N14 là cần | Z-17, Z-18 |
| A-M1 | Đồng ý, chọn (a) | Z-4 |
| A-M2 | Sửa | Z-15 |
| A-M3 | Đồng ý | Z-3 |
| A-M4 | Sửa | Z-10 |
| A-M5 | Tác giả đã quyết; không mở rộng thêm | Z-17 |
| A-M6 | Đồng ý | Z-17 |
| A-M7 | Đồng ý, có giới hạn | Z-3 |
| A-M8, A-M9 | Đồng ý (sửa chữ) | Z-12, Z-23 |
| A-M10 | Đồng ý, gọn hơn | Z-6 |
| A-N1–A-N4 | Đồng ý | — |
| B-1 | Thu nhỏ (chỉ đảo tỉ lệ) | Z-13 |
| B-2 | Thu nhỏ (cân nhắc gộp `analyze`) | Z-14 |
| B-3 | Hoãn | Z-4 |
| B-4 | Thu nhỏ | Z-13 |
| B-5 | Chờ Phase 0 | Z-2, Z-21 |
| B-6 | Hoãn | Z-5 |
| B-7 | Thay bằng bản chép và `checksums` | Z-10 |
| B-8 | Bỏ | Z-5 |
| B-9 | Hoãn | Z-22 |
| B-10 | Bỏ | Z-22 |
| B-11 | Đồng ý (sửa chữ) | Z-12 |
