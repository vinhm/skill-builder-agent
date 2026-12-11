# Stage 8: Xem lại phạm vi lần hai — `SkillBuilderAgent`

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`, toàn bộ (dòng 1–462). Tài liệu **chưa được sửa** kể từ Stage 5. Vì vậy reviewer xét các phần mà Stage 6 và Stage 7 *yêu cầu thêm vào*, chứ không xét phần đã thêm.
*   **Reviewer:** reviewer phạm vi và độ đơn giản (`egm-zoom-out`), theo chuẩn `zoom-out-standard`. Đây là một phiên mới, không nhớ gì từ Stage 5.
*   **Đầu vào thêm:** `zoom_out_report.md` (Stage 5), `comprehension_report.md` (Stage 6), `critic_report.md` (Stage 7).
*   **Ngữ cảnh nền:** `concepts_brief.md`, 4 file trong `goldfish_context/`.
*   **Ngày:** 2026-12-11
*   **Kết luận:** **Chưa đạt.** Tài liệu chưa sửa nên các lỗi chặn của Stage 5 vẫn còn. Về các phần Stage 6 và 7 đề nghị thêm:
    *   3 lỗi chặn và 7 lỗi lớn là thật sự cần. Gần như tất cả đều sửa được theo cách làm thiết kế **nhỏ đi**.
    *   Khoảng 1/3 lỗi lớn của Stage 7 đòi làm rõ đúng những phần mà Stage 5 đề nghị hoãn: MCP, registry, rollback, dashboard, hai target.
    *   Nếu làm nguyên văn mọi đề xuất (kể cả phần B của Stage 5), V1 có thêm khoảng 12 cơ chế mới: proxy lọc mạng ra; allowlist hoặc file khóa MCP; cú pháp URI `mcp://` và lớp ánh xạ tool; workflow chạy sau merge; quy ước tag; eval riêng cho từng target; bộ skill "hàng xóm" kèm hash; tập test thứ ba; bộ quét trước khi publish; thiết kế thống kê; image Docker theo toolchain từng dự án; port lưu trữ và credential cho V2.

**Quy ước mức độ:** với phần cần thêm, mức độ = thiết kế hỏng tới đâu nếu thiếu nó. Với phần làm phình, mức độ = thiết kế phình tới đâu nếu làm nguyên văn. 🔴 Chặn · 🟡 Lớn · 🟢 Nhỏ.

**Thứ tự nên sửa (theo reviewer):**

1.  Ghi quyết định phạm vi V1: theo phần A của Stage 5, cộng Z8-27, Z8-28, Z8-31. Nói rõ đề xuất nào của phần B được hoãn theo.
2.  Làm thử nghiệm nhỏ A-M2 (đo trigger thật trên 1 skill, 2 CLI). Thử nghiệm này cũng làm contract test cho parser (K7-4) và cho số liệu thật cho K7-5, K7-16.
3.  Vá Z8-1 đến Z8-10 theo dạng nhỏ nhất.
4.  Viết mục Risks, chỉ số cho Goals và Alternatives, chỉ cho phần còn lại.
5.  Sửa tên gọi và văn phong sau cùng.

## Đánh giá theo tiêu chí

*   **Đủ ngữ cảnh: Đạt.** Người đọc mới ở Stage 6 tóm tắt lại được mọi phần.
*   **Bám vấn đề gốc: Đạt một phần.** Stage 6/7 không làm lệch vấn đề gốc (chưa đo được chất lượng skill). Nhưng nhiều yêu cầu của Stage 7 nằm ở phần xa vấn đề gốc (MCP, registry, hai target). Làm chúng trước là đầu tư sai chỗ.
*   **Đơn giản: Có rủi ro.** Nhiều đề xuất của Stage 7 giải vấn đề thật bằng cách thêm cơ chế, trong khi có thể giải bằng cách bỏ bớt (Z8-3, Z8-8, Z8-18, Z8-29).
*   **Đúng độ cao:** Một số yêu cầu đi quá sâu cho tài liệu thiết kế ở giai đoạn này: khoảng tin cậy thống kê (K7-5), chính sách retry/429 (K7-16), tóm tắt nhiều tầng (K7-19).
*   **Dùng lại thứ có sẵn:** CODEOWNERS và revert PR của GitHub/GHES; file cấu hình gốc của `promptfoo` làm bộ test; lớp provider của `promptfoo`; `skills-ref-ts` (brief có nêu); các skill đã có trong repo đích; Claude Code plugin marketplace (README `anthropics/skills`, chỉ để tham khảo).

Thư mục `SkillBuilderAgent` chỉ có tài liệu, chưa có mã nguồn, nên không có gì nội bộ để dùng lại.

--------------------------------------------------------------------------------

## Nhóm 1: Cần để thiết kế chạy được (nên làm ở dạng nhỏ nhất)

### 🔴 Z8-1. Ranh giới cách ly là cần, nhưng đề xuất của K7-1 vẫn giữ hai đường chạy mà Stage 5 muốn gộp

