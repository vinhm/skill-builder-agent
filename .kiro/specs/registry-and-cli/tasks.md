---
depends_on: [requirements.md, design.md]
---
# Kế hoạch Hiện thực: `registry-and-cli`

- [ ] 1. Tầng tích hợp kho lưu trữ GitHub và GHES
- [ ] 1.1 (P) Xây dựng bộ giải quyết xác thực GitHub / GHES và trích xuất hostname
  - Trích xuất chính xác hostname từ `GITHUB_API_URL` hoặc cấu hình kho doanh nghiệp (mặc định `github.com`), tuyệt đối không đọc biến môi trường `SKILLBUILDER_*`.
  - Giải quyết mã xác thực theo thứ tự ưu tiên `GITHUB_TOKEN` trước, sau đó truy vấn `gh auth token --hostname <host>` thông qua bộ chạy tiến trình an toàn của tầng adapter.
  - Ném lỗi xác thực kèm hướng dẫn khắc phục rõ ràng khi thiếu mã xác thực mà không bao giờ ghi lộ giá trị token vào thông điệp lỗi hay URL.
  - Hoàn thành quan sát được: giải quyết đúng token và endpoint cho cả GitHub.com lẫn GHES, và báo lỗi xác thực sạch khi không có nguồn xác thực hợp lệ.
  - _Boundary: src/adapters/registry/github-auth.ts_
  - _Requirements: 1.1, 1.2, 1.3_

- [ ] 1.2 (P) Xây dựng kho lưu trữ bộ nhớ đệm chỉ mục kho cục bộ nguyên tử
  - Hiện thực đọc và ghi nguyên tử (tệp tạm + đổi tên) tệp `.skillbuilder/registry-cache.json` phân tách theo khóa kho (`<hostname>/<owner>/<repo>`).
  - Kiểm định dữ liệu bộ nhớ đệm bằng schema phiên bản `"1.0"`; tự động bỏ qua và trả rỗng khi tệp chưa tồn tại hoặc sai phiên bản schema để kích hoạt tải lại sạch.
  - Hoàn thành quan sát được: bộ nhớ đệm được ghi nguyên tử, đọc lại chính xác giữa các lần chạy và phục hồi an toàn khi tệp cũ không tương thích.
  - _Boundary: src/adapters/registry/registry-cache-store.ts_
  - _Requirements: 1.5, 1.6_

- [ ] 1.3 (P) Xây dựng bộ định dạng mô tả Pull Request cho phát hành và khôi phục phiên bản
  - Tạo mô tả PR cho thao tác phát hành gồm tóm tắt điểm đánh giá (`score`, `triggerF1`, `qualityWinRate`), số lần chấm `holdout` và lịch sử điểm trước đó, danh sách tệp trong `scripts/`, nguồn gốc tài liệu (`provenance`), và nội dung `SKILL_DESIGN.md`.
  - Chèn khối cảnh báo nổi bật ở đầu mô tả PR khi `onlyGeneratedTests` là `true` mà không chặn quy trình phát hành.
  - Tạo mô tả PR cho thao tác khôi phục phiên bản kèm điểm đánh giá lịch sử, dòng mô tả ``rollback về `<version>` `` an toàn hiển thị Markdown, và ghi chú rõ rằng khôi phục chỉ cập nhật kho lưu trữ còn các dự án đã sao chép skill cần tự cập nhật lại.
  - Hoàn thành quan sát được: đầu ra Markdown đầy đủ thông tin kiểm duyệt, có cảnh báo rõ ràng khi thiếu test do người viết và hiển thị an toàn phiên bản mục tiêu khi khôi phục.
  - _Boundary: src/adapters/registry/pr-formatter.ts_
  - _Requirements: 2.3, 2.5, 3.3, 3.4_

