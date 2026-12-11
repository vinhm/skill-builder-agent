---
depends_on: [.kiro/steering/roadmap.md, .kiro/specs/registry-and-cli/brief.md]
---
# Tài liệu Yêu cầu: `registry-and-cli`

## Introduction
`registry-and-cli` hoàn thiện giao diện dòng lệnh `skillbuilder` (toàn bộ tập lệnh V1 cùng bảng mã thoát chuẩn) và lớp phân phối, quản trị Agent Skills trên kho private GitHub / GitHub Enterprise Server (GHES) cho đội ngũ kỹ thuật (Dev, QC/QA, BrSE).

Đặc tả này xây dựng trực tiếp trên nền tảng lõi và bộ máy đánh giá của `core-and-eval` cùng luồng tạo, tối ưu và đóng gói của `build-and-mcp`, mang lại trải nghiệm đầu-cuối cho **CUJ 3 (`publish`)**, **CUJ 4 (`list`, `inspect`, `dashboard`, `rollback`)**, vận hành cục bộ (`doctor`, `status`, `clean`) và điểm vào CLI thống nhất cho `eval`, `build`, `resume`.

## Boundary Context
- **In scope**:
  - Xác thực và quản trị kho skill trên GitHub / GHES (hỗ trợ `GITHUB_API_URL`, `GITHUB_TOKEN`, `gh auth token --hostname`), bố cục `skills/<name>/skill.manifest.json` không có tệp chỉ mục toàn cục, cơ chế cache cục bộ theo SHA nhánh chính và blob SHA.
  - Quy trình phát hành (`publish`) và khôi phục phiên bản (`rollback <skill>@<version>`) hoàn toàn qua Pull Request nguyên tử, kèm quy tắc quản trị `evalSummary` bắt buộc (S1) và gắn nhãn cảnh báo không chặn cho `onlyGeneratedTests` (OQ5).
  - Các lệnh tra cứu và vận hành (`list`, `inspect`, `status`, `clean`, `doctor`) hỗ trợ `--json`.
  - Giao diện CLI `skillbuilder` cho toàn bộ lệnh V1 (`doctor`, `eval`, `build`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`, `dashboard`), trình xác nhận tác động tương tác kèm `--yes`, và ánh xạ mã thoát chuẩn `0`–`4`.
  - Bảng điều khiển tương tác `dashboard` có cơ chế bảo vệ TTY (kiểm tra cả đầu vào và đầu ra) kèm chế độ fallback bảng văn bản thuần.
- **Out of scope**:
  - Logic đánh giá, chấm điểm, nạp tài liệu, soạn thảo, tối ưu và kiểm định chuẩn `agentskills.io` (thuộc `core-and-eval` và `build-and-mcp`).
  - Lệnh `package` rời (đã loại bỏ theo T48), lệnh `import`, lệnh `install`/`sync`, tự tạo Git tag, GitHub Actions CI eval gate, lớp biến môi trường `SKILLBUILDER_*` (T68), và Web UI / Portal (V2).
- **Adjacent expectations**:
  - Tiêu thụ trực tiếp các lỗi chuẩn hóa, cấu hình, kho trạng thái, cổng kho lưu trữ, bộ kiểm định, bộ sinh `SKILL_DESIGN.md` và bộ điều phối từ `core-and-eval` và `build-and-mcp` mà không sửa đổi hành vi lõi.
  - Phiên chạy `eval` độc lập (CUJ 5) và phiên chạy `build` (CUJ 1/2) đều cung cấp `run-id` và thư mục `runs/<run-id>/skill/` hợp lệ để lệnh `publish <run-id>` sử dụng thống nhất.

## Requirements

### Requirement 1: Xác thực và Quản trị Kho Skill trên GitHub / GHES
**Objective:** Là một kỹ sư Dev/BrSE làm việc trên kho private GitHub hoặc GitHub Enterprise Server, tôi muốn xác thực an toàn và tra cứu kho skill nhanh chóng không xung đột merge, để quản lý tập trung các skill của đội ngũ mà không tốn hạn mức API dư thừa.

#### Acceptance Criteria
1. When người dùng thực hiện thao tác kết nối kho GitHub hoặc GHES, the Registry Subsystem shall giải quyết mã xác thực theo thứ tự ưu tiên biến môi trường `GITHUB_TOKEN` trước, sau đó truy vấn `gh auth token --hostname <host>` (với `<host>` suy ra từ `GITHUB_API_URL` hoặc mặc định `github.com`), và tuyệt đối không đọc biến môi trường tiền tố `SKILLBUILDER_*`.
2. If không tìm thấy mã xác thực hợp lệ hoặc kho không thể truy cập do thiếu quyền, then the Registry Subsystem shall trả về lỗi xác thực kèm hướng dẫn khắc phục rõ ràng mà không bao giờ ghi lộ mã xác thực vào nhật ký hay URL lệnh.
3. Where người dùng cấu hình máy chủ GitHub Enterprise Server qua `GITHUB_API_URL` hoặc cấu hình kho, the Registry Subsystem shall định tuyến toàn bộ yêu cầu API tới endpoint doanh nghiệp tương ứng.
4. The Registry Subsystem shall lưu trữ từng skill trong thư mục riêng `skills/<name>/` kèm tệp `skills/<name>/skill.manifest.json` tương thích bố cục cài đặt `gh skill`, và tuyệt đối không tạo hay cập nhật tệp chỉ mục toàn cục trên kho.
5. When người dùng tra cứu danh sách hoặc chi tiết skill (`list`, `inspect`, `dashboard`) và SHA đầu nhánh chính của kho trùng với bản lưu trong bộ nhớ đệm cục bộ, the Registry Subsystem shall sử dụng lại chỉ mục cục bộ với đúng 1 lời gọi API kiểm tra SHA nhánh chính.
6. When SHA đầu nhánh chính đã thay đổi so với bộ nhớ đệm cục bộ, the Registry Subsystem shall lấy cây thư mục mới của nhánh chính và chỉ tải lại những tệp `skill.manifest.json` có blob SHA thay đổi rồi cập nhật nguyên tử bộ nhớ đệm cục bộ.

### Requirement 2: Phát hành Skill qua Pull Request (`publish`)
**Objective:** Là một kỹ sư Dev/QC, tôi muốn phát hành skill đã vượt qua đánh giá từ một phiên chạy cục bộ lên kho chung bằng Pull Request có đầy đủ số đo và ngữ cảnh kiểm duyệt, để người duyệt PR có đủ căn cứ phê duyệt mà không bao giờ đẩy thẳng lên nhánh chính.

#### Acceptance Criteria
1. When người dùng chạy `publish <run-id> [--repo <owner/repo>] [--bump patch|minor|major]`, the Publish Workflow shall xác minh phiên chạy tồn tại ở trạng thái `PASSED`, lấy thư mục skill từ `runs/<run-id>/skill/` (hỗ trợ cả phiên `build` và phiên `eval` độc lập), chạy kiểm định chuẩn `agentskills.io`, và xác nhận không còn bí mật rò rỉ trong thư mục skill trước khi tạo thay đổi trên kho.
2. If phiên chạy chưa ở trạng thái `PASSED`, thiếu báo cáo đánh giá hợp lệ (`evalSummary` là `null`), kiểm định chuẩn thất bại, hoặc phát hiện bí mật rò rỉ, then the Publish Workflow shall từ chối phát hành kèm thông báo lỗi cụ thể và kết thúc với mã `2`.
3. Where báo cáo đánh giá của phiên chạy có `onlyGeneratedTests` bằng `true`, the Publish Workflow shall vẫn cho phép tiếp tục phát hành (không chặn) nhưng bắt buộc ghi `onlyGeneratedTests: true` vào `skill.manifest.json` và chèn nhãn cảnh báo nổi bật trong mô tả Pull Request.
4. When phát hành hợp lệ, the Publish Workflow shall tự động tính phiên bản SemVer mới (`0.1.0` cho lần đầu hoặc tăng theo `--bump`, mặc định `patch`, từ phiên bản hiện hành trên nhánh chính), tính checksum từng tệp, tạo nhánh mới và ghi toàn bộ thư mục `skills/<name>/` (bao gồm xóa các tệp không còn ở phiên bản mới) cùng `skill.manifest.json` đã bổ sung mục lịch sử trong một commit nguyên tử duy nhất mà không đẩy thẳng vào nhánh chính và không tự tạo Git tag.
5. When Pull Request phát hành được mở thành công, the Publish Workflow shall chèn đầy đủ vào mô tả PR: tóm tắt điểm đánh giá (`score`, `triggerF1`, `qualityWinRate`), số lần chấm `holdout` và lịch sử điểm các lần chấm trước (nếu có), nhãn cảnh báo `onlyGeneratedTests` (nếu có), danh sách tệp trong `scripts/` (nếu có), nguồn gốc tài liệu (`provenance`), và nội dung `SKILL_DESIGN.md` (tự sinh từ `runs/<run-id>/skill/` nếu phiên chạy `eval` chưa có sẵn), đồng thời in URL Pull Request và kết thúc với mã `0`.

### Requirement 3: Khôi phục Phiên bản Skill qua Pull Request (`rollback`)
**Objective:** Là một kỹ sư Dev/BrSE vận hành kho skill, tôi muốn khôi phục nhanh một skill về phiên bản trước đó thông qua Pull Request mà vẫn bảo toàn lịch sử phiên bản, để xử lý thoái lui chất lượng an toàn mà không ghi đè lịch sử Git.

#### Acceptance Criteria
1. When người dùng chạy `rollback <skill>@<version> [--repo <owner/repo>]`, the Rollback Workflow shall phân tích tên skill và phiên bản mục tiêu, duyệt lịch sử commit của `skills/<name>/skill.manifest.json` trên nhánh chính để tìm commit chứa đúng phiên bản mục tiêu.
2. If cú pháp `<skill>@<version>` không hợp lệ hoặc không tìm thấy phiên bản mục tiêu trong lịch sử kho, then the Rollback Workflow shall báo lỗi rõ ràng và kết thúc với mã `2`.
3. When tìm thấy commit mục tiêu, the Rollback Workflow shall khôi phục toàn bộ nội dung tệp dưới `skills/<name>/` tại commit đó ngoại trừ `skill.manifest.json` cũ, tạo phiên bản `patch` mới tăng từ phiên bản hiện hành trên nhánh chính, giữ nguyên toàn bộ mảng `history` hiện tại và nối thêm mục lịch sử mới ghi rõ ``rollback về `<version>` ``.
4. When mở Pull Request khôi phục, the Rollback Workflow shall tạo nhánh mới và commit nguyên tử (xóa bỏ các tệp thừa chỉ xuất hiện ở phiên bản lỗi) mà không chạy lại eval, không ghi đè lịch sử Git và không đẩy thẳng nhánh chính, kèm tóm tắt điểm đánh giá của phiên bản mục tiêu lấy từ lịch sử và ghi chú rõ rằng `rollback` chỉ cập nhật kho lưu trữ còn các dự án đã sao chép skill cần tự cập nhật lại.

### Requirement 4: Tra cứu Kho, Trạng thái Phiên chạy và Dọn dẹp (`list`, `inspect`, `status`, `clean`)
**Objective:** Là một thành viên đội ngũ kỹ thuật, tôi muốn tra cứu nhanh danh sách skill trên kho, xem lịch sử phiên bản, kiểm tra trạng thái phiên chạy cục bộ và dọn dẹp dữ liệu phiên cũ an toàn, để theo dõi chất lượng và giải phóng dung lượng máy làm việc.

#### Acceptance Criteria
1. When người dùng chạy `list [--repo <owner/repo>] [--json]`, the Query Commands shall hiển thị danh sách skill trong kho gồm tên, phiên bản hiện tại, `triggerF1`, `qualityWinRate`, `score`, trạng thái đạt và dấu hiệu `onlyGeneratedTests`; khi có `--json` thì xuất dữ liệu JSON có cấu trúc chuẩn ra đầu ra chuẩn.
2. When người dùng chạy `inspect <skill-name> [--repo <owner/repo>] [--json]`, the Query Commands shall hiển thị chi tiết manifest hiện tại và toàn bộ lịch sử phiên bản của skill; if không tìm thấy skill, then the Query Commands shall báo lỗi và kết thúc với mã `2`.
3. When người dùng chạy `status [<run-id>] [--json]`, the Query Commands shall đọc trạng thái phiên chạy cục bộ được chỉ định (hoặc phiên chạy mới nhất nếu bỏ trống `<run-id>`) và hiển thị trạng thái, giai đoạn hiện tại, ngân sách đã dùng và kết quả đánh giá tóm tắt; if không tìm thấy phiên chạy, then the Query Commands shall báo lỗi và kết thúc với mã `2`.
4. When người dùng chạy `clean --older-than <days> [--yes]`, the Maintenance Commands shall liệt kê các phiên chạy trong `.skillbuilder/runs/` cũ hơn số ngày chỉ định (tự động bỏ qua các phiên đang có khóa tiến trình hoạt động), chờ người dùng xác nhận trên terminal tương tác hoặc chấp nhận cờ `--yes`, xóa sạch các thư mục đã chọn khi được đồng ý, và if người dùng từ chối hoặc thiếu `--yes` trong môi trường không tương tác thì kết thúc với mã `2` mà không xóa tệp nào.

### Requirement 5: Giao diện CLI, Định tuyến Lệnh, Xác nhận Tác động và Mã Thoát Chuẩn
**Objective:** Là một kỹ sư sử dụng `skillbuilder` trực tiếp trên terminal hoặc trong kịch bản tự động hóa, tôi muốn bộ lệnh gọn gàng, xác nhận tác động minh bạch và mã thoát nhất quán theo trạng thái, để tin cậy tích hợp vào quy trình làm việc hằng ngày.

#### Acceptance Criteria
1. The CLI Application shall cung cấp đúng tập lệnh V1 gồm `doctor`, `eval`, `build`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`, và `dashboard`, và tuyệt đối không cung cấp lệnh `package` rời hay lệnh `import`.
2. When người dùng gọi `build`, `eval`, hoặc `resume`, the CLI Application shall tiếp nhận đầy đủ tham số và cờ cấu hình (bao gồm `--source`, `--name`, `--hitl-review`, `--no-scripts`, `--suite`, `--force`, `--yes`, `--max-iterations`, `--max-agent-calls`, `--max-cost-usd`, `--repeats`, `--seed`, `--model`, `--json`) và ủy quyền trực tiếp cho lõi điều phối mà không lặp lại logic đánh giá hay tối ưu.
3. While một lệnh cần xác nhận tác động trước khi thực thi, the CLI Application shall hiển thị bảng tóm tắt tác động (danh sách tool được cấp, tệp script, thư mục làm việc, ước tính lượt gọi và chi phí) và chờ xác nhận tương tác trên TTY; where cờ `--yes` được truyền, the CLI Application shall tự động xác nhận ngoại trừ trường hợp phát hiện tệp trong `scripts/` do AI sinh thì bắt buộc xác nhận tương tác tường minh (và từ chối nếu không có TTY).
4. The CLI Application shall ánh xạ nhất quán mọi kết quả và lỗi sang mã thoát tiến trình: `0` khi `PASSED` hoặc lệnh hoàn tất thành công hoặc gọi `--help`/`--version`; `1` khi `FAILED`; `2` khi `ABORTED`, lỗi cú pháp lệnh, lỗi cấu hình, lỗi xác thực, lỗi kiểm định, rò rỉ bí mật, xung đột khóa, thiếu tài nguyên hoặc người dùng từ chối; `3` khi `BUDGET_EXCEEDED`; và `4` khi `PAUSED_HITL`.
5. The CLI Application shall tách biệt mô-đun tạo và thực thi bộ định tuyến lệnh khỏi tệp thực thi dòng lệnh gốc để bộ kiểm thử và người gọi lập trình có thể import và chạy phân tích lệnh mà không làm thoát tiến trình hiện tại.

### Requirement 6: Chẩn đoán Môi trường (`doctor`)
**Objective:** Là một kỹ sư mới cài đặt hoặc gặp sự cố môi trường cục bộ, tôi muốn chạy `skillbuilder doctor` để kiểm tra nhanh toàn bộ điều kiện tiên quyết và cảnh báo tiềm ẩn trước khi chạy `eval`/`build`/`publish`, để phát hiện sớm lỗi cấu hình và môi trường.

#### Acceptance Criteria
1. When người dùng chạy `doctor [--json]`, the Doctor Command shall kiểm tra các điều kiện bắt buộc gồm: phiên bản Node.js tối thiểu `22`, sự sẵn có và phiên bản tối thiểu của `claude` CLI, tính hợp lệ của cấu hình `skillbuilder.config.json`, và khả năng xác thực GitHub/GHES khi kho lưu trữ được cấu hình.
2. When người dùng chạy `doctor [--json]`, the Doctor Command shall kiểm tra và báo cáo các mục cảnh báo (không làm thất bại lệnh) gồm: danh sách MCP server hiện có và trạng thái cổng Phase 0 của nguồn MCP, sự sẵn có của bản ghim `skill-creator`, sự sẵn có của Python (tùy chọn), sự tồn tại của tệp `CODEOWNERS` bảo vệ `skills/*/scripts/**` trên kho (khi truy cập được), và cảnh báo nếu phát hiện skill cấp user trong thư mục người dùng có thể làm nhiễu phép đo trigger.
3. When mọi kiểm tra bắt buộc đều đạt (kể cả khi có cảnh báo), the Doctor Command shall kết thúc với mã `0`; if có ít nhất một kiểm tra bắt buộc thất bại, then the Doctor Command shall hiển thị rõ nguyên nhân cùng hướng dẫn xử lý và kết thúc với mã `2`.

### Requirement 7: Bảng điều khiển Tương tác TUI và Chế độ Fallback Non-TTY (`dashboard`)
**Objective:** Là một BrSE/Dev muốn theo dõi nhanh sức khỏe của toàn bộ kho skill trên terminal, tôi muốn một bảng điều khiển tương tác trực quan trên TTY nhưng vẫn an toàn khi chạy qua pipe hoặc terminal không tương tác.

#### Acceptance Criteria
1. While cả đầu ra chuẩn (`stdout`) và đầu vào chuẩn (`stdin`) đều là TTY, when người dùng chạy `dashboard [--repo <owner/repo>]`, the Dashboard View shall mở giao diện TUI tương tác hiển thị danh sách skill trong kho (tên, phiên bản, `triggerF1`, `qualityWinRate`, `score`, nhãn cảnh báo `onlyGeneratedTests`), hỗ trợ điều hướng bằng bàn phím (lên/xuống chọn skill, xem chi tiết lịch sử phiên bản, làm mới chỉ mục, và nhấn `q` hoặc Ctrl+C để thoát sạch với mã `0`).
2. While đầu ra chuẩn (`stdout`) hoặc đầu vào chuẩn (`stdin`) không phải TTY, when người dùng chạy `dashboard [--repo <owner/repo>]`, the Dashboard View shall tự động chuyển sang chế độ bảng văn bản thuần tĩnh in toàn bộ danh sách skill và chỉ số đánh giá ra đầu ra chuẩn rồi kết thúc ngay với mã `0` mà không treo tiến trình.
3. If xảy ra lỗi xác thực hoặc không tìm thấy kho khi tải dữ liệu cho `dashboard`, then the Dashboard View shall hiển thị thông báo lỗi rõ ràng và kết thúc với mã `2`.