*   **Đề nghị từ:** K7-1, C-7 (trùng A-B1, B-1)
*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"
*   **Trích:** "Mặc định chạy trong Docker container (`--network=none`, `--read-only`, `--cap-drop=ALL`, giới hạn CPU/RAM/timeout)"
*   **Vì sao cần:** Tài liệu không nói agent CLI chạy ở đâu. Thiếu điều này thì NG4 và phần Security không giữ được.
*   **Dạng nhỏ nhất:** Một ranh giới duy nhất: agent CLI, workspace và skill cùng chạy trong container; credential duy nhất đưa vào là key gọi model, qua biến môi trường. Nhờ vậy bỏ được `clean-room.ts`, hai tầng `procedural`/`scripted`, port `ExecutionRuntime` và `--allow-host-exec`. Máy không có Docker thì dừng an toàn với mã `2`. C-5 (đăng nhập trong HOME tạm) cũng tự hết.
*   **Phần thừa:** K7-1 đề nghị đổi tên tầng `procedural` và đổi lời hứa thành "xác nhận danh sách file `scripts/`". Cách này chỉ đổi lời, vẫn giữ hai đường chạy và cờ chạy trên host, ngược A-B1. "Proxy allowlist" cho mạng ra là thành phần vận hành mới (B-1 có tính chi phí này, A-B1 thì không). V1 phải chọn rõ: làm proxy, hoặc ghi vào rủi ro còn lại "container có mạng ra ngoài, không mount gì của host, không có credential nào khác".

### 🔴 Z8-2. Harness trên CI là cần; cách sửa là xóa bớt

*   **Đề nghị từ:** K7-2, C-4; phần credential của C-5 và K7-26 (trùng A-B2, B-4)
*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"
*   **Trích:** "`HeadlessApiAdapter` (mặc định trên GitHub Actions/CI): gọi trực tiếp qua API key"
*   **Vì sao cần:** Cổng CI ở CUJ 3 đang đo một hệ khác với hệ người dùng thật sự chạy.
*   **Dạng nhỏ nhất:** Bỏ `HeadlessApiAdapter`, `headless-api-adapter.ts`, `OPENAI_API_KEY` và GitHub Models. Trên CI chạy đúng CLI bằng key, trong cùng container như Z8-1. Nếu Copilot không chạy được trên CI, ghi một câu: "V1 không chặn cổng Copilot trên CI".
*   **Phần thừa:** B-4 đề nghị ghi trường `harness` vào registry và dashboard, nhưng registry đã được đề nghị hoãn (A-M3). Trường `harness` chỉ cần nằm trong `eval.report.json`, và chỉ khi còn giữ điểm Copilot đo ở local.

### 🔴 Z8-3. Bộ test phải được commit. Stage 5 bỏ sót điểm này

*   **Đề nghị từ:** K7-3, C-10
*   **Mục:** "### 2. Hợp đồng dữ liệu giữa 8 giai đoạn (Versioned Artifact Contracts)"
*   **Trích:** "thư mục `.skillbuilder/` mặc định nằm trong `.gitignore`"
*   **Vì sao cần:** Bậc 1 trong V1 tối giản của Stage 5 là "`eval` và cổng CI cho mọi thư mục skill". Bậc này không chạy được nếu bộ test chỉ nằm trong thư mục bị gitignore, và Stage 5 không nói bộ test để ở đâu.
*   **Dạng nhỏ nhất:** Commit bộ test cạnh skill, ngoài thư mục được phát hành. Viết bộ test thẳng ở định dạng cấu hình gốc của `promptfoo`, nhờ đó bỏ được `EvalSuiteSchema` riêng và bước chuyển đổi mà K7-5 (CT-M4) hỏi (README promptfoo ghi "Automate checks in CI/CD"). `.skillbuilder/runs/` chỉ còn giữ trace tạm. Không có bộ test thì trả mã `2`.
*   **Phần thừa:** "Tách holdout sang chỗ bộ tối ưu không đọc được (nhánh/repo được bảo vệ, hoặc secret của CI)" là thêm hạ tầng chỉ để giấu một file; không cần nếu bộ sửa không có quyền đọc file (Z8-29). "Dùng cache của Actions cho baseline" là tối ưu trước khi đo; V1 nên bỏ.

### 🟡 Z8-4. Máy trạng thái và mã thoát cần sửa; sửa bằng cách bớt trạng thái

*   **Đề nghị từ:** K7-7, C-2 (trùng B-10, A-M7)
*   **Mục:** "### 2. Hợp đồng dữ liệu giữa 8 giai đoạn (Versioned Artifact Contracts)"
*   **Trích:** "Khi dừng ở bước `test-gen` (do cờ `--hitl-review` hoặc vòng `optimize` gặp điểm đi ngang)"
*   **Vì sao cần:** Câu này tự mâu thuẫn, vì `optimize` chạy sau `test-gen`.
*   **Dạng nhỏ nhất:** Chỉ một điểm dừng chờ người duyệt: có cờ `--hitl-review` thì dừng sau `test-gen` với mã `4`. Đi ngang, hết số vòng, chạm trần đều trả mã `3` kèm báo cáo, không quay lui. `resume <run-id> --from eval` luôn chạy lại eval từ đầu. Bỏ resume từ bất kỳ bước nào (A-M7). Khi đó bảng trạng thái K7-7 đề nghị chỉ còn vài dòng.
*   **Phần thừa:** "Hủy điểm cũ khi hash bộ test đổi" không cần, vì resume luôn chạy lại eval và cache baseline đã khóa theo `testCaseHash`. Báo cáo phân loại nguyên nhân (B-10) là logic mới, nên hoãn.

### 🟡 Z8-5. Điểm số cần được định nghĩa, nhưng chưa cần thiết kế thống kê

