---
depends_on: [requirements.md, design.md]
---
# Kế hoạch Hiện thực: `core-and-eval`

- [x] 1. Nền tảng dự án, hợp đồng dữ liệu và cổng giao tiếp lõi
- [x] 1.1 Khởi tạo khung gói TypeScript ESM, cấu hình build/test và cưỡng chế ranh giới phụ thuộc tầng lõi
  - Thiết lập cấu hình gói hỗ trợ Node.js ≥ 22, chuẩn mô-đun ESM, 3 điểm xuất công khai (`skillbuilder/core`, `skillbuilder/adapters`, `skillbuilder/cli`) và các điểm vào tối thiểu cho biên dịch ban đầu
  - Cấu hình kiểm kiểu tĩnh nghiêm ngặt, biên dịch sinh tệp khai báo kiểu, khung kiểm thử đơn vị/tích hợp với ngưỡng độ phủ nhánh tầng lõi, và tệp bỏ qua git chuẩn
  - Thiết lập luật kiểm tra tĩnh cấm tầng lõi nhập trực tiếp từ tầng bộ điều hợp, tầng giao diện dòng lệnh hoặc các thư viện hạ tầng bên ngoài
  - Trạng thái hoàn thành quan sát được: lệnh build, kiểm kiểu tĩnh và lint chạy qua với mã thoát `0` trên khung gói mới tạo
  - _Boundary: package.json, tsconfig.json, tsup.config.ts, vitest.config.ts, eslint.config.mjs, .gitignore, skillbuilder.config.example.json, src/cli/index.ts, src/cli/bin.ts_
  - _Requirements: 1.1, 1.2_

- [x] 1.2 Xây dựng mô hình lỗi chuẩn hóa, bộ sinh số ngẫu nhiên theo seed và kho mẫu prompt đóng gói
  - Triển khai lớp lỗi chuẩn hóa mang mã phân loại rõ ràng kèm ngữ cảnh tệp/khóa cấu hình mà không gọi thoát tiến trình trong tầng lõi
  - Triển khai bộ sinh số ngẫu nhiên có seed cố định và hàm xáo trộn tái lập được cho phân chia bộ test và xáo trộn thứ tự chấm so cặp
  - Đóng gói toàn bộ mẫu prompt hệ thống dưới dạng hằng số trong mã nguồn biên dịch kèm cơ chế nội suy biến an toàn báo lỗi khi thiếu biến
  - Trạng thái hoàn thành quan sát được: các mô-đun lỗi, PRNG và kho prompt biên dịch sạch và kiểm kiểu không lỗi, sẵn sàng cho tầng cấu hình và các bước xử lý
  - _Boundary: src/core/errors.ts, src/core/utils/prng.ts, src/core/prompts/registry.ts_
  - _Requirements: 2.5, 6.6_

- [x] 1.3 Định nghĩa toàn bộ hợp đồng schema dữ liệu phiên bản `"1.0"` và bộ nạp cấu hình hệ thống
  - Định nghĩa schema kiểm định có trường `schema_version: "1.0"` cho manifest phiên chạy, bộ test đánh giá, báo cáo đánh giá (kèm chi tiết từng case và thống kê case người viết), dấu vết kích hoạt, cache baseline theo phiên chạy, chỉ số vận hành, nguồn chuẩn hóa, lịch sử tối ưu, manifest skill, cache kho và đầu ra LLM (`test-gen`, `judge-pairwise`)
  - Định nghĩa schema cấu hình với mặc định tắt sinh script và chạy script phụ trợ, số lần lặp lẻ, tỷ lệ chia holdout mặc định nghiêng về holdout, khóa danh sách tool đọc MCP, và loại bỏ lớp biến môi trường `SKILLBUILDER_*`
  - Hiện thực bộ nạp cấu hình hợp nhất theo thứ tự ưu tiên tham số ghi đè > tệp cấu hình > mặc định, báo lỗi rõ tên khóa khi sai kiểu/khoảng và lọc bỏ hoàn toàn bí mật khỏi bản chụp cấu hình
  - Trạng thái hoàn thành quan sát được: các schema và bộ nạp cấu hình kiểm định đúng dữ liệu hợp lệ, từ chối sai phiên bản schema hoặc sai khóa cấu hình với lỗi phân loại cấu hình
  - _Boundary: src/core/schemas/artifacts.ts, src/core/schemas/llm-outputs.ts, src/core/config/schema.ts, src/core/config/loader.ts_
  - _Depends: 1.2_
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 3.1, 3.2, 7.3_

