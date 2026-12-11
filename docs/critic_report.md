# Stage 7: Phản biện phần đặc tả — `SkillBuilderAgent` (review lần 2)

*   **Tài liệu được review:** `docs/designs/skill-builder-agent.md`, chỉ phần đặc tả (dòng 1–421).
*   **Reviewer** (chạy song song, mỗi người một lượt):
    *   Thiết kế (`egm-design`), chuẩn `feature-spec-standard` — mã **TK**
    *   Cấu trúc (`egm-structural`), chuẩn `feature-spec-standard` — mã **CT**
    *   Văn phong (`egm-style`) — mã **VP**
*   **Ngữ cảnh nền:** `concepts_brief.md`; `goldfish_context/` (4 file).
*   **Ngày:** 2026-12-11
*   **Kết luận:** **Chưa đạt.** Tài liệu đã có đủ 5 mục mà chuẩn yêu cầu (Problem, Goals/Non-Goals, Architecture, Alternatives, Risks). Cấu trúc heading đúng; sơ đồ dài đúng 79 ký tự mỗi dòng.

| Reviewer | Chặn | Lớn | Nhỏ |
| :--- | ---: | ---: | ---: |
| Thiết kế (TK) | 1 | 16 | 7 |
| Cấu trúc (CT) | 0 | 3 | 12 |
| Văn phong (VP) | 0 | 11 | 12 |
| **Sau khi gộp trùng** | **1** | **26** | **15** |

Mức độ: 🔴 Chặn · 🟡 Lớn · 🟢 Nhỏ. Ghi "(cần xác minh)" nghĩa là reviewer dựa vào hiểu biết riêng, không có trong ngữ cảnh được cấp.

**Ba nhóm vấn đề chính** (theo reviewer thiết kế):

1.  Agent đọc nguồn MCP được cấp quá nhiều quyền.
2.  Cổng đạt/không đạt của eval chưa đáng tin.
3.  Nhiều giả định "cần xác minh" là nền móng của thiết kế nhưng chưa có phương án dự phòng.

--------------------------------------------------------------------------------

## 🔴 Lỗi chặn

### K-1. Agent đọc nguồn MCP được dùng cả tool ghi, trong khi đang đọc nội dung chỉ tin được một phần

*   **Nguồn:** TK-B1
*   **Mục:** "### 3. Tầng ingest bằng TypeScript và nguồn qua MCP của Claude Code"; "## Risks & Mitigations".
*   **Trích:** "chỉ cho phép tool của server đó (`--allowedTools "mcp__<server>"` — cần xác minh cú pháp)"; "`<tham chiếu>` là URL, ID hoặc mô tả ngắn của trang/issue cần đọc"
*   **Vấn đề:**
    *   `mcp__<server>` cho phép **mọi** tool của server, kể cả tool ghi: tạo hoặc sửa trang Notion, tạo issue hoặc bình luận Backlog, tạo PR trên GitHub.
    *   Một trang bị cài chỉ dẫn độc có thể khiến agent đọc thêm trang khác rồi ghi nội dung ra chỗ khác, bằng chính danh tính OAuth của người dùng.
    *   Bảng Risks chỉ tính trường hợp chỉ dẫn độc đi vào `SKILL.md`, không tính tác động ngay ở bước ingest. Người duyệt PR thì đến quá muộn.
    *   Bảng tác động chỉ hiện `mcp__notion`, nên người dùng không biết mình đang cho phép cả tool ghi.
    *   Cho phép "mô tả ngắn" nghĩa là agent tự đi tìm, và có thể đọc nhầm trang không nên đưa vào skill.
*   **Đề xuất:**
    *   Chỉ cho phép một danh sách tool **đọc** cụ thể cho từng server (cấu hình được, có sẵn mặc định cho Notion, Backlog, GitHub, Confluence).
    *   Bảng tác động ghi tên từng tool.
    *   Giới hạn số lượt gọi tool.
    *   V1 chỉ nhận URL hoặc ID làm tham chiếu.
    *   Thêm rủi ro này vào bảng Risks.

--------------------------------------------------------------------------------

## 🟡 Lỗi lớn

### An toàn và dữ liệu