*   **Đề nghị từ:** K7-5, C-3 (trùng A-N2, B-9)
*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"
*   **Trích:** "`Score = 0.50 * TriggerF1 + 0.50 * QualityDeltaVsBaseline`"
*   **Vì sao cần:** Mã `1` và CUJ 1 dựa vào điểm này. Phải có: thang đo và cách chấm `QualityDeltaVsBaseline`; điểm của tập nào được so với ngưỡng; một ngưỡng tạm.
*   **Phần thừa:** chạy lặp k lần kèm khoảng tin cậy; `epsilon` gắn theo độ lệch đo được; khóa cache mở rộng (sampling, phiên bản CLI, system prompt, bộ skill đồng hành); mức sàn riêng cho từng chỉ số (B-9).
*   **V1 nhỏ:** Một công thức (Z8-27). Số lần chạy lặp là một tham số cố định (cần xác minh `promptfoo` có hỗ trợ không). Bỏ phát hiện "đi ngang" theo `epsilon`, vì Stage 5 đã chọn trần số vòng cố định cộng người duyệt. Độ dao động thật lấy từ thử nghiệm A-M2, không đoán trước.

### 🟡 Z8-6. Cách gọi LLM là cần; dùng lại thứ có sẵn thay vì thêm adapter

*   **Đề nghị từ:** K7-8, C-9 (trùng A-M8)
*   **Mục:** "#### 4. `src/core/ports/interfaces.ts` (Create)"
*   **Trích:** "`LlmProvider`: `generateStructured<T>(prompt, schema): Promise<T>`."
*   **Vì sao cần:** `analyze`, `design`, `test-gen`, `optimize` đều gọi model, nhưng tài liệu không nói gọi bằng đường nào.
*   **Dạng nhỏ nhất:** Dùng lại lớp provider của `promptfoo` (đã là dependency; README nêu Azure, Bedrock), hoặc chính `claude -p` chạy trong container. Cả bước sinh lẫn bước eval chỉ có một đường xác thực.
*   **Phần thừa:** Cổng có "model, endpoint, credential, giới hạn" (K7-8) chấp nhận được nếu chỉ là khóa cấu hình. "Model chấm khác model sinh" cũng chỉ là một khóa cấu hình.

### 🟡 Z8-7. Phải chốt bộ sửa được sửa những file nào; nên chọn hẹp

*   **Đề nghị từ:** K7-14, C-13
*   **Mục:** "#### 8. `src/core/stages/optimize.ts` & `src/core/scoring/scorer.ts` (Create)"
*   **Trích:** "cho bộ đề xuất sửa `SKILL.md`/`references/`/`scripts/`"
*   **Dạng nhỏ nhất:** V1 chỉ cho sửa `SKILL.md`, đúng như CUJ 1 và cây artifact đang viết. Cho sửa `scripts/` nghĩa là mỗi vòng sinh mã mới chưa ai duyệt, kéo theo đề xuất "PR đánh dấu phần mã mới". Hệ quả: `UnitTestPassRate` không còn tối ưu được, thêm một lý do cho Z8-27.

### 🟡 Z8-8. Holdout bị rò là vấn đề thật, nhưng chia ba tập là thừa

*   **Đề nghị từ:** K7-6 (trùng B-5)
*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"
*   **Trích:** "dừng ngay và rollback về vòng tốt nhất nếu điểm `holdout` giảm"
*   **Vấn đề với đề xuất:** Chia ba tập nghĩa là thêm một tập, thêm cấu hình, cần nhiều test hơn.
*   **Cách nhỏ hơn — bỏ hẳn một cơ chế:** vòng lặp không đọc holdout; dừng khi hết số vòng cố định; chọn vòng tốt nhất theo điểm tập `optimization`; chạy holdout một lần ở cuối làm cổng. Đây đúng là định nghĩa trong brief: holdout "chỉ dùng chấm cổng cuối".
*   **Phần còn lại của K7-6:** gắn nhãn "chỉ có test AI sinh" rẻ, nên giữ. "Bắt buộc tối thiểu N test do người viết" là chính sách, để vào Open Questions.

### 🟡 Z8-9. Phần prompt injection cần sửa lời; bộ quét trước khi publish là thừa

*   **Đề nghị từ:** K7-18, C-12
*   **Mục:** "## Non-Functional Requirements"
*   **Trích:** "Chặn prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống"
*   **Phần cần:** Đổi "chặn" thành "giảm thiểu". Ghi người duyệt PR là lớp kiểm soát chính. Dùng CODEOWNERS cho `scripts/` (tính năng có sẵn).
*   **Phần thừa:** Bộ quét trước khi publish (lệnh mạng, URL lạ, đường dẫn nhạy cảm) là bộ quét heuristic hoàn toàn mới, dễ tạo cảm giác an toàn giả như chữ "Chặn" hiện nay. Nên hoãn.

### 🟡 Z8-10. Cần nói rõ "8 giai đoạn", nhưng không nên thêm artifact có version chỉ để đủ 8

*   **Đề nghị từ:** C-1, K7-22, C-N4, C-N10
*   **Mục:** "## Overview"; "### 2. Hợp đồng dữ liệu giữa 8 giai đoạn (Versioned Artifact Contracts)"
*   **Trích:** "`ingest → analyze → design → test-gen → eval → optimize → package → registry & dashboard`"; "Mỗi artifact đều mang trường `schema_version: "1.0"`"
*   **Phần cần:** Nói rõ pipeline dừng ở đâu (ở `package`, hoặc ở `optimize` nếu chỉ còn một thư mục — Z8-13). `publish` và `list` là lệnh riêng, không phải giai đoạn. Bảng giai đoạn → đầu vào → đầu ra là đúng độ cao, nên giữ.
*   **Phần thừa:** K7-22 đòi thêm tên schema vào từng ô và lấp artifact `05-`, `06-`, `08-`, tức thêm schema Zod có `schema_version` cho dữ liệu tạm, kéo theo `tests/unit/schemas.test.ts` "cho toàn bộ 8 artifact". Điều này ngược A-M7.

