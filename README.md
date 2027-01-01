# quizstudio-mobile
QuizStudio 手机离线刷题。仅包含可安装应用。

## AI 每日题库（V1.5.0）

- 题库目录在 `ai-daily/catalog.json`：`{"schema":1,"days":[{"date":"YYYY-MM-DD","topic":"主题","count":10}]}`。
- 每日题包在 `ai-daily/YYYY-MM-DD.json`，包含 `schema:1`、`date`、`topic`、`questions`。每道题使用该日期内唯一 `id`、`kind`（单选题／多选题／判断题／填空题）、`stem`、`options`（`{key,text}` 数组；填空为空数组）、`keys`（正确选项或填空可接受答案）、`explanation`、可选 HTTPS `references`。
- 先发布题包并校验，再在目录增加一天，保留此前日期；不覆盖旧日期题包。日常题库更新不改 `version.json`、Service Worker 和应用代码。
- 手机联网打开或重新进入前台时检查目录并自动下载最新一日。也能打开历史题库；已经下载的题库可离线答题。每个日期独立保存题目及进度；刷新不会替换或清除已有题目、答题记录、收藏或错题。答案及解析均由本机处理。
- 仓库及 Pages 为公开部署：仅放通用练习内容，不放个人题库、用户姓名、答题记录、访问密钥或私有资料。读取每日题库时不发送账号信息或学习记录。
- 练习后才显示答案及默认折叠的解析。填空题支持大小写和全半角归一化，以及明确定义的可接受答案（不依赖网络 AI 判题）。
- 回归测试：`node --test tests/ai-daily.test.mjs`。项目保留旧版本 Service Worker，沿用原数据备份机制。