**K-2. Lời hứa về che secret và nơi lưu dữ liệu không đúng hết** — TK-M12, VP-M2 (trùng Stage 5: A-M8, B-11)
*   **Trích:** "Toàn bộ nội dung đi qua `SecretRedactor` trước khi ghi `01-sources/*.md` và trước mọi lượt gửi lên LLM."; "để nội dung nguồn không bị ghi ra ngoài `.skillbuilder/`"
*   **Vấn đề:**
    *   Với nguồn MCP, nội dung thô đã lên model ngay trong lượt đọc nguồn.
    *   Claude Code lưu transcript của từng phiên, kể cả phiên `-p`, dưới `~/.claude/projects/` (cần xác minh). Một lần `build` tạo khoảng 170 transcript chưa che secret, nằm ngoài `.skillbuilder/`, và lệnh `clean` không xóa được.
    *   Tài liệu chưa nói phải dùng loại tài khoản nào. Điều khoản dữ liệu của gói cá nhân và gói doanh nghiệp có thể khác nhau (cần xác minh).
*   **Đề xuất:**
    *   Sửa câu về `SecretRedactor` và ghi rõ ngoại lệ cho nguồn MCP.
    *   Tắt việc lưu phiên nếu CLI có cờ cho việc đó; nếu không, cho `clean` xóa luôn các file này.
    *   Đưa yêu cầu về loại tài khoản vào NFR và vào phần kiểm tra của `doctor`.

**K-3. "Bộ sửa không đọc được tập `holdout`" chỉ là quy ước, nhưng được viết như thể chắc chắn** — TK-M10, VP-M1
*   **Trích:** "File bộ test không nằm trong thư mục này, nên bộ sửa không đọc được tập `holdout`."; "agent vẫn đọc được mọi file người dùng đọc được bằng đường dẫn tuyệt đối"
*   **Vấn đề:**
    *   Hai câu trên mâu thuẫn nhau.
    *   Bộ test nằm ở đường dẫn đoán được. Sau `resume`, thư mục `iterations.prev-<n>/` còn chứa transcript của lượt chấm `holdout`.
    *   Không có cơ chế nào chặn việc ghi ra ngoài thư mục tạm.
*   **Đề xuất:**
    *   Dùng luật quyền theo đường dẫn: chỉ cho `Read`/`Edit` trong thư mục làm việc và chặn `.skillbuilder/**` (cần xác minh cú pháp).
    *   Nếu không làm được, sửa câu thành "bộ test không được đưa cho bộ sửa", và thêm vào bảng Risks.

**K-4. `skill-creator` có thể làm lệch số đo và lách trần ngân sách cùng danh sách tool** — TK-M1
*   **Trích:** "cài vào Claude Code dưới dạng plugin"; "lệnh shell chỉ cho các script của `skill-creator` (cần xác minh tên script)"
*   **Vấn đề:**
    *   Theo Alternative A, các script của `skill-creator` tự gọi `claude`. Các lượt `claude` con này không bị tính vào `maxAgentCalls`, không chịu `--allowedTools`, và không hiện trong bảng tác động.
    *   `skill-creator` cài ở cấp user, mà eval giữ nguyên `HOME`, nên nó có mặt trong mọi lượt eval. Vấn đề OQ4 vì vậy luôn xảy ra, và cảnh báo của `doctor` luôn bật.
    *   Chưa kiểm `skill-creator` có chạy được khi không có ai trả lời (chế độ `-p`) hay không.
    *   README của `anthropics/skills` ghi "for demonstration and educational purposes only", nhưng thiết kế lại mặc định dùng bản chưa ghim.
*   **Đề xuất:**
    *   Cấm các script gọi `claude` hoặc ra mạng, hoặc liệt kê đích danh script được phép.
    *   Mặc định dùng bản đã ghim, chép vào thư mục tạm chỉ cho bước `design` và bộ sửa.
    *   Ghi phương án dự phòng khi `skill-creator` không chạy được ở chế độ không tương tác.

**K-5. `allowed-tools` và `--yes` là hai đường mở rộng quyền chưa được kiểm soát** — TK-M11 (trùng Stage 5 B-8)
*   **Trích:** "giữ các trường mở rộng của Claude Code (`allowed-tools`, `model`, `context`)"; "`CODEOWNERS` bắt buộc người duyệt cho `skills/*/scripts/**`"
*   **Vấn đề:**
    *   `allowed-tools` trong `SKILL.md` do `skill-creator` viết dựa trên nguồn chỉ tin được một phần, và bộ sửa cũng được sửa trường này. Một skill có `allowed-tools: Bash` sẽ chạy lệnh mà không hỏi trên máy mọi người cài.
    *   `CODEOWNERS` hiện chỉ bao `scripts/**`.
    *   `--yes` bỏ qua cả bước xác nhận script do AI vừa sinh ra.