--------------------------------------------------------------------------------

## Nhóm 2a: Đi ngược hướng rút gọn của Stage 5

### 🟡 Z8-11. Đòi làm rõ `HostMcpDiscovery` là ngược A-M4

*   **Đề nghị từ:** K7-9, K7-10, C-8, "phương án lai cho F" trong K7-21, một phần K7-N21 (và B-2)
*   **Mục:** "### 3. Tầng Ingest thuần TypeScript & Tự động nạp MCP/CLI trên máy local"
*   **Trích:** "Project-level: `./.mcp.json`"
*   **Các yêu cầu:** cú pháp URI `mcp://` và lớp ánh xạ tool cho từng server; danh sách server V1 kèm transport và kiểu xác thực; quyết định về OAuth; cơ chế phát hiện CLI; allowlist duyệt một lần; báo lỗi khi trùng tên; file khóa "quét rồi ghim".
*   **Vì sao là phình:** Mỗi yêu cầu đúng nếu giữ tính năng, nhưng cộng lại chính là các connector riêng cho từng server mà Alternative C đã loại. Hoãn theo A-M4 thì mọi yêu cầu này tự hết, và rủi ro `./.mcp.json` chạy lệnh lạ cũng không cần đưa vào Risks.
*   **Dạng nhỏ nhất nếu vẫn giữ MCP ở V1:** Chỉ làm Alternative F: một file cấu hình tường minh, CI vốn đã cần qua `SKILLBUILDER_MCP_CONFIG`. Cách này giải luôn K7-10 mà không cần allowlist hay file khóa.

### 🟡 Z8-12. Hoàn thiện publish, registry, rollback, dashboard là ngược A-M3

*   **Đề nghị từ:** K7-11, C-11, C-N1, K7-N2, K7-N10, K7-N19 (và B-7)
*   **Mục:** "### 6. Đóng gói đa nền tảng, Quản trị GitHub Enterprise & CLI Dashboard"
*   **Trích:** "Mọi thao tác `publish` và `rollback <skill>@<version>` đều tạo nhánh và mở **Pull Request**"
*   **Các yêu cầu:** workflow sau merge tạo tag và sinh lại registry; quy ước tag nhiều skill; số phiên bản khi rollback và có qua lại cổng eval không; sửa diễn đạt `O(1)` / `If-None-Match`; giới hạn API theo môi trường; chọn `ink` hay `blessed`; layout tương thích `gh skill`.
*   **Vì sao là phình:** Tất cả đều đầu tư vào phần A-M3 đề nghị hoãn.
*   **V1 nhỏ:** `publish` chỉ mở PR. Quay lại bản cũ thì revert PR. `list` đọc cây thư mục. Chỉ còn một câu hỏi: ai tạo tag (Z8-30).
*   **Ghi vào Alternatives (K7-21 có nêu):** Claude Code plugin marketplace (`/plugin marketplace add`, README `anthropics/skills`) có thể dùng để phân phối phía Claude. Chưa rõ có hợp với Copilot và GHES không.

### 🟡 Z8-13. K7-12 và K7-13 kéo ngược nhau; nên chọn theo A-M9

*   **Đề nghị từ:** K7-12 (trùng B-8), K7-13 (trùng A-M9)
*   **Mục:** "### 6. Đóng gói đa nền tảng, Quản trị GitHub Enterprise & CLI Dashboard"
*   **Trích:** "`CopilotTarget`: xuất vào `.github/skills/<name>/`"
*   **Hai yêu cầu ngược nhau:** K7-12 muốn đóng gói riêng từng target rồi eval và chặn cổng riêng (chi phí eval gấp đôi, cần chính sách khi điểm lệch). K7-13 muốn chỉ một bản.
*   **Nên chọn:** Theo A-M9, chỉ xuất một thư mục chuẩn. Khi đó bản được eval chính là bản phát hành, nên vấn đề của K7-12 tự hết. Cảnh báo trường riêng của từng host là kiểm tra tĩnh, không cần eval riêng.
*   **Cần xác minh:** Copilot có đọc `.claude/skills/` không (brief nói có), và có nạp trùng không.

### 🟡 Z8-14. Test va chạm bằng "bộ hàng xóm" phụ thuộc registry đã được đề nghị hoãn

*   **Đề nghị từ:** K7-26 (phần "skill đồng hành"), C-6 (trùng B-3)
*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"
*   **Trích:** "chỉ mount đúng skill đang kiểm thử"
*   **Vì sao là phình:** K7-26 lấy bộ skill đồng hành từ "bản chụp registry"; B-3 thêm hash bộ này vào report và khóa cache. Cả hai cần `skills-registry.json` mà A-M3 hoãn, và làm cache của các skill khác hết hạn theo nhau.
*   **Cách nhỏ hơn (chọn một):** (a) Bỏ "cross-skill collision tests" khỏi holdout V1; near-miss negative trigger đã đo kích hoạt sai với một skill; ghi rõ precision đo được là cận trên. (b) Mount các skill đang có sẵn trong repo đích, không chụp, không hash.
*   **Phần credential của K7-26** (HOME, keychain, `USERPROFILE`) tự hết theo Z8-1 và Z8-2.

### 🟡 Z8-15. `import`: chuyển sang Future là ngược A-M1; cách nhỏ hơn là bỏ lệnh