- [x] 1.4 Khai báo các cổng giao tiếp Hexagonal và hợp đồng sự kiện tiến trình
  - Khai báo đầy đủ giao diện các cổng kết nối giữa lõi và bộ điều hợp: quét bí mật, cung cấp LLM có cấu trúc (hỗ trợ tùy chọn model), bộ chạy agent, bộ máy đánh giá, kết nối nguồn, xác nhận tác động, soạn thảo skill và kho phân phối skill
  - Khai báo kiểu sự kiện tiến trình thống nhất phục vụ cả tầng CLI và giao diện mở rộng về sau
  - Trạng thái hoàn thành quan sát được: toàn bộ hợp đồng cổng kiểm kiểu tĩnh đạt `0` lỗi và không sử dụng kiểu `any`
  - _Boundary: src/core/ports/interfaces.ts_
  - _Depends: 1.3_
  - _Requirements: 1.1, 5.1, 6.4, 6.5, 8.1_

- [x] 2. Các dịch vụ lõi và giai đoạn sinh test, đánh giá
- [x] 2.1 (P) Hiện thực kho lưu trữ trạng thái phiên chạy nguyên tử, cơ chế khóa độc quyền và cache baseline theo phiên chạy
  - Tạo thư mục lưu trữ phiên chạy có định danh sắp xếp theo thời gian kèm tự động sinh tệp `.skillbuilder/.gitignore` bảo vệ kho dự án người dùng
  - Hiện thực ghi nguyên tử (ghi tệp tạm rồi đổi tên) cho mọi artifact và manifest; quản lý tệp khóa độc quyền kiểm tra tiến trình còn sống (từ chối xung đột khóa mà không ghi đè trạng thái phiên đang chạy, tự thu hồi khóa khi tiến trình cũ đã chết)
  - Hiện thực kiểm định phiên bản schema và artifact bắt buộc khi khôi phục (`resume`), cùng đọc/ghi baseline cache trong phạm vi từng phiên chạy tự vô hiệu hóa khi đổi model
  - Trạng thái hoàn thành quan sát được: phiên chạy mới tạo đủ `manifest.json` và `.gitignore`, ghi tệp nguyên tử hoạt động an toàn và xung đột khóa trả lỗi phân loại khóa
  - _Boundary: src/core/pipeline/state-store.ts_
  - _Depends: 1.4_
  - _Requirements: 1.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 8.2_

- [x] 2.2 (P) Hiện thực dịch vụ làm sạch bí mật trong lõi với bộ luật riêng và kiểm tra chặn rò rỉ
  - Kết hợp cổng quét bí mật bất đồng bộ với các luật nhận diện riêng cho token Notion, Anthropic, Atlassian và Backlog theo ngữ cảnh khóa
  - Gộp các khoảng khớp chồng lấn và thay thế bằng chuỗi che kèm tên luật, trả số lượng đã che cùng danh sách luật khớp, bảo đảm không che nhầm hash SHA-256, UUID hay base64 thông thường
  - Cung cấp hàm kiểm tra toàn bộ thư mục skill để chặn phát hành khi còn tồn tại bí mật
  - Trạng thái hoàn thành quan sát được: dịch vụ che đúng các mẫu bí mật đã biết, giữ nguyên chuỗi vô hại và ném lỗi phát hiện bí mật khi quét thư mục chứa token
  - _Boundary: src/core/security/secret-redactor.ts_
  - _Depends: 1.4_
  - _Requirements: 5.1, 5.2, 5.3_