*   **Đề xuất:**
    *   Khóa `allowed-tools` trong `optimize`.
    *   Hiện trường này trong bảng tác động và trong mô tả PR.
    *   Validator cảnh báo khi danh sách tool quá rộng.
    *   Mở rộng `CODEOWNERS` sang `SKILL.md`.
    *   `--yes` không áp dụng cho script do AI sinh.

**K-27. "Tách tầng dữ liệu nguồn khỏi lệnh hệ thống" chưa có cơ chế cụ thể** — VP-M11
*   **Trích:** "Giảm thiểu prompt injection gián tiếp bằng cách tách tầng dữ liệu nguồn khỏi lệnh hệ thống."
*   **Đề xuất:** Nêu cơ chế cụ thể và đưa vào bảng Risks. Nếu chưa có cơ chế thì bỏ nửa đầu câu.

### Độ tin cậy của điểm số

**K-9. Bộ chấm được mô tả theo hai cách; `promptfoo` có thể gửi dữ liệu cho bên thứ ba** — TK-M5 (trùng Stage 5 A-M1)
*   **Trích:** "bộ chấm (LLM, qua `LlmProvider`)"; "(ví dụ `select-best` — cần xác minh), với prompt `judge-pairwise` và model `runner.judgeModel`"
*   **Vấn đề:**
    *   Một chỗ nói bộ chấm chạy qua `claude` CLI, chỗ khác nói đó là assertion của `promptfoo`.
    *   Bộ chấm của `promptfoo` có thể mặc định dùng OpenAI nếu máy có key (cần xác minh). Khi đó nội dung bị gửi ra ngoài, hoặc lần chạy lỗi vì thiếu key.
    *   `select-best` có thể không cho kết quả hòa và không xáo thứ tự (cần xác minh), trong khi công thức điểm cần cả hai.
    *   Nếu cache của `promptfoo` bật cho nhánh có skill, các vòng có thể nhận lại đầu ra cũ.
*   **Đề xuất:**
    *   Để `promptfoo` chỉ chạy case. SkillBuilder tự gọi bộ chấm so cặp qua `LlmProvider`.
    *   Nếu vẫn dùng bộ chấm của `promptfoo`, ép nó dùng `claude` và dừng ngay nếu có lượt gọi tới nhà cung cấp khác.
    *   Tắt cache cho nhánh có skill.

**K-10. Cổng đạt/không đạt dựa trên khoảng 7 case, và ngưỡng chất lượng cho qua cả skill không giúp gì** — TK-M6 (trùng Stage 5 B-1)
*   **Trích:** "7 lượt chấm `holdout`"; "Giá trị 0.5 nghĩa là skill không giúp gì."; "`QualityWinRate ≥ 0.5`"
*   **Vấn đề:**
    *   Chỉ một case đổi kết quả có thể kéo `TriggerF1` từ 1.0 xuống 0.67.
    *   Hai tập không được chia theo loại case, nên `holdout` có thể không có case `quality` hoặc `trigger-negative`.
    *   Cổng cho qua ở 0.5, tức là cho qua cả skill không giúp gì. Điều này trái với nút thắt 2(b) và với S3 (≥ 0.6).
    *   Nếu `repeats` là số chẵn, cách tính "theo đa số" có thể hòa.
*   **Đề xuất:**
    *   Chia tập theo loại case, đặt số case tối thiểu cho mỗi loại.
    *   Báo cáo kèm khoảng tin cậy.
    *   Nâng sàn chất lượng, hoặc ghi rõ lý do giữ 0.5.
    *   Định nghĩa cách xử lý khi precision không xác định và khi đa số hòa.