*   **Đề nghị từ:** K7-23, C-14 (liên quan A-M1)
*   **Mục:** "## Non-Functional Requirements"
*   **Trích:** "Hỗ trợ lệnh `skillbuilder import <path>` để tiếp nhận các skill viết tay sẵn có"
*   **Vấn đề với hai lựa chọn của K7-23:** Chuyển sang Future là ngược A-M1 (đo skill viết tay là bậc đầu của V1). Đưa vào Goals, thêm CUJ và đặc tả riêng thì phải giữ thêm một lệnh.
*   **Cách nhỏ hơn cả hai:** Bỏ lệnh `import`. Cho `skillbuilder eval <skill-dir>` nhận bất kỳ thư mục skill nào. CUJ đầu tiên là "đo một skill viết tay". Câu hỏi "không ghi đè chỉnh sửa thủ công" tự hết, vì `eval` không sửa gì.

--------------------------------------------------------------------------------

## Nhóm 2b: Làm phình phạm vi (dù không trực tiếp ngược Stage 5)

### 🟡 Z8-16. Docker cho toolchain của mọi dự án

*   **Đề nghị từ:** K7-15
*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"
*   **Trích:** "Skill `scripted` và thực thi unit/integration test trên code sinh ra"
*   **Phần cần:** Một câu nói image chứa gì, và một vùng ghi tạm.
*   **Phần thừa:** Hỗ trợ toolchain Java/.NET/Python, cho thay bằng Dockerfile/devcontainer của dự án. Làm vậy biến SkillBuilder thành hệ thống build cho mọi dự án. Gốc của yêu cầu là `UnitTestPassRate` (Z8-27); hoãn phần đó thì image chỉ cần Node và CLI agent. Docker Desktop, WSL2, runner GHES không có Docker: chỉ cần một dòng trong Risks.

### 🟢 Z8-17. Chi phí

*   **Đề nghị từ:** K7-16 (trùng A-N2, B-6)
*   **Mục:** "## Non-Functional Requirements"
*   **Trích:** "Cache kết quả `no-skill` baseline giúp giảm ~40–50% chi phí token"
*   **Phần cần:** Bỏ con số chưa đo; đặt giá trị mặc định cho `maxCostUsd`.
*   **Phần thừa:** bảng ước tính chi phí khi chưa có số đo (lấy từ thử nghiệm A-M2); ngân sách cộng dồn theo `run-id` (mỗi `resume` do người chạy và có trần riêng); chính sách retry, 429, chạy song song (để `promptfoo` lo — cần xác minh); dừng sớm test trigger và cache kết quả có skill theo hash frontmatter (B-6) là tối ưu khi chưa đo được điểm nghẽn.

### 🟢 Z8-18. Chính PR có thể hạ chuẩn của cổng CI

*   **Đề nghị từ:** K7-17
*   **Mục:** "## Open Questions"
*   **Trích:** "được thiết kế cấu hình linh hoạt trong `skillbuilder.config.json`"
*   **Nhận xét:** Vấn đề có thật khi đã có cổng CI. Cách rẻ nhất: CODEOWNERS cho file cấu hình và bộ test; không cần logic "đọc config cổng từ nhánh gốc". "Cấm `--unlimited` khi `--ci`" tự hết khi bỏ `--unlimited` (A-N1); K7-27 và K7-N24 cũng hết theo.

### 🟢 Z8-19. Nguồn lớn

*   **Đề nghị từ:** K7-19
*   **Mục:** "### 3. Tầng Ingest thuần TypeScript & Tự động nạp MCP/CLI trên máy local"
*   **Trích:** "bộ cắt chunk có giới hạn token theo nguồn để tránh tràn context window"
*   **Phần cần:** Báo phần bị bỏ. **Phần thừa:** tóm tắt nhiều tầng. **V1:** Trần cứng; vượt trần thì liệt kê file bị bỏ hoặc thoát mã `2` để người dùng thu hẹp `--source`. Ví dụ nạp cả repo ở CUJ 2 thì bỏ đi, hoặc ghi rõ giới hạn.

### 🟢 Z8-20. Goals cần chỉ số

*   **Đề nghị từ:** K7-20
*   **Mục:** "## Goals"
*   **Trích:** "G4 — Kiểm thử thống nhất & vòng lặp tối ưu an toàn"
*   **Đề xuất:** Chỉ thêm 1–3 chỉ số đo được bằng `eval.report.json`, gắn với nút thắt số 2. Tránh "tỷ lệ rollback" (cần tính năng đã hoãn) và "từ tài liệu đến PR ≤ N giờ" (phải đo bằng tay).

### 🟢 Z8-21. Mục Risks & Mitigations

*   **Đề nghị từ:** K7-4
*   **Mục:** "## Non-Functional Requirements"
*   **Trích:** "`SecretRedactor` chạy bắt buộc trước khi gửi nội dung ingest lên LLM"
*   **Nhận xét:** Cần để đạt chuẩn đặc tả, không cần để hệ thống chạy. Nên viết sau khi cắt phạm vi, vì khoảng một nửa số rủi ro K7-4 liệt kê gắn với phần sẽ hoãn hoặc gộp (`./.mcp.json`, tầng `procedural` trên host, quy mô registry, giới hạn GHES).
*   **Rủi ro nên giữ:** CLI đổi định dạng JSON (contract test chính là thử nghiệm A-M2); điểm do LLM chấm dao động; `promptfoo` thuộc OpenAI (pin phiên bản, kiểm tra telemetry); redactor có thể bỏ sót.

### 🟢 Z8-22. Alternatives

