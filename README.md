# 终端短文的双向排版编译与位置回证

fixtures/program.txt 保存源声明或示例规程。fixtures/records.json 保存与之对应的合成工位或业务记录。

## 交换约定

采用演练定义的 L、R、N 三类方向及隔离组。glyphProfiles 声明字符簇占用列数。位置采用行列序号从零起，同一设备以实际 reply.wid 和 revision 确定映射。

## 读取资料

使用 Node.js 24.22.2，依赖为标准库。在项目根目录运行 node --test 核对交换资料，运行 node input.mjs 可查看源声明大小及记录根字段。亦可给读取入口传入相同格式的另一个资料目录。manifest.json 保存源声明和记录原始字节的 SHA-256。