**K-11. `resume` cho phép "chạy lại đến khi đạt"; `publish` không kiểm skill có bị sửa sau eval hay không** — TK-M7 (trùng Stage 5 B-7)
*   **Trích:** "Resume luôn chạy lại `eval` từ vòng 0"; "bộ đếm vòng và ngân sách tính lại"; "Vòng lặp không đọc điểm `holdout`, nên tập này không bị dùng mòn qua các vòng."
*   **Vấn đề:**
    *   Sau `FAILED`, người dùng có thể `resume` nhiều lần mà không sửa gì. Với 7 case, sớm muộn sẽ có lần đạt nhờ may.
    *   Không có bước nào so hash của thư mục skill lúc chấm với lúc `publish`.
*   **Đề xuất:**
    *   Ghi số lần thử và mọi kết quả `holdout` trước đó vào manifest và mô tả PR.
    *   Cảnh báo, hoặc đòi một cờ riêng, khi `resume` mà bộ test không đổi.
    *   Tính ngân sách cộng dồn theo `run-id`.
    *   Kiểm hash ở bước `package` và `publish`.

**K-16. Khóa của baseline cache có thể ghép đầu ra của hai model khác nhau** — TK-M15
*   **Trích:** "cache theo khóa `(testCaseHash, modelId, harnessVersion)`"; "(mặc định: model mặc định của CLI)"
*   **Vấn đề:** Nếu `modelId` chỉ là giá trị "mặc định" trong cấu hình, model thật có thể khác nhau giữa các máy, hoặc đổi giữa chừng (cần xác minh). Khóa cũng thiếu danh sách tool và cấu hình cấp user, và cache không có hạn dùng.
*   **Đề xuất:** Lấy tên model thật từ stream JSON để đưa vào khóa; thêm hash cấu hình; cho phép đặt hạn dùng.

**K-17. Thư mục eval không giống dự án thật; lời hứa "chạy test trên code sinh ra" chưa có thiết kế** — TK-M16 (trùng Stage 6 C-4)
*   **Trích:** "bao gồm cả việc chạy unit/integration test trên code do agent sinh ra"; "chỉ chứa skill đang kiểm thử"; "(b) agent đọc `<skillDir>/SKILL.md` bằng tool đọc file hoặc lệnh shell"
*   **Vấn đề:**
    *   Thư mục tạm không có mã nguồn hay thư viện của dự án, nên không rõ `userTestCommand` chạy ở đâu.
    *   Trong một thư mục gần như rỗng, agent đi dò file có thể vô tình đọc `SKILL.md`. Theo quy tắc (b), việc này bị tính là kích hoạt, làm tăng kích hoạt nhầm ở case âm.
*   **Đề xuất:**
    *   Định nghĩa thư mục làm việc cho case `quality`, ví dụ git worktree như brief đã nêu.
    *   Đưa `userTestCommand` vào bảng tác động.
    *   Chỉ tính quy tắc (a) là kích hoạt; ghi (b) thành số liệu riêng.

**K-26. Chỉ số thành công tự chấm chính mình, và cảnh báo "cận trên" không đứng cạnh S2** — VP-M10, TK-N6 (trùng Stage 5 A-M9)
*   **Trích:** "S2 — Skill đạt mức kích hoạt chấp nhận được"; "V1 chưa có test va chạm giữa các skill, nên precision đo được là cận trên."
*   **Đề xuất:** Ghi chú "cận trên; xem OQ4" ngay tại S2. Thêm chỉ số cho nút thắt 1. Biến phép so sánh ở Phase 0 thành một chỉ số.

### Vận hành

**K-12. Trần ngân sách mặc định dễ bị chạm, và không chừa phần cho lần chấm `holdout`** — TK-M8 (trùng Stage 5 B-4)
*   **Trích:** "một lần `build` gọi agent khoảng 170 lượt"; "`budget.maxCostUsd` = `10`, `budget.maxMinutes` = `120`"
*   **Vấn đề:**
    *   10 USD chia cho 170 lượt chỉ còn khoảng 0.06 USD mỗi lượt agent.
    *   Với 2 lượt song song, thời gian ước khoảng 85 phút, đã sát trần 120 phút.
    *   Nếu vòng lặp tiêu hết ngân sách, lần chạy dừng ở `BUDGET_EXCEEDED` và không đóng gói, dù đã có vòng tốt.
    *   Hạn mức của gói thuê bao hồi lại theo giờ, nên thử lại 2 lần không giúp được.