- [x] 2.3 (P) Hiện thực bộ tính điểm hợp nhất cho kích hoạt, chất lượng so cặp và thống kê test người viết
  - Tính toán chính xác độ chính xác kích hoạt (trả `0` khi không có lần kích hoạt nào để tránh `0/0`), độ phủ kích hoạt, điểm F1, tỷ lệ thắng chất lượng, điểm tổng hợp và trạng thái đạt/không đạt theo ngưỡng điểm cùng sàn chất lượng
  - Kiểm tra điều kiện tối thiểu của bộ test (bắt buộc có cả case kích hoạt dương và âm) và báo lỗi cấu hình khi thiếu
  - Tính riêng thống kê trên các case do người dùng viết, gắn cờ khi toàn bộ bộ test là tự sinh và giữ danh sách kết quả chi tiết từng case
  - Trạng thái hoàn thành quan sát được: bộ tính điểm xuất báo cáo đánh giá hợp lệ theo schema cho mọi tổ hợp kết quả case hợp lệ và từ chối bộ test thiếu loại case
  - _Boundary: src/core/scoring/scorer.ts_
  - _Depends: 1.4_
  - _Requirements: 8.4, 8.5_

- [x] 2.4 Hiện thực bộ theo dõi ngân sách tập trung, dự phòng holdout và ghi chỉ số vận hành an toàn song song
  - Kiểm tra và giữ chỗ đồng bộ trước mỗi lượt gọi agent hoặc LLM theo các trần số lượt gọi, chi phí, token và thời gian, kèm cơ chế bảo lưu ngân sách dự phòng cho lượt chấm holdout cuối
  - Ném lỗi vượt ngân sách ngay khi chạm bất kỳ trần nào và cung cấp hàng đợi ghi tuần tự cập nhật `metrics.json` nguyên tử qua kho trạng thái để không mất số liệu khi chạy song song
  - Trạng thái hoàn thành quan sát được: vượt trần ngân sách ném lỗi vượt ngân sách và nhiều lượt ghi đồng thời bảo toàn đầy đủ tổng số lượt gọi cùng token trong `metrics.json`
  - _Boundary: src/core/pipeline/budget-tracker.ts_
  - _Depends: 2.1_
  - _Requirements: 4.1, 4.2, 4.3_

- [x] 2.5 (P) Hiện thực bước sinh bộ test độc lập từ nguồn thô hoặc bản sao skill với phân chia tập chống overfit
  - Đọc trực tiếp tài liệu nguồn thô đã làm sạch cho luồng xây dựng mới, hoặc đọc bản sao thư mục skill trong phiên chạy cho luồng đánh giá skill viết tay không có bộ test sẵn
  - Gọi bộ cung cấp LLM qua ngân sách tập trung để sinh đủ ba loại case (kích hoạt dương, kích hoạt âm và chất lượng kèm tiêu chí chấm) gắn nguồn gốc tự sinh
  - Phân chia mỗi loại case thành tập tối ưu và tập holdout bằng bộ sinh số ngẫu nhiên theo seed cố định nghiêng về holdout (~10/22), giữ tối thiểu 1 case mỗi loại cho mỗi tập, đưa toàn bộ test người viết vào holdout và lưu tệp bộ test chuẩn schema
  - Trạng thái hoàn thành quan sát được: tệp `04-eval.suite.yaml` được ghi nguyên tử, hợp lệ theo schema và tái lập giống hệt nhau khi dùng cùng seed
  - _Boundary: src/core/stages/test-gen.ts_
  - _Depends: 2.4_
  - _Requirements: 7.1, 7.2, 7.3, 7.4_

- [x] 2.6 (P) Hiện thực bước điều phối đánh giá định lượng, kiểm soát ngưỡng lỗi hạ tầng và năm quy tắc CUJ 5
  - Áp dụng đầy đủ năm quy tắc cho luồng đánh giá độc lập CUJ 5: ghi nhận loại phiên chạy đánh giá, sao chép thư mục skill vào phiên chạy mà không sửa thư mục gốc, chấm toàn bộ bộ test một lần không chia tập, không chạy tối ưu hoặc đóng gói kể cả khi khôi phục, và lưu đủ artifact cho bước phát hành
  - Kiểm tra ngưỡng lỗi hạ tầng đồng thời theo tỷ lệ phần trăm và số lượng tuyệt đối tối thiểu; làm sạch bí mật trên toàn bộ transcript và báo cáo trước khi ghi nguyên tử xuống phiên chạy
  - Trạng thái hoàn thành quan sát được: chạy bước đánh giá trên skill mẫu tạo ra `eval.report.json`, `trigger-trace.json` và `transcripts/*.jsonl` đã che bí mật trong khi thư mục skill gốc hoàn toàn nguyên vẹn
  - _Boundary: src/core/stages/eval.ts_
  - _Depends: 2.2, 2.3, 2.4_
  - _Requirements: 5.3, 8.4, 8.5, 8.6_