*   **Đề nghị từ:** K7-21
*   **Mục:** "## Alternatives Considered"
*   **Trích:** "Rejected by author:"
*   **Nhận xét:** Thêm phương án chỉ là việc viết. Nên ưu tiên phương án làm V1 nhỏ đi: "SkillBuilder chỉ đo và chặn; việc soạn skill để agent và `skill-creator` làm" (A-M1); "một thư mục cho cả hai target"; "`skills-ref-ts` thay validator tự viết" (A-N5). Không cần khảo sát công nghệ sandbox khác. "Phương án lai cho F" ngược A-M4 (Z8-11).

### 🟢 Z8-23. Lời hứa cho V2

*   **Đề nghị từ:** K7-N9, K7-N28
*   **Mục:** "## Overview"
*   **Trích:** "Tái sử dụng nguyên lõi Headless TypeScript Core của V1"
*   **Nhận xét:** Thêm port lưu trữ và credential bây giờ là làm trước cho V2; nên hạ lời hứa. Quy tắc migrate V1 → V2 (K7-N28) cũng là làm trước; thay vào đó bỏ `schema_version` trên dữ liệu tạm (A-M7). Cùng lý do: bỏ "và V2 UI" khỏi mô tả `PipelineEventEmitter`.

### 🟢 Z8-24. Redactor, dữ liệu cá nhân và lưu giữ dữ liệu

*   **Đề nghị từ:** K7-N6, K7-N7
*   **Mục:** "### 3. Tầng Ingest thuần TypeScript & Tự động nạp MCP/CLI trên máy local"
*   **Trích:** "ẩn token, PAT, khóa bí mật theo regex + entropy"
*   **Phần thừa:** Phát hiện dữ liệu cá nhân/khách hàng, mã hóa `.skillbuilder/`. **V1:** ghi các điểm này là rủi ro còn lại; thêm một dòng chính sách xóa các lần chạy cũ; dùng bộ luật có người bảo trì thay vì tự viết (A-N5).

### 🟢 Z8-25. Tên gọi không thống nhất

*   **Đề nghị từ:** K7-24, K7-25, C-N2, C-N3, các mục văn phong K7-N*
*   **Mục:** "### 1. Kiến trúc tổng thể & Ranh giới Module"
*   **Trích:** "HeadlessApiRunner"
*   **Nhận xét:** Sau khi cắt, phần lớn tên đang lệch sẽ biến mất (`HeadlessApiRunner`, `DockerSandbox`, `GitHubRegistry`, `McpClientAdapter`, `LocalCliAdapter`). Sửa tên sau khi cắt; bảng tên định danh chỉ cần nếu sau đó còn nhiều thành phần. Yêu cầu "luật gán nhãn" của K7-25 tự hết theo Z8-28.

--------------------------------------------------------------------------------

## Nhóm 3: Stage 5 bỏ sót hoặc nhận định chưa đúng

### 🟡 Z8-26. Phần A và phần B của Stage 5 kéo ngược nhau, và Stage 7 đi theo bản phình hơn

*   **Mục:** "### 6. Đóng gói đa nền tảng, Quản trị GitHub Enterprise & CLI Dashboard"
*   **Trích:** "Duy trì file chỉ mục nhẹ `skills-registry.json` ở gốc repo"
*   **Mâu thuẫn:** Phần A hoãn registry, MCP và hai target (A-M3, A-M4, A-M9). Phần B lại làm cứng thêm chính các phần đó: B-2 ghim MCP; B-3 bộ hàng xóm lấy từ `skills-registry.json`; B-4 trường harness trong registry và dashboard; B-7 workflow sinh lại registry; B-8 eval theo từng target. Ngoài ra B-5 thêm tập test thứ ba, B-6 thêm cache kết quả có skill.
*   **Hệ quả:** Báo cáo Stage 5 đặt hai phần cạnh nhau mà không nói phần nào được ưu tiên. Stage 7 nhận lại phiên bản của phần B (K7-6, K7-11, K7-12, K7-26).
*   **Đề xuất:** Ghi một quyết định trước khi sửa tài liệu: cắt phạm vi theo phần A trước; đề xuất nào của phần B gắn với phần bị hoãn thì hoãn theo; chỉ làm cứng những phần còn lại.

### 🟡 Z8-27. `UnitTestPassRate` kéo theo cả một chuỗi phụ thuộc

*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"
*   **Trích:** "`Score = 0.35 * TriggerF1 + 0.35 * QualityDeltaVsBaseline + 0.30 * UnitTestPassRate`"
*   **Chuỗi phụ thuộc:** công thức thứ hai (C-3); bộ sửa phải được sửa `scripts/` thì điểm mới tăng (K7-14); image Docker cho toolchain từng dự án (K7-15); "khung unit/integration test" trong `test-gen`; trường `unitTests` trong `EvalSuiteSchema`.
*   **Stage 5 bỏ sót:** A-N2 chỉ đề nghị gộp hai công thức, không thấy chuỗi này. Phần đo cốt lõi (trigger và chất lượng so với baseline) không cần thành phần này.
*   **Đề xuất V1:** Bỏ `UnitTestPassRate` khỏi điểm tổng. Nếu người dùng tự đưa lệnh test, chạy lệnh đó như một assertion đạt/không đạt của `promptfoo` (brief nói có loại assertion này — cần xác minh). Không tự sinh khung test.

### 🟡 Z8-28. Nhãn `procedural`/`scripted` không còn lý do tồn tại