*   **Đề xuất:** Chừa sẵn ngân sách cho lần chấm `holdout`. Ghi ước tính theo khoảng thay vì một con số. Coi việc hết hạn mức là trạng thái có thể `resume`.

**K-13. `ABORTED` sau bước 4 không chạy tiếp được; lỗi do chính skill gây ra lại bị tính là lỗi hạ tầng** — TK-M9 (trùng Stage 6 C-5)
*   **Trích:** "Nếu lần chạy dừng ở `ABORTED` trong bước 1–4 thì chạy lại `build`."; "Nếu quá 10% số case lỗi hạ tầng thì lần chạy dừng với `ABORTED`."
*   **Vấn đề:**
    *   Các trường hợp từ chối xác nhận, run bị khóa, lỗi hạ tầng vượt 10% đều buộc phải `build` lại từ đầu.
    *   Với 7 case `holdout`, chỉ 1 lượt quá giờ đã là 14%, vượt ngưỡng 10%.
    *   Lượt quá giờ do script của skill chạy mãi bị loại khỏi điểm thay vì bị tính là thua.
*   **Đề xuất:** Cho `resume` từ `ABORTED` khi các artifact còn hợp lệ. Đặt ngưỡng lỗi hạ tầng theo số tuyệt đối tối thiểu. Tính lượt quá giờ ở nhánh có skill là thua.

**K-14. Ước lượng token bằng "số ký tự / 4" sai nhiều với tiếng Nhật và tiếng Việt** — TK-M13, VP-N7 (trùng Stage 5 B-10)
*   **Trích:** "Số token được ước lượng bằng số ký tự / 4."; `claude -p "<prompt>"`
*   **Vấn đề:**
    *   Với tiếng Nhật, mỗi ký tự tốn khoảng 1 token hoặc hơn, nên trần 150.000 "ước lượng" có thể vượt context window thật.
    *   Prompt truyền qua tham số dòng lệnh bị giới hạn độ dài (Linux khoảng 128 KiB một tham số, Windows khoảng 32 nghìn ký tự).
*   **Đề xuất:** Ước lượng theo loại chữ và chừa chỗ cho system prompt. Trong mục 5, ghi rõ prompt được truyền qua stdin.

**K-15. `rollback` và việc phân phối không tới được các bản skill đã cài trong từng dự án** — TK-M14
*   **Trích:** "thành viên khác cài skill bằng cách chép `skills/<name>/` vào `.claude/skills/<name>/` của dự án"
*   **Vấn đề:** `rollback` chỉ mở PR trong repo kho; các dự án đã chép bản 1.4.0 vẫn giữ nguyên. Không có lệnh `install`, và không có cách biết dự án nào đang dùng phiên bản nào.
*   **Đề xuất:** Thêm lệnh `install`/`sync` tối thiểu, có ghi lại phiên bản. Nếu để sau V1, ghi rõ giới hạn này trong NG và CUJ 4.

### Giả định nền móng và phương án thay thế

**K-6. Khoảng 20 chỗ "cần xác minh" không có danh sách theo dõi và không có phương án dự phòng** — TK-M3, CT-M1, VP-M4 (trùng Stage 5 A-M7)
*   **Trích:** "(tool ngoài danh sách bị từ chối, không hỏi — cần xác minh)"; "(cần xác minh stream JSON có chứa đủ kết quả tool)"; Alternative J: "Chưa loại."
*   **Vấn đề:**
    *   Ba giả định là nền móng của cả thiết kế:
        *   `dontAsk` có chặn tool ngoài danh sách không;
        *   stream JSON có chứa kết quả tool không;
        *   có bắt được sự kiện tool `Skill` không.
    *   Phase 0 chỉ kiểm 5 điểm. Các điểm còn lại không ai theo dõi.
    *   Có chỗ "cần xác minh" bị nói hai lần, lại có chỗ nên gắn nhãn này mà không gắn.
*   **Đề xuất:** Lập một bảng trong Open Questions gồm: mã, giả định, mục bị ảnh hưởng, nơi kiểm, phương án dự phòng, có chặn dự án không. Trong thân bài chỉ để mã tham chiếu.