- [ ] 1.4 Xây dựng bộ điều hợp kho GitHub / GHES qua Git Data API kèm cache 1 lời gọi API
  - Hiện thực đầy đủ cổng kho skill với bố cục `skills/<name>/skill.manifest.json` tương thích `gh skill`, tuyệt đối không tạo tệp chỉ mục toàn cục trên kho và không tự tạo Git tag.
  - Hiện thực tra cứu chỉ mục: kiểm tra SHA đầu nhánh chính bằng 1 lời gọi API, trả ngay bộ nhớ đệm nếu không đổi; khi SHA đổi thì lấy cây thư mục và chỉ tải lại các manifest có blob SHA thay đổi rồi lưu cache nguyên tử.
  - Hiện thực phát hành qua PR bằng chuỗi Git Data API nguyên tử: tự tính phiên bản SemVer (`0.1.0` hoặc tăng `patch`/`minor`/`major`), tính checksum SHA-256 từng tệp, ghi đè/xóa tệp thừa dưới `skills/<name>/` (`sha: null`), nối lịch sử và mở Pull Request trên nhánh mới.
  - Hiện thực khôi phục phiên bản `<skill>@<version>` qua PR: duyệt lịch sử commit của `skill.manifest.json` tìm phiên bản mục tiêu, phục hồi toàn bộ tệp cũ trừ manifest cũ, tăng phiên bản `patch` mới giữ nguyên mảng `history` hiện hành và nối mục khôi phục, xóa tệp thừa và mở PR; bổ sung kiểm tra tệp `CODEOWNERS` bảo vệ `skills/*/scripts/**`.
  - Hoàn thành quan sát được: toàn bộ thao tác tra cứu, phát hành, khôi phục và kiểm tra `CODEOWNERS` hoạt động khớp cổng kho skill với 1 API call khi trúng cache và không chạm tệp ngoài `skills/<name>/`.
  - _Boundary: src/adapters/registry/github-registry.ts_
  - _Depends: 1.1, 1.2, 1.3_
  - _Requirements: 1.3, 1.4, 1.5, 1.6, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 6.2_

- [ ] 1.5 Xuất công khai các thành phần kho GitHub trong điểm xuất tầng adapter
  - Bổ sung re-export cho bộ giải quyết xác thực, bộ nhớ đệm kho, bộ định dạng PR và bộ điều hợp kho GitHub trong tệp điểm xuất tầng adapter mà vẫn giữ nguyên toàn bộ xuất công khai đã có của các spec trước.
  - Hoàn thành quan sát được: người gọi từ tầng CLI và kiểm thử có thể import trọn bộ thành phần kho qua điểm xuất công khai của gói mà không vi phạm ranh giới biên dịch.
  - _Boundary: src/adapters/index.ts_
  - _Depends: 1.4_
  - _Requirements: 1.1, 1.4_

- [ ] 2. Nền tảng CLI: mã thoát chuẩn, xác nhận tác động và lắp ghép phụ thuộc
- [ ] 2.1 (P) Xây dựng bộ ánh xạ trạng thái phiên chạy và lỗi sang mã thoát chuẩn 0–4
  - Định nghĩa hằng số mã thoát `0` (`PASSED`), `1` (`FAILED`), `2` (`ABORTED` / cấu hình / xác thực / cú pháp / từ chối / xung đột khóa), `3` (`BUDGET_EXCEEDED`) và `4` (`PAUSED_HITL`).
  - Hiện thực ánh xạ nhất quán cho cả trạng thái phiên chạy, lỗi lõi, lỗi phân tích cú pháp lệnh (trả `0` cho `--help`/`--version`, `2` cho lỗi cú pháp) và ngoại lệ không xác định.
  - Hoàn thành quan sát được: mọi kết quả phiên chạy và mọi nhánh lỗi đều quy đổi chính xác về tập mã thoát `0`–`4`.
  - _Boundary: src/cli/exit-codes.ts_
  - _Requirements: 2.2, 3.2, 5.4, 6.3, 7.3_

- [ ] 2.2 (P) Xây dựng trình xác nhận tác động tương tác phía CLI kèm bảo vệ script do AI sinh
  - Hiện thực cổng xác nhận tác động hiển thị rõ danh sách tool được cấp, tệp script, thư mục làm việc và ước tính lượt gọi/chi phí.
  - Hỗ trợ tự động chấp thuận khi bật `--yes` cho trường hợp thông thường; riêng khi có tệp trong `scripts/` do AI sinh thì bỏ qua `--yes` và bắt buộc hỏi xác nhận tương tác trên TTY (từ chối kèm lý do rõ ràng nếu không có TTY).
  - Hoàn thành quan sát được: trình xác nhận hỏi tương tác trên TTY, chấp thuận tự động với `--yes` khi không có script AI sinh, và luôn chặn tự động duyệt khi phát hiện script AI sinh.
  - _Boundary: src/cli/impact-confirmer.ts_
  - _Requirements: 5.3_