*   **Mục:** "### 4. Thiết kế Skill trực quan & Cơ chế Progressive Disclosure"
*   **Trích:** "cho phép người dùng ghi đè bằng `--mode auto|procedural|scripted`"
*   **Nhận xét:** Nhãn đang quyết định ba thứ: tầng sandbox (Z8-1 đã gộp); công thức điểm (Z8-27 đã gộp); có sinh `scripts/` hay không (chỉ còn việc này).
*   **Đề xuất:** Thay nhãn bằng một trường true/false trong spec thiết kế. Bỏ bộ phân loại "minh bạch", cờ `--mode` và `modeRationale`. Yêu cầu "liệt kê đủ luật gán nhãn" (K7-25) và nỗi lo prompt injection kéo skill xuống tầng không Docker (K7-1) đều tự hết.
*   **Stage 5 bỏ sót:** Stage 5 dừng ở "bỏ chia sandbox 2 tầng", chưa đi tới nhãn này.

### 🟡 Z8-29. Bộ sửa chưa được định nghĩa, nên yêu cầu "giấu holdout" bị đẩy lên quá mức

*   **Mục:** "### 5. Động cơ Eval (`promptfoo`), Tối ưu chống Overfit & Cách ly thực thi"
*   **Trích:** "`eval.suite.yaml` bị khóa **chỉ đọc** trong pha `optimize`"
*   **Vấn đề:** K7-6 giả định bộ sửa là agent có quyền đọc file; từ đó K7-3 đề xuất nhánh/repo được bảo vệ hoặc secret của CI. Tài liệu thật ra không nói bộ sửa là agent hay chỉ là một lời gọi model.
*   **Đề xuất:** Thêm một câu: bộ sửa là một lời gọi `LlmProvider.generateStructured`, đầu vào chỉ gồm `SKILL.md` và trace lỗi của tập `optimization`. Khi đó "chỉ đọc" và "ẩn hoàn toàn khỏi bộ sửa" đúng sẵn do cách xây; không cần khóa file, không cần nơi giấu; bỏ được `lockedByHuman` (C-N5).
*   **Stage 5 bỏ sót:** Stage 5 không nêu điểm này.

### 🟢 Z8-30. V1 tối giản của Stage 5 giữ "tag" nhưng không nói ai tạo

*   **Mục:** "### CUJ 3: Kiểm chứng tự động trên GitHub Actions và phát hành qua PR lên GitHub Enterprise"
*   **Trích:** "Khi PR được duyệt và merge, hệ thống tạo SemVer tag"
*   **Vấn đề:** Mục 5 trong V1 tối giản của Stage 5 là "Publish bằng PR + tag", nhưng tạo tag lúc merge cần workflow chạy sau merge. Chỉ B-7 và K7-11 nhận ra.
*   **Đề xuất:** V1 chọn một: không tạo tag (SHA của merge là phiên bản), hoặc người merge tự tạo tag. Không dựng workflow sau merge chỉ để tạo tag. Cần xác minh `gh skill install` có cần tag không.

### 🟢 Z8-31. `SKILL_DESIGN.md` là bản mô tả thứ hai của skill

*   **Mục:** "### 4. Thiết kế Skill trực quan & Cơ chế Progressive Disclosure"
*   **Trích:** "xuất tài liệu `SKILL_DESIGN.md` phục vụ review kỹ thuật"
*   **Vấn đề:** C-N4 hỏi file này nằm ở đâu; câu hỏi đúng hơn là V1 có cần nó không. File mô tả lại cây thư mục và thời điểm nạp, mà thư mục skill và `trigger-trace.json` đã thể hiện; nó sẽ lệch khi `optimize` sửa `SKILL.md`. Người dùng chính của sơ đồ là PM/Comtor ở V2.
*   **Đề xuất V1:** In cây thư mục và bảng thời điểm nạp vào mô tả PR, không giữ file riêng.

### 🟢 Z8-32. Sau khi vá ở dạng nhỏ, gần hết các port chỉ còn một bản cài đặt

*   **Mục:** "#### 4. `src/core/ports/interfaces.ts` (Create)"
*   **Trích:** "`ExecutionRuntime`: `execute(command, workspaceDir, policy: SandboxPolicy): Promise<ExecResult>`."
*   **Nhận xét:** A-M7 chỉ nêu `EvalEngine` và `SkillRegistry`. Sau Z8-1 (một container), Z8-13 (một thư mục), Z8-11 (chỉ file local) và Z8-6 (dùng lại provider), thêm bốn port chỉ còn một bản: `ExecutionRuntime`, `TargetPackager`, `SourceConnector`, `LlmProvider`. Port duy nhất còn hai bản là `AgentRunnerAdapter` (`claude`, `copilot`).
*   **Đề xuất:** Cập nhật mục file #4 và sơ đồ "Adapters Layer" theo hướng này, thay vì thêm port như K7-8 và K7-N9 gợi ý.

--------------------------------------------------------------------------------

## Bảng phân loại mọi mục của Stage 6 và Stage 7

Cột "Phân loại": **Cần** = cần để thiết kế chạy được · **Cần, đề xuất quá to** = vấn đề thật, có cách sửa nhỏ hơn · **Tự hết nếu cắt** = biến mất khi làm theo hướng cắt của Stage 5 · **Ngược Stage 5** = đi ngược hướng rút gọn · **Viết** = chỉ là việc viết, không đổi phạm vi.