**K-7. Thiếu phương án "Agent SDK hoặc gọi API trực tiếp" thay cho `claude -p`** — TK-M2, CT-N12
*   **Trích:** "gọi LLM qua chính `claude` CLI đã đăng nhập (`claude -p`), không cần API key và không thêm SDK"
*   **Vấn đề:**
    *   Đây là lựa chọn chịu lực nhất của thiết kế. Nó là gốc của OQ4, của rủi ro định dạng output CLI thay đổi, và của phần lớn các chỗ "cần xác minh".
    *   Agent SDK có thể cho chọn nguồn cấu hình được nạp, duyệt từng lượt gọi tool, và trả message có kiểu rõ ràng (cần xác minh), nhưng có thể cần API key.
    *   Dùng `claude -p` cho các bước chỉ cần LLM (analyze, test-gen, chấm điểm) khiến mỗi lượt mang theo system prompt và `CLAUDE.md` cấp user.
    *   CLI có thể có cờ `--setting-sources` hoặc `--strict-mcp-config` (cần xác minh), đủ để đóng OQ4.
*   **Đề xuất:** Thêm một Alternative về phương án này, kèm lý do loại cụ thể. Kiểm các cờ trên trước khi để OQ4 mở.

**K-8. Nguồn MCP: giả định sai về phạm vi cấu hình, chưa rõ cách lấy nội dung** — TK-M4
*   **Trích:** "chỉ dùng MCP server cấp user mà người dùng đã cấu hình"; "(xem bằng `claude mcp list`)"
*   **Vấn đề:**
    *   `claude mcp add` mặc định dùng phạm vi `local`, gắn với thư mục dự án (cần xác minh). Server thêm theo cách mặc định sẽ không có mặt trong thư mục tạm, nên CUJ 1 hỏng với cấu hình phổ biến nhất.
    *   Không nói giữ những kết quả tool nào: kết quả tìm kiếm, lượt gọi lỗi, hay trang đọc nhầm.
    *   Claude Code có thể cắt kết quả MCP lớn (cần xác minh), nên nội dung có thể mất mà không ai biết.
*   **Đề xuất:** Để `doctor` thử gọi server từ một thư mục tạm, và hướng dẫn thêm server ở phạm vi `user`. Định nghĩa quy tắc chọn kết quả tool. Khi phát hiện kết quả bị cắt thì ghi vào `droppedItems`.

### Cấu trúc và tính nhất quán

**K-18. Mục 2 "Hợp đồng dữ liệu" không có bảng giai đoạn → input → output; cây thư mục thiếu file** — CT-M2 (trùng Stage 6 C-N10)
*   **Trích:** "### 2. Hợp đồng dữ liệu giữa 7 giai đoạn (Versioned Artifact Contracts)"; "`optimize.history.json       # Điểm từng vòng, vòng tốt nhất`"
*   **Vấn đề:**
    *   Tên file nhảy từ `04-` sang `07-`.
    *   Cây thư mục thiếu `SKILL_DESIGN.md`, `.lock`, `iterations.prev-<n>/`, `.skillbuilder/promptfoo/`.
    *   Điểm từng vòng được ghi ở hai nơi: `optimize.history.json` và `metrics.json`.
*   **Đề xuất:** Thêm bảng giai đoạn | đọc | ghi | schema. Cho cây thư mục khớp với mọi file được nhắc tới.

**K-19. G1 hứa "mỗi giai đoạn … hỗ trợ chạy tiếp", nhưng `resume` chỉ chạy tiếp từ `eval`** — CT-M3 (trùng Stage 6 C-5)
*   **Đề xuất:** Sửa G1 thành "chạy tiếp từ `eval`".

**K-20. Bảng trạng thái được gọi là "nguồn duy nhất" nhưng thiếu dòng, còn NFR chép lại đã lệch** — VP-M3, CT-N4 (trùng Stage 6 C-3)
*   **Trích:** "Bảng sau là nguồn duy nhất cho CUJ, NFR và CLI"; "`3` chạm trần chi phí, token hoặc thời gian"
*   **Vấn đề:**
    *   NFR bỏ mất `maxAgentCalls` khi chép lại.
    *   Bảng thiếu các trường hợp dừng: `.lock`, bỏ toàn bộ nguồn, `schema_version` lệch, quá 10% lỗi hạ tầng, sai schema sau 2 lần, không có TTY.
    *   Ngoại lệ "`eval` không đóng gói" nằm ngoài bảng.
*   **Đề xuất:** Đưa đủ các trường hợp vào bảng. Ở NFR chỉ để một câu trỏ về bảng.