- [ ] 2.3 Xây dựng tầng lắp ghép phụ thuộc cho CLI hỗ trợ tiêm phụ thuộc khi kiểm thử
  - Lắp ghép bộ điều phối pipeline, kho trạng thái, dịch vụ làm sạch bí mật, trình xác nhận tác động, nguồn MCP và bộ điều hợp kho GitHub từ cấu hình dự án hiện tại.
  - Cho phép tiêm các phụ thuộc giả và luồng `stdin`/`stdout`/`stderr` trong bài test mà không phụ thuộc môi trường thật.
  - Hoàn thành quan sát được: mọi lệnh CLI lấy đủ phụ thuộc qua một điểm khởi tạo thống nhất và có thể thay thế hoàn toàn bằng bản giả trong kiểm thử.
  - _Boundary: src/cli/composition.ts_
  - _Depends: 1.5, 2.2_
  - _Requirements: 5.2, 5.5_

- [ ] 3. Hiện thực các nhóm lệnh CLI V1
- [ ] 3.1 (P) Xây dựng nhóm lệnh điều phối pipeline `build`, `eval` và `resume`
  - Đăng ký đầy đủ tham số và cờ riêng (`--source`, `--name`, `--hitl-review`, `--no-scripts`, `--suite`, `--force`) cùng cờ chung (`--yes`, `--max-iterations`, `--max-agent-calls`, `--max-cost-usd`, `--repeats`, `--seed`, `--model`, `--json`) cho `build`, `eval` và `resume`.
  - Chuyển tiếp trực tiếp tới bộ điều phối pipeline mà không lặp lại logic đánh giá hay tối ưu, hiển thị tóm tắt kết quả dạng văn bản hoặc JSON chuẩn và trả mã thoát tương ứng.
  - Hoàn thành quan sát được: ba lệnh `build`, `eval`, `resume` gọi đúng bộ điều phối với cấu hình hợp nhất và trả đúng mã thoát `0`–`4` theo kết quả.
  - _Boundary: src/cli/commands/pipeline-commands.ts_
  - _Depends: 2.1, 2.3_
  - _Requirements: 5.1, 5.2_

- [ ] 3.2 (P) Xây dựng nhóm lệnh quản trị kho `publish`, `rollback`, `list` và `inspect`
  - Hiện thực `publish <run-id> [--repo] [--bump] [--json]`: xác minh phiên chạy `PASSED` và có báo cáo đánh giá hợp lệ (từ chối mã `2` nếu thiếu `evalSummary`), kiểm định chuẩn `agentskills.io` và quét bí mật trên `runs/<run-id>/skill/`, tự sinh `SKILL_DESIGN.md` nếu thiếu (hỗ trợ cả phiên `eval`), gắn nhãn cảnh báo không chặn khi `onlyGeneratedTests` là `true`, và gọi phát hành PR.
  - Hiện thực `rollback <skill>@<version> [--repo] [--json]`: kiểm tra cú pháp `<skill>@<version>`, gọi khôi phục PR và hiển thị URL PR cùng lưu ý cập nhật lại dự án cục bộ.
  - Hiện thực `list [--repo] [--json]` và `inspect <skill-name> [--repo] [--json]` đọc chỉ mục qua bộ điều hợp kho, hỗ trợ xuất bảng văn bản lẫn JSON chuẩn và trả mã `2` khi không tìm thấy skill.
  - Hoàn thành quan sát được: cả 4 lệnh kho thực thi đầy đủ kiểm tra an toàn trước phát hành, hỗ trợ `--json` và trả đúng mã thoát `0` hoặc `2`.
  - _Boundary: src/cli/commands/registry-commands.ts_
  - _Depends: 1.5, 2.1, 2.3_
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 4.1, 4.2_

- [ ] 3.3 (P) Xây dựng nhóm lệnh cục bộ `status` và `clean`
  - Hiện thực `status [<run-id>] [--json]` đọc phiên chạy được chỉ định hoặc tự chọn phiên gần nhất trong `.skillbuilder/runs/`, hiển thị trạng thái, giai đoạn, ngân sách và điểm đánh giá tóm tắt; báo lỗi mã `2` khi không tìm thấy.
  - Hiện thực `clean --older-than <days> [--yes] [--json]` liệt kê phiên chạy cũ hơn số ngày chỉ định, tự động bỏ qua phiên đang giữ khóa tiến trình sống, chờ xác nhận trên TTY hoặc chấp nhận `--yes`, xóa sạch khi đồng ý và trả mã `2` không xóa tệp nào nếu từ chối hoặc non-TTY thiếu `--yes`.
  - Hoàn thành quan sát được: `status` hiển thị đúng dữ liệu phiên chạy cục bộ và `clean` dọn dẹp an toàn mà không chạm vào phiên đang hoạt động.
  - _Boundary: src/cli/commands/local-commands.ts_
  - _Depends: 2.1, 2.3_
  - _Requirements: 4.3, 4.4_

