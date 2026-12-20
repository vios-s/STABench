// Simplified Chinese strings. Same keys as en.js, written from the meaning.
// Glossary (docs/brief.md §2 rule 10): VLM → AI 模型（首页副标题首次写
// “视觉语言模型（VLM）”）; baseline → 简单规则; CopyLast → “重复上一步”;
// LC → 胆囊切除; RARP → 前列腺切除; MicroF1 → 得分（MicroF1）.
// Heading <= 22 characters. Accent phrases are colour only (never italic).
// After changing this file, rebuild the heading font subset:
//   python tools/build-cjk-subset.py
export default {
  'meta.title': 'STABench｜视觉语言模型的手术动作预判基准',
  'meta.description': 'STABench 检验能读图读文字的 AI 模型能否说出外科医生接下来的动作。15 个模型、两类手术共 7,120 道题，没有一个明显胜过“重复上一步”这条简单规则。',
  'meta.ogTitle': 'STABench：AI 能猜到外科医生的下一步吗？',
  'meta.ogImageAlt': 'STABench：标题“AI 能猜到外科医生的下一步吗？”（英文），旁边是一个像素风小机器人，下方一行写着“15 个视觉语言模型 · 7,120 道题 · arXiv 2612.24762”',

  'a11y.skip': '跳到正文',

  'nav.label': '主导航',
  'nav.home': 'STABench，回到顶部',
  'nav.top': '概览',
  'nav.test': '考题',
  'nav.findings': '发现',
  'nav.next': '下一步',
  'nav.team': '团队',
  'nav.menuOpen': '打开菜单',
  'nav.menuClose': '关闭菜单',
  'nav.langLabel': '语言：简体中文。切换到英文',

  'motion.reduce': '减少动画',
  'theme.light': '浅色主题',

  'flow.prev': '上一步',
  'flow.next': '下一步',
  'flow.step': '第 {n} 步，共 {count} 步',

  'rail.label': '页面',
  'rail.goTo': '前往',
  'panel.top': '概览',
  'panel.why': '为什么重要',
  'panel.triplet': '基本单位',
  'panel.task': '考题',
  'panel.benchmark': '题库',
  'panel.scoring': '怎么打分',
  'panel.results': '发现一',
  'panel.risk': '发现二',
  'panel.history': '发现三',
  'panel.perception': '发现四',
  'panel.improve': '怎样改进',
  'panel.next': '下一步',
  'panel.team': '团队',
  'panel.references': '参考文献',

  'common.inFull': '完整表述',

  'cta.paper': '阅读论文',
  'cta.paperAria': '在 arXiv 阅读论文（在新标签页打开）',
  'cta.code': '代码与数据',
  'cta.codeAria': 'GitHub 上的代码与数据（在新标签页打开）',

  'hero.eyebrow': 'arXiv 2612.24762 · 2026 年 12 月',
  'hero.title': 'AI 能猜到外科医生的<em class="accent">下一步</em>吗？',
  'hero.sub': 'STABench 是给视觉语言模型（VLM）出的一套考题，这类 AI 能同时读懂图像和文字。我们请 15 个模型说出手术接下来的动作，没有一个明显胜过“重复上一步”这条简单规则。',
  'hero.paperLabel': '论文',
  'hero.byline': 'Feng Chen、Konstantinos Vilouras、Justicia Kyeremeh、Yuyang Xue 及<a href="#team">另外 12 位作者</a> · 爱丁堡大学、剑桥大学、思克莱德大学',
  'hero.summary': '示意图：一间手术室和手术中最新的几帧视频画面，最后是标着“下一步 ?”的格子。每隔几秒，问号会变成一个示例动作：抓钳、牵拉、胆囊。',
  'hero.hint': '滚动或按 ↓',
  'hero.scroll': '向下滚动',

  'why.eyebrow': '为什么重要',
  'why.heading': '提前知道下一步，团队就能<em class="accent">早做准备</em>',
  'why.body': '现有的手术 AI 大多只描述眼下正在发生什么。如果助手知道接下来要做什么，就能提前帮上忙。',
  'why.full': '手术动作预判（surgical action anticipation）：根据之前的视频和手术流程，预测接下来可能出现哪些动作。',
  'why.summary': '示意图，取自论文中胆囊切除的例子。此刻医生正在分离胆囊管。如果下一步是上夹，器械护士可以提前备好施夹钳；如果还没上夹就要剪断，助手可以发出提醒。',

  'triplet.eyebrow': '基本单位',
  'triplet.heading': '每个动作三个词：<em class="accent">器械、动作、目标</em>',
  'triplet.body': '研究者把这叫作“动作三元组”。手术中常有几件器械同时工作，所以某一时刻的动作是一组三元组。',
  'triplet.summary': '一个动作写成器械、动作、目标，例如抓钳、牵拉、胆囊。两件器械同时工作时，这一刻就是两个动作组成的一组。胆囊切除中 55.3% 的答案不止一个动作（平均 1.63 个，最多 3 个）；前列腺切除中这一比例为 91.3%（平均 2.54 个，最多 5 个）。',

  'task.eyebrow': '考题',
  'task.heading': '考题：看完前面，<em class="accent">说出下一步</em>',
  'task.body': '每道题给模型一份最近几步的简短记录和最后几帧视频画面。模型要答出接下来那一步的全部动作。',
  'task.summary': '考题示意图。一台手术是时间线上的一连串步骤。模型拿到最近 4 步的动作（文字形式）和最后 8 帧视频画面（胆囊切除还会给出当前所处的手术阶段），读完两者后，要列出下一步的每个动作，再与医生实际所做的对照。',
  'task.chip1': '8 帧画面',
  'task.chip2': '前 4 步记录',
  'task.chip3': '答案：最多 3 个动作（胆囊）或 5 个（前列腺）',

  'benchmark.eyebrow': '题库',
  'benchmark.heading': '7,120 道题，15 个 AI 模型，<em class="accent">3 条简单规则</em>',
  'benchmark.body': '题目来自两个公开的手术视频数据集。几条完全不看视频的简单规则，划出了要超越的及格线。',
  'benchmark.summary': '胆囊切除：来自 50 段视频的 4,193 道题（CholecT50）。前列腺切除：来自 21 段视频的 2,927 道题（ProstaTD v2）。15 个 AI 模型：5 个商用通用模型、6 个开源通用模型、4 个开源医学模型。3 条简单规则：随机猜（Random）、重复上一步（CopyLast）、按历史频率（History-frequency）。',

  'scoring.eyebrow': '怎么打分',
  'scoring.heading': '给答案打分的<em class="accent">三种方式</em>',
  'scoring.body': '答案可能全对、部分对或全错。主要得分对每个答对的动作都给部分分。',
  'scoring.summary': '用一个例子说明。真实的下一步是“抓钳 牵拉 胆囊”和“电钩 分离 胆囊管”；模型答的是“抓钳 牵拉 胆囊”和“电钩 分离 胆囊”。至少答对一个动作，AnyHit 算对；第二个动作目标错了，ExactAcc 不算对；MicroF1 给部分分，这个例子得 0.5（满分为 1）。',

  'results.eyebrow': '发现一',
  'results.heading': '没有模型胜过<em class="accent">“重复上一步”</em>',
  'results.body': '最好的模型在误差范围内与这条规则打平，多数模型则差得很远。它们常能答对一个动作，却很少把整组答全。',
  'results.full': 'LC / RARP 上的 MicroF1：CopyLast 0.564 / 0.610；最佳 VLM（Gemini 3.6 Flash）0.550 / 0.598；GPT-5.6 Terra 在 RARP 上为 0.600。与 CopyLast 的差距都在 95% bootstrap 置信区间之内（表 S6）。',
  'results.summary': '胆囊切除的得分（MicroF1，0 到 1）：随机猜 0.018；15 个 AI 模型中最好的 Gemini 3.6 Flash 为 0.550；“重复上一步”0.564；按历史频率 0.574。前列腺切除中，这条规则得 0.610，GPT-5.6 Terra 0.600，Gemini 3.6 Flash 0.598。没有模型超过这条规则。Gemini 3.6 Flash 在 72.9% 和 81.8% 的题中至少答对一个动作，但整组全对只有 21.7% 和 21.5%（规则为 23.6% 和 20.4%）。',

  'risk.eyebrow': '发现二',
  'risk.heading': '不少错误偏偏出在<em class="accent">风险最高的动作</em>上',
  'risk.body': '一位医生按“做错有多危险”给胆囊切除的动作分了级。模型猜错时落在危险动作上的比例，比这条简单规则更高。',
  'risk.full': 'A 级：作用于关键结构、无法挽回的动作（12 类三元组；占 6,829 个真实下一步三元组的 4.9%）。B 级：靠近关键结构的分离或能量操作（13 类；9.8%）。C 级：作用于非目标组织的切割或能量操作（6 类；1.0%）。低风险：其余全部（59 类；84.3%）。',
  'risk.summary': '胆囊切除中，真实下一步动作里 A 级（作用于关键结构、无法挽回）占 4.9%，B 级占 9.8%。“重复上一步”猜错的动作中 A 级占 8.7%，B 级占 12.8%；15 个模型中有 13 个的高风险占比更大。在 250 个即将开始的 A 级动作里，这条规则预见了 8.8%，GPT-5.6 Luna 预见了 34.8%；但模型预测 A 级动作时，最多只有 27.4% 是对的。',

  'history.eyebrow': '发现三',
  'history.heading': '模型主要在<em class="accent">复述刚发生的事</em>',
  'history.body': '接下来的动作大多在最近几步里已经出现过，模型答对的也主要是这些。真正新出现的动作，它们大多猜不到。',
  'history.summary': '胆囊切除和前列腺切除中，分别有 71% 和 78% 的下一步动作已在记录的 4 步里出现过。Gemini 3.6 Flash 找回了其中 71.1% 和 68.0% 的重复动作，新动作却只找回 15.2% 和 8.1%。拿掉步骤记录，得分骤降（InternVL3.5-8B 从 0.510 降到 0.056；Qwen3.5-27B 从 0.500 降到 0.125）。拿掉视频，变化不大（InternVL3.5-8B 为 0.474），Qwen3.5-27B 甚至升到 0.613。',

  'perception.eyebrow': '发现四',
  'perception.heading': '短板在于<em class="accent">看不准画面</em>',
  'perception.body': '我们把视频画面换成文字。用模型自己对画面的描述，成绩反而变差；换成正确的描述，每个模型都有提升。',
  'perception.summary': '前列腺切除中，用 8 帧画面时 Qwen3.5-27B 得 0.500，Gemini 3.6 Flash 得 0.598，都低于规则的 0.610。改用模型自己对画面的描述，分别降到 0.264 和 0.499。改用对画面中动作的正确描述，升到 0.691 和 0.684，超过了这条规则。',

  'improve.eyebrow': '怎样改进',
  'improve.heading': '多想一会儿用处不大，<em class="accent">专门训练</em>才见效',
  'improve.body': '我们用三种办法改进一个开源模型 Qwen3.5-27B。只有用手术样例做额外训练，才让它超过两条简单规则。',
  'improve.summary': 'Qwen3.5-27B 在胆囊切除和前列腺切除上分别得 0.482 和 0.500。让它先逐步推理再作答：0.501 和 0.408。在提示中给三个示范例题：最好为 0.554 和 0.633。用手术样例额外训练：0.647 和 0.684，超过规则的 0.564 和 0.610，整组全对的比例达到 35.0% 和 32.1%（规则为 23.6% 和 20.4%）。',

  'next.eyebrow': '下一步',
  'next.heading': '可靠的预判<em class="accent">还缺什么</em>',
  'next.s1.name': '把手术看准',
  'next.s1.text': '模型要能直接从视频里认出正在进行的动作。',
  'next.s2.name': '懂得每台手术怎么展开',
  'next.s2.text': '需要具备手术流程知识，从更多带标注的手术视频中学习，尤其是流程发生转折的时刻。',
  'next.s3.name': '始终与简单规则对照',
  'next.s3.text': '每个模型旁都要报告“重复上一步”的成绩，评估临床风险，并在任何使用之前通过前瞻性临床研究验证。',
  'next.limitsLabel': '本研究的局限',
  'next.limits': '只涉及两种手术，各用一个公开数据集；每题只有一个参考答案；全部为离线评估。',

  'team.eyebrow': '团队',
  'team.heading': '作者与单位',
  'team.corr': '通讯作者',
  'team.affLabel': '单位',
  'team.ack': '本研究由英国研究与创新署（UKRI）下属的工程与自然科学研究理事会（EPSRC）资助，项目为 Real-time Digital Twin Assisted Surgery（EP/X033686/1）和 CHAI-EPSRC Causality in Healthcare AI Hub（EP/Y028856/1）。',
  'team.citeLabel': '引用本文',
  'team.copy': '复制',
  'team.copied': '已复制',
  'team.copyAria': '复制引用信息',

  'refs.eyebrow': '出处',
  'refs.heading': '参考文献',
  'refs.k1': '论文',
  'refs.k2': '胆囊切除视频（CholecT50）',
  'refs.k3': '前列腺切除视频（ProstaTD v2）',
  'refs.k4': '代码与数据',
  'refs.frames': '本页的视频画面来自 CholecT50（许可协议 CC BY-NC-SA 4.0）。',

  'footer.line': 'STABench · 爱丁堡大学工程学院 <a class="link" href="https://vios.science" target="_blank" rel="noopener">VIOS 实验室</a>',
  'footer.funding': '由 UKRI EPSRC 资助（EP/X033686/1 和 EP/Y028856/1）。',
  'footer.top': '回到顶部',
};