**K-23. "Phase" mang hai nghĩa; "Phase 0" được dùng 9 lần trước khi được định nghĩa** — VP-M7, CT-N1 (trùng Stage 6 C-N1)
*   **Đề xuất:** Gọi 3 bước nạp của skill bằng tên Discovery / Activation / Execution. Định nghĩa Phase 0 ngay ở lần dùng đầu tiên. Dùng thống nhất chữ "giai đoạn" cho các bước của pipeline.

**K-24. Mục Problem không nói V1 giải quyết nút thắt nào; tiêu đề nút thắt 3 không khớp nội dung** — VP-M8, TK-N2, CT-N10
*   **Đề xuất:** Thêm một dòng nói rõ V1 xử lý nút thắt nào, và phần nào của nút thắt 4 bị hoãn (NG7, NG8, OQ4). Đổi tiêu đề nút thắt 3.

**K-25. Còn câu chữ cũ từ brief mô tả việc V1 không làm** — VP-M9 (trùng Stage 5 A-N1)
*   **Vấn đề:**
    *   NG3 ghi "MCP server hoặc CLI", trong khi V1 không gọi CLI để lấy nội dung.
    *   "Cắt chunk" thực ra là bỏ hẳn phần vượt trần.
    *   "PAT vào URL lệnh `git`", trong khi V1 không gọi `git`.
    *   Alternative A ghi "không hỗ trợ GitHub Copilot", Alternative B ghi "và CI".
    *   Tiêu đề Alternative F so với "tự động quét host local", là cách mà V1 cũng không làm.
*   **Đề xuất:** Sửa hoặc bỏ từng câu.

**K-21. "Không cần Python" nói chắc hơn bằng chứng, và ý này lặp 5 lần** — VP-M5
*   **Trích:** "lõi chạy trên Node.js, không cần Python"; "(cần xác minh nó vẫn soạn được skill khi đó)"
*   **Đề xuất:** Viết "Gói SkillBuilder không phụ thuộc Python; chưa xác minh `build` chạy được khi máy không có Python (mục 4)". Chỉ nói một lần.

**K-22. "V2 import `skillbuilder/core` mà không phải viết lại lõi" vượt quá bằng chứng** — VP-M6
*   **Đề xuất:** Viết "Ranh giới import cho phép V2 dùng lại `skillbuilder/core`; phần lưu trạng thái và credential phải làm thêm".

--------------------------------------------------------------------------------

## 🟢 Lỗi nhỏ

*   **K-N1.** Tham chiếu "mục N" mơ hồ (khoảng 25 chỗ). Cùng một phần lúc gọi "Detailed Implementation Plan", lúc gọi "kế hoạch hiện thực". (CT-N1, VP-N4; trùng Stage 6 C-N17)
*   **K-N2.** OQ1/OQ2 đã chốt vẫn nằm trong Open Questions. "(Alternative E)" trỏ tới phương án Monorepo đã bị loại. (CT-N2; trùng Stage 6 C-N4)
*   **K-N3.** Mục Alternatives:
    *   Nhãn D2, rồi nhảy sang I, không có H.
    *   Tiêu đề Alternative F lỗi thời.
    *   Alternative J dẫn "brief có nêu" là sai nguồn; J chưa bị loại nên nên chuyển sang Open Questions.
    *   "Theo ước tính trong brief, … 70%" không có căn cứ.

    (CT-N3, TK-N1, VP-N5, VP-N12)
*   **K-N4.** Danh sách lệnh khác nhau giữa Overview, G6, sơ đồ (thiếu `clean`) và bảng lệnh. `dashboard` không có `--json`. (CT-N4, VP-N1)
*   **K-N5.** Tên trong sơ đồ khác phần chữ (`GitHubRegistry` / `GitHubRegistryAdapter`, `Local TS Parsers` / `LocalFileIngestor`). Các port không có tên. (CT-N5)
*   **K-N6.** Định danh chưa được định nghĩa trong phần đặc tả: `TriggerTrace`, `toolResults`, `cliVersions`, `skillCreator.allowScripts`, `evalSummary`, `onlyGeneratedTests`. `TriggerF1` và `triggerF1` viết hai kiểu. "bộ sửa" và "bộ chấm" chưa định nghĩa. (CT-N6, VP-N3)
*   **K-N7.** Nhắc tới những thứ người đọc không thấy: lệnh `import`, "review đã chỉ ra", "các điểm review đã nêu". (CT-N7, VP-N5; trùng Stage 6 C-N2, C-N6)
*   **K-N8.** Thiếu link:
    *   `gh skill`;
    *   tài liệu Claude Code CLI;
    *   các thư viện được nêu tên;
    *   các script của `skill-creator`;
    *   một ghi chú rằng brief đã cũ ở vài điểm.

    (CT-N8, VP-N5)