- [x] 3. Bộ điều hợp hạ tầng, chạy Claude CLI, kiểm chứng Phase 0 và bộ máy đánh giá ma trận
- [x] 3.1 (P) Hiện thực bộ quét bí mật bọc thư viện quét bí mật có bảo trì cho cổng quét bí mật
  - Tích hợp bộ luật khuyến nghị tiêu chuẩn để phát hiện các mẫu bí mật phổ biến (GitHub PAT, AWS key, khóa riêng tư) mà không kích hoạt luật entropy cao gây báo nhầm trên hash hoặc UUID
  - Chuyển đổi vị trí phát hiện sang định dạng kết quả của cổng quét bí mật
  - Trạng thái hoàn thành quan sát được: bộ điều hợp thực thi quét bất đồng bộ chính xác trên văn bản chứa bí mật và vượt qua kiểm kiểu tĩnh
  - _Boundary: src/adapters/security/secretlint-scanner.ts_
  - _Depends: 1.4_
  - _Requirements: 5.1, 5.2_

- [x] 3.2 (P) Hiện thực trình chạy tiến trình con an toàn với lọc biến môi trường, truyền stdin và dừng cả cây tiến trình
  - Thực thi tiến trình con với chế độ không kế thừa môi trường tiến trình cha và chỉ truyền danh sách biến môi trường cho phép tường minh, ngăn rò rỉ khóa xác thực nhạy cảm
  - Truyền toàn bộ prompt đầu vào qua luồng nhập chuẩn (stdin) và áp dụng giới hạn dung lượng bộ đệm đầu ra tối đa
  - Triển khai cơ chế chấm dứt toàn bộ cây tiến trình con trên cả Windows và POSIX khi vượt thời gian chờ và trả cờ quá giờ rõ ràng
  - Trạng thái hoàn thành quan sát được: tiến trình con nhận đầy đủ dữ liệu lớn qua stdin, không thấy biến ngoài danh sách cho phép và bị diệt trọn cây tiến trình khi quá giờ
  - _Boundary: src/adapters/runtime/process-runner.ts_
  - _Depends: 1.2_
  - _Requirements: 5.4, 5.5_

- [x] 3.3 (P) Hiện thực trình quản lý thư mục làm việc tạm cô lập và bộ phân tích dấu vết kích hoạt
  - Khởi tạo thư mục tạm cô lập cho từng lượt chạy kiểm thử, sao chép skill vào đúng vị trí cho nhánh có skill, giữ trống cho nhánh không skill và đảm bảo dọn dẹp sạch sau khi kết thúc
  - Phân tích luồng sự kiện JSONL đầu ra của Claude CLI để nhận biết kích hoạt qua lời gọi tool `Skill` hoặc hành vi đọc `SKILL.md`, chuẩn hóa đường dẫn chéo nền tảng, trích xuất danh sách tệp tham chiếu đã đọc, script đã chạy, kết quả gọi tool và thông số sử dụng
  - Trạng thái hoàn thành quan sát được: thư mục tạm được tạo/dọn sạch đúng vòng đời và bộ phân tích tái tạo chính xác dấu vết kích hoạt cùng thông số sử dụng từ luồng JSONL mẫu
  - _Boundary: src/adapters/runners/clean-room.ts, src/adapters/runners/trigger-trace.ts_
  - _Depends: 1.3_
  - _Requirements: 6.2, 6.3_