- [ ] 3.4 (P) Xây dựng lệnh chẩn đoán môi trường `doctor` phân mức bắt buộc và cảnh báo
  - Kiểm tra các mục bắt buộc: phiên bản Node.js ≥ 22, sự sẵn có và phiên bản tối thiểu của `claude` CLI, tính hợp lệ của `skillbuilder.config.json`, và xác thực GitHub/GHES khi kho được cấu hình.
  - Kiểm tra các mục cảnh báo (không làm đổi mã thoát `0`): danh sách MCP server cùng trạng thái cổng Phase 0 của nguồn MCP, bản ghim `skill-creator`, Python tùy chọn, tệp `CODEOWNERS` bảo vệ `skills/*/scripts/**` trên kho, và phát hiện skill cấp user có thể gây nhiễu eval.
  - Hỗ trợ xuất báo cáo `--json`, trả mã `0` khi mọi mục bắt buộc đạt và mã `2` khi có mục bắt buộc thất bại.
  - Hoàn thành quan sát được: `doctor` báo cáo tách bạch mục bắt buộc/cảnh báo với hướng dẫn khắc phục và trả đúng mã thoát `0` hoặc `2`.
  - _Boundary: src/cli/commands/doctor.ts_
  - _Depends: 1.5, 2.1, 2.3_
  - _Requirements: 6.1, 6.2, 6.3_

- [ ] 4. Bảng điều khiển tương tác `dashboard` và tích hợp CLI gốc
- [ ] 4.1 (P) Xây dựng bộ kết xuất bảng văn bản tĩnh cho chế độ non-TTY của `dashboard`
  - Hiện thực hàm thuần định dạng danh sách skill gồm tên, phiên bản, `triggerF1`, `qualityWinRate`, `score`, trạng thái đạt và nhãn cảnh báo `onlyGeneratedTests` thành bảng văn bản thuần không chứa mã điều khiển terminal.
  - Hoàn thành quan sát được: kết xuất bảng rõ ràng, dễ đọc cho cả danh sách có dữ liệu lẫn kho rỗng mà không phụ thuộc môi trường TTY.
  - _Boundary: src/cli/dashboard/render-plain.ts_
  - _Requirements: 7.2_

- [ ] 4.2 Xây dựng giao diện TUI tương tác cho `dashboard` kèm bảo vệ TTY
  - Kiểm tra đồng thời `stdin.isTTY` và `stdout.isTTY`; nếu một trong hai không phải TTY thì tự động gọi bộ kết xuất bảng tĩnh và thoát sạch với mã `0`.
  - Khi đủ TTY, dựng giao diện Ink/React hiển thị danh sách skill, hỗ trợ điều hướng lên/xuống, mở xem chi tiết lịch sử phiên bản, làm mới chỉ mục (`r`) và thoát sạch (`q` hoặc Ctrl+C); báo lỗi rõ và trả mã `2` khi lỗi xác thực hoặc không tìm thấy kho.
  - Hoàn thành quan sát được: `dashboard` hoạt động mượt trên TTY và không bao giờ treo khi chạy qua pipe hoặc terminal không tương tác.
  - _Boundary: src/cli/dashboard/tui.tsx_
  - _Depends: 2.1, 4.1_
  - _Requirements: 7.1, 7.2, 7.3_

- [ ] 4.3 Hoàn thiện bộ định tuyến CLI 11 lệnh V1 và tệp thực thi nhị phân
  - Thay thế stub tại điểm xuất CLI bằng bộ định tuyến đăng ký đúng 11 lệnh (`doctor`, `eval`, `build`, `resume`, `publish`, `rollback`, `list`, `inspect`, `status`, `clean`, `dashboard`), tuyệt đối không có lệnh `package` rời hay `import`, sử dụng `exitOverride()` để trả về mã thoát mà không gọi `process.exit()`.
  - Cập nhật tệp thực thi nhị phân mỏng gọi điểm vào CLI và gán `process.exitCode` từ kết quả trả về.
  - Hoàn thành quan sát được: import mô-đun CLI không gây thoát tiến trình, toàn bộ 11 lệnh và `--help`/`--version`/lỗi cú pháp trả về mã thoát `0`–`4` chính xác.
  - _Boundary: src/cli/index.ts, src/cli/bin.ts_
  - _Depends: 2.1, 2.3, 3.1, 3.2, 3.3, 3.4, 4.2_
  - _Requirements: 5.1, 5.4, 5.5_