| Mục | Phân loại | Cách làm tối thiểu | Xem |
| :--- | :--- | :--- | :--- |
| C-1 | Cần | Pipeline dừng ở `package`; `publish`/`list` là lệnh riêng | Z8-10 |
| C-2 | Cần | Bớt trạng thái, chỉ một điểm dừng chờ duyệt | Z8-4 |
| C-3 | Cần | Định nghĩa thang đo; một công thức | Z8-5, Z8-27 |
| C-4 | Cần | Bỏ `HeadlessApiAdapter` | Z8-2 |
| C-5 | Cần | Tự hết khi chạy container bằng key | Z8-1, Z8-2 |
| C-6 | Tự hết nếu cắt | Bỏ test va chạm, hoặc dùng skill có sẵn trong repo đích | Z8-14 |
| C-7 | Cần | Một ranh giới container | Z8-1 |
| C-8 | Tự hết nếu cắt | Hoãn MCP | Z8-11 |
| C-9 | Cần | Dùng lại provider hoặc CLI | Z8-6 |
| C-10 | Cần | Commit bộ test dạng cấu hình `promptfoo` | Z8-3 |
| C-11 | Phần lớn tự hết nếu cắt | Chỉ trả lời ai tạo tag | Z8-12, Z8-30 |
| C-12 | Cần | Đổi "chặn" thành "giảm thiểu" | Z8-9 |
| C-13 | Cần | Chỉ sửa `SKILL.md` | Z8-7 |
| C-14 | Cần (theo A-M1) | Bỏ `import`, dùng `eval <skill-dir>` | Z8-15 |
| C-15 | Cần | `grader`/`comparator` sang `eval`, `analyzer` sang `optimize`; dùng lại prompt gốc | A-M6 |
| C-N1 | Tự hết nếu cắt | — | Z8-12 |
| C-N2, C-N3, C-N6, C-N8, C-N9, C-N11 | Viết | Sửa sau khi cắt | Z8-25 |
| C-N4, C-N10 | Phần lớn tự hết nếu cắt | — | Z8-10, Z8-31 |
| C-N5 | Cần một phần | Bỏ `lockedByHuman`; định nghĩa `harnessVersion` trong một dòng | Z8-29 |
| C-N7 | Không nên thêm | Không thêm lệnh `init`; config có giá trị mặc định | — |
| K7-1 | Cần, đề xuất quá to | Một container; bỏ hai tầng và `--allow-host-exec`; chốt chuyện proxy | Z8-1 |
| K7-2 | Cần | Bỏ `HeadlessApiAdapter` | Z8-2 |
| K7-3 | Cần, đề xuất quá to | Commit bộ test; không giấu ở repo hay secret | Z8-3, Z8-29 |
| K7-4 | Cần cho chuẩn | Viết ngắn, sau khi cắt | Z8-21 |
| K7-5 | Cần, đề xuất quá to | Định nghĩa điểm; bỏ phần thống kê | Z8-5 |
| K7-6 | Cần, đề xuất quá to | Holdout chỉ chạy ở cuối; không có tập thứ ba | Z8-8 |
| K7-7 | Cần | Bớt trạng thái | Z8-4 |
| K7-8 | Cần | Dùng lại thứ có sẵn | Z8-6 |
| K7-9, K7-10 | Tự hết nếu cắt | Hoãn MCP, hoặc chỉ làm Alternative F | Z8-11 |
| K7-11 | Tự hết nếu cắt | — | Z8-12 |
| K7-12 | Ngược Stage 5 (A-M9) | Một thư mục | Z8-13 |
| K7-13 | Hợp Stage 5 | Một thư mục | Z8-13 |
| K7-14 | Cần | Chỉ sửa `SKILL.md` | Z8-7 |
| K7-15 | Phần lớn thừa | Image chỉ có Node và CLI agent | Z8-16 |
| K7-16 | Cần một phần | Bỏ con số; đặt trần mặc định | Z8-17 |
| K7-17 | Cần khi có cổng CI | CODEOWNERS | Z8-18 |
| K7-18 | Cần, đề xuất quá to | Đổi lời và thêm CODEOWNERS; hoãn bộ quét | Z8-9 |
| K7-19 | Cần một phần | Trần cứng và báo phần bị bỏ | Z8-19 |
| K7-20 | Cần một phần | 1–3 chỉ số lấy từ `eval.report.json` | Z8-20 |
| K7-21 | Viết | Ưu tiên phương án làm V1 nhỏ đi; bỏ "lai F" | Z8-22 |
| K7-22 | Cần một phần; phần schema ngược A-M7 | Bảng đầu vào/đầu ra, không thêm artifact có version | Z8-10 |
| K7-23 | "Chuyển sang Future" ngược A-M1 | Bỏ `import` | Z8-15 |
| K7-24, K7-25 | Viết | Sửa sau khi cắt; luật gán nhãn tự hết | Z8-25, Z8-28 |
| K7-26 | Phần credential tự hết; phần bộ hàng xóm ngược A-M3 | — | Z8-14 |
| K7-27 | Tự hết khi bỏ `--unlimited` | — | A-N1 |
| K7-28 | Hợp Stage 5 | Một câu: "V1 không có adapter OCR" | — |
| K7-N2, K7-N10, K7-N19, K7-N24 | Tự hết nếu cắt | — | Z8-12, A-N1 |
| K7-N6, K7-N7 | Phần mã hóa và dữ liệu cá nhân là thừa | Ghi là rủi ro còn lại | Z8-24 |
| K7-N8 | Cần một phần | Dùng `skills-ref-ts`; hoãn heuristic chống nhồi từ khóa | — |
| K7-N9, K7-N28 | Thêm port là làm trước | Hạ lời hứa cho V2 | Z8-23 |
| K7-N21 | Phần thứ tự quét tự hết nếu hoãn MCP | Nếu cần tôn trọng `.gitignore`, xét `globby` (cần xác minh) | Z8-11 |
| K7-N1, N3–N5, N11–N18, N20, N22, N23, N25–N27, N29, N30 | Viết | Không đổi phạm vi | Z8-25 |