- [x] 3.4 (P) Xây dựng kịch bản kiểm chứng thực nghiệm Phase 0 độc lập trên Claude CLI thật và thư mục fixture
  - Tạo kịch bản kiểm chứng độc lập gọi trực tiếp `claude -p` để đo độ chính xác nhận biết kích hoạt (≥ 95%), xác minh hiệu lực chế độ quyền không hỏi cùng danh sách tool cho phép (gồm tool `Skill` và từng tool MCP), kiểm tra cờ cô lập cấu hình cấp user và không lưu phiên, kiểm tra truyền stdin và tỷ lệ đầu ra JSON hợp lệ (≥ 90%)
  - Bổ sung cơ chế che bí mật và đường dẫn máy cá nhân trước khi lưu luồng JSONL mẫu vào thư mục fixture
  - Trạng thái hoàn thành quan sát được: kịch bản Phase 0 biên dịch sạch, chạy được độc lập không phụ thuộc thành phần chưa hoàn thiện và in bảng tổng hợp đạt/không đạt cho từng giả định
  - _Boundary: scripts/phase0-verify.ts, tests/fixtures/runner-events/claude/.gitkeep_
  - _Depends: 1.1_
  - _Requirements: 6.1_

- [x] 3.5 (P) Hiện thực bộ điều hợp chạy Claude CLI kèm thử lại lỗi tạm thời và phân biệt lỗi hết hạn mức thuê bao
  - Kết nối trình chạy tiến trình an toàn, thư mục tạm cô lập và bộ phân tích dấu vết kích hoạt để thực thi từng lượt kiểm thử với danh sách tool cho phép tương ứng theo nhánh có skill hoặc không skill
  - Thực hiện thử lại có giới hạn cho các lỗi hạ tầng tạm thời; nhận diện lỗi hết hạn mức gói thuê bao để dừng ngay bằng lỗi vượt ngân sách thay vì thử lại
  - Trạng thái hoàn thành quan sát được: bộ điều hợp thực hiện đủ vòng đời clean-room, thử lại đúng khi gặp lỗi nhất thời và phân loại chính xác lỗi hết hạn mức
  - _Boundary: src/adapters/runners/claude-cli-adapter.ts_
  - _Depends: 1.4, 3.2, 3.3_
  - _Requirements: 4.2, 6.2, 6.3, 6.4_

- [x] 3.6 (P) Hiện thực bộ cung cấp LLM có cấu trúc không cấp tool, hỗ trợ chọn model và thử lại sai schema
  - Chạy `claude -p` trong thư mục tạm rỗng không cấp bất kỳ tool nào, áp dụng làm sạch bí mật và nội suy prompt trước khi gửi qua stdin, đồng thời truyền model tùy chọn khi bộ chấm yêu cầu
  - Trích xuất JSON và kiểm định theo schema mục tiêu; khi sai schema tự động gửi lại kèm chi tiết lỗi tối đa 2 lần trước khi báo lỗi lệch schema
  - Trạng thái hoàn thành quan sát được: bộ cung cấp trả dữ liệu đã kiểm định kèm thông số sử dụng, thử lại đúng tối đa 2 lần khi đầu ra sai schema và hỗ trợ chuyển đổi model theo tùy chọn
  - _Boundary: src/adapters/llm/cli-llm-provider.ts_
  - _Depends: 1.4, 2.2, 3.2_
  - _Requirements: 5.3, 6.5, 6.6_

- [x] 3.7 Hiện thực bộ máy đánh giá ma trận với một đường chấm điểm so cặp duy nhất và baseline cache theo phiên chạy
  - Tắt hoàn toàn telemetry và cache nội bộ của trình chạy ma trận trước khi nạp, đặt thư mục dữ liệu bên trong thư mục phiên chạy và điều phối hai provider `with-skill` / `no-skill` theo giới hạn song song cùng số lần lặp lẻ
  - Bỏ qua nhánh `no-skill` cho các case chỉ đo kích hoạt; sử dụng baseline cache trong phạm vi phiên chạy cho nhánh `no-skill` của case chất lượng
  - Chấm toàn bộ case chất lượng qua duy nhất bộ cung cấp LLM với thứ tự câu trả lời xáo trộn theo seed cố định, tính thua cho nhánh có skill bị quá giờ, rồi tổng hợp báo cáo qua bộ tính điểm hợp nhất
  - Trạng thái hoàn thành quan sát được: bộ máy chạy trọn vẹn ma trận kiểm thử, tái sử dụng baseline cache khi chạy lại cùng model và chấm điểm so cặp qua đúng một đường LLM duy nhất
  - _Boundary: src/adapters/eval/promptfoo-adapter.ts_
  - _Depends: 2.1, 2.3, 3.5, 3.6_
  - _Requirements: 8.1, 8.2, 8.3_