- [ ] 5. Kiểm thử đơn vị và kiểm thử tích hợp đầu-cuối
- [ ] 5.1 (P) Viết kiểm thử đơn vị cho xác thực GitHub/GHES, bộ định dạng PR và bộ điều hợp kho
  - Kiểm thử ưu tiên `GITHUB_TOKEN` > `gh auth token --hostname`, trích xuất host GHES từ `GITHUB_API_URL`, không đọc `SKILLBUILDER_*`, và lỗi xác thực không lộ token.
  - Kiểm thử định dạng mô tả PR với cảnh báo nổi bật `onlyGeneratedTests`, `holdoutEvalCount`, `scripts/`, `provenance`, `SKILL_DESIGN.md` và định dạng khôi phục phiên bản.
  - Kiểm thử bộ điều hợp kho với Octokit giả lập: 1 lời gọi API khi trúng cache SHA, chỉ tải lại manifest đổi blob SHA, `publish` ghi nguyên tử dưới `skills/<name>/` kèm `sha: null` cho tệp xóa, và `rollback` khôi phục đúng commit cũ mà bảo toàn `history[]`.
  - Hoàn thành quan sát được: toàn bộ test đơn vị tầng kho vượt qua 100% và xác nhận mọi bất biến của T60, T68 và OQ5.
  - _Boundary: tests/unit/github-auth.test.ts, tests/unit/pr-formatter.test.ts, tests/unit/github-registry.test.ts_
  - _Depends: 1.5_
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4_

- [ ] 5.2 (P) Viết kiểm thử đơn vị cho mã thoát, xác nhận tác động, 11 lệnh CLI, `doctor` và `dashboard`
  - Kiểm thử toàn bộ bảng mã thoát `0`–`4`, `--help`/`--version` → `0`, lỗi cú pháp → `2`, và `CliImpactConfirmer` (chặn `--yes` khi có `scripts/` AI sinh).
  - Kiểm thử import mô-đun CLI không thoát tiến trình, xác nhận không có lệnh `package`, kiểm tra hành vi và `--json` của 11 lệnh cùng kiểm tra bắt buộc/cảnh báo của `doctor`.
  - Kiểm thử `dashboard` cho cả nhánh non-TTY (khi `stdout` hoặc `stdin` không phải TTY) lẫn nhánh TTY tương tác và nhánh lỗi xác thực trả mã `2`.
  - Hoàn thành quan sát được: toàn bộ test đơn vị tầng CLI vượt qua 100%, xác minh đầy đủ T48, T50, T62, N11 và hành vi `doctor`/`dashboard`.
  - _Boundary: tests/unit/exit-codes-and-confirmer.test.ts, tests/unit/cli-commands.test.ts, tests/unit/doctor.test.ts, tests/unit/dashboard.test.ts_
  - _Depends: 4.3_
  - _Requirements: 2.1, 2.2, 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3, 7.1, 7.2, 7.3_

- [ ] 5.3 Viết kiểm thử tích hợp đầu-cuối cho luồng `publish`, `list`, `inspect`, `rollback`, `status`, `clean` và `dashboard`
  - Tạo sẵn phiên chạy `build` và `eval` cục bộ hợp lệ trên hệ thống tệp tạm cùng kho GitHub giả lập lưu trạng thái trong bộ nhớ, thực thi liên hoàn qua `runCli()`: `publish` (gồm trường hợp `onlyGeneratedTests` kèm cảnh báo) → `list` (xác nhận 1 API call ở lần gọi thứ hai) → `inspect` → `publish` bản 2 xóa tệp cũ → `rollback <skill>@0.1.0` (xác nhận khôi phục tệp cũ, tăng `patch` mới, giữ nguyên `history[]`) → `status --json` → `dashboard` non-TTY → `clean --older-than 0 --yes`.
  - Hoàn thành quan sát được: kịch bản tích hợp đầu-cuối vượt qua với mã thoát chính xác ở từng bước và dữ liệu kho/cục bộ khớp hoàn toàn đặc tả.
  - _Boundary: tests/integration/registry-cli-e2e.test.ts_
  - _Depends: 4.3, 5.1, 5.2_
  - _Requirements: 1.4, 1.5, 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 4.1, 4.2, 4.3, 4.4, 5.1, 5.4, 7.2_