*   **K-N9.** `rollback về <version>` nằm ngoài backtick, nên GitHub hiểu nhầm là thẻ HTML và ẩn đi. (CT-N9)
*   **K-N10.** Overview: câu đầu dài và tự mâu thuẫn ("không cần Python … cần Python"); dấu hai chấm sau "(NG8):" làm dòng pipeline trông như giải thích việc hoãn Copilot. CUJ 5 ghi "ưu tiên đầu tiên" nhưng xếp cuối. Mã thoát ghi không đồng nhất giữa các CUJ. (CT-N10, CT-N11, VP-N1, VP-N12)
*   **K-N11.** Không rõ ai tạo và ai dùng `03-design.spec.json`. (TK-N3; trùng Stage 5 A-N1, Stage 6 C-1)
*   **K-N12.** `gh auth token` không có `--hostname` sẽ lấy token của github.com thay vì của GHES. (TK-N4)
*   **K-N13.** `eval` ở CUJ 5 thiếu quy tắc: tập nào quyết định đạt, `--suite` có phải chia sẵn hai tập không, ngân sách có áp dụng không. (TK-N5; trùng Stage 6 C-3)
*   **K-N14.** Chưa nói `package` có ghi đè `.claude/skills/<name>/` đang có không, và ai thêm `.skillbuilder/` vào `.gitignore`. (TK-N7)
*   **K-N15.** Văn phong:
    *   Khẳng định tuyệt đối: "luôn khớp", "0.5 nghĩa là skill không giúp gì".
    *   Câu về PDF hiểu được hai nghĩa.
    *   Tên gọi nói nhiều hơn thực tế: chữ "Guard" trong `HostExecGuard`; dòng rủi ro "`promptfoo` thuộc OpenAI".
    *   Từ dịch sát tiếng Anh.
    *   Câu "1 lời gọi" lặp 3 lần.

    (VP-N2, VP-N6, VP-N8 → VP-N11)

--------------------------------------------------------------------------------

## Bảng truy vết

| Mục gộp | Thiết kế (TK) | Cấu trúc (CT) | Văn phong (VP) | Trùng stage khác |
| :--- | :--- | :--- | :--- | :--- |
| K-1 | B1 | — | — | — |
| K-2 | M12 | — | M2 | A-M8, B-11 |
| K-3 | M10 | — | M1 | — |
| K-4 | M1 | — | — | — |
| K-5 | M11 | — | — | B-8 |
| K-6 | M3 | M1 | M4 | A-M7 |
| K-7 | M2 | N12 | — | — |
| K-8 | M4 | — | — | — |
| K-9 | M5 | — | — | A-M1, C-N7 |
| K-10 | M6 | — | — | B-1 |
| K-11 | M7 | — | — | B-7 |
| K-12 | M8 | — | — | B-4 |
| K-13 | M9 | — | — | C-5 |
| K-14 | M13 | — | N7 (một phần) | B-10 |
| K-15 | M14 | — | — | — |
| K-16 | M15 | — | — | — |
| K-17 | M16 | — | — | C-4 |
| K-18 | — | M2 | — | C-N10 |
| K-19 | — | M3 | — | C-5 |
| K-20 | — | N4 (một phần) | M3 | C-3 |
| K-21 | — | — | M5 | — |
| K-22 | — | — | M6 | — |
| K-23 | — | N1 (một phần) | M7 | C-N1 |
| K-24 | N2 | N10 (một phần) | M8 | — |
| K-25 | — | — | M9 | A-N1 |
| K-26 | N6 | — | M10 | A-M9 |
| K-27 | — | — | M11 | — |
| K-N1 … K-N15 | N1, N3, N4, N5, N7 | N1–N11 | N1–N12 | C-N1 … C-N17 (một phần) |