- [x] 4. Tích hợp điểm xuất công khai và kiểm thử toàn diện
- [x] 4.1 Kết nối và xuất công khai các điểm vào lõi và bộ điều hợp, xác minh biên dịch và ranh giới tĩnh
  - Xuất tập trung toàn bộ lỗi, cấu hình, schema, cổng giao tiếp, dịch vụ lõi và giai đoạn sinh test/đánh giá tại điểm vào `skillbuilder/core`
  - Xuất tập trung toàn bộ bộ điều hợp (quét bí mật, chạy tiến trình, Claude CLI, cung cấp LLM, bộ máy đánh giá) tại điểm vào `skillbuilder/adapters`
  - Trạng thái hoàn thành quan sát được: `npm run build`, `npm run typecheck` và `npm run lint` cùng đạt mã thoát `0` với đủ 4 đầu ra biên dịch và tệp khai báo kiểu
  - _Boundary: src/core/index.ts, src/adapters/index.ts_
  - _Depends: 2.5, 2.6, 3.1, 3.7_
  - _Requirements: 1.1, 1.2_

- [x] 4.2 (P) Hoàn thiện bộ kiểm thử đơn vị phủ toàn bộ dịch vụ lõi, ranh giới import và các bộ điều hợp
  - Viết kiểm thử đơn vị cho ranh giới import bằng công cụ lint trên chuỗi mã mẫu, cấu hình, toàn bộ schema phiên bản `"1.0"`, làm sạch bí mật, lưu trữ trạng thái nguyên tử & khóa `.lock`, ngân sách tập trung, PRNG & kho prompt, bộ tính điểm hợp nhất
  - Viết kiểm thử đơn vị cho trình chạy tiến trình (stdin lớn, lọc biến môi trường, tree-kill), phân tích dấu vết kích hoạt, bộ điều hợp Claude CLI (retry & quota), bộ cung cấp LLM (retry schema & chọn model), bước sinh bộ test và bước đánh giá CUJ 5
  - Trạng thái hoàn thành quan sát được: `npm run test:unit` đạt 100% và độ phủ nhánh trên `src/core/**` đạt tối thiểu 85%
  - _Boundary: tests/unit/import-boundary.test.ts, tests/unit/config.test.ts, tests/unit/schemas.test.ts, tests/unit/secret-redactor.test.ts, tests/unit/state-store.test.ts, tests/unit/budget-tracker.test.ts, tests/unit/prng-and-prompts.test.ts, tests/unit/scorer.test.ts, tests/unit/process-runner.test.ts, tests/unit/trigger-trace.test.ts, tests/unit/claude-cli-adapter.test.ts, tests/unit/cli-llm-provider.test.ts, tests/unit/test-gen.test.ts, tests/unit/eval-stage.test.ts_
  - _Depends: 4.1_
  - _Requirements: 1.2, 1.3, 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 5.1, 5.2, 5.3, 5.4, 5.5, 6.2, 6.3, 6.4, 6.5, 6.6, 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

- [x] 4.3 (P) Xây dựng kiểm thử tích hợp đầu-cuối cho luồng sinh bộ test và đánh giá CUJ 5 kèm cache baseline và khôi phục
  - Chạy luồng tích hợp hoàn chỉnh từ tạo phiên chạy, sinh bộ test từ bản sao skill đến chạy bộ máy đánh giá ma trận với runner và LLM giả, kiểm chứng báo cáo, dấu vết kích hoạt, transcript đã che bí mật và nguyên vẹn thư mục skill gốc
  - Kiểm chứng tái sử dụng baseline cache khi chạy lại cùng model, vô hiệu hóa cache khi đổi model trong khôi phục, và xử lý dừng khi vượt ngưỡng lỗi hạ tầng
  - Trạng thái hoàn thành quan sát được: `npm run test:integration` vượt qua 100% không cần đăng nhập Claude CLI thật và không tạo tệp rò rỉ ra ngoài thư mục tạm của test
  - _Boundary: tests/integration/eval-e2e.test.ts_
  - _Depends: 4.1_
  - _Requirements: 3.6, 5.3, 7.1, 7.2, 7.4, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_
